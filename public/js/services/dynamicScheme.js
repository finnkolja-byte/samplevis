// dynamic color engine: seeds a material 3 accent scheme in oklch, surfaces stay brand
// tones follow m3 semantics: CIE L* steps mapped onto oklab lightness by binary search
(function () {
  'use strict';

  const DYN_ROLE_VARS = [
    ['--md-dyn-primary', 'primary'],
    ['--md-dyn-on-primary', 'onPrimary'],
    ['--md-dyn-primary-container', 'primaryContainer'],
    ['--md-dyn-on-primary-container', 'onPrimaryContainer'],
    ['--md-dyn-secondary', 'secondary'],
    ['--md-dyn-on-secondary', 'onSecondary'],
    ['--md-dyn-secondary-container', 'secondaryContainer'],
    ['--md-dyn-on-secondary-container', 'onSecondaryContainer'],
    ['--md-dyn-tertiary', 'tertiary'],
    ['--md-dyn-on-tertiary', 'onTertiary'],
    ['--md-dyn-tertiary-container', 'tertiaryContainer'],
    ['--md-dyn-on-tertiary-container', 'onTertiaryContainer']
  ];

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function srgbToLinear(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function linearToSrgb(c) {
    const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return clamp(v, 0, 1) * 255;
  }

  function linearRgbToOklab(r, g, b) {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ];
  }

  function oklabToLinearRgb(L, a, b) {
    const l = Math.cbrt(L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = Math.cbrt(L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = Math.cbrt(L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
  }

  function rgbToOklch(r, g, b) {
    const lab = linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
    const c = Math.hypot(lab[1], lab[2]);
    let h = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
    if (h < 0) h += 360;
    return { l: lab[0], c, h };
  }

  function oklchToLinear(l, c, h) {
    const rad = (h * Math.PI) / 180;
    return oklabToLinearRgb(l, Math.cos(rad) * c, Math.sin(rad) * c);
  }

  // reduce chroma until the color fits srgb, keeps hues stable across seeds
  function oklchToRgbBytes(l, c, h) {
    l = clamp(l, 0.01, 0.99);
    let lo = 0;
    let hi = Math.max(c, 0);
    let best = oklchToLinear(l, 0, h);
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const lin = oklchToLinear(l, mid, h);
      const inGamut = lin.every((v) => v >= -0.0005 && v <= 1.0005);
      if (inGamut) {
        best = lin;
        lo = mid;
      } else {
        hi = mid;
      }
      if (hi - lo < 0.001) break;
    }
    return best.map((v) => Math.round(clamp(linearToSrgb(v), 0, 255)));
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  }

  function relLuminance(rgb) {
    return 0.2126 * srgbToLinear(rgb[0]) + 0.7152 * srgbToLinear(rgb[1]) + 0.0722 * srgbToLinear(rgb[2]);
  }

  function contrastRatio(a, b) {
    const la = relLuminance(a);
    const lb = relLuminance(b);
    const hi = Math.max(la, lb);
    const lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  // m3 tone is a CIE L* step; land the oklab lightness whose rel luminance matches it
  function toneToY(t) {
    return Math.pow((t + 16) / 116, 3);
  }

  function rgbAtTone(tone, c, h) {
    const targetY = toneToY(clamp(tone, 0, 100));
    let lo = 0.02;
    let hi = 0.99;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      const y = relLuminance(oklchToRgbBytes(mid, c, h));
      if (y < targetY) lo = mid;
      else hi = mid;
    }
    return oklchToRgbBytes((lo + hi) / 2, c, h);
  }

  // surface roles take their tone directly, only "on" roles are contrast locked to their pair
  function roleAt(tone, c, h) {
    return rgbToHex(rgbAtTone(tone, c, h));
  }

  function roleOn(tone, c, h, bgRgb) {
    const bgY = relLuminance(bgRgb);
    for (const chroma of [c, c * 0.5, 0]) {
      let cur = tone;
      let rgb = rgbAtTone(cur, chroma, h);
      const dir = relLuminance(rgb) > bgY ? 1 : -1;
      for (let i = 0; i < 80; i++) {
        if (contrastRatio(rgb, bgRgb) >= 4.5) return rgbToHex(rgb);
        cur = clamp(cur + dir * 2, 0, 100);
        rgb = rgbAtTone(cur, chroma, h);
      }
    }
    return rgbToHex(rgbAtTone(tone, 0, h));
  }

  function schemeFromSeed(seedRgb, opts) {
    const dark = !!(opts && opts.dark);
    const seed = rgbToOklch(seedRgb[0], seedRgb[1], seedRgb[2]);
    const c = Math.max(seed.c, 0.04);
    const h = seed.h;
    const hT = (h + 50) % 360;

    const spec = dark
      ? {
          primary: [80, Math.min(0.11, c)],
          onPrimary: [20, Math.min(0.02, c * 0.2)],
          primaryContainer: [30, Math.min(0.07, c * 0.55)],
          onPrimaryContainer: [90, Math.min(0.05, c * 0.4)],
          secondary: [80, Math.min(0.055, c * 0.35)],
          onSecondary: [20, 0.012],
          secondaryContainer: [30, Math.min(0.045, c * 0.25)],
          onSecondaryContainer: [90, Math.min(0.04, c * 0.2)],
          tertiary: [80, Math.min(0.085, c * 0.55)],
          onTertiary: [20, 0.015],
          tertiaryContainer: [30, Math.min(0.05, c * 0.28)],
          onTertiaryContainer: [90, Math.min(0.05, c * 0.3)]
        }
      : {
          primary: [40, Math.min(0.13, c * 1.05)],
          onPrimary: [100, Math.min(0.025, c * 0.2)],
          primaryContainer: [90, Math.min(0.06, c * 0.45)],
          onPrimaryContainer: [25, Math.min(0.08, c * 0.6)],
          secondary: [45, Math.min(0.055, c * 0.35)],
          onSecondary: [100, 0.008],
          secondaryContainer: [90, Math.min(0.045, c * 0.2)],
          onSecondaryContainer: [30, Math.min(0.055, c * 0.3)],
          tertiary: [40, Math.min(0.1, c * 0.6)],
          onTertiary: [100, 0.015],
          tertiaryContainer: [88, Math.min(0.055, c * 0.32)],
          onTertiaryContainer: [28, Math.min(0.07, c * 0.4)]
        };

    const out = {};
    out.primary = roleAt(spec.primary[0], spec.primary[1], h);
    out.onPrimary = roleOn(spec.onPrimary[0], spec.onPrimary[1], h, hexToRgb(out.primary));
    out.primaryContainer = roleAt(spec.primaryContainer[0], spec.primaryContainer[1], h);
    out.onPrimaryContainer = roleOn(spec.onPrimaryContainer[0], spec.onPrimaryContainer[1], h, hexToRgb(out.primaryContainer));
    out.secondary = roleAt(spec.secondary[0], spec.secondary[1], h);
    out.onSecondary = roleOn(spec.onSecondary[0], spec.onSecondary[1], h, hexToRgb(out.secondary));
    out.secondaryContainer = roleAt(spec.secondaryContainer[0], spec.secondaryContainer[1], h);
    out.onSecondaryContainer = roleOn(spec.onSecondaryContainer[0], spec.onSecondaryContainer[1], h, hexToRgb(out.secondaryContainer));
    out.tertiary = roleAt(spec.tertiary[0], spec.tertiary[1], hT);
    out.onTertiary = roleOn(spec.onTertiary[0], spec.onTertiary[1], hT, hexToRgb(out.tertiary));
    out.tertiaryContainer = roleAt(spec.tertiaryContainer[0], spec.tertiaryContainer[1], hT);
    out.onTertiaryContainer = roleOn(spec.onTertiaryContainer[0], spec.onTertiaryContainer[1], hT, hexToRgb(out.tertiaryContainer));
    return out;
  }

  function cssVarMap(scheme) {
    const map = {};
    for (const [name, key] of DYN_ROLE_VARS) map[name] = scheme[key];
    return map;
  }

  function rgbFromHue(h) {
    return oklchToRgbBytes(0.48, 0.13, h);
  }

  // k-means over a downsampled cover fit, scored by cluster size times chroma
  function quantizeImage(img) {
    const SIZE = 48;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const ratio = Math.max(SIZE / (img.width || 1), SIZE / (img.height || 1));
    const w = (img.width || SIZE) * ratio;
    const h = (img.height || SIZE) * ratio;
    ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    let data;
    try {
      data = ctx.getImageData(0, 0, SIZE, SIZE).data;
    } catch {
      return null;
    }
    const px = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      px.push(linearRgbToOklab(srgbToLinear(data[i]), srgbToLinear(data[i + 1]), srgbToLinear(data[i + 2])));
    }
    if (!px.length) return null;

    const K = 6;
    const sorted = px.slice().sort((p, q) => {
      const hp = Math.atan2(p[2], p[1]);
      const hq = Math.atan2(q[2], q[1]);
      return hp - hq || p[0] - q[0];
    });
    let centroids = [];
    for (let i = 0; i < K; i++) {
      centroids.push(sorted[Math.floor(((i + 0.5) * sorted.length) / K)].slice());
    }
    for (let iter = 0; iter < 12; iter++) {
      const sums = centroids.map(() => [0, 0, 0, 0]);
      for (const p of px) {
        let bi = 0;
        let bd = Infinity;
        for (let k = 0; k < K; k++) {
          const d = (p[0] - centroids[k][0]) ** 2 + (p[1] - centroids[k][1]) ** 2 + (p[2] - centroids[k][2]) ** 2;
          if (d < bd) {
            bd = d;
            bi = k;
          }
        }
        sums[bi][0] += p[0];
        sums[bi][1] += p[1];
        sums[bi][2] += p[2];
        sums[bi][3]++;
      }
      centroids = centroids.map((c, k) =>
        sums[k][3] ? [sums[k][0] / sums[k][3], sums[k][1] / sums[k][3], sums[k][2] / sums[k][3]] : c
      );
    }

    let best = null;
    let bestScore = -1;
    for (const c of centroids) {
      const count = px.filter(
        (p) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2 < 0.004
      ).length;
      const chroma = Math.hypot(c[1], c[2]);
      const score = count * (0.2 + chroma);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) return null;
    const lin = oklabToLinearRgb(best[0], best[1], best[2]);
    return lin.map((v) => Math.round(clamp(linearToSrgb(v), 0, 255)));
  }

  // stable audio tint: zero crossing rate maps to hue, rms nudges lightness
  async function audioSeed(arrayBuffer) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();
    try {
      const buf = await ctx.decodeAudioData(arrayBuffer);
      const data = buf.getChannelData(0);
      const step = Math.max(1, Math.floor(data.length / 200000));
      let zcr = 0;
      let sumSq = 0;
      let n = 0;
      let prev = data[0];
      for (let i = 0; i < data.length; i += step) {
        const v = data[i];
        if (v >= 0 !== prev >= 0) zcr++;
        sumSq += v * v;
        n++;
        prev = v;
      }
      zcr /= n;
      const rms = Math.sqrt(sumSq / n);
      const hue = clamp(215 - zcr * 720, 0, 360);
      const l = clamp(0.46 + rms * 0.25, 0.35, 0.6);
      return { rgb: oklchToRgbBytes(l, 0.11, hue), hue, rms };
    } finally {
      ctx.close().catch(() => {});
    }
  }

  const dynApi = {
    DYN_ROLE_VARS,
    schemeFromSeed,
    cssVarMap,
    rgbFromHue,
    quantizeImage,
    audioSeed,
    hexToRgb,
    rgbToHex
  };

  if (typeof window !== 'undefined') {
    window.SampleVisDynScheme = dynApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = dynApi;
  }
})();
