const fs = require('fs');
const path = require('path');
const vm = require('vm');

// the frame renders from its own structured clone of the preset, so an inspector move that is never
// pushed crosses no boundary at all. these cases pin both ends of that transport.

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(52)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function readSource(relative) {
  return fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
}

class FakeEngine {
  constructor() {
    this.preset = null;
    this.lastRuntimeErrors = [];
    this.renderLogs = [];
    this.state = {};
    this.slots = {};
    this.customImage = null;
    this.loopCache = {
      invalidated: 0
    };
    this.loopCache.invalidate = () => { this.loopCache.invalidated += 1; };
  }
  loadPreset(preset) { this.preset = preset; }
  setProject() {}
  setAspectRatio() {}
  setActiveVideos() {}
  setLyricsData() {}
  setMediaSlot(slotId, url, kind, meta) {
    this.slots[slotId] = { url, kind };
    if (meta && typeof meta.onReady === 'function') meta.onReady();
  }
  setMediaPool(poolId, items, meta) {
    this.pools = this.pools || {};
    this.pools[poolId] = items;
    if (meta && typeof meta.onReady === 'function') meta.onReady();
  }
  setCustomImage(url, meta) {
    this.customImage = url;
    if (meta && typeof meta.onReady === 'function') meta.onReady();
  }
  _syncCustomFontsFromPreset(preset) {
    this.fonts = (this.fonts || []).concat(preset.assets.customFonts);
  }
  renderFrame() {}
}

function frameContext() {
  const handlers = {};
  const posted = [];
  const engines = [];
  const createdFonts = [];
  const addedFonts = [];
  class FakeFontFace {
    constructor(family, bytes, descriptors) {
      this.family = family;
      this.bytes = bytes;
      this.descriptors = descriptors || {};
      createdFonts.push(this);
    }
    load() { return Promise.resolve(this); }
  }
  const context = {
    console: { error() {}, warn() {}, log() {}, info() {} },
    Promise,
    Map,
    Blob,
    URL,
    FontFace: FakeFontFace,
    performance: { now: () => 0 },
    // the boot watchdog is the only timer that matters here and it would hold the process open
    setTimeout: () => 0,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    parent: { postMessage: (msg) => posted.push(msg) },
    document: {
      createElement: () => ({ width: 1, height: 1 }),
      body: { appendChild() {} },
      fonts: { ready: Promise.resolve(), add: (font) => addedFonts.push(font) }
    }
  };
  context.window = {
    ReelEngine: function ReelEngine() {
      const engine = new FakeEngine();
      engines.push(engine);
      return engine;
    },
    addEventListener: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); }
  };
  vm.createContext(context);
  vm.runInContext(readSource('public/js/engine/sandboxRuntime.js'), context, { filename: 'sandboxRuntime.js' });
  return {
    engines,
    posted,
    createdFonts,
    addedFonts,
    send: (data) => (handlers.message || []).forEach((fn) => fn({ data }))
  };
}

const frame = frameContext();
const bootPreset = {
  id: 'ocean',
  controlsBox: { fields: [], values: { u_exposure: 1, lyricColor: '#a9d6ff' } }
};
frame.send({ type: 'boot', width: 1080, height: 1920, preset: bootPreset, project: { duration: 30 } });
// boot structured-clones in a real frame; mutating the host object must not be what the test reads
bootPreset.controlsBox.values.u_exposure = 999;

const engine = frame.engines[0];
check('boot: frame builds an engine', Boolean(engine), true);
check('boot: preset values arrive', engine.preset.controlsBox.values.u_exposure, 999);

frame.send({ type: 'controls', id: 'u_exposure', value: 0.35 });
check('controls: shader value updated in frame', engine.preset.controlsBox.values.u_exposure, 0.35);
check('controls: untouched values survive', engine.preset.controlsBox.values.lyricColor, '#a9d6ff');
check('controls: loop cache invalidated', engine.loopCache.invalidated, 1);

frame.send({ type: 'controls', id: 'lyricColor', value: '#ff0000' });
check('controls: colour value accepted', engine.preset.controlsBox.values.lyricColor, '#ff0000');

frame.send({ type: 'controls', id: 'cover', value: null });
check('controls: cleared slot stays null', engine.preset.controlsBox.values.cover, null);

const before = JSON.stringify(engine.preset.controlsBox.values);
frame.send({ type: 'controls', value: 'orphan' });
frame.send({ type: 'controls', id: '', value: 3 });
check('controls: missing id ignored', JSON.stringify(engine.preset.controlsBox.values), before);

frame.send({
  type: 'controls',
  id: 'lyricFont',
  value: 'Compagnon',
  font: { family: 'Compagnon', dataUrl: 'data:font/woff2;base64,AA' }
});
check('controls: uploaded font registered in frame', (engine.fonts || []).map((f) => f.family), ['Compagnon']);

