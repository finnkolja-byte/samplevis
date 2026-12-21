// a full .samplevis.zip round trip has to bring back every ref, every media blob, the project
// state, clips, lyrics and playlists under a fresh id without disturbing the original project.

const path = require('node:path');
const fs = require('node:fs');

// --- tiny IndexedDB stand-in: enough of the API the media and preset stores use ---
function makeIdb() {
  const databases = new Map();
  function makeRequest() {
    return { result: undefined, onsuccess: null, onerror: null };
  }
  function deliver(req, value) {
    queueMicrotask(() => {
      req.result = value;
      req.onsuccess?.({ target: req });
    });
  }
  class Store {
    constructor(map, keyPath) {
      this.map = map;
      this.keyPath = keyPath;
    }
    put(record) {
      const req = makeRequest();
      this.map.set(record[this.keyPath], record);
      deliver(req, undefined);
      return req;
    }
    delete(key) {
      const req = makeRequest();
      this.map.delete(key);
      deliver(req, undefined);
      return req;
    }
    get(key) {
      const req = makeRequest();
      deliver(req, this.map.get(key));
      return req;
    }
    getAll() {
      const req = makeRequest();
      deliver(req, Array.from(this.map.values()));
      return req;
    }
    openKeyCursor() {
      const req = makeRequest();
      const keys = Array.from(this.map.keys());
      let index = 0;
      const next = () => {
        if (index >= keys.length) return deliver(req, null);
        const key = keys[index++];
        const cursor = {
          key,
          continue: () => queueMicrotask(next)
        };
        deliver(req, cursor);
      };
      next();
      return req;
    }
  }
  function transaction(db, storeNames, mode) {
    const tx = { oncomplete: null, onerror: null, onabort: null };
    tx.objectStore = (name) => {
      const meta = db.stores.get(name);
      if (!meta) throw new Error(`missing store ${name}`);
      return new Store(meta.map, meta.keyPath);
    };
    setTimeout(() => tx.oncomplete?.(), 0);
    return tx;
  }
  return {
    open(name) {
      const req = makeRequest();
      queueMicrotask(() => {
        let stores = databases.get(name);
        const fresh = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }
        const db = {
          stores,
          objectStoreNames: { contains: (store) => stores.has(store) },
          createObjectStore(store, opts) {
            stores.set(store, { map: new Map(), keyPath: opts?.keyPath });
          },
          transaction: (storeNames, mode) => transaction(db, storeNames, mode)
        };
        req.result = db;
        if (fresh) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    }
  };
}

const idb = makeIdb();
const localStore = new Map();
global.indexedDB = idb;
global.window = {
  indexedDB: idb,
  localStorage: {
    getItem: (key) => (localStore.has(key) ? localStore.get(key) : null),
    setItem: (key, value) => localStore.set(key, String(value)),
    removeItem: (key) => localStore.delete(key)
  }
};
global.localStorage = global.window.localStorage;
global.BroadcastChannel = undefined;
global.URL.createObjectURL = (blob) => {
  capturedBlob = blob;
  return 'blob:test-export';
};
global.URL.revokeObjectURL = () => {};
let capturedBlob = null;
global.document = {
  createElement: () => ({ click() {}, remove() {}, style: {}, appendChild() {} }),
  body: { appendChild() {}, removeChild() {} },
  getElementById: () => null
};

require('../public/js/services/projectBundleService.js');
require('../public/js/services/presetService.js');
const bundle = window.projectBundleService;
const service = window.presetService;

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(58)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}
const blobText = async (blob) => (blob ? Buffer.from(await blob.arrayBuffer()).toString('utf8') : null);

