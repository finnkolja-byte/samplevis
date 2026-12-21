const fs = require('node:fs');
const path = require('node:path');
const ByokAiProvider = require('../public/js/services/aiProvider.js');
const VizSkill = require('../public/js/services/vizSkill.js');

const ROOT = path.resolve(__dirname, '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
const indexHtmlSrc = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const stylesSrc = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8');
const prompt = VizSkill.getSystemPrompt();

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(54)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

// --- peek request normalization: an explicit second must win, and must never be invented ---
const atTime = ByokAiProvider.normalizeSnapshotRequest({ at: 'current', time: 14.2, frames: 4, step: 0.5, reason: 'bar 4' }, true);
check('peek: explicit time switches to at=time', [atTime.at, atTime.time], ['time', 14.2]);
check('peek: frames/step/reason kept', [atTime.frames, atTime.step, atTime.reason], [4, 0.5, 'bar 4']);

const nullTime = ByokAiProvider.normalizeSnapshotRequest({ at: 'drop', time: null }, true);
// Number(null) === 0 would capture frame 0 and quietly answer the wrong question
check('peek: null time is not second zero', [nullTime.at, nullTime.time], ['drop', null]);

const emptyTime = ByokAiProvider.normalizeSnapshotRequest({ at: 'current', time: '' }, true);
check('peek: empty string time is not second zero', [emptyTime.at, emptyTime.time], ['current', null]);

check('peek: numeric string time accepted', ByokAiProvider.normalizeSnapshotRequest({ time: '12.5' }, true).time, 12.5);
check('peek: negative time refused', ByokAiProvider.normalizeSnapshotRequest({ time: -3 }, true).time, null);
check('peek: time clamped to an hour', ByokAiProvider.normalizeSnapshotRequest({ time: 9000 }, true).time, 3600);

const clamped = ByokAiProvider.normalizeSnapshotRequest({ at: 'drop', frames: 99, step: 9 }, true);
check('peek: frames clamp to 6', clamped.frames, 6);
check('peek: step clamp to 2s', clamped.step, 2);
check('peek: no request when text-only', ByokAiProvider.normalizeSnapshotRequest({ at: 'current' }, false), null);
check('peek: no request when absent', ByokAiProvider.normalizeSnapshotRequest(null, true), null);

// --- studio: capture at an exact second without losing the playhead ---
check('capture: takes an explicit time', /async function capturePreviewSnapshot\(modeAt = 'current', frameCount = 1, stepSec = 0\.6, explicitTime = null\)/.test(appSrc), true);
check('capture: explicit time becomes at=time', appSrc.includes("const at = hasTime ? 'time' : (modeAt === 'drop' ? 'drop' : 'current');"), true);
check('capture: seeks video only for non-current frames', appSrc.includes("const switchedTime = shouldRender && at !== 'current'"), true);
check('capture: labels the captured second', appSrc.includes('captureTime: at === \'current\' ? null : Math.round(captureTime * 10) / 10'), true);
check('capture: filmstrip reports its start time', appSrc.includes('captureTime: Math.round(baseTime * 10) / 10'), true);
check('capture: peek card forwards time', appSrc.includes('capturePreviewSnapshot(peek.at, peek.frames, peek.step, peek.time)'), true);

// --- self-check loop: automatic, capped, cancellable ---
check('loop: pass helper exists', appSrc.includes('async function takeSelfCheckPass(pendingMsg, forcedSeam = null)'), true);
check('loop: capped at 2 passes', appSrc.includes('const SELF_CHECK_MAX_PASSES = 2;'), true);
check('loop: stops at the cap', appSrc.includes('if (selfCheckPass >= SELF_CHECK_MAX_PASSES) return null;'), true);
check('loop: budget resets only for user turns', /if \(!isSelfCheckTurn\) \{\s+selfCheckPass = 0;/.test(appSrc), true);
check('loop: abort halts the loop', appSrc.includes('selfCheckHalted = true;'), true);
check('loop: continuation is awaited after the turn', appSrc.includes('let continuation = await takeSelfCheckPass(pendingMsg);'), true);
check('loop: refuses to loop without vision', appSrc.includes('if ((peekPending || forcedSeam) && !selfCheckVisionReady()) return null;'), true);
check('loop: marks the fulfilled card sent', appSrc.includes("peek.status = 'sent';"), true);
check('loop: review prompt names the pass', appSrc.includes('[self-check ${pass}/${SELF_CHECK_MAX_PASSES}]'), true);
check('loop: review asks for a verdict or fixes', appSrc.includes('if it holds, reply "holds." and nothing else.'), true);
check('loop: transcript shows a glance, not the machine prompt', appSrc.includes('displayText: forcedSeam') && appSrc.includes('self-check · ${selfCheckPass}/${SELF_CHECK_MAX_PASSES}'), true);

// --- one card for the whole look: frames and logs in a single turn ---
check('card: single card handles either request', appSrc.includes('if (peekReq || logsReq) {'), true);
check('card: pending set spans both requests', appSrc.includes('const pendingPeek = peekReq && (peekReq.status || \'pending\') === \'pending\' ? peekReq : null;'), true);
check('card: sends both parts in one label', appSrc.includes('sendParts.push(peekFrames > 1 ? \'filmstrip\' : \'screenshot\');'), true);
check('card: one button carries both', appSrc.includes('sendLookBtn.textContent = `send ${sendParts.join(\' + \')}`;'), true);
check('card: both requests resolve on send', /if \(pendingPeek\) pendingPeek\.status = 'sent';\s+if \(pendingLogs\) pendingLogs\.status = 'sent';/.test(appSrc), true);
check('card: skip resolves both too', /if \(pendingPeek\) pendingPeek\.status = 'dismissed';\s+if \(pendingLogs\) pendingLogs\.status = 'dismissed';/.test(appSrc), true);
check('card: one turn carries both payloads', /promptText: `here is the requested \$\{sentParts\.join\(' with '\)\}\.`,\s+attachments,\s+renderDiagnostics: probed/.test(appSrc), true);
check('skill: asks for both in one turn', prompt.includes('ask for both in that turn and they arrive together'), true);

// --- a turn that describes an edit without shipping one retries itself once ---
check('retry: intent classifier is wired', appSrc.includes('window.PresetPatch?.looksLikeEditRequest'), true);
check('retry: no preset and an edit request triggers it', /const requestedEdit = looksLikeEditRequest\(displayPrompt\)\s+&& !\(pendingMsg\.questions \|\| \[\]\)\.length\s+&& !\(pendingMsg\.options \|\| \[\]\)\.length;/.test(appSrc), true);
check('retry: identical preset triggers it', appSrc.includes("autoFixPrompt = 'your last reply returned a preset identical"), true);
check('retry: missing preset triggers it', appSrc.includes("autoFixPrompt = 'your last reply described a change but returned no preset"), true);
check('retry: fires once, not forever', /if \(autoFixPrompt && !hasLookRequest && !selfCheckHalted && !pendingMsg\.error\)/.test(appSrc), true);
check('retry: a pending look wins over the retry', appSrc.includes('const hasLookRequest = Boolean(pendingMsg.canvasPeekRequest || pendingMsg.renderLogsRequest);'), true);
check('retry: a retried turn falls back to the card', appSrc.includes('if (isAutoFixTurn) {'), true);
check('retry: transcript labels the turn', appSrc.includes("autoTag: isAutoFixTurn ? 'retry'"), true);
check('retry: classifier exported', require('../public/js/services/presetPatch.js').looksLikeEditRequest('make it faster') === true, true);

// --- a hard line across the frame is measured, named, and reviewed ---
check('seam: engine probes a column', require('../public/js/engine/reelEngine.js') && /_sampleSeam\(\)/.test(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public/js/engine/reelEngine.js'), 'utf8')), true);
check('seam: engine reports it in pixels', appSrc.includes('readSeamSignal'), true);
check('seam: changed presets are inspected', appSrc.includes('if (!continuation && !hasLookRequest && pendingMsg.presetSnapshot)'), true);
check('seam: review names the row', appSrc.includes('hard horizontal step across the whole frame at y'), true);
check('seam: review teaches the fix', appSrc.includes('smoothstep(a, b, y) with (b - a) >= 0.04 of frame height'), true);
check('seam: intentional splits are allowed', appSrc.includes('reply "intentional."'), true);
check('skill: hard-line rule present', prompt.includes('NO HARD LINES ACROSS THE FRAME'), true);
check('skill: seam metric documented', prompt.includes('lastFrame.pixels.seam'), true);
check('skill: build checklist checks the seam', prompt.includes('no hard line across the width'), true);

// --- composer control + persistence ---
check('control: toggle in markup', indexHtmlSrc.includes('id="vizSelfCheckBtn"'), true);
check('control: toggle default on', indexHtmlSrc.includes('class="viz-icon-btn active" id="vizSelfCheckBtn"'), true);
check('control: persisted per browser', appSrc.includes("const SELF_CHECK_KEY = 'samplevis_viz_selfcheck_v1';"), true);
check('control: toggle reads localStorage', appSrc.includes("localStorage.getItem(SELF_CHECK_KEY) !== '0'"), true);
check('control: toggle writes localStorage', appSrc.includes('localStorage.setItem(SELF_CHECK_KEY, selfCheckEnabled ? \'1\' : \'0\')'), true);
check('control: auto turns are transcribed quietly', stylesSrc.includes('.viz-msg-user.viz-msg-auto'), true);
check('control: studio tells viz whether looks are automatic', appSrc.includes('selfCheck: selfCheckEnabled'), true);

// --- skill: the loop only works if viz knows when to ask and how to judge ---
check('skill: self-review rule present', prompt.includes('SELF-REVIEW LOOP'), true);
check('skill: documents at=time in the schema', prompt.includes('"at":"current"|"drop"|"time"'), true);
check('skill: names the time field', prompt.includes('"time":14.2'), true);
check('skill: names the auto-look flag', prompt.includes('projectContext.selfCheck'), true);
check('skill: one look per turn', prompt.includes('One look request per turn, never three;'), true);
check('skill: verdict is agentic', prompt.includes('reply "holds." and stop'), true);
check('skill: ban on looking without a change', prompt.includes('never request a look on a turn that changed nothing'), true);

// --- machine turns must not eat the user's own directions out of the history window ---
const churned = [
  { role: 'user', text: 'earlier artistic direction: cream paper, wide calm frame' },
  { role: 'assistant', text: 'built the first version', presetSnapshot: {} }
];
for (let i = 0; i < 6; i += 1) {
  churned.push({ role: 'user', text: `self-check · ${i}`, auto: true, autoTag: 'self-check' });
  churned.push({ role: 'assistant', text: `review pass ${i}`, auto: true });
}
const picked = ByokAiProvider.selectRecentHistory(churned, 8);
check('history: user direction survives self-check churn', picked[0].content, 'earlier artistic direction: cream paper, wide calm frame');
check('history: auto user rows dropped', picked.some((m) => String(m.content).includes('self-check ·')), false);
check('history: only the newest auto review kept', picked.filter((m) => String(m.content).includes('review pass')).length, 1);
check('history: newest review is the last pass', picked[picked.length - 1].content.includes('review pass 5'), true);

const legacy = [
  { role: 'user', text: 'user brief' },
  { role: 'assistant', text: 'build' },
  { role: 'user', text: 'self-check · 1/2', autoTag: 'self-check' },
  { role: 'assistant', text: 'legacy reply without its own tag' }
];
const legacyPicked = ByokAiProvider.selectRecentHistory(legacy, 8);
check('history: legacy auto pair collapsed', legacyPicked.map((m) => m.role), ['user', 'assistant', 'assistant']);
check('history: legacy reply kept as the newest review', String(legacyPicked[2].content).includes('legacy reply'), true);

// notes are the only memory that outlives the window; an auto turn must not overwrite them
check('notes: auto turns cannot write project notes', /const autoTurn = isSelfCheckTurn \|\| isAutoFixTurn;\s+if \(!autoTurn && typeof result\.projectNotes === 'string'\)/.test(appSrc), true);
check('history: assistant replies carry the auto tag', appSrc.includes('auto: Boolean(isSelfCheckTurn || isAutoFixTurn),'), true);

// --- the source drawer says when its text is not what is rendering ---
check('source notice: markup exists', indexHtmlSrc.includes('id="vizSourceNotice"'), true);
check('source notice: apply action exists', indexHtmlSrc.includes('id="vizSourceNoticeApply"'), true);
check('source notice: hidden until an edit', indexHtmlSrc.includes('id="vizSourceNotice" hidden'), true);
check('source notice: synced on typing', /hasUnappliedSourceEdits = true;\s+syncSourceEditNotice\(\);/.test(appSrc), true);
check('source notice: cleared after apply', /hasUnappliedSourceEdits = false;\s+syncSourceEditNotice\(\);/.test(appSrc), true);
check('source notice: context flag reaches viz', appSrc.includes('unappliedSourceEdits: hasUnappliedSourceEdits'), true);
check('skill: explains the source drawer flag', prompt.includes('projectContext.unappliedSourceEdits'), true);
check('skill: one image texture rule', prompt.includes('ONE IMAGE TEXTURE'), true);
check('skill: u_image_tex precedence named', prompt.includes('WINS over every named image slot'), true);

console.log(failures === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
