const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { sanitizePresetId, normalizePresetForStorage } = require('../src/presets/presetValidator');
const { validateStreamUrl } = require('../src/media/clipProxy');
const { createStarterService } = require('../src/starter/starterService');
const { createDiskPresetStore } = require('../electron/presetStore');

async function run() {
  // 1. presetValidator & id sanitization
  assert.strictEqual(sanitizePresetId('../../etc/passwd'), 'etc-passwd');
  assert.strictEqual(sanitizePresetId('  my preset! '), 'my-preset');

  const { id, cleanPreset } = normalizePresetForStorage({
    meta: { name: 'Beta Glass', author: 'official' },
    controlsBox: {
      fields: [],
      values: { u_img: 'data:image/png;base64,' + 'A'.repeat(1024) }
    }
  });
  assert.strictEqual(id.length, 12);
  assert.strictEqual(cleanPreset.meta.author, 'local');
  assert.strictEqual(cleanPreset.controlsBox.values.u_img, null);

  // 2. clipProxy allowlist
  assert.ok(validateStreamUrl('https://www.sakugabooru.com/data/test.mp4'));
  assert.ok(validateStreamUrl('https://upload.wikimedia.org/test.webm'));
  assert.strictEqual(validateStreamUrl('http://www.sakugabooru.com/test.mp4'), null);
  assert.strictEqual(validateStreamUrl('https://127.0.0.1/secret'), null);

  // 3. starterService (meadows + template audio + blank)
  const starter = createStarterService({
    presetsDir: path.join(__dirname, '..', 'data', 'presets', 'meadows'),
    demosDir: path.join(__dirname, '..', 'data', 'presets', 'demos')
  });
  const blankRes = starter.getStarterPayload('blank');
  assert.strictEqual(blankRes.status, 200);
  assert.strictEqual(blankRes.body.project, null);
  assert.strictEqual(blankRes.body.starterAudio, null);

  const constRes = starter.getStarterPayload('constellations');
  assert.strictEqual(constRes.status, 200);
  assert.strictEqual(constRes.body.project.id, 'starter_meadows');

  for (const presetId of ['yuunagi-cutout', 'vhs']) {
    const templateRes = starter.getStarterPayload(presetId);
    assert.strictEqual(templateRes.status, 200);
    assert.strictEqual(templateRes.body.project, null);
    assert.strictEqual(templateRes.body.starterAudio, null);
    assert.ok(Array.isArray(templateRes.body.clips));
  }

  const demosTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samplevis-demos-test-'));
  try {
    fs.mkdirSync(path.join(demosTmp, 'vhs'));
    fs.writeFileSync(path.join(demosTmp, 'vhs', 'my track.mp3'), '');
    fs.writeFileSync(path.join(demosTmp, 'yuunagi-cutout.wav'), '');
    const withSongs = createStarterService({
      presetsDir: path.join(__dirname, '..', 'data', 'presets', 'meadows'),
      demosDir: demosTmp
    });
    const vhsSong = withSongs.getStarterPayload('vhs');
    assert.strictEqual(vhsSong.body.project, null);
    assert.strictEqual(vhsSong.body.starterAudio.filename, 'my track.mp3');
    assert.strictEqual(vhsSong.body.starterAudio.url, '/presets/demos/vhs/my%20track.mp3');
    const cutoutSong = withSongs.getStarterPayload('yuunagi-cutout');
    assert.strictEqual(cutoutSong.body.project, null);
    assert.strictEqual(cutoutSong.body.starterAudio.filename, 'yuunagi-cutout.wav');
    assert.strictEqual(cutoutSong.body.starterAudio.url, '/presets/demos/yuunagi-cutout.wav');
  } finally {
    fs.rmSync(demosTmp, { recursive: true, force: true });
  }

  // 4. electron disk presetStore roundtrip in isolated temp directory
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'samplevis-electron-test-'));
  try {
    const fakeApp = {
      getPath: (key) => (key === 'documents' ? tmpRoot : tmpRoot)
    };
    const store = createDiskPresetStore(fakeApp);
    const saved = await store.savePreset({
      meta: { name: 'Electron Disk Test' },
      shaderBox: { fragmentShader: 'void main() {}' },
      frontUiBox: { initScript: '', drawScript: '' },
      controlsBox: { fields: [], values: {} }
    });
    assert.ok(saved.id);
    const expectedFile = path.join(tmpRoot, 'SampleVis', 'Presets', `${saved.id}.json`);
    assert.ok(fs.existsSync(expectedFile), 'preset .json must exist on disk');

    const listed = await store.listPresets();
    assert.strictEqual(listed.length, 1);
    assert.strictEqual(listed[0].id, saved.id);

    const fetched = await store.getPreset(saved.id);
    assert.strictEqual(fetched.meta.name, 'Electron Disk Test');

    await store.deletePreset(saved.id);
    assert.ok(!fs.existsSync(expectedFile), 'preset .json must be deleted');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log('All Electron core & storage tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
