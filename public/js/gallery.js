(async function () {
  'use strict';

  // the gallery can be the only page a visitor opens, so it sweeps the preview namespaces an earlier
  // studio visit left behind. a build without the cloud client has no vault seam, so this is a no-op.
  Promise.resolve()
    .then(() => window.projectVault?.pruneTemplatePreviews?.())
    .catch(() => {});

  const grid = document.getElementById('galleryGrid');
  const tabs = document.querySelectorAll('.gallery-tab-btn');
  const importInput = document.getElementById('galleryImportInput');
  const communityToolbarEl = document.getElementById('communityToolbar');
  let currentFilter = 'featured';
  let communityMounted = false;

  // hover bar actions are icons: seven 46px word buttons truncate to "rena..." on a card. the class
  // already names the action, so the label only has to survive as the accessible name and tooltip.
  const HOVER_ICONS = {
    rename: '<path d="M4 20h4L20 8a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 5.5l4 4"/>',
    duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    export: '<path d="M12 4v10"/><path d="M8 10l4 4 4-4"/><path d="M5 18h14"/>',
    publish: '<path d="M12 16V5"/><path d="M8 9l4-4 4 4"/><path d="M5 19h14"/>',
    'free-space': '<path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 9.6a3.5 3.5 0 0 1 1.7 6.4"/><path d="M4 4l16 16"/>',
    more: '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    delete: '<path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'
  };

  function hoverBarIcon(className) {
    const paths = HOVER_ICONS[className] || '<circle cx="12" cy="12" r="3"/>';
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
  }

  // one outside click and one Escape close whatever card menu is open. registering these once keeps
  // repeated grid renders from stacking a listener per card.
  document.addEventListener('click', (event) => {
    document.querySelectorAll('.gallery-action-menu:not([hidden])').forEach((menu) => {
      const trigger = menu.parentElement?.querySelector('.hover-bar-btn.more');
      if (menu.contains(event.target) || trigger?.contains(event.target)) return;
      menu.hidden = true;
      trigger?.setAttribute('aria-expanded', 'false');
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.gallery-action-menu:not([hidden])').forEach((menu) => {
      menu.hidden = true;
      const trigger = menu.parentElement?.querySelector('.hover-bar-btn.more');
      trigger?.setAttribute('aria-expanded', 'false');
      trigger?.focus();
    });
  });

  function syncCommunityToolbar() {
    if (communityToolbarEl) communityToolbarEl.hidden = currentFilter !== 'community';
  }

  // cache generated data-url thumbnails per preset id so tab switches stay instant
  const generatedThumbCache = new Map();

  function switchToSavedTab() {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.filter === 'saved'));
    currentFilter = 'saved';
    renderGrid();
  }

  async function resolvePresetObject(tpl, { hydrate = false } = {}) {
    if (!tpl) return null;
    if (window.presetService) {
      if (hydrate && typeof window.presetService.getPresetById === 'function') {
        const fetched = await window.presetService.getPresetById(tpl.id).catch(() => null);
        if (fetched) return fetched;
      }
      const cached = window.presetService.inMemoryCache?.get?.(tpl.id);
      if (cached) return cached;
      if (typeof window.presetService.getPresetById === 'function') {
        const fetched = await window.presetService.getPresetById(tpl.id).catch(() => null);
        if (fetched) return fetched;
      }
    }
    return (
      tpl.preset ||
      window.STARTER_PRESET_DEFINITIONS?.[tpl.id] ||
      window.STARTER_PRESETS?.[tpl.id] ||
      null
    );
  }

  async function pullCloudProjectState(presetId) {
    if (!presetId || !window.projectVault?.pullIfNewer) return null;
    const existing = await window.projectBundleService?.loadProjectState?.(presetId).catch(() => null);
    const pulled = await window.projectVault.pullIfNewer(presetId, { hasLocal: Boolean(existing) });
    if (pulled?.cloudRestored?.skipped?.length) {
      throw new Error(`${pulled.cloudRestored.skipped.length} project file(s) could not be downloaded from the cloud`);
    }
    const probe = await window.projectVault?.probeProjectState?.(presetId);
    if (probe && probe.ok === false) {
      throw new Error(`could not check this project's cloud state (${probe.status || probe.error || 'unavailable'})`);
    }
    if (probe?.state) {
      const restoredState = await window.projectBundleService?.loadProjectState?.(presetId).catch(() => null) || existing;
      if (!restoredState) {
        throw new Error('this project has cloud state that could not be restored on this device');
      }
    }
    return { pulled, probe };
  }

  async function exportGalleryPreset(tpl) {
    const presetObj = await resolvePresetObject(tpl, { hydrate: true });
    if (presetObj && window.projectVault?.hasUnresolvedPresetMedia?.(presetObj)) {
      alert('export stopped: some cloud media for this project could not be downloaded. nothing was exported, try again when online.');
      return;
    }
    if (window.projectVault?.pullIfNewer) {
      try {
        await pullCloudProjectState(tpl.id);
      } catch (err) {
        alert(`export stopped: ${err.message}. nothing was exported.`);
        return;
      }
    }
    if (presetObj && Number(presetObj.meta?.mediaBytes) > 0 && !window.projectVault?.pullIfNewer) {
      alert('export stopped: this project has cloud media but the cloud state reader is unavailable.');
      return;
    }
    if (window.projectBundleService && presetObj) {
      try {
        const hasMedia = await window.projectBundleService.hasCustomMedia(tpl.id, presetObj, null);
        const savedState = await window.projectBundleService.loadProjectState(tpl.id);
        if (savedState && window.projectVault?.hasUnresolvedStateMedia?.(savedState)) {
          alert('export stopped: some project media still points at the cloud and could not be downloaded. nothing was exported.');
          return;
        }
        if (hasMedia || savedState) {
          await window.projectBundleService.exportProjectZip({
            preset: presetObj,
            project: savedState?.projectMeta || null,
            lyricsData: savedState?.lyricsData || null,
            selectedClipIds: savedState?.selectedClipIds || [],
            selectedClipStartTimes: savedState?.selectedClipStartTimes || [],
            selectedClipEndTimes: savedState?.selectedClipEndTimes || [],
            selectedClipSpeeds: savedState?.selectedClipSpeeds || [],
            clips: savedState?.customClips || [],
            favoriteClips: savedState?.favoriteClips || [],
            clipSource: savedState?.clipSource || null,
            clipQuery: savedState?.clipQuery || null,
            audioBlob: savedState?.audioAsset?.blob || null,
            audioName: savedState?.audioAsset?.name || savedState?.audioFileName || null,
            midiBlob: savedState?.midiAsset?.blob || null,
            midiName: savedState?.midiAsset?.name || savedState?.midiFileName || null
          });
          return;
        }
      } catch (err) {
        console.warn('[Gallery] ZIP export failed:', err.message);
        alert(`export failed: ${err.message}`);
        return;
      }
    }
    if (window.presetService) {
      await window.presetService.exportPreset(tpl.id);
    }
  }

  async function duplicateGalleryPreset(tpl, isSaved) {
    if (!window.presetService?.duplicatePreset) return null;
    const presetObj = await resolvePresetObject(tpl, { hydrate: true });
    if (presetObj && window.projectVault?.hasUnresolvedPresetMedia?.(presetObj)) {
      throw new Error('some cloud media for this project could not be downloaded');
    }
    if (window.projectVault?.pullIfNewer) {
      await pullCloudProjectState(tpl.id);
    }
    const saved = await window.presetService.duplicatePreset(presetObj || tpl.id, {
      sourceId: tpl.id,
      includeProjectState: true
    });
    if (!saved?.id) return null;
    if (!isSaved) {
      switchToSavedTab();
    } else {
      renderGrid();
    }
    return saved;
  }

  // sync presets from disk/indexeddb
  if (window.presetService) {
    try {
      await window.presetService.syncWithBackend();
    } catch (err) {
      console.warn('[Gallery] Sync failed:', err);
    }
  }

  function buildPreviewThumbnailMap(templates) {
    if (!window.ReelEngine) return;

    const toRender = templates.filter((tpl) => {
      if (tpl.preset?.meta?.thumbnail) return false;
      if (generatedThumbCache.has(tpl.id)) return false;
      const def = tpl.preset || (window.STARTER_PRESET_DEFINITIONS && window.STARTER_PRESET_DEFINITIONS[tpl.id]);
      return Boolean(def);
    });

    if (toRender.length === 0) return;

    const offscreen = document.createElement('canvas');
    offscreen.width = 480;
    offscreen.height = 270;
    let engine = null;

    try {
      engine = new window.ReelEngine(offscreen);
      engine.setAspectRatio('16:9');

      // seed synthetic spectrum + midi notes so procedural thumbnails show stars, bars, and glow
      for (let i = 0; i < engine.fftArray.length; i++) {
        const wave = Math.sin(i * 0.14) * 0.5 + 0.5;
        engine.fftArray[i] = Math.round(90 + wave * 135);
      }
      for (let i = 0; i < engine.waveformArray.length; i++) {
        engine.waveformArray[i] = Math.round(128 + Math.sin(i * 0.22) * 72);
      }

      engine.setProject({
        duration: 24,
        bpm: 132,
        key: 'Bmaj',
        dropTime: 12,
        metadata: { brand: 'samplevis', number: '001', title: 'meadows', bpm: 132, key: 'Bmaj' },
        tracks: [
          {
            id: 'preview-melody',
            name: 'melody',
            notes: [
              { time: 3.4, duration: 0.8, midi: 71, velocity: 0.9 },
              { time: 3.9, duration: 0.7, midi: 75, velocity: 0.85 },
              { time: 4.1, duration: 1.0, midi: 78, velocity: 0.92 },
              { time: 4.3, duration: 0.6, midi: 83, velocity: 0.88 }
            ]
          }
        ],
        selectedTracks: new Set(['preview-melody']),
        chordCutTimes: [0, 4, 8, 12],
        impactTimes: [12]
      });

      toRender.forEach((tpl) => {
        const def = tpl.preset || (window.STARTER_PRESET_DEFINITIONS && window.STARTER_PRESET_DEFINITIONS[tpl.id]);
        if (!def) return;
        try {
          engine.loadPreset(def);
          engine.renderFrame(4.2, null);
          const url = window.presetService
            ? window.presetService.captureThumbnail(offscreen, 360)
            : offscreen.toDataURL('image/webp', 0.74);
          if (url) generatedThumbCache.set(tpl.id, url);
        } catch (err) {
          console.warn(`[Gallery] Preview render skipped for "${tpl.id}":`, err.message);
        }
      });
    } finally {
      if (engine && typeof engine.cleanup === 'function') {
        engine.cleanup();
      }
    }
  }

  function isUserSavedPreset(tpl) {
    return tpl.badge === 'Custom' || tpl.preset?.meta?.ownerId === 'local' || Boolean(tpl.isCustom);
  }

  function cardSummary(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= 72) return clean;
    const sentence = clean.match(/^.{20,72}?[.!?](?=\s|$)/);
    if (sentence) return sentence[0];
    return `${clean.slice(0, 69).replace(/[,;:\s]+\S*$/, '')}...`;
  }

  function renderEmptyState(title, desc) {
    const empty = document.createElement('div');
    empty.className = 'gallery-empty-state';
    empty.innerHTML = `
      <div class="gallery-empty-title">${title}</div>
      <div class="gallery-empty-desc">${desc}</div>
    `;
    grid.appendChild(empty);
  }

  const metaModal = document.getElementById('presetMetaModal');
  const metaNameInput = document.getElementById('presetMetaNameInput');
  const metaDescInput = document.getElementById('presetMetaDescInput');
  const saveMetaBtn = document.getElementById('savePresetMetaBtn');
  const cancelMetaBtn = document.getElementById('cancelPresetMetaBtn');
  const closeMetaBtn = document.getElementById('closePresetMetaModalBtn');
  let editingPresetId = null;

  function closeMetaModal() {
    editingPresetId = null;
    if (metaModal) metaModal.hidden = true;
  }

  function openMetaModal(tpl) {
    if (!metaModal) return;
    editingPresetId = tpl.id;
    if (metaNameInput) metaNameInput.value = tpl.name || tpl.preset?.meta?.name || tpl.id || '';
    if (metaDescInput) metaDescInput.value = tpl.preset?.meta?.description || tpl.tagline || '';
    metaModal.hidden = false;
    setTimeout(() => {
      metaNameInput?.focus();
      metaNameInput?.select?.();
    }, 20);
  }

  async function saveMetaModal() {
    if (!editingPresetId || !window.presetService) return;
    const nextName = metaNameInput?.value.trim();
    if (!nextName) {
      metaNameInput?.focus();
      return;
    }
    const nextDesc = metaDescInput?.value.trim() || 'custom visual preset';

    if (saveMetaBtn) saveMetaBtn.disabled = true;
    try {
      const existing = await window.presetService.getPresetById(editingPresetId)
        || window.templateRegistry?.get(editingPresetId)?.preset;
      if (!existing) {
        closeMetaModal();
        return;
      }
      const copy = JSON.parse(JSON.stringify(existing));
      copy.meta = {
        ...(copy.meta || {}),
        name: nextName,
        title: nextName,
        description: nextDesc
      };
      await window.presetService.savePreset(copy);
      closeMetaModal();
      renderGrid();
    } catch (err) {
      alert(`could not update preset: ${err.message}`);
    } finally {
      if (saveMetaBtn) saveMetaBtn.disabled = false;
    }
  }

  if (saveMetaBtn) saveMetaBtn.addEventListener('click', saveMetaModal);
  if (cancelMetaBtn) cancelMetaBtn.addEventListener('click', closeMetaModal);
  if (closeMetaBtn) closeMetaBtn.addEventListener('click', closeMetaModal);
  if (metaModal) {
    metaModal.addEventListener('click', (e) => {
      if (e.target === metaModal) closeMetaModal();
    });
  }
  if (metaNameInput) {
    metaNameInput.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        saveMetaModal();
      }
    });
  }
  if (metaDescInput) {
    metaDescInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        saveMetaModal();
      }
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && metaModal && !metaModal.hidden) {
      closeMetaModal();
    }
  });

  function renderGrid() {
    if (!grid) return;



    communityMounted = false;
    syncCommunityToolbar();
    grid.innerHTML = '';

    const allTemplates = window.templateRegistry ? window.templateRegistry.getAll() : [];
    const filtered = allTemplates.filter((tpl) => {
      if (tpl.id === 'blank' || tpl.id === 'new_blank') return false;
      return currentFilter === 'featured' ? !isUserSavedPreset(tpl) : isUserSavedPreset(tpl);
    });

    if (currentFilter === 'saved' && filtered.length === 0) {
      const createCard = document.createElement('a');
      createCard.className = 'gallery-card new-preset-card';
      createCard.href = '/?preset=new_blank';
      createCard.innerHTML = '<div class="new-preset-icon">+</div><div class="new-preset-title">new preset</div>';
      grid.appendChild(createCard);
    }

    buildPreviewThumbnailMap(filtered);

    filtered.forEach((tpl) => {
      const isSaved = isUserSavedPreset(tpl);
      const thumbUrl = tpl.preset?.meta?.thumbnail || generatedThumbCache.get(tpl.id) || '';

      const wrap = document.createElement('div');
      wrap.className = 'gallery-card-wrap';

      const card = document.createElement('a');
      card.className = isSaved ? 'gallery-card is-user-preset' : 'gallery-card';
      card.href = `/?preset=${encodeURIComponent(tpl.id)}`;

      const preview = document.createElement('div');
      preview.className = 'gallery-card-preview';
      if (thumbUrl) {
        const img = document.createElement('img');
        img.className = 'gallery-card-thumb';
        img.src = thumbUrl;
        img.alt = `${tpl.name || tpl.id} preview`;
        img.loading = 'lazy';
        preview.appendChild(img);
      }

      const header = document.createElement('div');
      header.className = 'gallery-card-header';
      const titleEl = document.createElement('span');
      titleEl.className = 'gallery-card-title';
      titleEl.textContent = tpl.name || tpl.id;
      header.appendChild(titleEl);

      const descEl = document.createElement('div');
      descEl.className = 'gallery-card-desc';
      const fullDesc = tpl.tagline || tpl.preset?.meta?.description || 'custom audio & visual reel preset.';
      descEl.textContent = cardSummary(fullDesc);
      descEl.title = fullDesc;

      const footer = document.createElement('div');
      footer.className = 'gallery-card-footer';

      // what this project costs to store, and whether it still needs the machine it was built on -
      // the two facts that decide if opening it elsewhere works
      const mediaBadge = window.projectVault?.cardMediaBadge?.(tpl);
      if (mediaBadge) footer.appendChild(mediaBadge);

      const openLabel = document.createElement('span');
      openLabel.className = 'gallery-card-btn';
      openLabel.textContent = 'open in editor →';
      footer.appendChild(openLabel);

      card.append(preview, header, descEl, footer);
      wrap.appendChild(card);

      if (isSaved) {
        const hoverBar = document.createElement('div');
        hoverBar.className = 'gallery-hover-bar';

        const runVaultAction = async (action) => {
          const outcome = await action.run();
          if (outcome?.refresh) {
            generatedThumbCache.delete(tpl.id);
            renderGrid();
            renderStorageMeter();
          }
        };

        // ordered by use: the first four stay on the bar, the rest live behind the menu. publish is
        // the one cloud action worth surfacing; standalone has three local actions plus the menu.
        const actions = [];
        const vaultActions = window.projectVault?.cardActions?.(tpl) || [];
        actions.push({
          className: 'rename',
          label: 'edit details',
          title: 'rename or edit the description',
          handler: () => openMetaModal(tpl)
        });
        actions.push({
          className: 'duplicate',
          label: 'duplicate',
          title: 'create an editable copy of this preset',
          handler: async () => {
            try {
              await duplicateGalleryPreset(tpl, isSaved);
            } catch (err) {
              alert(`duplicate failed: ${err.message}`);
            }
          }
        });
        for (const action of vaultActions) {
          actions.push({
            className: action.className,
            label: action.label,
            title: action.title,
            handler: () => runVaultAction(action)
          });
        }
        actions.push({
          className: 'export',
          label: 'export',
          title: 'export project bundle or preset json',
          handler: () => exportGalleryPreset(tpl)
        });
        for (const action of vaultActions.filter((entry) => entry.className !== 'publish')) {
          actions.push({
            className: action.className,
            label: action.label,
            title: action.title,
            handler: () => runVaultAction(action)
          });
        }
        actions.push({
          className: 'delete',
          label: 'delete',
          title: 'delete saved preset',
          handler: async () => {
            const dialog = document.getElementById('deletePresetDialog');
            if (!dialog) return;
            dialog.dataset.presetId = tpl.id;
            dialog.showModal();
          }
        });

        const makeBtn = (action) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `hover-bar-btn ${action.className}`;
          btn.innerHTML = hoverBarIcon(action.className);
          btn.setAttribute('aria-label', action.label);
          if (action.title) btn.title = action.title;
          btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            action.handler(btn);
          });
          return btn;
        };

        const primary = actions.slice(0, 2);
        for (const action of primary) hoverBar.append(makeBtn(action));
        hoverBar.style.gridTemplateColumns = `auto auto 1fr auto`;

        const menu = document.createElement('div');
        menu.className = 'gallery-action-menu';
        menu.hidden = true;
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'more actions');

        const menuBtn = document.createElement('button');
        menuBtn.type = 'button';
        menuBtn.className = 'hover-bar-btn more';
        menuBtn.innerHTML = hoverBarIcon('more');
        menuBtn.title = 'more actions';
        menuBtn.setAttribute('aria-label', 'more actions');
        menuBtn.setAttribute('aria-haspopup', 'menu');
        menuBtn.setAttribute('aria-expanded', 'false');

        const closeMenu = () => {
          if (menu.hidden) return;
          menu.hidden = true;
          menuBtn.setAttribute('aria-expanded', 'false');
        };

        // the bar is transformed, blurred, and sits below the card in its own stacking context, so a
        // menu nested inside it can never paint over the card. the menu is a sibling of the bar and
        // anchors to the trigger's top edge, which keeps it above the card in every state.
        const positionMenu = () => {
          const wrapRect = wrap.getBoundingClientRect();
          const triggerRect = menuBtn.getBoundingClientRect();
          menu.style.bottom = `${Math.round(wrapRect.bottom - triggerRect.top + 6)}px`;
          menu.style.right = `${Math.max(0, Math.round(wrapRect.right - triggerRect.right))}px`;
        };

        for (const action of actions.slice(2)) {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = `gallery-action-item ${action.className}`;
          item.setAttribute('role', 'menuitem');
          item.innerHTML = `${hoverBarIcon(action.className)}<span></span>`;
          item.lastElementChild.textContent = action.label;
          if (action.title) item.title = action.title;
          item.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeMenu();
            action.handler(item);
          });
          menu.appendChild(item);
        }

        menuBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          const open = menu.hidden;
          if (open) positionMenu();
          menu.hidden = !open;
          menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
          if (open) menu.querySelector('button')?.focus();
        });

        menu.addEventListener('keydown', (event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          const items = Array.from(menu.querySelectorAll('button'));
          const index = items.indexOf(document.activeElement);
          const next = event.key === 'ArrowDown'
            ? (index + 1) % items.length
            : (index - 1 + items.length) % items.length;
          items[next]?.focus();
        });

        hoverBar.append(menuBtn);
        wrap.appendChild(hoverBar);
        wrap.appendChild(menu);
        wrap.addEventListener('mouseleave', closeMenu);
      }

      grid.appendChild(wrap);
    });
  }

  const deleteDialog = document.getElementById('deletePresetDialog');
  document.getElementById('closeDeletePresetBtn')?.addEventListener('click', () => deleteDialog?.close());
  document.getElementById('cancelDeletePresetBtn')?.addEventListener('click', () => deleteDialog?.close());
  document.getElementById('confirmDeletePresetBtn')?.addEventListener('click', async () => {
    const presetId = deleteDialog?.dataset.presetId;
    if (!presetId || !window.presetService) return;
    deleteDialog.close();
    await window.presetService.deletePreset(presetId);
    generatedThumbCache.delete(presetId);
    renderGrid();
  });

  if (importInput) {
    importInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file || !window.presetService) return;
      try {
        await window.presetService.importPresetFile(file);
        switchToSavedTab();
      } catch (err) {
        alert(`Import failed: ${err.message}`);
      } finally {
        importInput.value = '';
      }
    });
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      currentFilter = tab.dataset.filter;
      // the detail sheet and its shareable URL only exist on the community tab
      if (currentFilter !== 'community') {
        const url = new URL(location.href);
        url.searchParams.delete('template');
        history.replaceState(null, '', `${url.pathname}${url.search}`);
      }
      renderGrid();
    });
  });

  if (window.presetService) {
    window.presetService.onPresetsChange(() => renderGrid());
    window.addEventListener('focus', () => {
      window.presetService.syncWithBackend().catch(() => { });
    });
  }

  async function importOpenedElectronFile(payload) {
    if (!payload || !payload.bytes || !window.presetService) return;
    const ext = String(payload.ext || '').toLowerCase();
    if (ext !== '.json' && ext !== '.zip') return;
    try {
      const file = new File([payload.bytes], payload.name || `import${ext}`, {
        type: payload.mimeType || 'application/octet-stream'
      });
      const imported = await window.presetService.importPresetFile(file);
      if (imported?.id) {
        window.location.href = `/?preset=${encodeURIComponent(imported.id)}`;
      }
    } catch (err) {
      alert(`Import failed: ${err.message}`);
    }
  }

  if (window.electronAPI?.isElectron) {
    window.electronAPI.consumePendingFiles(['.json', '.zip'])
      .then((files) => {
        if (Array.isArray(files) && files.length > 0) {
          return importOpenedElectronFile(files[0]);
        }
      })
      .catch(() => { });
    window.electronAPI.onOpenFile((payload) => {
      importOpenedElectronFile(payload);
    });
  }

  /**
   * The account storage meter is a vault surface: it needs an endpoint that knows what is stored
   * outside this machine. Without a vault there is nothing to meter.
   */
  function renderStorageMeter() {
    window.projectVault?.renderStorageMeter?.();
  }

  // a shared link or a browser reload should land on the tab it names
  const rawInitialTab = new URLSearchParams(location.search).get('tab');
  const initialTab = rawInitialTab === 'templates' ? 'featured' : rawInitialTab;
  if (initialTab && ['featured', 'saved', 'community'].includes(initialTab)) {
    currentFilter = initialTab;
    tabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.filter === initialTab));
  }

  renderGrid();
  renderStorageMeter();
})();
