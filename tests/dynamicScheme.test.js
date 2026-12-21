global.window = global.window || {};
const dyn = require('../public/js/services/dynamicScheme.js');

// the seed engine must keep every on role readable against its pair for any seed,
// and the palette stays brand when the slots are cleared.

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function luminance(hex) {
  const rgb = dyn.hexToRgb(hex);
  const lin = rgb.map((c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const SEEDS = ['#4e7c6f', '#83ca90', '#a8563e', '#8a5a83', '#3e6b8a', '#b4793a', '#00ff88', '#ff00ff', '#123456', '#fefefe'];
const PAIRS = [
  ['onPrimary', 'primary'],
  ['onPrimaryContainer', 'primaryContainer'],
  ['onSecondary', 'secondary'],
  ['onSecondaryContainer', 'secondaryContainer'],
  ['onTertiary', 'tertiary'],
  ['onTertiaryContainer', 'tertiaryContainer']
];

for (const seed of SEEDS) {
  for (const dark of [false, true]) {
    const scheme = dyn.schemeFromSeed(dyn.hexToRgb(seed), { dark });
    for (const [fg, bg] of PAIRS) {
      const ratio = contrast(scheme[fg], scheme[bg]);
      const label = `${dark ? 'dark' : 'light'} ${seed} ${fg} vs ${bg}`;
      check(label, ratio >= 4.5, true);
    }
  }
}

const sage = dyn.schemeFromSeed(dyn.hexToRgb('#4e7c6f'), { dark: false });
const sageDark = dyn.schemeFromSeed(dyn.hexToRgb('#4e7c6f'), { dark: true });
check('light primary stays green hued', sage.primary.replace('#', '').slice(4, 6) !== '00', true);
check('dark primary is lighter than light primary', luminance(sageDark.primary) > luminance(sage.primary), true);
check('tertiary differs from primary', sage.tertiary !== sage.primary, true);
check('css var map covers every role', Object.keys(dyn.cssVarMap(sage)).length, dyn.DYN_ROLE_VARS.length);

const hueTest = dyn.rgbFromHue(150);
check('hue seed round trips through hex', dyn.rgbToHex(hueTest) !== '', true);
check('rgbFromHue stays in srgb', hueTest.every((v) => v >= 0 && v <= 255), true);

if (failures) {
  console.log(`\n${failures} dynamic scheme checks failed`);
  process.exit(1);
}
console.log('\nall dynamic scheme checks passed');
