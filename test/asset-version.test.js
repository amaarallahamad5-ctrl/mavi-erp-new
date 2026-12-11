'use strict';
// Content-hashed asset versions (src/asset-version.js): every html response
// must ship `?v=<hash of the file's current bytes>` instead of the
// hand-written disk tag, and untagged local JS/CSS must gain a tag too —
// otherwise an edited file can be paired with a stale cached copy and the
// shell dies before boot() (the broken-storefront report of 11.12).
const assert = require('assert');
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { stampAssetVersions } = require('../src/asset-version');

const ROOT = path.join(__dirname, '..');
const hash = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex').slice(0, 12);

function assertStamped(html, relAsset, label) {
  const url = '/' + relAsset.replace(/\\/g, '/');
  assert(html.includes(`${url}?v=${hash('public/' + relAsset)}`),
    `${label}: ${url} must carry the content hash of the file on disk`);
}

// 1. The store shell on disk still carries the hand-written tags...
const storeDisk = fs.readFileSync(path.join(ROOT, 'public', 'store', 'index.html'), 'utf8');
assert(/\?v=deposit-correction2/.test(storeDisk), 'the disk tag is untouched — tests and git history read it');
// 2. ...and the stamped copy swaps every one of them for a content hash.
const storeStamped = stampAssetVersions(storeDisk);
assertStamped(storeStamped, path.join('store', 'custom.js'), 'store');
assertStamped(storeStamped, path.join('store', 'elegance.css'), 'store');
assertStamped(storeStamped, 'mavi-i18n.js', 'store');
assertStamped(storeStamped, path.join('assets', 'fonts', 'noto-kufi-arabic.css'), 'store');
assert(!storeStamped.includes('?v=deposit-correction2'), 'no hand-written tag may ship');
assert(!storeStamped.includes('?v=elegance2'), 'no hand-written tag may ship');
// 3. Untagged local JS/CSS gains a content hash (a versionless URL is a
//    stale-cache key waiting to happen).
assertStamped(storeStamped, path.join('store', 'reviews.js'), 'store');
assertStamped(storeStamped, path.join('store', 'analytics-consent.js'), 'store');
assertStamped(storeStamped, 'web-alerts.js', 'store');
// 4. The self-heal watchdog ships with the shell.
assert(storeStamped.includes('mavi_boot_retry'), 'the storefront carries the boot watchdog');
// 5. Admin shell stamped the same way.
const adminStamped = stampAssetVersions(fs.readFileSync(path.join(ROOT, 'public', 'admin', 'index.html'), 'utf8'));
assertStamped(adminStamped, path.join('admin', 'office.js'), 'admin');
assertStamped(adminStamped, 'web-alerts.js', 'admin');
assert(!/office\.js\?v=office3/.test(adminStamped), 'admin ships hashes, not hand-written tags');
// 6. What must NOT change: external URLs, files we do not own, plain links,
//    inline script strings (no src=/href= attribute) and extra query params.
const sample = '<a href="https://cdn.example/x.js?v=1">e</a>' +
  '<link rel="x" href="/missing-asset.js?v=9">' +
  '<a href="/store/blog">blog</a>' +
  '<script>var u="/store/custom.js?v=inline-string";</script>' +
  '<script src="/store/custom.js?v=old&keep=1"></script>';
const out = stampAssetVersions(sample);
assert(out.includes('https://cdn.example/x.js?v=1'), 'external URLs are never touched');
assert(out.includes('/missing-asset.js?v=9'), 'unknown files keep their tag');
assert(out.includes('href="/store/blog"'), 'page links never gain a version');
assert(out.includes('"/store/custom.js?v=inline-string"'), 'inline script strings are not attributes');
assert(out.includes(`/store/custom.js?v=${hash('public/store/custom.js')}&keep=1`), 'extra query params survive');
// 7. Idempotent: stamping twice is the same as stamping once.
assert.equal(stampAssetVersions(out), out, 'stamping is idempotent');

// 8. Live: the route the world actually hits serves stamped html.
const rows = [{ id: 'DRESS1', name: 'زمرد' }];
const db = {
  get: () => null,
  all: (sql) => (sql.includes('SELECT id,name,price,sale_price FROM styles') ? rows : []),
};
const app = express();
app.use(require('../src/store-search-pages')(db));
const server = app.listen(0, '127.0.0.1', async () => {
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const res = await fetch(base + '/store/');
    const html = await res.text();
    assert.equal(res.status, 200);
    assert(html.includes(`/store/custom.js?v=${hash('public/store/custom.js')}`), 'live /store/ ships the hashed store script');
    assert(html.includes(`/store/reviews.js?v=${hash('public/store/reviews.js')}`), 'live /store/ versions the previously versionless script');
    assert(!html.includes('?v=deposit-correction2'), 'live /store/ carries no hand-written tag');
    assert(html.includes('mavi_boot_retry'), 'live /store/ carries the boot watchdog');
    assert(html.includes('boot();'), 'the interactive shell is still in the page');
    // page()-built pages (blog, product, ...) are stamped the same way.
    const blog = await (await fetch(base + '/store/blog')).text();
    assert(blog.includes(`/assets/fonts/noto-kufi-arabic.css?v=${hash('public/assets/fonts/noto-kufi-arabic.css')}`), 'live /store/blog ships the hashed stylesheet');
    assert(blog.includes(`/store/analytics-consent.js?v=${hash('public/store/analytics-consent.js')}`), 'live server pages version their script');
    assert(!blog.includes('?v=nka1'), 'live /store/blog carries no hand-written tag');
    console.log('PASS: content-hashed asset versions on disk, stamped admin shell and live pages');
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