// a capture taken after a preset change must wait for the slot the host just pushed, so the frame
// acks each decode (or its placeholder) and the host gates renderFrameAwait on it
frame.send({ type: 'media-slot', slotId: 'inkArt', kind: 'image', key: 'ref-1', dataUrl: 'data:image/png;base64,AA' });
check('media-slot: frame receives the slot', engine.slots.inkArt, { url: 'data:image/png;base64,AA', kind: 'image' });
check('media-slot: frame acks the decode', frame.posted.some((m) => m.type === 'media-ack' && m.slotId === 'inkArt' && m.key === 'ref-1'), true);

frame.send({ type: 'custom-image', key: 'ref-c', url: 'data:image/png;base64,BB' });
check('custom image: frame engine binds it', engine.customImage, 'data:image/png;base64,BB');
check('custom image: frame acks the decode', frame.posted.some((m) => m.type === 'media-ack' && m.slotId === 'customImage' && m.key === 'ref-c'), true);

frame.send({ type: 'custom-image', key: 'ref-c2', url: null });
check('custom image: clear reaches the engine', engine.customImage, null);
check('custom image: clear is acked', frame.posted.some((m) => m.type === 'media-ack' && m.slotId === 'customImage' && m.key === 'ref-c2'), true);

// pool items are the same class of media: each one decodes asynchronously, so the pool as a whole
// acks only when the engine says every item is usable or a placeholder
const poolItems = [
  { id: 'a', kind: 'image', name: 'a', src: 'data:image/png;base64,CC' },
  { id: 'b', kind: 'image', name: 'b', src: 'data:image/png;base64,DD' }
];
frame.send({ type: 'media-pool', poolId: 'library', key: 'sig-1', items: poolItems });
check('media-pool: frame receives every item', engine.pools.library.length, 2);
check('media-pool: frame acks the pool decode', frame.posted.some((m) => m.type === 'media-ack' && m.slotId === 'pool:library' && m.key === 'sig-1'), true);

const poolAcksBefore = frame.posted.filter((m) => m.type === 'media-ack' && m.slotId === 'pool:library').length;
frame.send({ type: 'media-pool', poolId: 'library', key: 'sig-1', items: poolItems });
check('media-pool: an unchanged pool is acked without a reload', frame.posted.filter((m) => m.type === 'media-ack' && m.slotId === 'pool:library').length > poolAcksBefore, true);

// host side of the same contract
const hostContext = {
  console,
  URL,
  Blob,
  fetch: async () => { throw new Error('not fetched in this test'); },
  document: { currentScript: null }
};
hostContext.window = hostContext;
vm.createContext(hostContext);
vm.runInContext(readSource('public/js/engine/sandboxEngine.js'), hostContext, { filename: 'sandboxEngine.js' });

const SandboxEngine = hostContext.window.SandboxEngine;
const host = new SandboxEngine({});
const sent = [];
host.frame = { sendCommand: (type, payload) => sent.push({ type, payload }) };
host.setControls({ id: 'u_exposure', value: 0.4 });
host.setControls({
  id: 'lyricFont',
  value: 'Instrument Serif',
  font: { family: 'Instrument Serif', dataUrl: 'data:font/woff2;base64,AA' }
});
host.setControls({});
check('host: one controls command per move', sent.length, 2);
check('host: message type', sent[0].type, 'controls');
check('host: scalar value travels as-is', sent[0].payload.value, 0.4);
check('host: font bytes travel with the family', Boolean(sent[1].payload.font), true);

// the adapter must push overlay controls and leave media to its own transport
const adapterContext = {
  console,
  URLSearchParams,
  localStorage: { getItem: () => null, setItem: () => {} },
  document: { documentElement: { dataset: {} } },
  location: { search: '' },
  dispatchEvent: () => {},
  setTimeout: () => 0
};
adapterContext.window = adapterContext;
adapterContext.SandboxEngine = function SandboxEngine() {};
adapterContext.ControlsManager = {
  render(container, preset, onChange) { adapterContext.onChange = onChange; }
};
vm.createContext(adapterContext);
vm.runInContext(readSource('public/js/templates/templateRegistry.js'), adapterContext, { filename: 'templateRegistry.js' });

