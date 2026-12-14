const fs = require('node:fs');
const path = require('node:path');
const SilentProject = require('../public/js/services/silentProject.js');

// the point of the shared module is the save/open pair: convert a project with audio to silence,
// write projectMeta, read it back over the starter song, and still have the same silent project.
// the storage boundary is JSON, so the round trip is a real serialization, not a shared reference.

const ROOT = path.resolve(__dirname, '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
const indexSrc = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(58)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

// a loaded song with the full timeline edit surface
const loaded = {
  id: 'sample_1',
  brand: 'shu',
  sampleNumber: '001',
  title: 'midnight',
  key: 'Fm',
  bpm: 128,
  duration: 34.5,
  audioUrl: 'blob:song',
  sourceType: 'ableton',
  peaks: [0.1, 0.9],
  tracks: [{ id: 't1', name: '808', notes: [{ pitch: 36 }] }],
  sections: [{ type: 'intro', time: 0 }, { type: 'drop', time: 16 }],
  chordTimelineMarkers: [{ time: 4, chord: 'Fm' }],
  chordCutTimes: [4, 8, 12],
  dropBar: 9,
  dropTime: 16,
  impactTimes: [8, 16, 24],
  _impactTimesEdited: true,
  impactSensitivity: 1.35,
  customCutTimes: [12, 20],
  _customCues: { drops: [{ time: 16, duration: 2 }] },
  lyrics: { lines: [{ text: 'hold on', start: 1.2 }] }
};
const before = JSON.stringify(loaded);

const silent = SilentProject.convertToSilent(loaded, { duration: loaded.duration, bpm: loaded.bpm });
check('convert: the loaded project is not mutated', JSON.stringify(loaded), before);
check('convert: becomes silent', silent.silent, true);
check('convert: audio source removed', silent.audioUrl, null);
check('convert: duration kept', silent.duration, 34.5);
check('convert: bpm kept', silent.bpm, 128);
check('convert: identity kept', [silent.title, silent.brand, silent.sampleNumber, silent.key], ['midnight', 'shu', '001', 'Fm']);
check('convert: song analysis cleared', [silent.peaks, silent.tracks, silent.sections, silent.chordTimelineMarkers, silent.chordCutTimes], [[], [], [], [], []]);
check('convert: impact cuts kept', silent.impactTimes, [8, 16, 24]);
check('convert: custom cuts kept', silent.customCutTimes, [12, 20]);
check('convert: cues kept', silent._customCues, { drops: [{ time: 16, duration: 2 }] });
check('convert: drop accent kept', [silent.dropBar, silent.dropTime], [9, 16]);
check('convert: lyrics kept', silent.lyrics.lines.length, 1);

const meta = SilentProject.buildMeta(silent, {
  aspectRatio: '9:16',
  selectedTrackIds: [],
  trackLoopStates: {}
});
check('meta: silent flag written', meta.silent, true);
check('meta: duration written', meta.duration, 34.5);
check('meta: identity written', [meta.bpm, meta.title, meta.brand, meta.sampleNumber, meta.key], [128, 'midnight', 'shu', '001', 'Fm']);
check('meta: drop written', [meta.dropBar, meta.dropTime], [9, 16]);
check('meta: impact edits written', [meta.impactTimes, meta.impactTimesEdited, meta.impactSensitivity], [[8, 16, 24], true, 1.35]);
check('meta: custom timeline written', [meta.customCutTimes, meta.customCues], [[12, 20], { drops: [{ time: 16, duration: 2 }] }]);
check('meta: selected tracks written', [meta.selectedTrackIds, meta.trackLoopStates], [[], null]);

// save: the persisted document is JSON
const stored = JSON.parse(JSON.stringify(meta));

// reopen: the studio mounts the starter song first, then applies the stored projectMeta
const reopened = {
  id: 'sample_starter',
  brand: 'samplevis',
  sampleNumber: '',
  title: 'starter',
  key: 'Am',
  bpm: 120,
  duration: 29.09,
  audioUrl: '/presets/demos/starter.wav',
  peaks: [0.5],
  tracks: [{ id: 's1' }],
  sections: [{ type: 'verse' }],
  chordTimelineMarkers: [{ time: 0 }],
  chordCutTimes: [2, 4],
  dropBar: 1,
  dropTime: 0,
  impactTimes: [],
  _impactTimesEdited: false,
  impactSensitivity: 1,
  customCutTimes: [],
  _customCues: {}
};
SilentProject.applyMeta(reopened, stored);
check('reopen: stays silent', reopened.silent, true);
check('reopen: no audio source', reopened.audioUrl, null);
check('reopen: same duration', reopened.duration, 34.5);
check('reopen: identity restored', [reopened.bpm, reopened.title, reopened.brand, reopened.sampleNumber, reopened.key], [128, 'midnight', 'shu', '001', 'Fm']);
check('reopen: starter analysis cleared', [reopened.peaks, reopened.tracks, reopened.sections, reopened.chordTimelineMarkers, reopened.chordCutTimes], [[], [], [], [], []]);
check('reopen: drop preserved', [reopened.dropBar, reopened.dropTime], [9, 16]);
check('reopen: impact edits preserved', [reopened.impactTimes, reopened._impactTimesEdited, reopened.impactSensitivity], [[8, 16, 24], true, 1.35]);
check('reopen: custom cuts preserved', reopened.customCutTimes, [12, 20]);
check('reopen: cues preserved', reopened._customCues, { drops: [{ time: 16, duration: 2 }] });

// saving again must not flip the reopened project back to audio or lose the timeline
const again = SilentProject.buildMeta(reopened, { aspectRatio: '9:16', selectedTrackIds: null, trackLoopStates: null });
check('re-save: still silent', again.silent, true);
check('re-save: duration stable', again.duration, 34.5);
check('re-save: timeline stable', [again.impactTimes, again.customCutTimes, again.customCues], [[8, 16, 24], [12, 20], { drops: [{ time: 16, duration: 2 }] }]);

// guards: a removed track cannot carry a zero length or an out-of-range beat grid into the clock
const clamped = SilentProject.convertToSilent(loaded, { duration: -3, bpm: 999 });
check('clamp: duration floor', clamped.duration, 1);
check('clamp: bpm ceiling', clamped.bpm, 240);

// wiring: the app must use this module on both ends or the pair can drift apart again
check('index: service loads before app.js', indexSrc.indexOf('/js/services/silentProject.js') > 0 && indexSrc.indexOf('silentProject.js') < indexSrc.indexOf('/js/app.js'), true);
check('app: removal uses the shared converter', appSrc.includes('window.SilentProject.convertToSilent'), true);
check('app: save uses the shared meta builder', appSrc.includes('window.SilentProject.buildMeta'), true);
check('app: reopen uses the shared meta applier', appSrc.includes('window.SilentProject.applyMeta'), true);

console.log(failures === 0 ? '\nsilent persistence: all checks passed' : `\nsilent persistence: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
