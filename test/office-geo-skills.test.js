'use strict';
/* MARKETING SKILLS (owner request 29.11): GEO + best-time-to-post.
   The robots.txt/llms.txt already PROMISE a live sitemap and product pages —
   these tests lock that the promise is DELIVERED: /sitemap.xml lists real
   styles, /store/product/:id serves an indexable page with valid Product
   JSON-LD + OG (public data only — cost never appears), the storefront
   carries ClothingStore JSON-LD, and فهمي's GEO audit + posting skill are
   owner-only with honest Arabic output. */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');

test('GEO + posting skills: sitemap/product pages live, schema valid, owner-only skills', async () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.js'), 'utf8');
  assert.ok(uiSrc.includes('officeFahmyGeoModal') && uiSrc.includes('officeFahmyPostingModal'), 'the skill buttons must exist');
  assert.ok(uiSrc.includes('مهارة الظهور في جوجل والـAI'), 'the GEO skill is visible to the owner');
  assert.ok(uiSrc.includes('officeFahmyFinanceModal'), 'the finance skill stays alongside');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-geo-'));
  const dbPath = path.join(tmpDir, 'geo.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);

  const PORT = 3103;
  const BASE = `http://127.0.0.1:${PORT}`;
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MAVI_OPENROUTER_ENABLED: '0', MAVI_GEO_WATCH: '0' },
    stdio: ['ignore', fs.openSync('/tmp/geo-test-server.log', 'a'), fs.openSync('/tmp/geo-test-server.log', 'a')],
  });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('server did not start')), 20000);
      const poll = async () => {
        try { const r = await fetch(`${BASE}/store/`); if (r.status < 502) return resolve(); } catch (_) {}
        setTimeout(poll, 250);
      };
      poll();
    });
    const login = async (email, password) => {
      const r = await fetch(`${BASE}/api/admin/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      assert.strictEqual(r.status, 200);
      return (await r.json()).token;
    };
    const ownerT = await login('owner@mavi.eg', 'mavi-owner');
    const staffT = await login('staff@mavi.eg', 'mavi-staff');

    // 1) the sitemap robots.txt promises is REAL and lists live styles
    const sm = await fetch(`${BASE}/sitemap.xml`);
    assert.strictEqual(sm.status, 200);
    const smText = await sm.text();
    assert.ok(smText.includes('<urlset'), 'valid sitemap XML');
    assert.ok(smText.includes('/store/'), 'storefront in the sitemap');
    assert.ok(smText.includes('/store/product/DR-11'), 'a live style in the sitemap');
    const styleCount = smText.match(/\/store\/product\//g).length;
    assert.ok(styleCount >= 6, 'all active made styles listed, got: ' + styleCount);
    assert.ok(!smText.includes('cost'), 'no cost leaks into the sitemap');

    // 2) a real indexable product page with valid Product JSON-LD
    const prod = await fetch(`${BASE}/store/product/DR-11`);
    assert.strictEqual(prod.status, 200);
    const prodText = await prod.text();
    assert.ok(prodText.includes('property="og:image"'), 'OG image present');
    const graphOf = (doc) => Array.isArray(doc['@graph']) ? doc['@graph'] : [doc];
    const ldBlocks = [...prodText.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => graphOf(JSON.parse(m[1])));
    const productLd = ldBlocks.find(d => d['@type'] === 'Product');
    assert.ok(productLd, 'Product JSON-LD parses');
    assert.strictEqual(productLd.offers.priceCurrency, 'EGP');
    assert.strictEqual(Number(productLd.offers.price), 2100, 'the real price rides along');
    assert.ok(productLd.image[0].includes('/api/catalogue/images/') || productLd.image[0].includes('/brand/'), 'an image URL is present');
    assert.ok(ldBlocks.find(d => d['@type'] === 'BreadcrumbList'), 'breadcrumb schema');
    assert.strictEqual(productLd.offers.availability, 'https://schema.org/MadeToOrder', 'honest made-to-order availability');
    assert.ok(!prodText.includes('cost'), 'no cost leaks into the product page');
    const missing = await fetch(`${BASE}/store/product/NOPE-404`);
    assert.strictEqual(missing.status, 404, 'unknown styles 404 honestly');

    // 3) the storefront carries ClothingStore JSON-LD (both preview and prod paths)
    const store = await fetch(`${BASE}/store/`);
    assert.strictEqual(store.status, 200);
    const storeText = await store.text();
    const storeGraph = [...storeText.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => graphOf(JSON.parse(m[1])));
    const storeEntity = storeGraph.find(d => d['@type'] === 'ClothingStore');
    assert.ok(storeEntity, 'ClothingStore schema on the storefront');
    assert.ok((storeEntity['@id'] || '').endsWith('/store/#store'), 'the store entity @id matches what product pages reference');
    assert.ok((storeEntity.makesOffer || []).length >= 5, 'the storefront schema lists real offers');
    const typeSet = storeGraph.map(d => d['@type']);
    assert.ok(typeSet.includes('FAQPage'), 'FAQ schema survives (AI engines love Q&A)');
    assert.ok(typeSet.includes('Organization') && typeSet.includes('WebSite'), 'brand + site entities survive the injection');
    const orgEntity = storeGraph.find(d => d['@type'] === 'Organization');
    assert.ok((orgEntity.sameAs || []).some(u => u.includes('google.com/maps?cid=')), 'the Google Business Profile ("Mavi Brand") is linked from the Organization entity');
    assert.strictEqual(orgEntity.alternateName, 'Mavi Brand', 'the Maps listing name rides along as alternateName');
    assert.ok(storeEntity.sameAs.some(u => u.includes('google.com/maps?cid=')), 'the store entity links the GBP too');

    // 4) فهمي's GEO audit: owner-only, honest score
    const geoStaff = await fetch(`${BASE}/api/admin/office/fahmy/skill/geo`, { headers: { 'X-Mavi-Token': staffT } });
    assert.strictEqual(geoStaff.status, 403, 'staff must never run the GEO audit');
    const geo = await fetch(`${BASE}/api/admin/office/fahmy/skill/geo`, { headers: { 'X-Mavi-Token': ownerT } });
    assert.strictEqual(geo.status, 200);
    const { audit } = await geo.json();
    assert.ok(audit.score >= 60, 'with the GEO stack live the score is healthy: ' + audit.score);
    assert.ok(audit.checks.every(c => typeof c.ok === 'boolean' && c.label_ar), 'every check is honest and Arabic');
    const sitemapCheck = audit.checks.find(c => c.id === 'sitemap');
    assert.strictEqual(sitemapCheck.ok, true, 'the sitemap check passes now');
    const productCheck = audit.checks.find(c => c.id === 'product');
    assert.strictEqual(productCheck.ok, true, 'the product-schema check passes now');
    const gbpCheck = audit.checks.find(c => c.id === 'gbp');
    assert.ok(gbpCheck, 'the Google Business Profile check is part of the GEO audit');
    assert.strictEqual(gbpCheck.ok, true, 'the Mavi Brand GBP is linked from the storefront JSON-LD');

    // 5) best-time-to-post skill: real weekday/channel rhythm, owner-only
    const postStaff = await fetch(`${BASE}/api/admin/office/fahmy/skill/posting`, { headers: { 'X-Mavi-Token': staffT } });
    assert.strictEqual(postStaff.status, 403);
    const post = await fetch(`${BASE}/api/admin/office/fahmy/skill/posting`, { headers: { 'X-Mavi-Token': ownerT } });
    assert.strictEqual(post.status, 200);
    const { posting } = await post.json();
    assert.strictEqual(posting.days.length, 7, 'all seven weekdays covered');
    assert.ok(posting.channels.length >= 1, 'real channel rhythm');
    assert.ok(posting.advice.length >= 1 && posting.advice.some(x => x.includes('انشري')), 'plain-Arabic posting advice');
    assert.ok(posting.advice.some(x => x.includes('خرائط جوجل')), 'the Google Business Profile is part of the publishing rhythm');

    // 6) GEO WATCHER: فهمي watches automatically and PUSHES problems + fix plan
    const api2 = (method, p2, token) => fetch(`${BASE}/api/admin/office${p2}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-Mavi-Token': token },
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    });
    const today3 = await (await api2('GET', '/fahmy/today', ownerT)).json();
    assert.ok('geo_watch' in today3, 'today exposes the watcher state');

    // healthy pages → the first scan records ALL OK (no false alarms)
    const scan1 = await api2('POST', '/fahmy/geo/scan', ownerT);
    assert.strictEqual(scan1.status, 200, scan1.status !== 200 ? await scan1.clone().text() : 'scan works');
    const s1b = await scan1.json();
    assert.strictEqual(s1b.geo_watch.all_ok, true, 'healthy pages produce no false alarm');
    assert.strictEqual(s1b.geo_watch.is_new, 0, 'no problem = nothing to push');
    assert.strictEqual(s1b.audit.score, 100, 'the live stack scores full marks: ' + s1b.audit.score);

    // a page breaks (styles vanish) → the watcher CATCHES it and PUSHES the fix plan
    const Database2 = require('better-sqlite3');
    const db2 = new Database2(dbPath);
    db2.prepare("UPDATE styles SET active = 0").run();
    db2.close();
    const scan2 = await api2('POST', '/fahmy/geo/scan', ownerT);
    const s2b = await scan2.json();
    assert.strictEqual(s2b.geo_watch.all_ok, false, 'the watcher catches the breakage');
    assert.strictEqual(s2b.geo_watch.is_new, 1, 'a new problem is flagged UNREAD for her');
    assert.ok(s2b.geo_watch.problems.length >= 1, 'problems carry the fix plan');
    assert.ok(s2b.geo_watch.problems.every(p => p.fix_ar && p.label_ar), 'every problem has an Arabic fix');

    // today pushes it immediately; staff never touches any of it
    const today4 = await (await api2('GET', '/fahmy/today', ownerT)).json();
    assert.strictEqual(today4.geo_watch.is_new, 1, 'the unread problem rides on today');
    const readStaff = await api2('POST', '/fahmy/geo/read', staffT);
    assert.strictEqual(readStaff.status, 403, 'staff never marks watcher alerts');
    const scanStaff = await api2('POST', '/fahmy/geo/scan', staffT);
    assert.strictEqual(scanStaff.status, 403, 'staff never forces scans');

    // she opens the report → the alert is marked seen
    const read1 = await api2('POST', '/fahmy/geo/read', ownerT);
    const r1b = await read1.json();
    assert.strictEqual(r1b.geo_watch.is_new, 0, 'opening the report clears the alert');
    const today5 = await (await api2('GET', '/fahmy/today', ownerT)).json();
    assert.strictEqual(today5.geo_watch.is_new, 0, 'today stops pushing after she saw it');
  } finally {
    child.kill('SIGKILL');
  }

  console.log('GEO-SKILLS-OK');
});