const adapter = new adapterContext.window.ReelPresetTemplateAdapter({ id: 'ocean', controlsBox: { fields: [], values: {} } });
const pushed = [];
adapter._sandbox = {
  setControls: (msg) => pushed.push(msg),
  setMediaSlot: async () => {},
  setMediaPool: async () => {}
};
adapter.renderControls({}, () => {});
adapterContext.onChange('u_exposure', 0.2);
adapterContext.onChange('lyricSize', 0.11);
adapterContext.onChange('cover', 'idb://preset/ocean/cover', { type: 'image' });
adapterContext.onChange('library', [{ id: 'a', src: 'blob:item' }], { type: 'media_pool' });
check('adapter: shader and overlay values pushed', pushed.map((m) => m.id), ['u_exposure', 'lyricSize']);
check('adapter: media never re-cloned into a control', pushed.length, 2);

// the loop selector and checkbox write straight into params in the host, so they need the same
// transport or the frame keeps rendering the default dissolve
const loopPushed = [];
const loopAdapter = new adapterContext.window.ReelPresetTemplateAdapter({
  id: 'ocean',
  controlsBox: { fields: [], values: { loopStyle: 'fade', seamlessLoop: true } }
});
loopAdapter._sandbox = {
  setControls: (msg) => loopPushed.push(msg),
  setMediaSlot: async () => {},
  setMediaPool: async () => {}
};
loopAdapter.setParam('loopStyle', 'whip');
loopAdapter.setParam('seamlessLoop', false);
check('loop params update the host preset', [loopAdapter.params.loopStyle, loopAdapter.params.seamlessLoop], ['whip', false]);
check('loop params travel to the frame', loopPushed.map((m) => `${m.id}=${m.value}`), ['loopStyle=whip', 'seamlessLoop=false']);

// the inspector exists before the frame does: a move made during boot must be replayed, not dropped
const early = new adapterContext.window.ReelPresetTemplateAdapter({ id: 'ocean', controlsBox: { fields: [], values: {} } });
const order = [];
const replayed = [];
early._sandbox = null;
early._pushSandboxControl('sunSize', 0.9);
early._pushSandboxControl('sunSize', 1.2);
early._pushSandboxControl('lyricColor', '#ff0000');
check('early moves are held while the frame boots', replayed.length, 0);
early._sandbox = {
  boot: () => order.push('boot'),
  setControls: (msg) => { order.push('controls'); replayed.push(msg); },
  setMediaSlot: async () => {},
  setMediaPool: async () => {}
};
early._bootSandbox();
check('held moves replay after boot', order[0], 'boot');
check('one message per control, last value wins', replayed.map((m) => `${m.id}=${m.value}`), ['sunSize=1.2', 'lyricColor=#ff0000']);
early._pushSandboxControl('sunSize', 1.4);
check('later moves go straight through', replayed.map((m) => m.id), ['sunSize', 'lyricColor', 'sunSize']);

