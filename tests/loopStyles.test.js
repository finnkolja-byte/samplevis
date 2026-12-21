const fs = require('node:fs');
const path = require('node:path');
const loopUtils = require('../public/js/engine/loopUtils.js');

// the loop return is the one transition every reel needs, so these cases pin the style registry,
// the saved-preset fallback, and the actual canvas operations each style performs.

const ROOT = path.resolve(__dirname, '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
const indexSrc = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const starterSrc = fs.readFileSync(path.join(ROOT, 'public/js/presets/starterPresets.js'), 'utf8');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

// --- registry and saved-preset compatibility ---
const styles = loopUtils.LOOP_STYLES;
check('registry: six choices', styles.length, 6);
check('registry: ids are unique', new Set(styles.map((s) => s.id)).size, 6);
check('registry: every id resolves to itself', styles.map((s) => loopUtils.resolveLoopStyle(s.id)), styles.map((s) => s.id));
check('registry: labels are present', styles.every((s) => typeof s.label === 'string' && s.label.length > 0), true);
check('registry: hints are present', styles.every((s) => typeof s.hint === 'string' && s.hint.length > 0), true);
check('legacy: datamosh falls back to dissolve', loopUtils.resolveLoopStyle('datamosh'), 'fade');
check('legacy: unknown falls back to dissolve', loopUtils.resolveLoopStyle('nope'), 'fade');
check('legacy: null falls back to dissolve', loopUtils.resolveLoopStyle(null), 'fade');

// --- timing: every style runs inside the same turnaround window ---
const project = { duration: 30, bpm: 120 };
for (const style of styles) {
  const info = loopUtils.getLoopTransitionInfo(29.5, project, { seamlessLoop: true, loopStyle: style.id });
  check(`transition: ${style.id} is active`, info.inTransition, true);
  check(`transition: ${style.id} keeps its id`, info.loopStyle, style.id);
  check(`transition: ${style.id} progress`, Math.round(info.progress * 100) / 100, 0.5);
  check(`transition: ${style.id} darkens the outgoing`, info.loopFade < 1, true);
  check(`transition: ${style.id} leads with the clip fade`, info.clipFade < info.loopFade, true);
}
const disabled = loopUtils.getLoopTransitionInfo(29.5, project, { seamlessLoop: false, loopStyle: 'whip' });
check('transition: disabled stays idle', disabled.inTransition, false);
check('transition: disabled still reports the saved style', disabled.loopStyle, 'whip');
const legacyInfo = loopUtils.getLoopTransitionInfo(29.5, project, { seamlessLoop: true, loopStyle: 'datamosh' });
check('transition: legacy style resolves', legacyInfo.loopStyle, 'fade');
const shortInfo = loopUtils.getLoopTransitionInfo(1.4, { duration: 1.5, bpm: 120 }, { seamlessLoop: true, loopStyle: 'zoom' });
check('transition: a clip too short for a window stays idle', shortInfo.inTransition, false);

// --- canvas operations: the styles must draw, not just return ---
function createCanvas(recorder, name) {
  const canvas = {
    width: 0,
    height: 0,
    getContext(type, options) {
      recorder.push(`${name}:alpha=${options?.alpha !== false}`);
      return {
        canvas,
        filter: 'none',
        globalAlpha: 1,
        fillStyle: '#000',
        save() { recorder.push(`${name}:save`); },
        restore() { recorder.push(`${name}:restore`); },
        drawImage() { recorder.push(`${name}:drawImage`); },
        fillRect() { recorder.push(`${name}:fillRect`); },
        clearRect() { recorder.push(`${name}:clearRect`); },
        beginPath() { recorder.push(`${name}:beginPath`); },
        rect() { recorder.push(`${name}:rect`); },
        clip() { recorder.push(`${name}:clip`); },
        createLinearGradient() {
          recorder.push(`${name}:gradient`);
          return { addColorStop() {} };
        }
      };
    }
  };
  return canvas;
}

function runStyle(style, ease = 0.5, progress = 0.5) {
  const recorder = [];
  let created = 0;
  global.document = {
    createElement: () => createCanvas(recorder, `canvas${++created}`)
  };
  const dest = createCanvas(recorder, 'dest');
  const cache = new loopUtils.SeamlessLoopCache();
  cache.composite(dest.getContext('2d'), 108, 192, ease, `key-${style}`, (ctx) => {
    ctx.fillRect(0, 0, 1, 1);
  }, { style, progress });
  return recorder;
}

function count(recorder, name, op) {
  return recorder.filter((entry) => entry === `${name}:${op}`).length;
}

const fade = runStyle('fade');
check('fade: draws frame 0 once', count(fade, 'dest', 'drawImage'), 1);
check('fade: no black fill', count(fade, 'dest', 'fillRect'), 0);

const blur = runStyle('blur');
check('blur: draws frame 0 once', count(blur, 'dest', 'drawImage'), 1);
check('blur: uses a canvas filter', /filter\s*=/.test(loopUtils.SeamlessLoopCache.prototype._loop_blur.toString()), true);

const dipOut = runStyle('dip', 0.2, 0.2);
check('dip: first half darkens the outgoing', count(dipOut, 'dest', 'fillRect'), 1);
check('dip: first half does not reveal frame 0', count(dipOut, 'dest', 'drawImage'), 0);
const dipIn = runStyle('dip', 0.8, 0.8);
check('dip: second half fills black', count(dipIn, 'dest', 'fillRect'), 1);
check('dip: second half reveals frame 0', count(dipIn, 'dest', 'drawImage'), 1);

const wipe = runStyle('wipe');
check('wipe: masks frame 0 once', count(wipe, 'dest', 'drawImage'), 1);
check('wipe: builds a gradient mask', count(wipe, 'canvas2', 'gradient'), 1);
check('wipe: fills the mask over the scratch', count(wipe, 'canvas2', 'fillRect'), 1);
check('wipe: scratch keeps transparency', wipe.includes('canvas2:alpha=true'), true);

const whip = runStyle('whip');
check('whip: snapshots the outgoing frame', count(whip, 'canvas2', 'drawImage') >= 1, true);
check('whip: feathers the incoming edge', count(whip, 'canvas2', 'gradient'), 1);
check('whip: draws outgoing and incoming smears', count(whip, 'dest', 'drawImage') >= 5, true);

const zoom = runStyle('zoom');
check('zoom: snapshots the outgoing frame', count(zoom, 'canvas2', 'drawImage') >= 1, true);
check('zoom: clears before scaling', count(zoom, 'dest', 'clearRect'), 1);
check('zoom: draws outgoing and incoming', count(zoom, 'dest', 'drawImage'), 2);

const legacy = runStyle('datamosh');
check('legacy: composites as a dissolve', count(legacy, 'dest', 'drawImage'), 1);

const idle = runStyle('fade', 0.0005, 0.0005);
check('idle: nothing is drawn before the window', idle.filter((entry) => !entry.includes(':alpha=')).length, 0);

// --- studio wiring: one registry feeds the selector, saved values normalize ---
const loopSelectMarkup = indexSrc.match(/<select id="seamlessLoopStyleSelect"[\s\S]*?<\/select>/)?.[0] || '';
check('index: style select exists', indexSrc.includes('id="seamlessLoopStyleSelect"'), true);
check('index: no hardcoded loop style options', /<option/.test(loopSelectMarkup), false);
check('app: selector is built from the registry', appSrc.includes('populateLoopStyleOptions()') && appSrc.includes('window.loopUtils?.LOOP_STYLES'), true);
check('app: saved styles normalize', appSrc.includes('normalizeLoopStyle'), true);
check('app: default is the dissolve', appSrc.includes("seamlessLoopStyle: 'fade'"), true);
check('app: loop controls reach the renderer', appSrc.includes("setVisualizerParam(tpl, 'loopStyle'") && appSrc.includes("setVisualizerParam(visualizer, 'loopStyle'") && appSrc.includes("setVisualizerParam(visualizer, 'seamlessLoop'"), true);
check('starter presets: no legacy loop style', starterSrc.includes('"loopStyle": "datamosh"'), false);

console.log(failures === 0 ? '\nloop styles: all checks passed' : `\nloop styles: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
