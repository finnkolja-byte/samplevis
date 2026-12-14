// the gallery can be the only page a visitor opens, so an earlier studio preview must not leave its
// indexeddb namespace behind just because the studio never booted again. this pins the sweep itself
// and the gallery's call into it.

const fs = require('fs');
const path = require('path');
const { PREVIEW_NAMESPACE, pruneTemplatePreviews } = require('../public/js/services/templatePreviewCache.js');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

function makeStore(ids) {
  const deleted = [];
  return {
    deleted,
    async listPresetIds() { return ids; },
    async deletePresetData(id) { deleted.push(id); }
  };
}

(async () => {
  // --- the sweep ---
  const store = makeStore(['Preset00001', `${PREVIEW_NAMESPACE}tpl_a`, 'default', `${PREVIEW_NAMESPACE}tpl_b`]);
  const swept = await pruneTemplatePreviews({ store });
  check('gallery load sweeps every preview namespace', swept.removed, [`${PREVIEW_NAMESPACE}tpl_a`, `${PREVIEW_NAMESPACE}tpl_b`]);
  check('only preview namespaces are deleted', store.deleted, [`${PREVIEW_NAMESPACE}tpl_a`, `${PREVIEW_NAMESPACE}tpl_b`]);
  check('a saved project is never touched', store.deleted.includes('Preset00001'), false);
  check('the default namespace is never touched', store.deleted.includes('default'), false);

  // the studio passes the preview it is opening, the gallery has nothing to keep
  const kept = makeStore([`${PREVIEW_NAMESPACE}tpl_a`, `${PREVIEW_NAMESPACE}tpl_b`]);
  const result = await pruneTemplatePreviews({ keepTemplateId: 'tpl_a', store: kept });
  check('the active preview survives an open', result.removed, [`${PREVIEW_NAMESPACE}tpl_b`]);
  check('the kept namespace is not deleted', kept.deleted.includes(`${PREVIEW_NAMESPACE}tpl_a`), false);

  // --- it can never break a page load ---
  check('a store without the api is a no-op', (await pruneTemplatePreviews({ store: {} })).removed, []);
  const broken = {
    async listPresetIds() { throw new Error('database unavailable'); },
    async deletePresetData() {}
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    check('a read failure is swallowed', (await pruneTemplatePreviews({ store: broken })).removed, []);
  } finally {
    console.warn = warn;
  }

  // --- the gallery path actually calls it ---
  const galleryJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'gallery.js'), 'utf8');
  check('gallery.js names the preview sweep', galleryJs.includes('pruneTemplatePreviews'), true);
  check('the call is fire and forget', /\.then\(\(\) => window\.projectVault\?\.pruneTemplatePreviews\?\.\(\)\)/.test(galleryJs), true);

  const galleryHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'gallery.html'), 'utf8');
  const helperAt = galleryHtml.indexOf('/js/services/templatePreviewCache.js');
  check('gallery.html loads the helper', helperAt > -1, true);
  check('the helper loads before the gallery script', helperAt < galleryHtml.indexOf('/js/gallery.js'), true);

  // the solid stand-in for load order: the studio page carries the helper before any page script can
  // ask for a sweep. cloud scripts are absent in a scoped standalone build, so they cannot be required
  // here without failing that build's own test run.
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const indexHelperAt = indexHtml.indexOf('/js/services/templatePreviewCache.js');
  check('the studio loads the helper too', indexHelperAt > -1, true);
  check('the studio helper loads before the app script', indexHelperAt < indexHtml.indexOf('/js/app.js'), true);

  console.log(failures === 0 ? '\ntemplate preview cache: all checks passed' : `\ntemplate preview cache: ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error('template preview cache: crashed', err);
  process.exit(1);
});
