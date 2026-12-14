// composable style neutral glsl prelude injected on demand when sv_* symbols are used
(function (global) {
  'use strict';

  const SV_CALL_RE = /\bsv_[a-zA-Z0-9_]+\b/;
  const PRELUDE_MARKER = '// sv_glsl_kit_prelude';

  function hasSvCalls(source) {
    return SV_CALL_RE.test(String(source || ''));
  }

  function buildPrelude(version) {
    const texFn = version === 3 ? 'texture' : 'texture2D';
    return `${PRELUDE_MARKER}
vec2 sv_aspectUv(vec2 uv, vec2 res) {
  float asp = res.x / max(res.y, 1.0);
  return (uv - 0.5) * vec2(asp, 1.0);
}
vec2 sv_coverUv(vec2 uv, vec2 res, float mediaAspect) {
  float canvasAspect = res.x / max(res.y, 1.0);
  float mAspect = max(mediaAspect, 0.001);
  vec2 fit = uv;
  if (canvasAspect < mAspect) {
    fit.x = (uv.x - 0.5) * (canvasAspect / mAspect) + 0.5;
  } else {
    fit.y = (uv.y - 0.5) * (mAspect / canvasAspect) + 0.5;
  }
  return fit;
}
mat2 sv_rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}
float sv_hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float sv_hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 sv_hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float sv_noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 ga = sv_hash22(i) * 2.0 - 1.0;
  vec2 gb = sv_hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0;
  vec2 gc = sv_hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0;
  vec2 gd = sv_hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0;
  float va = dot(ga, f);
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));
  return mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y) * 0.5 + 0.5;
}
float sv_fbm(vec2 p, int octaves) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    v += amp * sv_noise(p);
    p = rot * p * 2.02 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}
float sv_fbm(vec2 p, float octaves) {
  return sv_fbm(p, int(clamp(octaves + 0.5, 1.0, 6.0)));
}
vec2 sv_warp(vec2 p, float amt, float t) {
  vec2 q = vec2(
    sv_fbm(p + vec2(0.0, t * 0.14), 4),
    sv_fbm(p + vec2(5.2, 1.3) - vec2(t * 0.11, 0.0), 4)
  );
  vec2 r = vec2(
    sv_fbm(p + 3.2 * q + vec2(1.7, 9.2) + vec2(t * 0.09), 3),
    sv_fbm(p + 3.2 * q + vec2(8.3, 2.8) - vec2(0.0, t * 0.08), 3)
  );
  return p + (r - 0.5) * amt;
}
vec2 sv_voronoi(vec2 p, float jitter) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  float jit = clamp(jitter, 0.0, 1.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = (sv_hash22(n + g) - 0.5) * jit + 0.5;
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float s1 = sqrt(d1);
  float s2 = sqrt(d2);
  return vec2(s1, s2 - s1);
}
float sv_smin(float a, float b, float k) {
  float kk = max(k, 0.0001);
  float h = clamp(0.5 + 0.5 * (b - a) / kk, 0.0, 1.0);
  return mix(b, a, h) - kk * h * (1.0 - h);
}
float sv_smax(float a, float b, float k) {
  return -sv_smin(-a, -b, k);
}
float sv_sdCircle(vec2 p, float r) {
  return length(p) - r;
}
float sv_sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sv_sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}
float sv_aa(float d, float px, vec2 res) {
  float w = max(px, 0.5) / max(min(res.x, res.y), 1.0);
  return 1.0 - smoothstep(-w, w, d);
}
float sv_sdfShadow(float d, float spread, float softness) {
  float s = max(spread, 0.0);
  float soft = max(softness, 0.001);
  return 1.0 - smoothstep(s, s + soft, max(d, 0.0));
}
float sv_rimLight(float d, float width) {
  float w = max(width, 0.001);
  return 1.0 - smoothstep(0.0, w, abs(d));
}
vec3 sv_depthFog(vec3 col, float depth, vec3 fogCol, float density) {
  float f = 1.0 - exp(-max(density, 0.0) * clamp(depth, 0.0, 1.0));
  return mix(col, fogCol, clamp(f, 0.0, 0.96));
}
float sv_lightBeam(vec2 p, vec2 origin, float angle, float width, float softness) {
  vec2 dir = vec2(cos(angle), sin(angle));
  vec2 q = p - origin;
  float across = abs(dot(q, vec2(-dir.y, dir.x)));
  float along = dot(q, dir);
  float w = max(width, 0.001);
  float soft = max(softness, 0.001);
  return (1.0 - smoothstep(w, w + soft, across)) * smoothstep(0.0, soft, along);
}
float sv_caustic(vec2 p, float t) {
  vec2 q = p * 3.0;
  float a = sv_noise(q + vec2(t * 0.13, 0.0));
  float b = sv_noise(q * 1.7 - vec2(0.0, t * 0.11) + a * 1.4);
  return pow(1.0 - clamp(abs(b - 0.5) * 2.0, 0.0, 1.0), 3.0);
}
vec2 sv_glassUv(vec2 uv, float amount, float t) {
  vec2 q = uv * 6.0;
  float n = sv_noise(q + vec2(t * 0.15, -t * 0.11));
  vec2 grad = vec2(sv_noise(q + vec2(0.1, 0.0)) - n, sv_noise(q + vec2(0.0, 0.1)) - n);
  return uv + grad * amount;
}
float sv_luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
vec3 sv_oklabMix(vec3 cA, vec3 cB, float t) {
  float p = clamp(t, 0.0, 1.0);
  vec3 linA = pow(max(cA, vec3(0.0)), vec3(2.2));
  vec3 linB = pow(max(cB, vec3(0.0)), vec3(2.2));
  mat3 toLms = mat3(
    0.41222147, 0.21190350, 0.08830246,
    0.53633254, 0.68069955, 0.28171884,
    0.05144599, 0.10739696, 0.62997870
  );
  mat3 lmsToLab = mat3(
    0.21045426, 1.97799850, 0.02590404,
    0.79361779, -2.42859220, 0.78277177,
    -0.00407205, 0.45059371, -0.80867577
  );
  vec3 lmsA = pow(max(toLms * linA, vec3(0.0)), vec3(0.33333333));
  vec3 lmsB = pow(max(toLms * linB, vec3(0.0)), vec3(0.33333333));
  vec3 labA = lmsToLab * lmsA;
  vec3 labB = lmsToLab * lmsB;
  float L = mix(labA.x, labB.x, p);
  float aCart = mix(labA.y, labB.y, p);
  float bCart = mix(labA.z, labB.z, p);
  float c1 = length(labA.yz);
  float c2 = length(labB.yz);
  float cGate = smoothstep(0.035, 0.09, min(c1, c2));
  float a = aCart;
  float b = bCart;
  if (cGate > 0.001) {
    float h1 = atan(labA.z, labA.y);
    float h2 = atan(labB.z, labB.y);
    float dh = mod(h2 - h1 + 3.14159265, 6.28318530) - 3.14159265;
    float h = h1 + dh * p;
    float cPol = mix(c1, c2, p) * 0.88;
    a = mix(aCart, cos(h) * cPol, cGate);
    b = mix(bCart, sin(h) * cPol, cGate);
  }
  float l = L + 0.39633778 * a + 0.21580376 * b;
  float m = L - 0.10556135 * a - 0.06385417 * b;
  float s = L - 0.08948418 * a - 1.29148555 * b;
  vec3 lms3 = vec3(l * l * l, m * m * m, s * s * s);
  mat3 lmsToLin = mat3(
    4.07674166, -1.26843800, -0.00419609,
    -3.30771159, 2.60975740, -0.70341861,
    0.23096993, -0.34131940, 1.70761470
  );
  vec3 lin = max(lmsToLin * lms3, vec3(0.0));
  return clamp(pow(lin, vec3(1.0 / 2.2)), 0.0, 1.0);
}
vec3 sv_cosPal(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  return a + b * cos(6.2831853 * (c * t + d));
}
vec2 sv_mirrorUv(vec2 uv) {
  return 1.0 - abs(fract(uv * 0.5) * 2.0 - 1.0);
}
vec2 sv_uvWhip(vec2 uv, float progress, float angle, out float vel) {
  float p = clamp(progress, 0.0, 1.0);
  float rem = 1.0 - p;
  float settle = 1.0 - pow(rem, 3.0);
  float bell = pow(4.0 * p * rem, 1.35);
  vel = clamp(2.4 * pow(rem, 2.0) * bell + 0.35 * (1.0 - settle), 0.0, 1.0);
  vec2 dir = vec2(cos(angle), sin(angle));
  float shift = (1.0 - settle) * 0.55;
  return sv_mirrorUv(uv + dir * shift);
}
vec3 sv_dirBlur(sampler2D tex, vec2 uv, vec2 dir, float radius) {
  vec3 acc = vec3(0.0);
  float wSum = 0.0;
  for (int i = -3; i <= 3; i++) {
    float fi = float(i) / 3.0;
    float w = 1.0 - 0.55 * abs(fi);
    acc += ${texFn}(tex, sv_mirrorUv(uv + dir * (fi * radius))).rgb * w;
    wSum += w;
  }
  return acc / max(wSum, 0.0001);
}
vec2 sv_uvGlitch(vec2 uv, float intensity, float t, float seed, out float tearMask) {
  float env = clamp(intensity, 0.0, 1.0);
  if (env <= 0.005) {
    tearMask = 0.0;
    return uv;
  }
  float stepT = floor(t * 36.0) + seed * 13.7;
  float band = floor(uv.y * (10.0 + 18.0 * sv_hash11(stepT)));
  float h = sv_hash21(vec2(band, stepT));
  float activeTear = step(1.0 - env * 0.65, h);
  float shift = (sv_hash21(vec2(band + 3.1, stepT * 1.3)) - 0.5) * 0.14 * env * activeTear;
  tearMask = activeTear * env;
  return vec2(fract(uv.x + shift), uv.y);
}
float sv_wipe(vec2 uv, float progress, float angle, float feather) {
  vec2 d = vec2(cos(angle), sin(angle));
  float proj = dot(uv - 0.5, d) + 0.5;
  float f = max(feather, 0.002);
  float edge = mix(-f, 1.0 + f, clamp(progress, 0.0, 1.0));
  return 1.0 - smoothstep(edge - f, edge + f, proj);
}
vec3 sv_overlayBlend(vec3 scene, vec4 ov) {
  return scene * (1.0 - ov.a) + ov.rgb;
}
vec3 sv_aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 sv_radialCA(sampler2D tex, vec2 uv, float amt) {
  vec2 d = uv - 0.5;
  float ca = amt * dot(d, d) * 4.0;
  float r = ${texFn}(tex, clamp(uv + d * ca, 0.0, 1.0)).r;
  float g = ${texFn}(tex, clamp(uv, 0.0, 1.0)).g;
  float b = ${texFn}(tex, clamp(uv - d * ca, 0.0, 1.0)).b;
  return vec3(r, g, b);
}
vec3 sv_halation(vec3 col, vec3 bloom, float amt) {
  return col + bloom * vec3(1.25, 0.42, 0.18) * amt;
}
vec3 sv_splitTone(vec3 col, vec3 shadowTint, vec3 highlightTint, float amt) {
  float l = clamp(sv_luma(col), 0.0, 1.0);
  float shMask = (1.0 - smoothstep(0.0, 0.48, l));
  float hiMask = smoothstep(0.45, 1.0, l);
  vec3 graded = col + (shadowTint - 0.5) * 0.25 * shMask + (highlightTint - 0.5) * 0.25 * hiMask;
  return mix(col, max(graded, vec3(0.0)), clamp(amt, 0.0, 1.0));
}
vec3 sv_vignette(vec3 col, vec2 uv, float strength, float softness) {
  vec2 v = uv * (1.0 - uv);
  float edge = clamp(v.x * v.y * 16.0, 0.0, 1.0);
  float vig = pow(edge, clamp(softness, 0.08, 1.2));
  return col * mix(1.0 - clamp(strength, 0.0, 0.9), 1.0, vig);
}
vec3 sv_grainDither(vec3 col, vec2 fragCoord, float t, float grainAmt) {
  float l = clamp(sv_luma(col), 0.0, 1.0);
  float mask = smoothstep(0.04, 0.25, l) * (1.0 - smoothstep(0.76, 1.0, l));
  float n1 = sv_hash21(fragCoord + fract(t) * 97.3);
  float n2 = sv_hash21(fragCoord + fract(t * 1.37) * 53.1 + 19.7);
  float grain = (n1 - 0.5) * grainAmt * mask;
  float dither = (n1 - n2) / 255.0;
  return clamp(col + grain + dither, 0.0, 1.0);
}
`;
  }

  // es 3.00 requires an explicit fragment output and varying declaration. a preset that writes
  // fragColor but forgets the out line, or keeps the webgl1 gl_FragColor name, otherwise fails to
  // compile and renders a black plate that reads as an art failure. the repair is mechanical.
  function normalizeFragmentDialect(source, version = 3) {
    let src = String(source || '');
    if (!src.trim() || version !== 3) return src;
    const hasFragOut = /\bout\s+(?:highp\s+|mediump\s+|lowp\s+)?vec4\s+fragColor\s*;/.test(src);
    if (!hasFragOut) {
      if (/\bgl_FragColor\b/.test(src)) src = src.replace(/\bgl_FragColor\b/g, 'fragColor');
      if (/\bfragColor\b/.test(src)) {
        src = src.replace(/(^\s*#version\s+300\s+es[^\n]*)/, '$1\nout vec4 fragColor;');
      }
    }
    const hasUvIn = /\bin\s+(?:highp\s+|mediump\s+|lowp\s+)?vec2\s+v_uv\s*;/.test(src);
    if (!hasUvIn && /\bv_uv\b/.test(src)) {
      src = src.replace(/(^\s*#version\s+300\s+es[^\n]*)/, '$1\nin vec2 v_uv;');
    }
    return src;
  }

  function injectGlslKit(source, version = 3) {
    const src = String(source || '');
    if (!src || !hasSvCalls(src) || src.includes(PRELUDE_MARKER)) {
      return src;
    }
    const prelude = buildPrelude(version === 3 ? 3 : 1);
    const precMatch = src.match(/precision\s+(?:lowp|mediump|highp)\s+float\s*;/);
    if (precMatch && precMatch.index !== undefined) {
      const insertAt = precMatch.index + precMatch[0].length;
      return `${src.slice(0, insertAt)}\n${prelude}${src.slice(insertAt)}`;
    }
    const verMatch = src.match(/^\s*#version\s+300\s+es[^\n]*/);
    if (verMatch) {
      const insertAt = verMatch.index + verMatch[0].length;
      return `${src.slice(0, insertAt)}\nprecision highp float;\n${prelude}${src.slice(insertAt)}`;
    }
    return `precision mediump float;\n${prelude}${src}`;
  }

  const api = {
    hasSvCalls,
    normalizeFragmentDialect,
    injectGlslKit,
    buildPrelude,
    PRELUDE_MARKER
  };

  if (typeof window !== 'undefined') {
    window.glslKit = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global && global !== (typeof window !== 'undefined' ? window : null)) {
    global.glslKit = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
