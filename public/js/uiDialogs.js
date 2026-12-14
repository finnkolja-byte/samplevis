(() => {
  const targets = new Set(['templateDetailDialog', 'saasAccountModal', 'saasVizReportDialog', 'presetErrorModal']);
  const pointerStarts = new WeakMap();

  const enhance = (dialog) => {
    if (!targets.has(dialog.id)) return;
    dialog.setAttribute('closedby', 'any');
    if ('closedBy' in HTMLDialogElement.prototype) return;
    dialog.addEventListener('pointerdown', (event) => {
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      pointerStarts.set(dialog, inside ? null : { x: event.clientX, y: event.clientY });
    });
    dialog.addEventListener('pointerup', (event) => {
      const start = pointerStarts.get(dialog);
      pointerStarts.delete(dialog);
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return;
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside && dialog.open) dialog.close();
    });
  };

  document.querySelectorAll('dialog').forEach(enhance);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches('dialog')) enhance(node);
        node.querySelectorAll('dialog').forEach(enhance);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
