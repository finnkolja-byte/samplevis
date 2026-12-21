const https = require('https');
const { fetchRealLifeClips } = require('./animeFetcher');

const WIKIMEDIA_JUNK_RE = /(diagram|chart|map|logo|flag|coat_of_arms|coat of arms|screenshot|wiki|icon|symbol|signature|stamp|coin|banknote|scan|manuscript|textbook|diagram|graph|portrait of|mugshot)/i;

function normalizeStockParams(raw = {}) {
  const query = String(raw.query || raw.customQuery || '').trim().slice(0, 100);
  const kind = raw.kind === 'video' || raw.mediaKind === 'video' ? 'video' : 'image';
  const rawOrient = String(raw.orientation || 'portrait').toLowerCase();
  const orientation = ['portrait', 'landscape', 'square'].includes(rawOrient) ? rawOrient : 'portrait';
  const count = Math.min(8, Math.max(1, Number.parseInt(raw.count, 10) || 1));
  return { query, kind, orientation, count };
}

function stripHtmlTags(raw) {
  return String(raw || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function streamWrap(remoteUrl) {
  return `/api/clips/stream?url=${encodeURIComponent(remoteUrl)}`;
}

function httpsJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'SampleVis/0.1.1 (https://samplevis.local; stock-resolver)',
        Accept: 'application/json',
        ...headers
      }
    }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`http ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.setTimeout(9000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function pingUnsplashDownload(downloadUrl, accessKey) {
  if (!downloadUrl || !accessKey) return;
  try {
    const parsed = new URL(downloadUrl);
    if (parsed.hostname !== 'api.unsplash.com') return;
    const req = https.get(parsed.href, {
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        'User-Agent': 'SampleVis/0.1.1'
      }
    }, (res) => { res.resume(); });
    req.on('error', () => {});
    req.setTimeout(4000, () => req.destroy());
  } catch { }
}

function normalizeUnsplashPhoto(hit) {
  const remoteUrl = hit?.urls?.regular || hit?.urls?.full || '';
  if (!remoteUrl.startsWith('https://images.unsplash.com/')) return null;
  const authorName = String(hit?.user?.name || hit?.user?.username || '').trim().slice(0, 60);
  const authorUrl = String(hit?.user?.links?.html || '').trim();
  const title = String(hit?.alt_description || hit?.description || 'unsplash photo').trim().slice(0, 80);
  return {
    id: `un_${String(hit.id || Date.now())}`,
    kind: 'image',
    provider: 'unsplash',
    title: title.toLowerCase(),
    authorName,
    authorUrl,
    remoteUrl,
    url: streamWrap(remoteUrl),
    width: Number(hit.width) || 1080,
    height: Number(hit.height) || 1920,
    mimeType: 'image/jpeg',
    downloadLocation: hit?.links?.download_location || ''
  };
}

function normalizePexelsPhoto(hit) {
  const remoteUrl = hit?.src?.large2x || hit?.src?.large || '';
  if (!remoteUrl.startsWith('https://images.pexels.com/')) return null;
  const authorName = String(hit?.photographer || '').trim().slice(0, 60);
  const authorUrl = String(hit?.photographer_url || '').trim();
  const title = String(hit?.alt || 'pexels photo').trim().slice(0, 80);
  return {
    id: `pxi_${String(hit.id || Date.now())}`,
    kind: 'image',
    provider: 'pexels',
    title: title.toLowerCase(),
    authorName,
    authorUrl,
    remoteUrl,
    url: streamWrap(remoteUrl),
    width: Number(hit.width) || 1080,
    height: Number(hit.height) || 1920,
    mimeType: 'image/jpeg'
  };
}

function normalizePexelsVideo(hit, orientation = 'portrait') {
  const files = Array.isArray(hit?.video_files) ? hit.video_files : [];
  const mp4s = files
    .filter((f) => typeof f?.link === 'string' && f.link.startsWith('https://videos.pexels.com/') && (f.file_type || '').includes('mp4'))
    .sort((a, b) => {
      const wA = Number(a.width) || 0;
      const wB = Number(b.width) || 0;
      const score = (w) => (w >= 720 && w <= 1920 ? 10000 - Math.abs(1280 - w) : w);
      return score(wB) - score(wA);
    });
  const chosen = mp4s[0];
  if (!chosen) return null;
  const authorName = String(hit?.user?.name || '').trim().slice(0, 60);
  return {
    id: `pxv_${String(hit.id || Date.now())}`,
    kind: 'video',
    provider: 'pexels',
    title: String(hit?.url || 'pexels video').split('/').filter(Boolean).pop()?.replace(/-\d+$/, '').replace(/-/g, ' ') || 'pexels video',
    authorName,
    authorUrl: String(hit?.user?.url || '').trim(),
    remoteUrl: chosen.link,
    url: streamWrap(chosen.link),
    width: Number(chosen.width) || (orientation === 'portrait' ? 1080 : 1920),
    height: Number(chosen.height) || (orientation === 'portrait' ? 1920 : 1080),
    duration: Number(hit.duration) || 12,
    mimeType: 'video/mp4'
  };
}

function normalizeWikimediaPhoto(page) {
  const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
  if (!info) return null;
  const mime = String(info.mime || '').toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return null;
  const w = Number(info.width) || 0;
  const h = Number(info.height) || 0;
  if (Math.max(w, h) < 720) return null;
  const remoteUrl = (w > 1920 || h > 1920) && typeof info.thumburl === 'string'
    ? info.thumburl
    : info.url;
  if (!remoteUrl || !remoteUrl.startsWith('https://upload.wikimedia.org/')) return null;
  const rawTitle = String(page.title || '')
    .replace(/^File:/i, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!rawTitle || WIKIMEDIA_JUNK_RE.test(rawTitle)) return null;
  const artist = stripHtmlTags(info.extmetadata?.Artist?.value || '').slice(0, 60);
  return {
    id: `wmi_${String(page.pageid || Date.now())}`,
    kind: 'image',
    provider: 'wikimedia',
    title: rawTitle.toLowerCase(),
    authorName: artist,
    authorUrl: '',
    remoteUrl,
    url: streamWrap(remoteUrl),
    width: Number(info.thumbwidth) || w,
    height: Number(info.thumbheight) || h,
    mimeType: mime
  };
}

async function searchUnsplashPhotos(query, orientation, count, accessKey) {
  if (!accessKey || !query) return [];
  const orientParam = orientation === 'square' ? 'squarish' : orientation;
  const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&orientation=${encodeURIComponent(orientParam)}&per_page=${Math.min(12, count + 4)}&content_filter=high`;
  const data = await httpsJson(url, { Authorization: `Client-ID ${accessKey}` });
  const results = Array.isArray(data?.results) ? data.results : [];
  const items = results.map(normalizeUnsplashPhoto).filter(Boolean).slice(0, count);
  items.forEach((item) => {
    if (item.downloadLocation) pingUnsplashDownload(item.downloadLocation, accessKey);
    delete item.downloadLocation;
  });
  return items;
}

