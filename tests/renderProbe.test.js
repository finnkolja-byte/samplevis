const ReelEngine = require('../public/js/engine/reelEngine.js');

// the motion probe is the only instrument that answers "did it move", so these cases pin the
// readings that separate a timid pass from a pop from a reversed phase.

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(52)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function probeHost(width = 1080) {
  const host = Object.create(ReelEngine.prototype);
  host._probeTraces = new Map();
  host._suppressProbe = false;
  host._lastFrameDiag = { width };
  return host;
}

function feed(host, label, values, opts = {}, t0 = 0) {
  values.forEach((v, i) => host._recordProbeTrace(label, v, t0 + i / 60, opts));
}

const linear = probeHost();
feed(linear, 'camX', Array.from({ length: 61 }, (_, i) => i * 2), { spatial: true });
const lin = linear._getProbeTraces().camX;
check('linear: travel is the full distance', lin.travel, 120);
check('linear: path equals travel', lin.path, 120);
check('linear: no reversals', lin.reversals, 0);
check('linear: one frame step', lin.maxDelta, 2);
check('linear: travel as percent of width', lin.travelPct, 11.11);
check('linear: window in seconds', lin.seconds, 1);
check('linear: frame count', lin.frames, 61);

// a 0-to-1-to-0 envelope added into a travel coordinate shows up as reversals with almost no net
// travel — the ocean-speeds-up-then-stutters signature
const envelope = probeHost();
feed(envelope, 'waterPhase', Array.from({ length: 121 }, (_, i) => 1 - Math.abs(i / 60 - 1)));
const env = envelope._getProbeTraces().waterPhase;
check('envelope: net travel is zero', env.travel, 0);
check('envelope: reversals detected', env.reversals > 0, true);
check('envelope: path is the walked distance', env.path, 2);

// a seek must not be mistaken for motion: the window restarts at the new position
const seek = probeHost();
feed(seek, 'camZoom', [1, 1.02, 1.04]);
seek._recordProbeTrace('camZoom', 1.9, 12.0);
feed(seek, 'camZoom', [1.92, 1.94], {}, 12.0 + 1 / 60);
const jumped = seek._getProbeTraces().camZoom;
check('seek: jump is not a max delta', jumped.maxDelta, 0.02);
check('seek: travel restarts after the seek', jumped.travel, 0.04);
check('seek: frames still counted', jumped.frames, 6);

const nonSpatial = probeHost();
feed(nonSpatial, 'waterPhase', [0.1, 0.2, 0.3]);
check('non-spatial: no percent fields', nonSpatial._getProbeTraces().waterPhase.travelPct, undefined);

// one frame, two camera calls (shader pass + parallax overlay) must not read as motion
const twice = probeHost();
twice._recordProbeTrace('camX', 0, 0.5);
twice._recordProbeTrace('camX', 12, 0.5);
check('same frame: second call ignored', twice._getProbeTraces().camX.frames, 1);
check('same frame: no fake delta', twice._getProbeTraces().camX.maxDelta, 0);

const capped = probeHost();
for (let i = 0; i < 30; i += 1) capped._recordProbeTrace(`label${i}`, i, i / 60);
check('cap: at most 24 labels', capped._getProbeTraces()['label23'] !== undefined, true);
check('cap: later labels dropped', capped._getProbeTraces()['label24'], undefined);

const suppressed = probeHost();
suppressed._suppressProbe = true;
suppressed._recordProbeTrace('camX', 5, 0);
suppressed._suppressProbe = false;
check('suppressed: nothing recorded', Object.keys(suppressed._getProbeTraces()).length, 0);

const junk = probeHost();
junk._recordProbeTrace('', 1, 0);
junk._recordProbeTrace('camX', Number.NaN, 0);
check('junk: invalid samples ignored', Object.keys(junk._getProbeTraces()).length, 0);

// frame-health readback: the engine cannot be constructed headless, so the 2d context is stubbed and
// the thresholds that Viz is told to trust are pinned here
let frameData = new Uint8ClampedArray(16 * 16 * 4);
const pixelCtx = {
  clearRect() { },
  drawImage() { },
  getImageData() { return { data: frameData }; }
};
const engineCanvas = { width: 1080, height: 1920 };
const health = Object.create(ReelEngine.prototype);
Object.assign(health, {
  canvas: engineCanvas,
  ctx: { canvas: engineCanvas },
  _pixelCanvas: null,
  _pixelCtx: null,
  _pixelSample: null,
  _pixelLuma: null,
  _frameMs: 0,
  _frameMsMax: 0
});

