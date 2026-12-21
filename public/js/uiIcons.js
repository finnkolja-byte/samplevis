(() => {
  const paths = {
    back: '<path d="M19 12H5m7-7-7 7 7 7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--surface)"/><circle cx="15" cy="12" r="2" fill="var(--surface)"/><circle cx="8" cy="18" r="2" fill="var(--surface)"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    check: '<path d="m20 6-11 11-5-5"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5"/><path d="M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    project: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    chat: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/>',
    play: '<path d="m8 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    drop: '<path d="m5 5 10 7-10 7ZM19 5v14"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v3h16v-3"/>',
    import: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    moon: '<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>',
    rename: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
    duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
    more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
    newChat: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    notes: '<path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M9 12h7M9 16h5"/>',
    code: '<path d="m8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    camera: '<path d="M4 7h4l2-3h4l2 3h4v13H4Z"/><circle cx="12" cy="13" r="4"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    undo: '<path d="M3 10h11a6 6 0 0 1 0 12M3 10l6-6M3 10l6 6"/>',
    panelLeft: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    panelRight: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
    focus: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 8h4M3 16h4M17 8h4M17 16h4"/>',
    waveform: '<path d="M3 12h2l2-5 3 10 3-12 3 9 2-2h3"/>',
    canvas: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 17h6"/>',
    star: '<polygon points="12 3 14.9 8.9 21.4 9.8 16.7 14.4 17.8 20.9 12 17.8 6.2 20.9 7.3 14.4 2.6 9.8 9.1 8.9"/>',
    palette: '<path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-.9-.5-1.3-.3-.3-.5-.7-.5-1.2 0-1.1.9-2 2-2h2.5a5.5 5.5 0 0 0 5.5-5.5C21.4 5.6 17.1 2 12 2Z"/><circle cx="7.5" cy="10.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="7.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="16.5" cy="10.5" r="1.2" fill="currentColor" stroke="none"/>'
  };

  const svg = (name) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || paths.project}</svg>`;

  function render(button, name, label, iconOnly = false) {
    if (!button) return;
    button.dataset.uiIcon = name;
    if (label !== undefined) button.setAttribute('aria-label', label);
    if (button.querySelector('input, select, textarea')) {
      button.dataset.uiReady = '';
      enhance(button);
      return;
    }
    button.dataset.uiReady = name;
    const current = iconOnly ? '' : button.textContent.trim();
    button.innerHTML = `${svg(name)}${current ? `<span>${current}</span>` : ''}`;
  }

  function enhance(button) {
    const name = button.dataset.uiIcon;
    if (!name || button.dataset.uiReady === name) return;
    // labels that wrap a file input hand their own activation to that control, so replacing their
    // children would delete the picker before the page script can bind to it
    if (button.querySelector('input, select, textarea')) {
      if (!button.querySelector(':scope > svg')) {
        button.insertAdjacentHTML('afterbegin', svg(name));
      }
      button.dataset.uiReady = name;
      return;
    }
    const current = button.textContent.trim();
    button.innerHTML = `${svg(name)}${current ? `<span>${current}</span>` : ''}`;
    button.dataset.uiReady = name;
  }

  const STORAGE_KEY = 'samplevis_theme';
  const darkMq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const themeMeta = document.querySelector('meta[name="color-scheme"]');
  const themeButton = document.getElementById('themeToggleBtn');

  function readStoredTheme() {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  }

  function resolveTheme(override = readStoredTheme()) {
    if (override === 'light' || override === 'dark') return override;
    return darkMq?.matches ? 'dark' : 'light';
  }

  function applyTheme(override = readStoredTheme()) {
    const effective = resolveTheme(override);
    document.documentElement.dataset.theme = effective;
    if (themeMeta) {
      themeMeta.content = override ? override : 'light dark';
    }
    syncThemeButton(effective);
  }

  function syncThemeButton(effective = document.documentElement.dataset.theme) {
    if (!themeButton) return;
    const dark = effective === 'dark';
    render(themeButton, dark ? 'sun' : 'moon', dark ? 'switch to light theme' : 'switch to dark theme', true);
    themeButton.title = 'toggle light / dark theme';
  }

  themeButton?.addEventListener('click', () => {
    const current = resolveTheme();
    const target = current === 'dark' ? 'light' : 'dark';
    const system = darkMq?.matches ? 'dark' : 'light';
    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
        applyTheme(null);
        return;
      }
      localStorage.setItem(STORAGE_KEY, target);
    } catch {}
    applyTheme(target);
  });

  darkMq?.addEventListener?.('change', () => {
    if (!readStoredTheme()) applyTheme(null);
  });

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) applyTheme(readStoredTheme());
  });

  applyTheme(readStoredTheme());

  window.uiIcon = svg;
  window.renderUiIcon = render;
  document.querySelectorAll('[data-ui-icon]').forEach(enhance);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches('[data-ui-icon]')) enhance(node);
        node.querySelectorAll('[data-ui-icon]').forEach(enhance);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
