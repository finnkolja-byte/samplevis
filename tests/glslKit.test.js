const assert = require('node:assert');
const glslKit = require('../public/js/engine/glslKit.js');
const ReelEngine = require('../public/js/engine/reelEngine.js');
const motionKit = require('../public/js/engine/motionKit.js');
const audioSignals = require('../public/js/engine/audioSignals.js');

const { downportGlsl3To1 } = ReelEngine.GlslCompat;

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

// glslkit injection and pass through checks

const plainEs3 = '#version 300 es\nprecision highp float;\nout vec4 fragColor;\nin vec2 v_uv;\nvoid main(){ fragColor = vec4(v_uv, 0.0, 1.0); }';
check('glslKit: detects absence of sv_* calls', glslKit.hasSvCalls(plainEs3), false);
check('glslKit: non-sv shader passes through byte-identical', glslKit.injectGlslKit(plainEs3, 3), plainEs3);

const svShader = `#version 300 es
precision highp float;
out vec4 fragColor;
in vec2 v_uv;
uniform vec2 u_resolution;
uniform float u_time;
void main() {
  vec2 p = sv_aspectUv(v_uv, u_resolution);
  float d = sv_sdCircle(p, 0.25);
  float n = sv_fbm(sv_warp(p * 3.0, 0.35, u_time), 4);
  vec3 col = sv_oklabMix(vec3(0.08, 0.11, 0.16), vec3(0.88, 0.45, 0.25), clamp(n, 0.0, 1.0));
  col = sv_aces(col + sv_aa(d, 2.0, u_resolution) * 0.4);
  col = sv_grainDither(col, gl_FragCoord.xy, u_time, 0.025);
  fragColor = vec4(col, 1.0);
}`;

check('glslKit: detects sv_* usage', glslKit.hasSvCalls(svShader), true);
const injectedEs3 = glslKit.injectGlslKit(svShader, 3);
check('glslKit: injects prelude once', injectedEs3.includes(glslKit.PRELUDE_MARKER), true);
check('glslKit: keeps #version 300 es on line 1', injectedEs3.startsWith('#version 300 es\n'), true);
check('glslKit: injects idempotently', glslKit.injectGlslKit(injectedEs3, 3), injectedEs3);
check('glslKit: es3 uses texture()', injectedEs3.includes('texture(tex,') && !injectedEs3.includes('texture2D('), true);

