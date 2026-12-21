// saving must not drop fields the studio or cloud need, importing must never overwrite an existing
// project, and duplicating must pass through the same save plan the studio uses for media and state.

const fs = require('node:fs');
const path = require('node:path');

global.window = {};
global.BroadcastChannel = undefined;
const localStore = new Map();
global.localStorage = {
  getItem: (key) => (localStore.has(key) ? localStore.get(key) : null),
  setItem: (key, value) => localStore.set(key, String(value)),
  removeItem: (key) => localStore.delete(key)
};
window.localStorage = global.localStorage;
window.STARTER_PRESET_DEFINITIONS = { constellations: { id: 'constellations' } };
window.STARTER_PRESETS = { constellations: { id: 'constellations' } };

require('../public/js/services/projectBundleService.js');
const realBundle = window.projectBundleService;
require('../public/js/services/presetService.js');
const service = window.presetService;

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(58)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function basePreset(overrides = {}) {
  return {
    version: '1.0',
    id: 'saveProbe1',
    meta: {
      name: 'probe',
      title: 'probe',
      description: 'keeps fields',
      aspectRatio: '16:9',
      visibility: 'unlisted',
      ownerUsername: 'desk',
      isOwner: true,
      mediaBytes: 4096,
      localMedia: 1,
      tags: ['alpha', 'beta'],
      notes: 'line one\nline two',
      thumbnail: 'data:image/webp;base64,AAAA'
    },
    modules: { clips: { enabled: true } },
    features: { timeline: { markers: [] } },
    shaderBox: { fragmentShader: 'void main(){}', postShader: 'void post(){}' },
    frontUiBox: { initScript: 'state.a = 1;', drawScript: 'ctx.fill();' },
    controlsBox: { fields: [{ id: 'k', type: 'slider', defaultValue: 0.5 }], values: { k: 0.25 } },
    ...overrides
  };
}

