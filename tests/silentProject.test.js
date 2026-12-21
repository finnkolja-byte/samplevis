// a silent clip is a video with no track (a spotify canvas, a muted billboard). the exporter already
// wrote video-only mp4s when an audio buffer was missing, but the studio, the transport and the
// engine all assumed a song was loaded. these checks pin the branch that makes silence explicit.
const fs = require('node:fs');
const path = require('node:path');
const VizSkill = require('../public/js/services/vizSkill.js');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const appSrc = read('public/js/app.js');
const silentProjectSrc = read('public/js/services/silentProject.js');
const engineSrc = read('public/js/engine/reelEngine.js');
const indexSrc = read('public/index.html');
const stylesSrc = read('public/styles.css');
const aiProviderSrc = read('public/js/services/aiProvider.js');
const prompt = VizSkill.getSystemPrompt();

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(60)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

// entry point: the dropzone offers a silent start and the dialog asks for the two numbers a silent
// piece actually needs, duration and bpm
check('index: silent start button', indexSrc.includes('id="startSilentClipBtn"'), true);
check('index: remove audio button', indexSrc.includes('id="removeAudioBtn"'), true);
check('index: remove audio label', indexSrc.includes('remove audio · go silent'), true);
check('index: both actions share a row', indexSrc.includes('class="dropzone-actions"'), true);
check('styles: dropzone action row', stylesSrc.includes('.dropzone-actions'), true);
check('index: silent dialog', indexSrc.includes('id="silentClipDialog"'), true);
check('index: duration input', indexSrc.includes('id="silentClipDurationInput"'), true);
check('index: bpm input', indexSrc.includes('id="silentClipBpmInput"'), true);
check('styles: silent button styled', stylesSrc.includes('.dropzone-silent-btn'), true);
check('styles: midi panel hidden when silent', stylesSrc.includes('.is-silent-project #midiTracksSection'), true);

// app: the project flag, the clock and the entry flow
check('app: silent project flag', appSrc.includes('silent: true'), true);
check('app: isSilentProject helper', appSrc.includes('function isSilentProject()'), true);
check('app: silent clock', appSrc.includes('function readSilentClock()') && appSrc.includes('silentClock.running'), true);
check('app: transport clock abstraction', appSrc.includes('function transportTime()') && appSrc.includes('function transportPlaying()'), true);
check('app: startSilentProject', appSrc.includes('function startSilentProject('), true);
check('app: removeAudioFromProject', appSrc.includes('function removeAudioFromProject()'), true);
check('app: removal uses the shared converter', appSrc.includes('window.SilentProject.convertToSilent'), true);
check('module: removal keeps identity, bpm and length', /\.\.\.project,\s+silent: true,\s+sourceType: 'silent',\s+audioUrl: null,/.test(silentProjectSrc), true);
check('module: removal becomes a silent project', silentProjectSrc.includes("sourceType: 'silent',"), true);
check('module: removal drops the song analysis', /peaks: \[\],\s+tracks: \[\],\s+sections: \[\],\s+chordTimelineMarkers: \[\],\s+chordCutTimes: \[\]/.test(silentProjectSrc), true);
check('app: removal control only shows with a track', appSrc.includes('!project.silent && (project.audioUrl || state.hasCustomAudio)'), true);
check('app: removal button is wired', appSrc.includes('removeAudioFromProject();'), true);
check('app: removal clears the leftover audio element', appSrc.includes("audioEl.removeAttribute('src')"), true);

// the old hard guards are gone: a silent project may export, and the message names the silent path
check('app: no audio-url export guard', appSrc.includes('if (!state.project.audioUrl) {'), false);
check('app: export guard names silent clips', appSrc.includes('or start a silent clip'), true);
check('app: silent export skips audio decode', appSrc.includes('if (!isSilentProject()) {') && appSrc.includes('preloadedAudioBuffer = await audioCtx.decodeAudioData'), true);

// tick, seek and play/pause must not read audioEl while silence is selected
check('app: tick uses the transport clock', appSrc.includes('if (transportPlaying()) {') && appSrc.includes('const t = transportTime();'), true);
check('app: seek rebases the silent clock', appSrc.includes('seekSilentClock(clampedT)'), true);
check('app: clip playback follows the transport', appSrc.includes('&& transportPlaying()'), true);

// the project state has to remember silence, or reopening turns it back into the starter song
check('app: silent persisted in project meta', silentProjectSrc.includes('silent: Boolean(project.silent)') && appSrc.includes('window.SilentProject.buildMeta'), true);
check('app: silent restored over the starter project', appSrc.includes('savedState.projectMeta.silent === true'), true);

// engine: silence is reported as zero bands, not a frozen 0.5 signal, and presets can branch on it
check('engine: u_has_audio bound', engineSrc.includes("set1('u_has_audio'"), true);
check('engine: frame.audio.hasAudio', engineSrc.includes('hasAudio: this.project?.silent !== true'), true);
check('engine: silent bands are zero', engineSrc.includes('const silent = proj.silent === true;') && engineSrc.includes("const flat = { rms: 0, bass: 0, mid: 0, high: 0"), true);
check('engine: silent keeps the beat grid', engineSrc.includes('filled.beatPhase = beatPhase;'), true);

// the skill teaches the authored behaviour so a silent build is not a still frame
check('skill: u_has_audio documented', prompt.includes('u_has_audio'), true);
check('skill: hasAudio documented', prompt.includes('hasAudio'), true);
check('skill: silent pieces rule', prompt.includes('SILENT PIECES'), true);
check('skill: silent build drives motion from the beat grid', prompt.includes('Drive motion from u_time, the bpm beat grid'), true);
check('skill: silent build bans faking audio', prompt.includes('Never invent an audio signal'), true);

// viz sees the same flag
check('aiProvider: silent forwarded', aiProviderSrc.includes('hasAudio: projectContext?.silent !== true'), true);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nsilent project: all checks passed');