const paint = (r, g, b) => {
  frameData = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < frameData.length; i += 4) {
    frameData[i] = r;
    frameData[i + 1] = g;
    frameData[i + 2] = b;
    frameData[i + 3] = 255;
  }
};

global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => pixelCtx }) };

paint(0, 0, 0);
const black = health._samplePixels(0);
check('pixels: black frame reads zero luma', black.meanLuma, 0);
check('pixels: black frame is flat', black.distinct, 1);
check('pixels: first sample has no change value', black.changed, null);

paint(255, 255, 255);
const white = health._samplePixels(0.5);
check('pixels: white frame reads full luma', white.meanLuma, 1);
check('pixels: black to white is a change', white.changed > 0.5, true);
check('pixels: static resets on new content', white.staticSec, 0);

paint(255, 255, 255);
check('pixels: identical frame is static', health._samplePixels(1.0).staticSec, 0.5);
check('pixels: static accumulates', health._samplePixels(1.5).staticSec, 1);

paint(128, 128, 128);
check('pixels: moving frame clears static', health._samplePixels(2.0).staticSec, 0);

check('perf: average is tracked', (() => {
  health._lastFrameDiag = {};
  health._sampleFrameHealth(3, Date.now());
  return typeof health._lastFrameDiag.perf.avgMs === 'number';
})(), true);

// the seam probe: "there is a hard line across the frame" has to become a row index, or a model
// that cannot see the line keeps rewriting the shader around it. the thumbnail keeps 64 columns so
// the probe can tell a full-width step from one row of a headline, which only covers some columns.
function seamHost(columnLuma, opts = {}) {
  const W = 64;
  const H = 256;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const sample = opts.at ? opts.at(x, y) : columnLuma(y);
      const v = Math.max(0, Math.min(255, Math.round(sample * 255)));
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c += 1) data[o + c] = v;
      data[o + 3] = 255;
    }
  }
  const ctx2d = { clearRect() { }, drawImage() { }, getImageData() { return { data }; } };
  const host = Object.create(ReelEngine.prototype);
  host.ctx = { canvas: engineCanvas };
  host.canvas = engineCanvas;
  host._seamCanvas = { width: W, height: H };
  host._seamCtx = ctx2d;
  return host;
}

const step = seamHost((y) => (y < 102 ? 0.08 : 0.32));
const stepped = step._sampleSeam();
check('seam: hard line detected', stepped.hard, true);
check('seam: line position reported', stepped.y, 0.4);
check('seam: step size reported', Math.round(stepped.maxDelta * 100) / 100, 0.24);
check('seam: full-width step reports coverage', stepped.coverage, 1);

const ramp = seamHost((y) => 0.05 + (y / 255) * 0.85);
const gradient = ramp._sampleSeam();
check('seam: a smooth gradient is not a line', gradient.hard, false);
check('seam: gradient max delta stays small', gradient.maxDelta < 0.02, true);

const letterbox = seamHost((y) => (y < 12 || y > 243 ? 0 : 0.4));
check('seam: letterbox edges are ignored', letterbox._sampleSeam().hard, false);

// a display headline is a row where glyphs end, not a line across the picture: only the columns
// under the letters jump, so the probe must not cap the preset for honest typography
const headline = seamHost(() => 0.9, { at: (x, y) => (y >= 102 && x % 3 !== 0 ? 0.05 : 0.9) });
check('seam: glyph row is not a full-width line', headline._sampleSeam().hard, false);

// a horizon drawn as a slanted silhouette moves across the row, so no single row pair spans it
const slanted = seamHost(() => 0.9, { at: (x, y) => (y >= 96 + x ? 0.1 : 0.85) });
check('seam: slanted ridge is not a horizontal line', slanted._sampleSeam().hard, false);

// a band that covers most but not all columns is a composition, not a seam
const partialBand = seamHost(() => 0.9, { at: (x, y) => (y >= 102 && x < 56 ? 0.06 : 0.9) });
check('seam: partial band stays below the coverage floor', partialBand._sampleSeam().hard, false);

// the probe reads the last painted frame, so a paused preset must be rendered at the probe time
// first or the seam comes from before the change
const fs = require('node:fs');
const path = require('node:path');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
check('seam probe: renders before reading diagnostics', appSrc.includes('painted anything since the change. render the probe time first or the seam read is stale.'), true);
check('seam probe: awaits the fresh frame', /await visualizer\.renderFrameAwait\(at === 'drop' \? dropProbeTime : curTime, probeVid \|\| null\);/.test(appSrc), true);

delete global.document;

console.log(failures === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