(async () => {
  // --- save keeps metadata that the cloud adapter and gallery read ---
  const saved = await service.savePreset(basePreset());
  check('save keeps cloud visibility', saved.meta.visibility, 'unlisted');
  check('save keeps extra meta fields', saved.meta.tags, ['alpha', 'beta']);
  check('save keeps notes', saved.meta.notes, 'line one\nline two');
  check('save keeps postShader', saved.shaderBox.postShader, 'void post(){}');
  check('save fills default control values', saved.controlsBox.values.k, 0.25);

  const localImport = await service.savePreset(basePreset({ id: 'imported1' }), null, { localOnly: true });
  check('local-only import starts private', localImport.meta.visibility, 'private');
  check('local-only import drops cloud ownership', 'isOwner' in localImport.meta, false);
  check('local-only import drops cloud byte claims', 'mediaBytes' in localImport.meta, false);
  check('local-only import drops cloud usernames', 'ownerUsername' in localImport.meta, false);

  // --- JSON import allocates a fresh id when the file collides with a saved project ---
  const existing = await service.savePreset(basePreset({ id: 'taken0000001', meta: { ...basePreset().meta, name: 'keep me' } }));
  const file = {
    name: 'backup.reel.json',
    type: 'application/json',
    size: 200,
    text: async () => JSON.stringify(basePreset({ id: 'taken0000001', meta: { ...basePreset().meta, name: 'imported copy' } }))
  };
  const imported = await service.importPresetFile(file);
  check('import keeps the existing project untouched', service.inMemoryCache.get('taken0000001').meta.name, existing.meta.name);
  check('import lands under a different id', imported.id !== 'taken0000001', true);
  check('the imported copy is private', imported.meta.visibility, 'private');
  check('the imported copy keeps its name', imported.meta.name, 'imported copy');

  const officialFile = {
    name: 'starter.reel.json',
    type: 'application/json',
    size: 200,
    text: async () => JSON.stringify(basePreset({ id: 'constellations', meta: { ...basePreset().meta, name: 'not official' } }))
  };
  const importedOfficial = await service.importPresetFile(officialFile);
  check('an official id is never imported over', importedOfficial.id !== 'constellations', true);

  // --- duplicate carries visibility, media migration, and the shared save plan ---
  const migrateCalls = [];
  const deletedIds = [];
  const planArgs = [];
  const afterSaveArgs = [];
  window.projectVault = {
    annotateRows: async (rows) => rows.map((row) => ({ ...row, annotated: true })),
    beginSave: async (args) => {
      planArgs.push(args);
      return {
        preset: { ...args.preset, planned: true },
        afterSave: async (savedPreset) => {
          afterSaveArgs.push(savedPreset);
          return { status: { text: 'synced', tone: 'success' } };
        }
      };
    }
  };
  window.projectBundleService = {
    ...realBundle,
    migratePresetMedia: async (from, to, opts) => { migrateCalls.push({ from, to, opts }); },
    loadProjectState: async () => ({
      projectMeta: { title: 'migrated live state' },
      audioAsset: { blob: new Blob(['song']), name: 'song.wav', mimeType: 'audio/wav' },
      customClips: [],
      favoriteClips: []
    }),
    deletePresetData: async (id) => { deletedIds.push(id); }
  };
  const source = {
    ...basePreset({ id: 'sourceClone1', projectState: { projectMeta: { title: 'old snapshot' } } }),
    meta: {
      ...basePreset().meta,
      name: 'source',
      ownerUsername: 'desk',
      isOwner: true,
      mediaBytes: 9999,
      localMedia: 4,
      visibility: 'public'
    }
  };
  service.inMemoryCache.set(source.id, source);
  const statuses = [];
  const copied = await service.duplicatePreset(source, {
    name: 'copy of source',
    description: 'new copy',
    setStatus: (text, tone) => statuses.push({ text, tone })
  });
  const plan = planArgs[0];
  check('duplicate asks the save plan before saving', planArgs.length, 1);
  check('duplicate uses the shared plan with the new id', plan.presetId === copied.id && plan.preset.id === copied.id, true);
  check('duplicate sets a private copy', plan.preset.meta.visibility, 'private');
  check('duplicate drops cloud source markers', ['isOwner', 'ownerUsername', 'mediaBytes', 'localMedia'].some((key) => key in plan.preset.meta), false);
  check('duplicate records its lineage', plan.preset.meta.forkedFrom.id, 'sourceClone1');
  check('duplicate migrates source media and state', migrateCalls.length === 1 && migrateCalls[0].from === 'sourceClone1' && migrateCalls[0].to === copied.id, true);
  check('duplicate asks for project state migration', migrateCalls[0]?.opts?.includeProjectState, true);
  check('duplicate sends project state through the plan', plan.preset.projectState.projectMeta.title, 'migrated live state');
  check('duplicate passes annotated media rows', Array.isArray(plan.rows) && plan.rows[0]?.annotated, true);
  check('duplicate runs the post-save half', afterSaveArgs.length, 1);
  check('duplicate forwards the save status', statuses, [{ text: 'synced', tone: 'success' }]);
  check('the copied preset is stored', service.inMemoryCache.get(copied.id)?.meta.name, 'copy of source');

  // --- a cancelled plan leaves nothing behind ---
  window.projectVault.beginSave = async (args) => {
    planArgs.push(args);
    return null;
  };
  const beforeCancel = service.inMemoryCache.size;
  const cancelled = await service.duplicatePreset(source, { includeProjectState: false });
  check('a cancelled duplicate returns null', cancelled, null);
  check('a cancelled duplicate stores nothing', service.inMemoryCache.size, beforeCancel);
  check('a cancelled duplicate cleans the cloned namespace', deletedIds.includes(planArgs[planArgs.length - 1].presetId), true);

  // --- silent flag travels in the bundle clean project ---
  const bundleSrc = fs.readFileSync(path.join(__dirname, '..', 'public/js/services/projectBundleService.js'), 'utf8');
  check('bundle export keeps the silent flag', /silent:\s*Boolean\(project\.silent\)/.test(bundleSrc), true);

  console.log(failures === 0
    ? '\nsave integrity: all checks passed'
    : `\nsave integrity: ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
})();
