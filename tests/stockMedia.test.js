const { validateStreamUrl } = require('../src/media/clipProxy.js');
const {
  normalizeStockParams,
  normalizeUnsplashPhoto,
  normalizePexelsPhoto,
  normalizePexelsVideo,
  normalizeWikimediaPhoto
} = require('../src/media/stockFetcher.js');
const ByokAiProvider = require('../public/js/services/aiProvider.js');
const PresetPatch = require('../public/js/services/presetPatch.js');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

// clipproxy allowlist checks

check('clipProxy: allows images.unsplash.com', Boolean(validateStreamUrl('https://images.unsplash.com/photo-123?w=1080')), true);
check('clipProxy: allows images.pexels.com', Boolean(validateStreamUrl('https://images.pexels.com/photos/123/pexels-photo-123.jpeg')), true);
check('clipProxy: allows videos.pexels.com', Boolean(validateStreamUrl('https://videos.pexels.com/video-files/123/hd.mp4')), true);
check('clipProxy: allows upload.wikimedia.org', Boolean(validateStreamUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg')), true);
check('clipProxy: blocks arbitrary external hosts', Boolean(validateStreamUrl('https://evil.example.com/pixel.png')), false);
check('clipProxy: blocks http non-https urls', Boolean(validateStreamUrl('http://images.unsplash.com/photo-123')), false);

// stockfetcher normalizers

check('stockFetcher: normalizes params with bounds', normalizeStockParams({ query: '  neon tokyo  ', kind: 'video', orientation: 'landscape', count: 99 }), {
  query: 'neon tokyo',
  kind: 'video',
  orientation: 'landscape',
  count: 8
});

const un = normalizeUnsplashPhoto({
  id: 'abc',
  width: 1200,
  height: 1800,
  alt_description: 'Rainy street',
  urls: { regular: 'https://images.unsplash.com/photo-abc?auto=format' },
  user: { name: 'Aki Sato', links: { html: 'https://unsplash.com/@aki' } },
  links: { download_location: 'https://api.unsplash.com/photos/abc/download' }
});
check('stockFetcher: unsplash wraps through /api/clips/stream', un?.url, '/api/clips/stream?url=https%3A%2F%2Fimages.unsplash.com%2Fphoto-abc%3Fauto%3Dformat');
check('stockFetcher: unsplash preserves author', un?.authorName, 'Aki Sato');

const pxPhoto = normalizePexelsPhoto({
  id: 42,
  width: 1600,
  height: 900,
  alt: 'Ocean mist',
  photographer: 'Bo',
  src: { large2x: 'https://images.pexels.com/photos/42/pexels.jpeg' }
});
check('stockFetcher: pexels photo wraps through stream proxy', pxPhoto?.provider === 'pexels' && pxPhoto?.url.startsWith('/api/clips/stream?url='), true);

const pxVid = normalizePexelsVideo({
  id: 99,
  duration: 14,
  url: 'https://www.pexels.com/video/night-rain-99/',
  user: { name: 'Koi' },
  video_files: [
    { width: 3840, height: 2160, file_type: 'video/mp4', link: 'https://videos.pexels.com/video-files/99/4k.mp4' },
    { width: 1280, height: 720, file_type: 'video/mp4', link: 'https://videos.pexels.com/video-files/99/hd.mp4' }
  ]
}, 'landscape');
check('stockFetcher: pexels video picks hd mp4 over 4k', pxVid?.remoteUrl, 'https://videos.pexels.com/video-files/99/hd.mp4');

const wmPhoto = normalizeWikimediaPhoto({
  pageid: 777,
  title: 'File:Tokyo_night_rain_street.jpg',
  imageinfo: [{
    url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/Tokyo_night_rain_street.jpg',
    width: 3000,
    height: 2000,
    thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Tokyo_night_rain_street.jpg/1600px-Tokyo_night_rain_street.jpg',
    thumbwidth: 1600,
    thumbheight: 1067,
    mime: 'image/jpeg',
    extmetadata: { Artist: { value: '<a href="https://example.org">Kenji</a>' } }
  }]
});
check('stockFetcher: wikimedia strips html artist & uses 1600px thumb', [wmPhoto?.authorName, wmPhoto?.width], ['Kenji', 1600]);

const wmJunk = normalizeWikimediaPhoto({
  pageid: 778,
  title: 'File:System_architecture_diagram.png',
  imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/Diagram.png', width: 1600, height: 1200, mime: 'image/png' }]
});
check('stockFetcher: wikimedia filters diagram junk', wmJunk, null);

// aiprovider stock and zero turn approve normalization

const normalizedOpts = ByokAiProvider.normalizeQuestionOptions([
  { label: 'looks good, keep it', prompt: '', approve: true },
  { label: 'keep as is' },
  { label: 'warmer colors', prompt: 'shift accent to warm terracotta' },
  { label: 'cold chrome', prompt: 'make an epic futuristic music visualizer in cold chrome style', approve: true }
]);
check('aiProvider: preserves explicit & inferred approve flags without swallowing long prompts', normalizedOpts.map((o) => [o.approve, Boolean(o.prompt)]), [[true, false], [true, false], [false, true], [false, true]]);

const normalizedStock = ByokAiProvider.normalizeStockMediaRequests([
  { target: 'bgPhoto', targetKind: 'slot', mediaKind: 'image', query: 'rainy neon alley tokyo', count: 5 },
  { targetKind: 'clips', query: 'ocean waves drone', count: 4 },
  { query: '' }
]);
check('aiProvider: normalizes stockMediaRequests bounds & defaults', normalizedStock, [
  { target: 'bgPhoto', targetKind: 'slot', mediaKind: 'image', query: 'rainy neon alley tokyo', count: 1 },
  { target: 'clips', targetKind: 'clips', mediaKind: 'video', query: 'ocean waves drone', count: 4 }
]);

// presetpatch ask detection when preset omitted
check('presetPatch: detects questions-only reply as ask even if preset omitted', PresetPatch.detectOutputShape({
  reply: 'pick a direction:',
  questions: [{ question: 'which mood?', options: [{ label: 'dark', prompt: 'dark mood' }] }]
}), { kind: 'ask' });

console.log(failures === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