async function seedProject() {
  const preset = {
    version: '1.0',
    id: 'roundtrip001',
    meta: {
      name: 'round trip',
      title: 'round trip',
      description: 'zip fixture',
      aspectRatio: '16:9',
      visibility: 'unlisted',
      notes: 'keep these notes',
      thumbnail: 'data:image/png;base64,AAAA'
    },
    modules: { clips: { enabled: true } },
    features: { timeline: { markers: [{ id: 'drop', label: 'drop', color: '#83ca90' }] } },
    shaderBox: { fragmentShader: 'void main(){}', postShader: 'void post(){}' },
    frontUiBox: { initScript: 'state.x = 1;', drawScript: 'ctx.fillRect(0,0,1,1);' },
    controlsBox: {
      fields: [
        { id: 'cover', type: 'image' },
        { id: 'pool', type: 'media_pool' },
        { id: 'tint', type: 'color', defaultValue: '#ffffff' }
      ],
      values: {
        cover: 'idb://preset/roundtrip001/cover',
        pool: [{ id: 'a', kind: 'image', src: 'idb://preset/roundtrip001/pool-a', name: 'pool.png' }],
        tint: '#83ca90'
      }
    },
    assets: {
      customImage: 'idb://preset/roundtrip001/customImage',
      customFonts: [{ family: 'Anton', name: 'Anton', mimeType: 'font/woff2', dataUrl: 'data:font/woff2;base64,QUJD' }]
    }
  };
  const saved = await service.savePreset(preset);
  await bundle.saveSlotMedia(saved.id, 'cover', new Blob(['cover-bytes'], { type: 'image/png' }), { kind: 'image', name: 'cover.png', mimeType: 'image/png' });
  await bundle.saveSlotMedia(saved.id, 'pool-a', new Blob(['pool-bytes'], { type: 'image/png' }), { kind: 'image', name: 'pool.png', mimeType: 'image/png' });
  await bundle.saveSlotMedia(saved.id, 'customImage', new Blob(['custom-image'], { type: 'image/png' }), { kind: 'image', name: 'customImage.png', mimeType: 'image/png' });

  const clipBlob = new Blob(['clip-bytes'], { type: 'video/mp4' });
  const cachedClip = await bundle.cacheClipBlob('localClip1', clipBlob, {
    title: 'local clip', vibe: 'custom', source: 'local', tags: ['tag1'], mimeType: 'video/mp4'
  });
  const localClip = {
    id: 'localClip1',
    sourceId: 'localClip1',
    title: 'local clip',
    vibe: 'custom',
    source: 'local',
    isLocal: true,
    url: cachedClip.objectUrl,
    startTime: 1.25,
    favorite: true,
    width: 1080,
    height: 1920,
    tags: ['tag1']
  };
  const favoriteClip = { ...localClip, favorite: true, favoritedAt: '2026-01-01T00:00:00.000Z' };

  const project = {
    id: 'sample1',
    brand: 'desk',
    sampleNumber: '007',
    title: 'round trip song',
    key: 'Bmaj',
    bpm: 132,
    duration: 30,
    silent: false,
    dropBar: 9,
    dropTime: 12,
    selectedTrackIds: ['t1'],
    tracks: [{ id: 't1', loopMidi: true }],
    trackLoopStates: { t1: true },
    impactTimes: [4, 12],
    _impactTimesEdited: true,
    impactSensitivity: 1.2,
    customCutTimes: [6, 18],
    _customCues: { drops: [{ time: 12, duration: 2 }] },
    lyrics: { lines: [{ text: 'hold on', start: 1.2 }] }
  };
  await bundle.saveProjectState(saved.id, {
    projectMeta: project,
    lyricsData: { lines: [{ text: 'hold on', start: 1.2 }], rawText: 'hold on' },
    selectedClipIds: ['localClip1'],
    selectedClipStartTimes: [1.25],
    selectedClipEndTimes: [4.5],
    selectedClipSpeeds: [125],
    playlistsByCutMode: { chord: { ids: ['localClip1'], startTimes: [1.25], endTimes: [4.5], speeds: [125] } },
    customClips: [localClip],
    favoriteClips: [favoriteClip],
    clipSource: 'local',
    clipQuery: 'misty',
    audioBlob: new Blob(['wav-audio'], { type: 'audio/wav' }),
    audioName: 'song.wav',
    midiBlob: new Blob(['midi-bytes'], { type: 'audio/midi' }),
    midiName: 'song.mid'
  }, { checkpoint: true });

  return { saved, project, localClip, favoriteClip, clipBlob, audioBlob: new Blob(['wav-audio'], { type: 'audio/wav' }) };
}

