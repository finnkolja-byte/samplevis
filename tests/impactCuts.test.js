const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const impactCuts = require('../public/js/services/impactCuts.js');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}
function ok(label, value) {
  check(label, Boolean(value), true);
}

// deterministic 240-point envelope with a drop and post-drop transient spikes
function makePeaks(count = 240) {
  const peaks = [];
  for (let i = 0; i < count; i++) {
    const phase = i / count;
    let v = 0.18 + 0.14 * Math.sin(i * 0.42) + 0.08 * Math.sin(i * 1.7 + 0.5);
    if (phase > 0.3) {
      v += 0.12;
      if (i % 9 === 0) v += 0.34;
      if (i % 17 === 0) v += 0.2;
    }
    peaks.push(Number(Math.max(0.02, Math.min(1, v)).toFixed(3)));
  }
  return peaks;
}

const peaks = makePeaks();
const base = { peaks, duration: 120, bpm: 140, dropTime: 33.5 };

// the shipped default must reproduce the legacy detector byte for byte, so a project opened
// after this change keeps the markers it was saved with
function legacyDetect({ peaks: list, duration, bpm, dropTime }) {
  const times = [dropTime];
  const minImpactInterval = (60 / bpm) * 1.5;
  let lastImpact = dropTime;
  const startPeakIdx = Math.floor((dropTime / duration) * list.length);
  for (let i = startPeakIdx + 1; i < list.length - 1; i++) {
    const tSec = Number(((i / list.length) * duration).toFixed(3));
    if (tSec - lastImpact < minImpactInterval) continue;
    if (list[i] - list[i - 1] > 0.12 && list[i] > 0.42) {
      times.push(tSec);
      lastImpact = tSec;
    }
  }
  return times;
}

const atDefault = impactCuts.detectImpactTimes(base);
check('sensitivity 1 matches the legacy detector', atDefault, legacyDetect(base));
ok('sensitivity 1 generates more than the drop alone', atDefault.length > 1);

const sparse = impactCuts.detectImpactTimes({ ...base, sensitivity: 0.5 });
const dense = impactCuts.detectImpactTimes({ ...base, sensitivity: 1.5 });
const densest = impactCuts.detectImpactTimes({ ...base, sensitivity: 2 });
ok('sparse is not denser than balanced', sparse.length <= atDefault.length);
ok('dense is at least as dense as balanced', dense.length >= atDefault.length);
ok('densest is at least as dense as dense', densest.length >= dense.length);
ok('sparse actually drops markers', sparse.length < atDefault.length);

// the drop itself always anchors the list, and nothing is detected before it
ok('the drop anchors the list', atDefault[0] === base.dropTime);
ok('no cut before the drop', atDefault.every((t) => t >= base.dropTime));
ok('no cut past the end', densest.every((t) => t <= base.duration));
ok('cuts are sorted', atDefault.every((t, i) => i === 0 || t >= atDefault[i - 1]));

// a faster tempo tightens the refractory gap, a slower one widens it
const spikeTrain = Array.from({ length: 120 }, (_, i) => (i % 2 === 0 ? 0.1 : 0.8));
const fastTrain = impactCuts.detectImpactTimes({ peaks: spikeTrain, duration: 12, bpm: 160, dropTime: 0 });
const slowTrain = impactCuts.detectImpactTimes({ peaks: spikeTrain, duration: 12, bpm: 60, dropTime: 0 });
ok('a faster tempo keeps more cuts', fastTrain.length > slowTrain.length);

// sensitivity is clamped so a stale or hostile stored value cannot change the range
check('clamp accepts the range', [
  impactCuts.clampSensitivity(0.5),
  impactCuts.clampSensitivity(1),
  impactCuts.clampSensitivity(2)
], [0.5, 1, 2]);
check('clamp rejects out-of-range values', [
  impactCuts.clampSensitivity(-3),
  impactCuts.clampSensitivity(9),
  impactCuts.clampSensitivity('nope'),
  impactCuts.clampSensitivity(undefined)
], [0.5, 2, 1, 1]);

// no envelope yet: still one usable marker instead of an empty cut clock
check('missing peaks still returns the drop', impactCuts.detectImpactTimes({ peaks: [], duration: 30, bpm: 120, dropTime: 12 }), [12]);
check('missing dropTime falls back to zero', impactCuts.detectImpactTimes({ peaks: [], duration: 30, bpm: 120 }), [0]);

// both analysis paths must share this detector, or a saved density would regenerate different cuts
const root = path.join(__dirname, '..');
const browserAnalyzer = fs.readFileSync(path.join(root, 'public/js/clientAnalyzer.js'), 'utf8');
const nodeAnalyzer = fs.readFileSync(path.join(root, 'src/parsers/audioAnalyzer.js'), 'utf8');
ok('browser analyzer calls the shared detector', /detectImpactTimes\s*\(/.test(browserAnalyzer));
ok('node analyzer calls the shared detector', /detectImpactTimes\s*\(/.test(nodeAnalyzer));
ok('browser analyzer dropped the legacy inline thresholds', !/0\.12\s*&&\s*normPeaks\[i\]\s*>\s*0\.42/.test(browserAnalyzer));
ok('node analyzer dropped the legacy inline thresholds', !/0\.12\s*&&\s*normPeaks\[i\]\s*>\s*0\.42/.test(nodeAnalyzer));
ok('browser analyzer forwards the studio sensitivity', /sensitivity:\s*opts\.impactSensitivity/.test(browserAnalyzer));

// the studio must own, persist and restore the density, or the slider is decorative
const appSource = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
ok('studio regenerates on a density move', /function applyImpactDensity\(/.test(appSource));
const silentProjectSource = fs.readFileSync(path.join(root, 'public/js/services/silentProject.js'), 'utf8');
ok('studio persists the density in project state', /impactSensitivity:\s*clampSensitivity\(project\.impactSensitivity\)/.test(silentProjectSource) && /window\.SilentProject\.buildMeta/.test(appSource));
ok('studio restores the density from project state', /savedState\.projectMeta\.impactSensitivity/.test(appSource));
ok('studio normalizes the density on load', /project\.impactSensitivity\s*=\s*clampImpactSensitivity/.test(appSource));

const bundleSource = fs.readFileSync(path.join(root, 'public/js/services/projectBundleService.js'), 'utf8');
ok('project bundle carries the density', /impactSensitivity:\s*project\.impactSensitivity/.test(bundleSource));

const indexHtml = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
ok('inspector ships the density slider', /id="impactDensitySlider"/.test(indexHtml));
ok('page loads the shared detector', /\/js\/services\/impactCuts\.js/.test(indexHtml));

console.log(failures === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
