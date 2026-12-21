const ReelEngine = require('../public/js/engine/reelEngine.js');

// media pools decode one item at a time, so a pool is only drawable when every item has either
// loaded or fallen back to a placeholder. these cases pin the aggregate readiness callback the
// sandbox transport now acks, without a real browser.

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function poolHost() {
  const host = Object.create(ReelEngine.prototype);
  host.preset = { id: 'p' };
  host._mediaPoolCache = new Map();
  host.mediaPools = new Map();
  host._pendingPoolRefs = new Map();
  host.loopCache = null;
  host.renderLogs = [];
  host._loggedKeys = new Set();
  host._getMissingMediaPlaceholderUrl = () => 'data:image/svg+xml;base64,PHN2Zy8+';
  return host;
}

function installImages() {
  const created = [];
  function FakeImage() {
    this.naturalWidth = 0;
    this.naturalHeight = 0;
    this.onload = null;
    this.onerror = null;
    this.decoding = '';
    this._src = '';
    created.push(this);
  }
  Object.defineProperty(FakeImage.prototype, 'src', {
    get() { return this._src; },
    set(value) { this._src = value; }
  });
  global.Image = FakeImage;
  return created;
}

(async () => {
  // two items: the callback must wait for the slower one, and fire exactly once
  const images = installImages();
  const host = poolHost();
  let ready = 0;
  host.setMediaPool('library', [
    { id: 'a', kind: 'image', name: 'a', src: 'data:image/png;base64,AA' },
    { id: 'b', kind: 'image', name: 'b', src: 'data:image/png;base64,BB' }
  ], { onReady: () => { ready += 1; } });

  check('pool: no item decoded yet', ready, 0);
  images[0].naturalWidth = 640;
  images[0].naturalHeight = 480;
  images[0].onload();
  check('pool: first item alone does not finish', ready, 0);
  check('pool: first item is ready', host.mediaPools.get('library')[0].ready, true);

  images[1].naturalWidth = 800;
  images[1].naturalHeight = 600;
  images[1].onload();
  check('pool: every item decoded finishes once', ready, 1);
  check('pool: second item is ready', host.mediaPools.get('library')[1].ready, true);

  images[0].onload();
  check('pool: a repeated load does not fire again', ready, 1);

  // a failed decode still releases the capture; the render shows a placeholder rather than hanging
  const failedImages = installImages();
  const failedHost = poolHost();
  let failedReady = 0;
  failedHost.setMediaPool('library', [
    { id: 'broken', kind: 'image', name: 'broken', src: 'data:image/svg+xml;base64,PHN2Zy8+' }
  ], { onReady: () => { failedReady += 1; } });
  failedImages[0].onerror();
  check('pool: a failed item still settles', failedReady, 1);
  check('pool: a failed item is not drawable', failedHost.mediaPools.get('library')[0].ready, false);

  // an empty pool is ready immediately; an invalid item must not leave the waiter pending
  const emptyHost = poolHost();
  let emptyReady = 0;
  emptyHost.setMediaPool('library', [], { onReady: () => { emptyReady += 1; } });
  check('pool: an empty pool settles immediately', emptyReady, 1);

  let invalidReady = 0;
  emptyHost.setMediaPool('other', [{ id: 'no-src' }], { onReady: () => { invalidReady += 1; } });
  check('pool: an invalid item does not hang the pool', invalidReady, 1);

  // an unchanged pool reuses the decoded entry instead of reloading it
  const cachedImages = installImages();
  const cachedHost = poolHost();
  let cachedReady = 0;
  const cachedItems = [{ id: 'a', kind: 'image', name: 'a', src: 'data:image/png;base64,AA' }];
  cachedHost.setMediaPool('library', cachedItems, { onReady: () => { cachedReady += 1; } });
  cachedImages[0].naturalWidth = 320;
  cachedImages[0].naturalHeight = 320;
  cachedImages[0].onload();
  cachedHost.setMediaPool('library', cachedItems, { onReady: () => { cachedReady += 1; } });
  check('pool: a cached pool settles without a reload', cachedReady, 2);
  check('pool: a cached pool reuses one element', cachedImages.length, 1);

  // videos settle on loadeddata, and only then does the pool finish
  const videos = [];
  global.document = {
    createElement: () => {
      const video = {
        readyState: 0,
        videoWidth: 0,
        videoHeight: 0,
        duration: NaN,
        onloadeddata: null,
        onerror: null,
        onseeked: null
      };
      videos.push(video);
      return video;
    }
  };
  const videoHost = poolHost();
  let videoReady = 0;
  videoHost.setMediaPool('library', [
    { id: 'v', kind: 'video', name: 'v', src: 'blob:video' }
  ], { onReady: () => { videoReady += 1; } });
  check('pool: video waits for loadeddata', videoReady, 0);
  videos[0].readyState = 4;
  videos[0].videoWidth = 1280;
  videos[0].videoHeight = 720;
  videos[0].duration = 5;
  videos[0].onloadeddata();
  check('pool: video decode finishes the pool', videoReady, 1);
  delete global.document;

  // the in-page engine resolves idb:// refs itself; the pool must finish only after that decode
  const idbImages = installImages();
  const idbHost = poolHost();
  global.window = {
    projectBundleService: {
      parseIdbRef: () => ({ presetId: 'p', slotId: 'library__a' }),
      getSlotMedia: async () => ({ objectUrl: 'blob:resolved' })
    }
  };
  let idbReady = 0;
  idbHost.setMediaPool('library', [
    { id: 'a', kind: 'image', name: 'a', src: 'idb://preset/p/library__a' }
  ], { onReady: () => { idbReady += 1; } });
  check('pool: idb lookup starts pending', idbReady, 0);
  await new Promise((resolve) => setImmediate(resolve));
  check('pool: idb lookup alone does not finish', idbReady, 0);
  check('pool: idb item resolves to a blob', idbImages.at(-1)._src, 'blob:resolved');
  idbImages.at(-1).naturalWidth = 100;
  idbImages.at(-1).naturalHeight = 100;
  idbImages.at(-1).onload();
  check('pool: idb item finishes after decode', idbReady, 1);
  delete global.window;

  console.log(failures === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failures})`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