async function searchPexelsPhotos(query, orientation, count, apiKey) {
  if (!apiKey || !query) return [];
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=${encodeURIComponent(orientation)}&per_page=${Math.min(12, count + 4)}`;
  const data = await httpsJson(url, { Authorization: apiKey });
  const photos = Array.isArray(data?.photos) ? data.photos : [];
  return photos.map(normalizePexelsPhoto).filter(Boolean).slice(0, count);
}

async function searchPexelsVideos(query, orientation, count, apiKey) {
  if (!apiKey || !query) return [];
  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=${encodeURIComponent(orientation)}&per_page=${Math.min(10, count + 4)}`;
  const data = await httpsJson(url, { Authorization: apiKey });
  const videos = Array.isArray(data?.videos) ? data.videos : [];
  return videos.map((v) => normalizePexelsVideo(v, orientation)).filter(Boolean).slice(0, count);
}

async function searchWikimediaPhotos(query, count) {
  if (!query) return [];
  const gsr = `${query} filetype:bitmap`;
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(gsr)}&gsrlimit=20&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600&format=json`;
  const data = await httpsJson(url);
  const pages = Object.values(data?.query?.pages || {});
  return pages.map(normalizeWikimediaPhoto).filter(Boolean).slice(0, count);
}

async function fetchStockMedia(rawParams = {}, keys = {}) {
  const { query, kind, orientation, count } = normalizeStockParams(rawParams);
  const effectiveQuery = query || 'atmospheric minimal landscape';
  const unsplashKey = String(keys.unsplashKey || process.env.UNSPLASH_ACCESS_KEY || '').trim();
  const pexelsKey = String(keys.pexelsKey || process.env.PEXELS_API_KEY || '').trim();
  const errors = [];

  if (kind === 'image') {
    if (unsplashKey) {
      try {
        const items = await searchUnsplashPhotos(effectiveQuery, orientation, count, unsplashKey);
        if (items.length > 0) return { items, provider: 'unsplash', fallbackUsed: false };
      } catch (err) {
        errors.push(`unsplash: ${err.message}`);
      }
    }
    if (pexelsKey) {
      try {
        const items = await searchPexelsPhotos(effectiveQuery, orientation, count, pexelsKey);
        if (items.length > 0) return { items, provider: 'pexels', fallbackUsed: false };
      } catch (err) {
        errors.push(`pexels: ${err.message}`);
      }
    }
    try {
      const items = await searchWikimediaPhotos(effectiveQuery, count);
      if (items.length > 0) return { items, provider: 'wikimedia', fallbackUsed: Boolean(unsplashKey || pexelsKey) };
    } catch (err) {
      errors.push(`wikimedia: ${err.message}`);
    }
    return { items: [], provider: 'none', errors };
  }

  if (pexelsKey) {
    try {
      const items = await searchPexelsVideos(effectiveQuery, orientation, count, pexelsKey);
      if (items.length > 0) return { items, provider: 'pexels', fallbackUsed: false };
    } catch (err) {
      errors.push(`pexels: ${err.message}`);
    }
  }

  try {
    const res = await fetchRealLifeClips({
      category: 'all',
      customQuery: effectiveQuery,
      count,
      mode: 'best',
      excludeIds: []
    });
    const items = (res?.added || []).map((c) => ({
      id: c.id,
      kind: 'video',
      provider: String(c.id || '').startsWith('cv_') ? 'coverr' : 'wikimedia',
      title: c.title || effectiveQuery,
      authorName: '',
      authorUrl: '',
      remoteUrl: c.remoteUrl,
      url: c.url,
      width: c.width || 1280,
      height: c.height || 720,
      duration: c.duration || 12,
      mimeType: 'video/mp4'
    }));
    return { items, provider: items[0]?.provider || 'coverr', fallbackUsed: Boolean(pexelsKey) };
  } catch (err) {
    errors.push(`real_life: ${err.message}`);
    return { items: [], provider: 'none', errors };
  }
}

module.exports = {
  normalizeStockParams,
  normalizeUnsplashPhoto,
  normalizePexelsPhoto,
  normalizePexelsVideo,
  normalizeWikimediaPhoto,
  fetchStockMedia
};
