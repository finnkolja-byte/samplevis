// Sweeps the throwaway indexeddb namespaces a community template preview leaves behind.
//
// The preview hydrates real bytes into the media store, so without a sweep every "try in studio"
// costs storage forever. This lives outside the cloud client because the gallery can be the only
// page a visitor opens: it has no vault bridge, so the shared page needs a seam it can call, and the
// cloud client publishes this same function there when it loads.

(function () {
  'use strict';

  const PREVIEW_NAMESPACE = '__preview_';

  /**
   * Deletes every `__preview_*` namespace except the one named by `keepTemplateId`.
   *
   * Declares a failure instead of throwing: cache hygiene must never abort a page load or a preview.
   */
  async function pruneTemplatePreviews({ keepTemplateId = null, store = null } = {}) {
    const bundle = store || (typeof window !== 'undefined' ? window.projectBundleService : null);
    if (!bundle?.listPresetIds || !bundle?.deletePresetData) return { removed: [] };

    const keep = keepTemplateId ? `${PREVIEW_NAMESPACE}${keepTemplateId}` : null;
    try {
      const ids = await bundle.listPresetIds();
      const removed = [];
      for (const id of ids) {
        if (typeof id !== 'string' || !id.startsWith(PREVIEW_NAMESPACE) || id === keep) continue;
        await bundle.deletePresetData(id);
        removed.push(id);
      }
      return { removed };
    } catch (err) {
      console.warn('[community] preview cleanup skipped', err);
      return { removed: [] };
    }
  }

  const api = { PREVIEW_NAMESPACE, pruneTemplatePreviews };
  if (typeof window !== 'undefined') window.templatePreviewCache = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