// stock families travel as bytes because the frame cannot fetch /fonts; a reboot reuses the
// registration, so the same faces must not be constructed twice
(async () => {
  const fontsFrame = frameContext();
  fontsFrame.send({
    type: 'boot',
    width: 1080,
    height: 1920,
    preset: { id: 'ocean', controlsBox: { fields: [], values: {} } },
    project: { duration: 30 }
  });
  const faces = [
    { family: 'Instrument Serif', weight: 400, style: 'normal', subset: 'latin', unicodeRange: 'U+0000-00FF', bytes: new ArrayBuffer(8) },
    { family: 'Instrument Serif', weight: 400, style: 'italic', subset: 'latin', unicodeRange: 'U+0000-00FF', bytes: new ArrayBuffer(8) }
  ];
  fontsFrame.send({ type: 'fonts', faces });
  check('fonts: faces constructed from bytes', fontsFrame.createdFonts.length, 2);
  check('fonts: weight descriptor forwarded', fontsFrame.createdFonts[0].descriptors.weight, '400');
  check('fonts: style descriptor forwarded', fontsFrame.createdFonts[1].descriptors.style, 'italic');
  check('fonts: unicode range forwarded', fontsFrame.createdFonts[0].descriptors.unicodeRange, 'U+0000-00FF');

  fontsFrame.send({ type: 'fonts', faces });
  check('fonts: duplicate faces skipped', fontsFrame.createdFonts.length, 2);

  await new Promise((resolve) => setImmediate(resolve));

  check('fonts: registered on the frame document', fontsFrame.addedFonts.length, 2);
  check('fonts: repaint requested after load', fontsFrame.posted.some((msg) => msg.type === 'assets-changed'), true);
  check('fonts: applied state reported after load', fontsFrame.posted.some((msg) => msg.type === 'fonts-state' && msg.applied === true), true);

  // host side of the custom image transport: it is not a controlsBox slot, so it must travel on its
  // own command or it silently drops after a save converts it to an idb:// ref
  const customSent = [];
  host.frame = { sendCommand: (type, payload) => customSent.push({ type, payload }) };
  host._waitForMediaAck = () => Promise.resolve(true);
  await host.setCustomImage('data:image/png;base64,CC', 'ref-c');
  check('host: custom image command sent', customSent.map((m) => m.type), ['custom-image']);
  check('host: custom image carries the data url', customSent[0].payload.url, 'data:image/png;base64,CC');
  check('host: custom image keeps its ref for the ack', customSent[0].payload.key, 'ref-c');

  // host side of the pool transport: bytes resolve first, then the command waits on the pool ack
  const poolSent = [];
  host.frame = { sendCommand: (type, payload) => poolSent.push({ type, payload }) };
  await host.setMediaPool('library', [{ id: 'a', name: 'a', kind: 'image', src: 'data:image/png;base64,DD' }], 'sig');
  check('host: pool command sent', poolSent.map((m) => m.type), ['media-pool']);
  check('host: pool items carry their payload', poolSent[0].payload.items[0].dataUrl, 'data:image/png;base64,DD');
  check('host: pool keeps its signature for the ack', poolSent[0].payload.key, 'sig');

  // adapter: clearing a control must not hide bytes that still exist in indexeddb from the frame
  adapterContext.projectBundleService = {
    getSlotMedia: async (pid, slot) => ({ objectUrl: `blob:rescued-${slot}` }),
    makeIdbRef: (pid, slot) => `idb://preset/${pid}/${slot}`
  };
  const rescued = [];
  const customPushes = [];
  const customPushed = new adapterContext.window.ReelPresetTemplateAdapter({
    id: 'ocean',
    assets: { customImage: 'data:image/png;base64,YY' },
    controlsBox: { fields: [{ id: 'inkArt', type: 'image' }], values: { inkArt: '' } }
  });
  customPushed._sandbox = {
    boot() {},
    setControls() {},
    setMediaSlot: async (slotId, kind, src) => { rescued.push([slotId, src]); return true; },
    setMediaPool: async () => true,
    setCustomImage: async (src) => { customPushes.push(src); return true; }
  };
  customPushed._bootSandbox();
  await new Promise((resolve) => setImmediate(resolve));
  check('adapter: custom image pushed on boot', customPushes, ['data:image/png;base64,YY']);
  check('adapter: cleared slot rescued from indexeddb', rescued, [['inkArt', 'blob:rescued-inkArt']]);
  check('adapter: rescued ref written back', customPushed.preset.controlsBox.values.inkArt, 'idb://preset/ocean/inkArt');

  // a pool render waits for every item decode, not only for the message to be posted
  let releasePool;
  const poolGate = new Promise((resolve) => { releasePool = resolve; });
  let poolSettled = false;
  const poolPushed = [];
  const poolAdapter = new adapterContext.window.ReelPresetTemplateAdapter({
    id: 'ocean',
    controlsBox: {
      fields: [{ id: 'library', type: 'media_pool' }],
      values: { library: [{ id: 'a', src: 'data:image/png;base64,AA' }] }
    }
  });
  poolAdapter._sandbox = {
    boot() {},
    setControls() {},
    setMediaSlot: async () => true,
    setMediaPool: async (poolId, items, signature) => {
      poolPushed.push({ poolId, count: items.length, signature });
      await poolGate;
      return true;
    },
    setCustomImage: async () => true
  };
  poolAdapter._bootSandbox();
  await new Promise((resolve) => setImmediate(resolve));
  check('adapter: pool pushed on boot', poolPushed.map((p) => `${p.poolId}:${p.count}`), ['library:1']);
  check('adapter: pool push is tracked as pending', poolAdapter._sandboxMediaPending.size, 1);

  const poolWait = poolAdapter._whenSandboxMediaReady(1000).then((ok) => { poolSettled = ok; });
  await Promise.resolve();
  check('media: capture waits for a pool decode', poolSettled, false);
  releasePool();
  await poolWait;
  check('media: pool gate releases the capture', poolSettled, true);

  // a capture must wait for the decode the host already requested
  let released = false;
  const gate = new Promise((resolve) => setImmediate(() => { released = true; resolve(); }));
  const waiting = new adapterContext.window.ReelPresetTemplateAdapter({ id: 'ocean', controlsBox: { fields: [], values: {} } });
  waiting._sandboxMediaPending = new Set([gate]);
  const waited = await waiting._whenSandboxMediaReady(1000);
  check('media: capture waits for pending decode', [waited, released], [true, true]);
  check('media: renderFrameAwait uses the gate', readSource('public/js/templates/templateRegistry.js').includes('const media = this._whenSandboxMediaReady();'), true);

  if (failures > 0) {
    console.error(`\n${failures} sandbox control check(s) failed`);
    process.exit(1);
  }
  console.log('\nall sandbox control checks passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
