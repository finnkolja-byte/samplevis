// theme lab controller: wires seed sources to the m3 dynamic slots and persists state
(function () {
  'use strict';

  const dyn = window.SampleVisDynScheme;
  const STORAGE_KEY = 'samplevis_themelab_state';
  const SEED_PRESETS = [
    ['spruce', '#4e7c6f'],
    ['meadow', '#83ca90'],
    ['clay', '#a8563e'],
    ['plum', '#8a5a83'],
    ['marine', '#3e6b8a'],
    ['gold', '#b4793a']
  ];

  const state = { theme: 'light', dynamic: false, seed: null, source: 'brand' };
  const root = document.documentElement;

  const status = document.getElementById('labStatus');
  const dynSwitch = document.getElementById('dynSwitch');
  const hueSlider = document.getElementById('hueSlider');
  const artDrop = document.getElementById('artDrop');
  const audioDrop = document.getElementById('audioDrop');
  const artFile = document.getElementById('artFile');
  const audioFile = document.getElementById('audioFile');
  const presetRow = document.getElementById('seedPresets');
  const labDialog = document.getElementById('labDialog');

  function updateReadouts() {
    const computed = getComputedStyle(root);
    document.querySelectorAll('[data-token]').forEach((el) => {
      const value = computed.getPropertyValue(el.dataset.token).trim();
      el.textContent = value || 'unset';
    });
  }

  function updateStatus() {
    if (!state.dynamic || !state.seed) {
      status.textContent = 'brand scheme';
      return;
    }
    status.textContent = 'dynamic · seed from ' + state.source + ' · ' + dyn.rgbToHex(state.seed);
  }

  function apply() {
    root.dataset.theme = state.theme;
    if (state.dynamic && state.seed) {
      const scheme = dyn.schemeFromSeed(state.seed, { dark: state.theme === 'dark' });
      for (const [name, key] of dyn.DYN_ROLE_VARS) root.style.setProperty(name, scheme[key]);
    } else {
      for (const [name] of dyn.DYN_ROLE_VARS) root.style.removeProperty(name);
    }
    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.themeChoice === state.theme));
    });
    presetRow.querySelectorAll('.lab-preset').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(state.seed && dyn.rgbToHex(state.seed) === btn.dataset.hex));
    });
    updateStatus();
    updateReadouts();
    save();
  }

  function setSeed(rgb, source) {
    state.seed = rgb;
    state.source = source;
    state.dynamic = true;
    dynSwitch.checked = true;
    apply();
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state.theme = parsed.theme === 'dark' ? 'dark' : 'light';
        state.dynamic = !!parsed.dynamic;
        state.source = typeof parsed.source === 'string' ? parsed.source : 'brand';
        state.seed = Array.isArray(parsed.seed) && parsed.seed.length === 3 ? parsed.seed : null;
      }
    } catch {}
  }

  function handleArtFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const seed = dyn.quantizeImage(img);
        if (seed) setSeed(seed, 'artwork');
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.src = url;
  }

  async function handleAudioFile(file) {
    if (!file || !file.type.startsWith('audio/')) return;
    const seed = await dyn.audioSeed(await file.arrayBuffer());
    if (seed) setSeed(seed.rgb, 'audio tint');
  }

  function wireDropZone(zone, input, handler) {
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', () => {
      handler(input.files && input.files[0]);
      input.value = '';
    });
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('is-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('is-over');
      handler(e.dataTransfer.files && e.dataTransfer.files[0]);
    });
  }

  function wireStaticControls() {
    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.theme = btn.dataset.themeChoice;
        apply();
      });
    });
    dynSwitch.addEventListener('change', () => {
      state.dynamic = dynSwitch.checked;
      apply();
    });
    hueSlider.addEventListener('input', () => {
      setSeed(dyn.rgbFromHue(Number(hueSlider.value)), 'hue slider');
    });
    SEED_PRESETS.forEach(([name, hex]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lab-preset';
      btn.dataset.hex = hex;
      btn.style.background = hex;
      btn.setAttribute('aria-label', 'seed ' + name);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => setSeed(dyn.hexToRgb(hex), name));
      presetRow.appendChild(btn);
    });
    document.querySelectorAll('[data-demo-chip]').forEach((chip) => {
      chip.addEventListener('click', () => chip.classList.toggle('is-selected'));
    });
    document.querySelectorAll('.lab-seg').forEach((group) => {
      if (group.querySelector('[data-theme-choice]')) return;
      group.querySelectorAll('.lab-seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.lab-seg-btn').forEach((b) => b.setAttribute('aria-pressed', 'false'));
          btn.setAttribute('aria-pressed', 'true');
        });
      });
    });
    document.getElementById('openDialog').addEventListener('click', () => labDialog.showModal());
    labDialog.querySelectorAll('[data-dialog-close]').forEach((btn) => {
      btn.addEventListener('click', () => labDialog.close());
    });
  }

  load();
  wireStaticControls();
  wireDropZone(artDrop, artFile, handleArtFile);
  wireDropZone(audioDrop, audioFile, handleAudioFile);
  dynSwitch.checked = state.dynamic;
  apply();
})();
