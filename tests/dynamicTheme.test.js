const fs = require('node:fs');
const path = require('node:path');

// the dynamic color integration must be wired into the studio surface: topbar toggle,
// script order, accent token override, and the two project change hooks in app.js.

const ROOT = path.resolve(__dirname, '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8');
const svc = fs.readFileSync(path.join(ROOT, 'public/js/services/dynamicTheme.js'), 'utf8');
const icons = fs.readFileSync(path.join(ROOT, 'public/js/uiIcons.js'), 'utf8');
const scheme = fs.readFileSync(path.join(ROOT, 'public/js/services/dynamicScheme.js'), 'utf8');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

check('service: project sync exported', /window\.SampleVisDynamicTheme\s*=\s*\{[\s\S]*?syncProject/.test(svc), true);
check('service: toggle exported', /toggle,/.test(svc), true);
check('service: scheme computed per theme', /schemeFromSeed\(persisted\.seed,\s*\{\s*dark: currentTheme\(\) === 'dark'/.test(svc), true);
check('service: theme flip re-applies', /attributeFilter:\s*\['data-theme'\]/.test(svc), true);
check('service: state persists', /samplevis_dynamic_color/.test(svc), true);

check('html: engine script loads first', html.indexOf('js/services/dynamicScheme.js') < html.indexOf('js/services/dynamicTheme.js'), true);
check('html: topbar toggle present', /id="dynColorBtn"[^>]*data-ui-icon="palette"/.test(html), true);

check('css: accent follows dyn primary', /\[data-dyn-color='on'\]\s*\{[^}]*--accent:\s*var\(--md-dyn-primary\)/.test(css), true);
check('css: on accent follows dyn on primary', /\[data-dyn-color='on'\]\s*\{[^}]*--on-accent:\s*var\(--md-dyn-on-primary\)/.test(css), true);
check('css: dyn selector outranks the dark media tokens', /:root\[data-dyn-color='on'\]\s*\{/.test(css), true);
check('css: dyn primary.on maps to md role', /:root\[data-dyn-color='on'\]\s*\{[^}]*--md-primary:\s*var\(--md-dyn-primary\)/.test(css), true);
check('css: palette button shows pressed state', /#dynColorBtn\[aria-pressed='true'\]/.test(css), true);

check('app: project load hook', appSrc.includes("window.SampleVisDynamicTheme?.syncProject(visualizer?.preset?.assets?.customImage || '', project);"), true);
check('app: template change hook', appSrc.includes('window.SampleVisDynamicTheme?.syncProject(tpl.preset?.assets?.customImage'), true);

check('icons: palette registered', /palette:\s*'<path/.test(icons), true);
check('scheme: module export present', /module\.exports\s*=\s*dynApi/.test(scheme), true);

if (failures) {
  console.log(`\n${failures} dynamic theme wiring checks failed`);
  process.exit(1);
}
console.log('\nall dynamic theme wiring checks passed');
