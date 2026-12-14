// the frame's preview pump runs on requestAnimationFrame, but captures must not queue behind it:
// while the host encodes, the frame's rAF can drop to a few hertz even though timers stay exact.
// these checks drive the real runtime through its message handler with rAF deliberately starved.
const path = require('node:path');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(58)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

const messageListeners = [];
const messages = [];
const rafCallbacks = [];
const engineRenders = [];
let bitmapCalls = 0;
let bitmapImmediate = true;
let bitmapResolvers = [];

global.window = {
  SANDBOX_FRAME: false,
  addEventListener(type, fn) {
    if (type === 'message') messageListeners.push(fn);
  },
  ReelEngine: function ReelEngine() {
    this.lastRuntimeErrors = [];
    this.renderLogs = [];
    this.state = {};
    this.selectedTrackIds = new Set();
    this.audioSignalData = null;
  }
};
global.window.ReelEngine.prototype.setAspectRatio = function () {};
global.window.ReelEngine.prototype.loadPreset = function () {};
global.window.ReelEngine.prototype.setProject = function (project) { this.project = project; };
global.window.ReelEngine.prototype.setActiveVideos = function () {};
global.window.ReelEngine.prototype.setLyricsData = function () {};
global.window.ReelEngine.prototype.getMediaSlotElements = function () { return []; };
global.window.ReelEngine.prototype._getProbeTraces = function () { return {}; };
global.window.ReelEngine.prototype.renderFrame = function (time) { engineRenders.push(time); };

global.document = {
  createElement() {
    return {
      width: 1,
      height: 1,
      style: {},
      appendChild() {},
      getContext() { return null; }
    };
  },
  body: { appendChild() {} },
  documentElement: { appendChild() {} },
  fonts: { ready: Promise.resolve(), add() {} }
};
global.parent = {
  postMessage(msg) { messages.push(msg); }
};
global.requestAnimationFrame = (fn) => {
  rafCallbacks.push(fn);
  return rafCallbacks.length;
};
global.cancelAnimationFrame = () => {};
global.createImageBitmap = () => {
  bitmapCalls += 1;
  if (bitmapImmediate) return Promise.resolve({ close() {} });
  return new Promise((resolve) => bitmapResolvers.push(resolve));
};
// deterministic stand-in for the task queue the runtime drains captures on
global.MessageChannel = function FakeMessageChannel() {
  const channel = this;
  this.port1 = {
    postMessage() {
      setTimeout(() => {
        if (channel.port2.onmessage) channel.port2.onmessage();
      }, 0);
    }
  };
  this.port2 = { onmessage: null };
};

require(path.join(__dirname, '..', 'public/js/engine/sandboxRuntime.js'));
const onMessage = messageListeners[0];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const send = (data) => onMessage({ data });
const clearMessages = () => { messages.length = 0; };
const findFrame = (index) => messages.find((msg) => msg.type === 'frame' && msg.index === index);

let pump = null;

async function boot() {
  send({
    type: 'boot',
    width: 16,
    height: 16,
    aspectRatio: '9:16',
    preset: { id: 'pump-test', modules: {}, controlsBox: { fields: [], values: {} } },
    project: { duration: 4, bpm: 120, tracks: [] }
  });
  await wait(10);
  clearMessages();
  // take over the preview clock: captures below must work without ever running this callback
  pump = rafCallbacks.shift() || null;
}

async function run() {
  await boot();
  check('boot starts the preview pump once', Boolean(pump), true);
  check('captures not started yet', rafCallbacks.length, 0);

  // 1. a capture drains on its task even when no animation frame ever runs
  send({ type: 'render', time: 0, index: 1, capture: true, exact: true, playing: false });
  await wait(20);
  check('capture posts a frame without rAF', Boolean(findFrame(1)), true);
  check('capture did not schedule rAF', rafCallbacks.length, 0);
  check('capture rendered the shader once', engineRenders.length, 1);
  check('capture did not post a preview paint', messages.some((msg) => msg.type === 'painted'), false);

  // 2. preview is still the animation frame's job
  clearMessages();
  send({ type: 'render', time: 0.1, index: 2, capture: false, playing: true });
  await wait(10);
  check('preview waits for the frame clock', messages.length, 0);
  if (pump) pump();
  await wait(10);
  const painted = messages.find((msg) => msg.type === 'painted' && msg.index === 2);
  check('preview paints on rAF', Boolean(painted), true);
  pump = rafCallbacks.shift() || pump;

  // 3. captures serialize: one bitmap copy at a time, none dropped, and the next one starts
  bitmapImmediate = false;
  bitmapCalls = 0;
  bitmapResolvers = [];
  clearMessages();
  send({ type: 'render', time: 0.2, index: 3, capture: true, exact: true, playing: false });
  send({ type: 'render', time: 0.3, index: 4, capture: true, exact: true, playing: false });
  await wait(20);
  check('only one capture is in flight', bitmapCalls, 1);
  check('second capture waits', Boolean(findFrame(4)), false);
  bitmapResolvers.shift()({ close() {} });
  await wait(20);
  check('first capture lands in order', Boolean(findFrame(3)), true);
  check('second capture starts after the first', bitmapCalls, 2);
  bitmapResolvers.shift()({ close() {} });
  await wait(20);
  check('second capture lands', Boolean(findFrame(4)), true);
  check('no capture was dropped', messages.filter((msg) => msg.type === 'frame').length, 2);
  bitmapImmediate = true;

  // 4. a capture queued behind a preview still drains without the preview clock
  clearMessages();
  send({ type: 'render', time: 0.4, index: 5, capture: false, playing: true });
  await wait(5);
  check('preview is pending', messages.length, 0);
  send({ type: 'render', time: 0.5, index: 6, capture: true, exact: true, playing: false });
  await wait(20);
  check('queued capture outranks the pending preview', Boolean(findFrame(6)), true);
  check('preview still waits', messages.some((msg) => msg.type === 'painted'), false);
  if (pump) pump();
  await wait(10);
  check('preview paints after the capture', messages.some((msg) => msg.type === 'painted'), true);

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nsandbox pump: all checks passed');
}

run().catch((err) => {
  console.error('sandbox pump test crashed:', err);
  process.exit(1);
});
