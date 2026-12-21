// studio integration for the dynamic color engine: seeds accent roles from the open project artwork
(function () {
  'use strict';

  const dyn = window.SampleVisDynScheme || null;
  const STORAGE_KEY = 'samplevis_dynamic_color';
  const BRAND_FALLBACK_SEED = [78, 124, 111];

  const persisted = { enabled: false, seed: null, source: 'brand' };
  let lastArtworkKey = '';
  let buttonEl = null;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        persisted.enabled = !!parsed.enabled;
        persisted.seed = Array.isArray(parsed.seed) && parsed.seed.length === 3 ? parsed.seed : null;
        persisted.source = typeof parsed.source === 'string' ? parsed.source : 'brand';
      }
    }
  } catch {}

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function apply() {
    const root = document.documentElement;
    const active = persisted.enabled && persisted.seed && dyn;
    if (active) {
      const scheme = dyn.schemeFromSeed(persisted.seed, { dark: currentTheme() === 'dark' });
      for (const [name, key] of dyn.DYN_ROLE_VARS) root.style.setProperty(name, scheme[key]);
      root.dataset.dynColor = 'on';
    } else {
      for (const [name] of dyn ? dyn.DYN_ROLE_VARS : []) root.style.removeProperty(name);
      delete root.dataset.dynColor;
    }
    syncButton();
    save();
  }

  function syncButton() {
    if (!buttonEl) return;
    const on = persisted.enabled && !!persisted.seed;
    buttonEl.setAttribute('aria-pressed', String(on));
    const label = !persisted.seed
      ? 'dynamic color needs a seed: load project artwork or use the theme lab'
      : 'dynamic color ' + (on ? 'on' : 'off') + ' · seed from ' + persisted.source;
    buttonEl.title = label;
    buttonEl.setAttribute('aria-label', label);
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {}
  }

  function seedFromArtwork(dataUrl) {
    if (!dyn || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return Promise.resolve(null);
    }
    const img = new Image();
    return new Promise((resolve) => {
      img.onload = () => {
        try {
          resolve(dyn.quantizeImage(img));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function syncProject(artworkDataUrl) {
    if (!dyn) return;
    const key = typeof artworkDataUrl === 'string' ? artworkDataUrl.slice(0, 256) + ':' + artworkDataUrl.length : '';
    if (key === lastArtworkKey) return;
    lastArtworkKey = key;
    const seed = await seedFromArtwork(artworkDataUrl);
    if (seed) {
      persisted.seed = seed;
      persisted.source = 'artwork';
      apply();
    }
  }

  function toggle() {
    if (!dyn) return;
    if (persisted.enabled && persisted.seed) {
      persisted.enabled = false;
    } else if (persisted.seed) {
      persisted.enabled = true;
    } else {
      persisted.seed = BRAND_FALLBACK_SEED;
      persisted.source = 'spruce';
      persisted.enabled = true;
    }
    apply();
  }

  function init() {
    buttonEl = document.getElementById('dynColorBtn');
    buttonEl?.addEventListener('click', toggle);
    new MutationObserver(() => {
      if (persisted.enabled && persisted.seed) apply();
    }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    apply();
  }

  init();

  window.SampleVisDynamicTheme = {
    syncProject,
    toggle,
    isEnabled: () => persisted.enabled && !!persisted.seed,
    getState: () => ({ ...persisted })
  };
})();