// webgl1 downport must succeed cleanly on sv_* shaders (no uint, texelFetch, textureLod)
const ported = downportGlsl3To1(injectedEs3);
check('glslKit: webgl1 downport succeeds on sv_* prelude', ported.ok, true);
check('glslKit: webgl1 downport converts texture() to texture2D()', ported.source.includes('texture2D(') && !/\btexture\s*\(/.test(ported.source), true);

const injectedEs1 = glslKit.injectGlslKit('precision mediump float;\nvoid main(){ gl_FragColor = vec4(sv_luma(vec3(1.0))); }', 1);
check('glslKit: es1 uses texture2D()', injectedEs1.includes('texture2D('), true);

// es3 dialect repair: a missing out line or a leftover gl_FragColor is a black-screen compile error
const noOut = '#version 300 es\nprecision highp float;\nin vec2 v_uv;\nvoid main(){ fragColor = vec4(v_uv, 0.0, 1.0); }';
const repairedOut = glslKit.normalizeFragmentDialect(noOut, 3);
check('glslKit: es3 missing out is injected', /#version 300 es\nout vec4 fragColor;/.test(repairedOut), true);
check('glslKit: es3 out injection keeps the body', repairedOut.includes('fragColor = vec4(v_uv, 0.0, 1.0);'), true);

const legacyName = '#version 300 es\nprecision highp float;\nin vec2 v_uv;\nvoid main(){ gl_FragColor = vec4(1.0); }';
const repairedName = glslKit.normalizeFragmentDialect(legacyName, 3);
check('glslKit: es3 renames gl_FragColor', repairedName.includes('fragColor = vec4(1.0);') && !repairedName.includes('gl_FragColor'), true);
check('glslKit: es3 rename also adds the out line', repairedName.includes('out vec4 fragColor;'), true);

const withOut = '#version 300 es\nprecision highp float;\nout vec4 fragColor;\nin vec2 v_uv;\nvoid main(){ fragColor = vec4(1.0); }';
check('glslKit: es3 complete shader is untouched', glslKit.normalizeFragmentDialect(withOut, 3), withOut);
check('glslKit: webgl1 source is untouched', glslKit.normalizeFragmentDialect('precision mediump float;\nvoid main(){ gl_FragColor = vec4(1.0); }', 1).includes('out vec4'), false);

const missingUv = '#version 300 es\nout vec4 fragColor;\nvoid main(){ fragColor = vec4(v_uv, 0.0, 1.0); }';
check('glslKit: es3 missing v_uv is injected', /in vec2 v_uv;/.test(glslKit.normalizeFragmentDialect(missingUv, 3)), true);

// depth and light helpers are style neutral: each one is a pure function of the field it is given
const deepPrelude = glslKit.buildPrelude(3);
for (const helper of ['sv_sdfShadow', 'sv_rimLight', 'sv_depthFog', 'sv_lightBeam', 'sv_caustic', 'sv_glassUv']) {
  check(`glslKit: prelude ships ${helper}`, deepPrelude.includes(helper), true);
}
check('glslKit: depth fog mixes toward the fog colour', deepPrelude.includes('sv_depthFog(vec3 col, float depth, vec3 fogCol, float density)'), true);
check('glslKit: caustic builds on the shared noise field', /float sv_caustic\(vec2 p, float t\) \{\s+vec2 q = p \* 3\.0;/.test(deepPrelude), true);

// motionkit new primitives

check('motionKit: expoIn endpoints', [motionKit.ease(0, 'expoIn'), motionKit.ease(1, 'expoIn')], [0, 1]);
check('motionKit: snappy endpoints', [motionKit.ease(0, 'snappy'), motionKit.ease(1, 'snappy')], [0, 1]);
check('motionKit: overshoot slightly exceeds 1 mid-curve', motionKit.ease(0.7, 'overshoot') > 1.0 && motionKit.ease(1, 'overshoot') === 1, true);

// stagger: every item starts at 0 when progress=0 and lands at 1 when progress=1
const s0 = [0, 1, 2, 3].map((i) => motionKit.stagger(i, 4, 0, { spread: 0.42 }).eased);
const s1 = [0, 1, 2, 3].map((i) => motionKit.stagger(i, 4, 1, { spread: 0.42 }).eased);
check('motionKit: stagger starts at 0 for all items', s0, [0, 0, 0, 0]);
check('motionKit: stagger finishes at 1 for all items', s1, [1, 1, 1, 1]);
const sMidFwd = motionKit.stagger(0, 4, 0.4, { order: 'forward' }).eased > motionKit.stagger(3, 4, 0.4, { order: 'forward' }).eased;
check('motionKit: forward stagger leads with index 0', sMidFwd, true);

// envelope: pre, in, hold, out, post
check('motionKit: envelope pre is 0', motionKit.envelope(-0.1, 1.0).value, 0);
check('motionKit: envelope hold is 1', motionKit.envelope(0.5, 1.0, { inDur: 0.2, outDur: 0.2 }), { value: 1, enter: 1, exit: 0, phase: 'hold' });
check('motionKit: envelope post is 0', motionKit.envelope(1.1, 1.0).value, 0);

// organicdrift loopsafe periodicity: t=0 and t=duration match seamlessly
const d0 = motionKit.organicDrift(0, 24, 3, { loopSafe: true });
const dEnd = motionKit.organicDrift(24, 24, 3, { loopSafe: true });
const driftSeamDelta = Math.abs(d0.x - dEnd.x) + Math.abs(d0.y - dEnd.y) + Math.abs(d0.rot - dEnd.rot) + Math.abs(d0.scale - dEnd.scale);
check('motionKit: organicDrift is loop-periodic at t=duration', driftSeamDelta < 1e-6, true);

// beatSnap
const bs0 = motionKit.beatSnap(0, 120, 1);
const bs1 = motionKit.beatSnap(0.5, 120, 1);
check('motionKit: beatSnap advances index per beat at 120bpm', [bs0.index, bs1.index], [0, 1]);
check('motionKit: beatSnap pulse peaks on beat', bs0.pulse, 1);

// whipMove
const wInStart = motionKit.whipMove(0, { angle: 0, distance: 300, phase: 'in' });
const wInEnd = motionKit.whipMove(1, { angle: 0, distance: 300, phase: 'in' });
check('motionKit: whipMove in starts offset and lands at 0', [Math.round(wInStart.x), Math.round(wInEnd.x), wInEnd.intensity], [300, 0, 0]);

// withMask calls drawFn inside save/restore and clips
let maskDrawCalled = 0;
let saved = 0;
let restored = 0;
const mockCtx = {
  save() { saved += 1; },
  restore() { restored += 1; },
  beginPath() {},
  rect() {},
  arc() {},
  clip() {},
  translate() {},
  rotate() {}
};
motionKit.withMask(mockCtx, { x: 10, y: 20, w: 200, h: 80 }, { kind: 'slide', progress: 0.5, dir: 'up' }, (eased) => {
  if (eased > 0 && eased <= 1) maskDrawCalled += 1;
});
check('motionKit: withMask calls drawFn and balances save/restore', [maskDrawCalled, saved, restored], [1, 1, 1]);

// audiosignals layout and color science

const sa916 = audioSignals.safeArea(1080, 1920, '9:16', 'social');
check('audioSignals: 9:16 social safeArea avoids bottom captions', sa916.y > 200 && (sa916.y + sa916.h) < 1500, true);
const grid = audioSignals.layoutGrid(sa916, 12, 6, 16);
const cell = grid.cell(0, 0, 6, 2);
check('audioSignals: layoutGrid cell stays inside safeArea', cell.x === sa916.x && cell.w < sa916.w * 0.55, true);

// wraplines prevents single word short orphan on final line
const fixedCtx = { measureText: (s) => ({ width: s.length * 10 }) };
const wrapped = audioSignals.wrapLines(fixedCtx, 'slow drifting light across dark glass now', 160, 4);
const lastLineWords = wrapped[wrapped.length - 1].split(' ').length;
check('audioSignals: wrapLines avoids short orphan word on last line', lastLineWords >= 2, true);

function textCtx() {
  const ctx = {
    _font: '',
    _px: 16,
    _fills: [],
    canvas: { width: 1080, height: 1920 },
    get font() { return this._font; },
    set font(v) {
      this._font = v;
      const m = /(\d+(?:\.\d+)?)px/.exec(String(v));
      if (m) this._px = Number(m[1]);
    },
    measureText(s) { return { width: String(s).length * this._px * 0.55 }; },
    fillText(s, tx, ty) { this._fills.push({ s, tx, ty }); },
    save() { },
    restore() { }
  };
  return ctx;
}

const blockCtx = textCtx();
const block = audioSignals.textBlock(blockCtx, 'slow drifting light across dark glass now', { x: 100, y: 200, w: 600, h: 300 }, { maxSize: 120 });
check('audioSignals: textBlock wraps into more than one line', block.lines.length >= 2, true);
check('audioSignals: textBlock fits every line inside the box', block.lines.every((line) => blockCtx.measureText(line).width <= 600), true);
check('audioSignals: textBlock stays inside the box height', block.bottom <= 500.5, true);
check('audioSignals: textBlock draws each line once', blockCtx._fills.length, block.lines.length);

const narrowCtx = textCtx();
const narrow = audioSignals.textBlock(narrowCtx, 'a very long editorial claim about light', { x: 0, y: 0, w: 120, h: 120 }, { maxSize: 200, minSize: 8 });
check('audioSignals: textBlock shrinks type to fit a narrow box', narrow.fontSize < 200, true);
check('audioSignals: textBlock never drops below the minimum size', narrow.fontSize >= 8, true);

const centeredCtx = textCtx();
const centered = audioSignals.textBlock(centeredCtx, 'quiet light', { x: 40, y: 40, w: 400, h: 160 }, { align: 'center' });
check('audioSignals: textBlock centers on the box midpoint', Math.round(centered.textX), 240);

// oklabmixhex midpoint between opposite hues keeps healthy chroma instead of muddy gray
const midColor = audioSignals.oklabMixHex('#2563eb', '#f59e0b', 0.5);
const mRgb = midColor.match(/\d+/g).map(Number);
const chroma = Math.max(...mRgb) - Math.min(...mRgb);
check('audioSignals: oklabMixHex returns valid rgb and avoids flat gray deadzone', midColor.startsWith('rgb(') && chroma > 30, true);

// sectionenergy turns the section ladder into one budget number so a drop can pay off the verse
const introE = motionKit.sectionEnergy({ type: 'intro', mix: 1, progress: 0.5 });
const verseE = motionKit.sectionEnergy({ type: 'verse', mix: 1, progress: 0.5 });
const dropE = motionKit.sectionEnergy({ type: 'drop', mix: 1, progress: 0.2 });
check('motionKit: section ladder rises from intro to drop', verseE.energy > introE.energy && dropE.energy > verseE.energy, true);
check('motionKit: drop accent matches its energy', Math.abs(dropE.accent - dropE.energy) < 1e-9, true);
check('motionKit: intro keeps accents restrained', introE.accent < 0.1, true);
const buildEarly = motionKit.sectionEnergy({ type: 'build', mix: 1, progress: 0.1 });
const buildLate = motionKit.sectionEnergy({ type: 'build', mix: 1, progress: 0.9 });
check('motionKit: build accent opens with section progress', buildLate.accent > buildEarly.accent, true);
const mixOut = motionKit.sectionEnergy({ type: 'drop', mix: 0, progress: 0.5 });
check('motionKit: section mix fades the energy in', mixOut.energy < dropE.energy, true);
check('motionKit: declared section energy wins', motionKit.sectionEnergy({ type: 'intro', energy: 0.9, mix: 1 }).energy > 0.5, true);

// withparallax multiplies the same camera by depth so layers slide over each other
let parallaxSaves = 0;
let parallaxRestores = 0;
let parallaxApplied = null;
let parallaxDrawn = 0;
const parallaxCtx = {
  canvas: { width: 1080, height: 1920 },
  save() { parallaxSaves += 1; },
  restore() { parallaxRestores += 1; }
};
const fakeCam = {
  apply(ctx, width, height, mult) { parallaxApplied = mult; }
};
motionKit.withParallax(parallaxCtx, 0.8, fakeCam, () => { parallaxDrawn += 1; });
check('motionKit: withParallax draws and balances save/restore', [parallaxDrawn, parallaxSaves, parallaxRestores], [1, 1, 1]);
check('motionKit: withParallax scales camera by depth', parallaxApplied > 0.8, true);
motionKit.withParallax(parallaxCtx, 0, fakeCam, () => {});
check('motionKit: background layer moves less than foreground', parallaxApplied < 0.5, true);

// scriptCompat auto invokes wrapped drawScript / initScript declarations
const wrappedDraw = 'function drawScript(ctx, width, height, frame, state) { state.ran = true; }';
const preparedDraw = ReelEngine.ScriptCompat.unwrapOrInvokePresetBody(wrappedDraw, 'drawScript', 'ctx, width, height, frame, state, console');
const fnState = {};
new Function('ctx', 'width', 'height', 'frame', 'state', 'console', preparedDraw)(null, 1, 1, {}, fnState, console);
check('scriptCompat: auto invokes wrapped drawScript', fnState.ran, true);

console.log(failures === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