(async () => {
  const seeded = await seedProject();
  const saved = seeded.saved;
  const stateBefore = await bundle.loadProjectState(saved.id);

  const exported = await bundle.exportProjectZip({
    preset: saved,
    project: seeded.project,
    lyricsData: stateBefore.lyricsData,
    selectedClipIds: stateBefore.selectedClipIds,
    selectedClipStartTimes: stateBefore.selectedClipStartTimes,
    selectedClipEndTimes: stateBefore.selectedClipEndTimes,
    selectedClipSpeeds: stateBefore.selectedClipSpeeds,
    playlistsByCutMode: stateBefore.playlistsByCutMode,
    clips: [seeded.localClip],
    favoriteClips: [seeded.favoriteClip],
    clipSource: stateBefore.clipSource,
    clipQuery: stateBefore.clipQuery,
    audioBlob: seeded.audioBlob,
    audioName: 'song.wav',
    midiBlob: new Blob(['midi-bytes'], { type: 'audio/midi' }),
    midiName: 'song.mid'
  });
  check('export produces a zip', exported.size > 0 && Boolean(capturedBlob), true);
  const zipBlob = capturedBlob;
  check('the original preset is still saved', service.inMemoryCache.get(saved.id)?.meta.name, 'round trip');

  // the original stays in the library, so importing must allocate a fresh id
  const imported = await bundle.importProjectZip(zipBlob);
  const copyId = imported.preset.id;
  check('import allocates a new id on collision', copyId !== saved.id, true);
  check('the original preset is untouched', service.inMemoryCache.get(saved.id)?.meta.name, 'round trip');
  check('the imported preset is stored', service.inMemoryCache.get(copyId)?.meta.name, 'round trip');
  check('the imported preset keeps its post shader', imported.preset.shaderBox.postShader, 'void post(){}');
  check('the imported preset keeps its notes', imported.preset.meta.notes, 'keep these notes');
  check('the imported preset is private', imported.preset.meta.visibility, 'private');
  check('imported slot refs point at the new id', imported.preset.controlsBox.values.cover, `idb://preset/${copyId}/cover`);
  check('imported pool refs point at the new id', imported.preset.controlsBox.values.pool[0].src, `idb://preset/${copyId}/pool-a`);
  check('imported customImage refs point at the new id', imported.preset.assets.customImage, `idb://preset/${copyId}/customImage`);
  check('imported custom fonts survive', imported.preset.assets.customFonts[0].dataUrl, 'data:font/woff2;base64,QUJD');

  const cover = await bundle.getSlotMedia(copyId, 'cover');
  check('cover bytes are restored', await blobText(cover?.blob), 'cover-bytes');
  const pool = await bundle.getSlotMedia(copyId, 'pool-a');
  check('pool bytes are restored', await blobText(pool?.blob), 'pool-bytes');
  const customImage = await bundle.getSlotMedia(copyId, 'customImage');
  check('custom image bytes are restored', await blobText(customImage?.blob), 'custom-image');

  const state = imported.projectState;
  check('project state is restored', Boolean(state), true);
  check('project metadata survives', state.projectMeta.title, 'round trip song');
  check('the silent flag survives', state.projectMeta.silent, false);
  check('drop timing survives', [state.projectMeta.dropBar, state.projectMeta.dropTime], [9, 12]);
  check('impact edits survive', [state.projectMeta.impactTimes, state.projectMeta.impactTimesEdited, state.projectMeta.impactSensitivity], [[4, 12], true, 1.2]);
  check('custom cuts survive', state.projectMeta.customCutTimes, [6, 18]);
  check('custom cues survive', state.projectMeta.customCues, { drops: [{ time: 12, duration: 2 }] });
  check('track loops survive', state.projectMeta.trackLoopStates, { t1: true });
  check('lyrics survive', state.lyricsData.rawText, 'hold on');
  check('selected clips survive', [state.selectedClipIds, state.selectedClipStartTimes, state.selectedClipEndTimes, state.selectedClipSpeeds], [['localClip1'], [1.25], [4.5], [125]]);
  check('playlists survive', state.playlistsByCutMode.chord, { ids: ['localClip1'], startTimes: [1.25], endTimes: [4.5], speeds: [125] });
  check('clip source survives', [state.clipSource, state.clipQuery], ['local', 'misty']);
  check('audio blob survives', await blobText(state.audioAsset?.blob), 'wav-audio');
  check('audio name survives', state.audioAsset?.name, 'song.wav');
  check('midi blob survives', await blobText(state.midiAsset?.blob), 'midi-bytes');
  check('midi name survives', state.midiAsset?.name, 'song.mid');
  check('custom clip is restored with bytes', await blobText((await bundle.getCachedClipRecord('localClip1'))?.blob), 'clip-bytes');
  check('custom clip metadata survives', state.customClips[0].title, 'local clip');
  check('favorite clip survives', state.favoriteClips[0].id, 'localClip1');

  // --- a silent project zip keeps the silent flag through import ---
  const silentPreset = await service.savePreset({
    id: 'silentTrip01',
    meta: { name: 'silent trip', title: 'silent trip', aspectRatio: '9:16' },
    modules: {}, shaderBox: { fragmentShader: 'void main(){}' }, frontUiBox: { initScript: '', drawScript: '' },
    controlsBox: { fields: [], values: {} }
  });
  await bundle.saveProjectState(silentPreset.id, {
    projectMeta: { title: 'silent trip', bpm: 100, duration: 8, silent: true, sourceType: 'silent', dropBar: 1, dropTime: 0, impactTimes: [], impactTimesEdited: false, impactSensitivity: 1 },
    lyricsData: null,
    selectedClipIds: [],
    customClips: [],
    favoriteClips: []
  }, { checkpoint: true });
  capturedBlob = null;
  await bundle.exportProjectZip({
    preset: silentPreset,
    project: { title: 'silent trip', bpm: 100, duration: 8, silent: true, sourceType: 'silent', dropBar: 1, dropTime: 0 },
    lyricsData: null,
    selectedClipIds: [],
    clips: [],
    favoriteClips: []
  });
  const silentZip = capturedBlob;
  const silentImported = await bundle.importProjectZip(silentZip);
  check('a silent project zip keeps the silent flag', silentImported.projectState.projectMeta.silent, true);
  check('a silent project zip keeps its duration', silentImported.projectState.projectMeta.duration, 8);
  check('a silent project with no audio has no audio asset', silentImported.projectState.audioAsset, null);

  console.log(failures === 0
    ? '\nbundle round trip: all checks passed'
    : `\nbundle round trip: ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error('bundle round trip: crashed', err);
  process.exit(1);
});
