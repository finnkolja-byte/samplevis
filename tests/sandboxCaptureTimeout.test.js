// a sandboxed capture that never lands used to await forever, freezing the export with no error.
// under export load the frame's requestAnimationFrame pump can drop to a few hertz, so a bounded
// wait is the difference between a readable failure and an export that never finishes.
const path = require('node:path');

global.window = {
  location: { search: '' },
  SandboxEngine: function SandboxEngine() {},
  dispatchEvent() {}
};
global.document = { documentElement: { dataset: {} } };
global.CustomEvent = class CustomEvent {};
global.localStorage = {
  getItem() { return null; },
  setItem() {}
};

require(path.join(__dirname, '..', 'public/js/templates/templateRegistry.js'));
const Adapter = global.window.ReelPresetTemplateAdapter;

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(58)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function makeAdapter() {
  const adapter = new Adapter({ id: 'capture-test', meta: { name: 'capture test' } });
  const renders = [];
  adapter._sandbox = {
    whenFontsReady: () => Promise.resolve(),
    render: (...args) => renders.push(args)
  };
  adapter._sandboxCanvas = { width: 8, height: 8 };
  adapter._sandboxCtx = { drawImage() {} };
  return { adapter, renders };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  check('watchdog defaults to ~1500ms', Adapter.CAPTURE_TIMEOUT_MS, 1500);

  const realError = console.error;
  console.error = () => {};

  // 1. a capture that never arrives rejects with a readable error and clears the waiter
  {
    const { adapter, renders } = makeAdapter();
    adapter.captureTimeoutMs = 25;
    const started = Date.now();
    const err = await adapter.renderFrameAwait(1.25, null).then(() => null, (e) => e);
    const elapsed = Date.now() - started;
    check('timeout: rejects', Boolean(err), true);
    check('timeout: error code', err && err.code, 'capture_timeout');
    check('timeout: names frame and time', /frame 1, t=1\.25s/.test(err.message), true);
    check('timeout: bounded wait', elapsed >= 15 && elapsed < 500, true);
    check('timeout: waiter drained', adapter._sandboxWaiters.length, 0);
    check('timeout: visible to Viz', adapter.lastRuntimeErrors.some((e) => String(e).startsWith('capture-timeout:')), true);
    check('timeout: render was requested', renders.length, 1);
  }

  // 2. a capture that lands in time resolves, and its watchdog never fires afterwards
  {
    const { adapter } = makeAdapter();
    adapter.captureTimeoutMs = 120;
    const promise = adapter.renderFrameAwait(2, null);
    await wait(0);
    check('in time: waiter queued', adapter._sandboxWaiters.length, 1);
    const index = adapter._sandboxWaiters[0].index;
    adapter._compositeSandboxFrame({ close() {} }, index, 2);
    const outcome = await promise.then(() => 'resolved', (e) => e);
    check('in time: resolves', outcome, 'resolved');
    await wait(160);
    check('in time: no timeout recorded', adapter.lastRuntimeErrors.some((e) => String(e).includes('capture-timeout')), false);
    check('in time: leaves no waiter', adapter._sandboxWaiters.length, 0);
  }

  // 3. a frame that arrives after the timeout is ignored instead of resolving twice
  {
    const { adapter } = makeAdapter();
    adapter.captureTimeoutMs = 15;
    const err = await adapter.renderFrameAwait(0.5, null).then(() => null, (e) => e);
    check('late frame: timeout first', err && err.code, 'capture_timeout');
    const index = err.frameIndex;
    adapter._compositeSandboxFrame({ close() {} }, index, 0.5);
    check('late frame: harmless', adapter._sandboxWaiters.length, 0);
    check('late frame: no duplicate error', adapter.lastRuntimeErrors.filter((e) => String(e).startsWith('capture-timeout:')).length, 1);
  }

  // 4. one slow capture does not cancel another waiter that already resolved
  {
    const { adapter } = makeAdapter();
    adapter.captureTimeoutMs = 80;
    const first = adapter.renderFrameAwait(1, null);
    const second = adapter.renderFrameAwait(1.1, null);
    await wait(0);
    check('two waiters queued', adapter._sandboxWaiters.length, 2);
    adapter._compositeSandboxFrame({ close() {} }, adapter._sandboxWaiters[0].index, 1);
    check('first resolves', await first.then(() => 'ok', () => 'fail'), 'ok');
    check('second still waiting', adapter._sandboxWaiters.length, 1);
    const err = await second.then(() => null, (e) => e);
    check('second times out', err && err.code, 'capture_timeout');
  }

  console.error = realError;

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nsandbox capture timeout: all checks passed');
}

run().catch((err) => {
  console.error('sandbox capture timeout test crashed:', err);
  process.exit(1);
});
