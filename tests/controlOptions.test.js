const path = require('path');

// viz has shipped sidebar options as records instead of names: an uploaded font arrives in the
// project context as { family, name }, and a copied list of those rendered one literal
// "[object Object]" row per font while the chosen value became the same string. these cases pin
// the name extraction, the selected row, and the value written back into controlsBox.values.

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(52)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.listeners = {};
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this._text = '';
    this.value = '';
    this.selected = false;
    this.hidden = false;
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text; }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  fire(type, event) { (this.listeners[type] || []).forEach((fn) => fn(event)); }
}

global.window = {
  STUDIO_FONTS: { families: ['Geist', 'Geist Mono', 'Space Grotesk', 'Instrument Serif'] }
};
global.document = {
  createElement: (tag) => new El(tag),
  createElementNS: (namespace, tag) => new El(tag)
};
global.sessionStorage = { getItem: () => null, setItem: () => {} };
global.localStorage = { getItem: () => null, setItem: () => {} };

const ControlsManager = require(path.join(__dirname, '..', 'public/js/engine/controlsManager.js'));

function collect(node, predicate) {
  const out = [];
  const walk = (current) => {
    if (predicate(current)) out.push(current);
    current.children.forEach(walk);
  };
  walk(node);
  return out;
}

const optionsOf = (node) => collect(node, (el) => el.tagName === 'OPTION');
const selectOf = (node) => collect(node, (el) => el.tagName === 'SELECT')[0];
const labelsOf = (node) => optionsOf(node).map((opt) => opt.textContent);
const valuesOf = (node) => optionsOf(node).map((opt) => opt.value);

const fontRecords = [
  { family: 'Wonder Glow', name: 'wonder-glow.woff2' },
  { family: 'Caveat Brush', name: 'caveat-brush.woff2' },
  { family: 'Rock Salt', name: 'rock-salt.woff2' }
];

// a font field fed records: labels are family names, never the record's string form
const preset = {
  id: 'probe',
  assets: { customFonts: fontRecords },
  controlsBox: { fields: [], values: {} }
};

const fontValues = { lyricFont: { family: 'Rock Salt', name: 'rock-salt.woff2' } };
const fontNode = ControlsManager._buildFieldNode(
  { id: 'lyricFont', type: 'font', label: 'lyric font', options: fontRecords, defaultValue: 'Rock Salt' },
  fontValues.lyricFont,
  fontValues,
  'probe',
  false,
  null,
  preset
);
const fontLabels = labelsOf(fontNode);
check('font: no record stringified into a label', fontLabels.includes('[object Object]'), false);
check('font: record family becomes a row', fontLabels.includes('Rock Salt (custom)'), true);
check('font: library families still follow', fontLabels.includes('Geist'), true);
check('font: record default is selected', optionsOf(fontNode).filter((o) => o.selected).map((o) => o.textContent), ['Rock Salt (custom)']);
check('font: control value is the family name', fontValues.lyricFont, 'Rock Salt');

// a select whose options are font records is a font picker viz mistyped: the inspector should
// render the font control (library union, upload, custom tags), not a plain dropdown
const selectPreset = { id: 'probe', assets: { customFonts: fontRecords }, controlsBox: { fields: [], values: {} } };
const selectValues = { lyricFont: { family: 'Caveat Brush', name: 'caveat-brush.woff2' } };
const changes = [];
const selectNode = ControlsManager._buildFieldNode(
  { id: 'lyricFont', type: 'select', label: 'lyric font', options: fontRecords },
  selectValues.lyricFont,
  selectValues,
  'probe',
  false,
  (id, value) => changes.push([id, value]),
  selectPreset
);
const uploadButtons = collect(selectNode, (el) => el.tagName === 'BUTTON' && el.textContent === '+ font');
check('select: font records get the font control', uploadButtons.length, 1);
check('select: record labels are family names', labelsOf(selectNode).includes('[object Object]'), false);
check('select: custom family is tagged', labelsOf(selectNode).includes('Caveat Brush (custom)'), true);
check('select: record current value picks its row', optionsOf(selectNode).filter((o) => o.selected).map((o) => o.value), ['Caveat Brush']);
check('select: record current value is rewritten to a name', selectValues.lyricFont, 'Caveat Brush');

const select = selectOf(selectNode);
select.value = 'Rock Salt';
select.fire('change', { target: { value: select.value } });
check('select: change emits the family name', changes, [['lyricFont', 'Rock Salt']]);
check('select: change stores the family name', selectValues.lyricFont, 'Rock Salt');

// { label, value } pairs keep the label visible and the value as the control value
const pairValues = { quality: 'med' };
const pairNode = ControlsManager._buildFieldNode(
  { id: 'quality', type: 'select', label: 'quality', options: [{ label: 'Low', value: 'lo' }, { label: 'Medium', value: 'med' }] },
  pairValues.quality,
  pairValues,
  'probe',
  false,
  null,
  selectPreset
);
check('select: pair labels stay readable', labelsOf(pairNode), ['Low', 'Medium']);
check('select: pair values keep their value', valuesOf(pairNode), ['lo', 'med']);
check('select: pair current value picks its row', optionsOf(pairNode).filter((o) => o.selected).map((o) => o.value), ['med']);

// a stale value that is no longer listed still reads as the current choice
const staleValues = { mode: 'legacy' };
const staleNode = ControlsManager._buildFieldNode(
  { id: 'mode', type: 'select', label: 'mode', options: ['a', 'b'] },
  staleValues.mode,
  staleValues,
  'probe',
  false,
  null,
  selectPreset
);
check('select: unlisted value is kept as a row', labelsOf(staleNode), ['a', 'b', 'legacy']);
check('select: unlisted value stays selected', optionsOf(staleNode).filter((o) => o.selected).map((o) => o.value), ['legacy']);

// junk entries are skipped instead of creating blank rows
const junkNode = ControlsManager._buildFieldNode(
  { id: 'mode', type: 'select', label: 'mode', options: [{}, null, 'a'] },
  'a',
  {},
  'probe',
  false,
  null,
  selectPreset
);
check('select: empty records are skipped', labelsOf(junkNode), ['a']);

if (failures > 0) {
  console.error(`\n${failures} control option check(s) failed`);
  process.exit(1);
}
console.log('\nall control option checks passed');
