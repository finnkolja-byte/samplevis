const fs = require('node:fs');
const path = require('node:path');

// a cloud save writes the preset JSON with r2:// refs, then resolves them back to local blobs. the
// local copy has to keep those local refs, and the boot order has to hydrate the active preset even
// when the sync has already registered the cloud document.

global.window = {};
global.BroadcastChannel = undefined;
require('../public/js/services/presetService.js');
const service = window.presetService;

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(58)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

(async () => {
  // --- opening a cached cloud document runs the media vault --------------------------------
  let saved = null;
  let registered = null;
  window.templateRegistry = { registerPreset: (preset) => { registered = preset; } };
  service.inMemoryCache.clear();
  service.inMemoryCache.set('p1', { id: 'p1', controlsBox: { values: { inkArt: 'r2://Media1' } } });
  service.hydrateMedia = async (preset) => ({
    ...preset,
    controlsBox: { values: { inkArt: 'idb://preset/p1/inkArt' } }
  });
  service.saveLocal = async (preset) => { saved = preset; };

  const opened = await service.getPresetById('p1');
  check('cache hit: the remote ref is resolved', opened.controlsBox.values.inkArt, 'idb://preset/p1/inkArt');
  check('cache hit: the local copy is rewritten', saved?.controlsBox.values.inkArt, 'idb://preset/p1/inkArt');
  check('cache hit: the cache holds the hydrated copy', service.inMemoryCache.get('p1').controlsBox.values.inkArt, 'idb://preset/p1/inkArt');
  check('cache hit: the registry gets the hydrated copy', registered?.controlsBox.values.inkArt, 'idb://preset/p1/inkArt');

  // --- the backend sync must not replace a hydrated local copy with the cloud document -----
  const stamp = '2026-01-01T00:00:00.000Z';
  const localCopy = { id: 'p2', meta: { updatedAt: stamp }, controlsBox: { values: { inkArt: 'idb://preset/p2/inkArt' } } };
  const remoteCopy = { id: 'p2', meta: { updatedAt: stamp }, controlsBox: { values: { inkArt: 'r2://Media2' } } };
  const savedCopies = [];
  service.inMemoryCache.clear();
  service.getAllLocal = async () => [localCopy];
  service.saveLocal = async (preset) => { savedCopies.push(preset); };
  window.templateRegistry = { registerPreset: () => {} };
  window.storageAdapter = {
    isElectron: false,
    listPresets: async () => [remoteCopy],
    savePreset: async () => {}
  };

  await service.syncWithBackend();
  check('same timestamp: the cloud document is not written over local', savedCopies.length, 0);
  check('same timestamp: the registry keeps local refs', service.inMemoryCache.get('p2').controlsBox.values.inkArt, 'idb://preset/p2/inkArt');

  // a genuinely newer remote save still arrives, and the open path resolves it
  const newer = { ...remoteCopy, meta: { updatedAt: '2026-01-02T00:00:00.000Z' } };
  window.storageAdapter.listPresets = async () => [newer];
  await service.syncWithBackend();
  check('newer remote: the document is accepted', savedCopies.length, 1);
  check('newer remote: it still carries the cloud ref until opened', savedCopies[0].controlsBox.values.inkArt, 'r2://Media2');

  // --- boot order: sync first, then hydrate the active non-starter preset -------------------
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
  const start = appSrc.indexOf('async function resolveInitialPreset()');
  const end = appSrc.indexOf('activeTemplateId !== window.templateRegistry.activeTemplateId', start);
  const block = appSrc.slice(start, end);
  check('boot: the backend sync runs before the open path', block.indexOf('syncWithBackend') < block.indexOf('getPresetById'), true);
  check('boot: the open path skips starters', block.includes('STARTER_PRESET_DEFINITIONS') && block.includes('STARTER_PRESETS'), true);
  check('boot: the active project is hydrated', block.includes('getPresetById(activeTemplateId)'), true);

  console.log(failures === 0 ? '\npreset hydrate: all checks passed' : `\npreset hydrate: ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
