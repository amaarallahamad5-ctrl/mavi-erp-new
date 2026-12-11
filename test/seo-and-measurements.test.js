'use strict';
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const Database = require('better-sqlite3');

const root = path.join(__dirname, '..');
const dbPath = path.join(root, 'data', 'seo-measurements-test.db');
const port = 3391;
const base = `http://127.0.0.1:${port}`;

for (const s of ['', '-wal', '-shm']) fs.rmSync(dbPath + s, { force: true });

(async () => {
  // 1. Verify additive shoulder migration preserves legacy database rows.
  const seed = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: root, env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' }, encoding: 'utf8'
  });
  assert.equal(seed.status, 0, seed.stderr);
  const legacyDb = new Database(dbPath);
  legacyDb.pragma('foreign_keys = OFF');
  legacyDb.exec('ALTER TABLE measurements DROP COLUMN shoulder;');
  const beforeRow = legacyDb.prepare('SELECT customer_id, waist, hip, bust, length, sleeve, arm FROM measurements ORDER BY customer_id LIMIT 1').get();
  legacyDb.close();

  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath, SHOW_OTP: '0', AUTO_SEED: '0' },
    stdio: 'ignore'
  });
  try {
    for (let i = 0; i < 60; i++) {
      try { await fetch(base + '/healthz'); break; }
      catch { await new Promise(r => setTimeout(r, 100)); }
    }

    // Migration kept legacy measurements intact and added nullable shoulder column.
    const migratedDb = new Database(dbPath, { readonly: true });
    const cols = migratedDb.pragma('table_info(measurements)').map(c => c.name);
    assert(cols.includes('shoulder'), 'shoulder column missing after migration');
    const afterRow = migratedDb.prepare('SELECT customer_id, waist, hip, bust, length, sleeve, arm, shoulder FROM measurements WHERE customer_id = ?').get(beforeRow.customer_id);
    assert.deepEqual(
      { customer_id: afterRow.customer_id, waist: afterRow.waist, hip: afterRow.hip, bust: afterRow.bust, length: afterRow.length, sleeve: afterRow.sleeve, arm: afterRow.arm },
      beforeRow
    );
    assert.equal(afterRow.shoulder, null);
    migratedDb.close();

    // 2. Verify robots.txt, llms.txt, static OG/WebP/video assets & CSP.
    const robots = await (await fetch(base + '/robots.txt')).text();
    assert(robots.includes('Disallow: /admin/'));
    assert(robots.includes('Disallow: /api/'));
    assert(robots.includes('Allow: /api/catalogue/images/'));
    assert(robots.includes('Allow: /api/store/catalogue$'));
    assert(robots.includes('Allow: /api/store/collections$'));
    assert(robots.includes('Allow: /api/store/reviews$'));
    assert(robots.includes('Sitemap: https://'));

    const llmsRes = await fetch(base + '/llms.txt');
    assert.equal(llmsRes.status, 200);
    const llms = await llmsRes.text();
    assert(llms.includes('# MAVI'));
    assert(!llms.includes('ماڤي'));
    assert(llms.includes('/store/custom-design'));
    assert(llms.includes('/store/returns'));

    const ogRes = await fetch(base + '/brand/og-cover.jpg');
    assert.equal(ogRes.status, 200);
    assert(ogRes.headers.get('content-type').includes('image/jpeg'));

    const emblemWebp = await fetch(base + '/brand/emblem_small.webp');
    assert.equal(emblemWebp.status, 200);
    assert(emblemWebp.headers.get('content-type').includes('image/webp'));

    const videoRes = await fetch(base + '/brand/measurements-guide.mp4', { method: 'HEAD' });
    assert.equal(videoRes.status, 200);
    assert(Number(videoRes.headers.get('content-length')) > 100000);

    // 3. Verify sitemap.xml dynamically lists seeded made styles and zero bogus ?lang=en links.
    const sitemapRes = await fetch(base + '/sitemap.xml');
    assert.equal(sitemapRes.status, 200);
    const sitemap = await sitemapRes.text();
    assert(sitemap.includes('/store/custom-design'));
    assert(sitemap.includes('/store/returns'));
    assert(sitemap.includes('/store/product/SK-01'));
    assert(sitemap.includes('/store/product/DR-11'));
    assert(!sitemap.includes('DRESS1'));
    assert(!sitemap.includes('?lang=en'));

    // 3b. Trailing-slash hygiene: the SAME page must never answer at two URLs.
    //     `/store/product/X/` 301s to the canonical no-slash URL (query kept),
    //     while `/store/` — which IS canonical — keeps serving 200.
    const slashProd = await fetch(base + '/store/product/SK-01/', { redirect: 'manual' });
    assert.equal(slashProd.status, 301, 'trailing-slash product URL must 301');
    assert.equal(slashProd.headers.get('location'), '/store/product/SK-01');
    const slashQ = await fetch(base + '/store/returns/?from=guide', { redirect: 'manual' });
    assert.equal(slashQ.status, 301, 'trailing-slash with query must 301');
    assert.equal(slashQ.headers.get('location'), '/store/returns?from=guide');
    const canonicalHome = await fetch(base + '/store/', { redirect: 'manual' });
    assert.equal(canonicalHome.status, 200, '/store/ (canonical) must NOT redirect');
    const canonicalProd = await fetch(base + '/store/product/SK-01');
    assert.equal(canonicalProd.status, 200, 'the no-slash product URL still renders');

    // 4. Verify storefront HTML metadata, JSON-LD, video embed, CSP media-src, and no fbq.
    const storeRes = await fetch(base + '/store/');
    assert.equal(storeRes.status, 200);
    assert(storeRes.headers.get('content-security-policy').includes("media-src 'self'"));
    const storeHtml = await storeRes.text();
    assert(!storeHtml.includes('ماڤي'));
    assert(!storeHtml.includes('fbq'));
    assert(storeHtml.includes('/brand/og-cover.jpg'));
    assert(storeHtml.includes('summary_large_image'));
    assert(storeHtml.includes('/brand/measurements-guide.mp4'));
    assert(storeHtml.includes('m_shoulder') || storeHtml.includes("['shoulder',tr('shoulder_width')]"));
    const storeLdMatch = storeHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert(storeLdMatch, 'missing store JSON-LD');
    const storeLd = JSON.parse(storeLdMatch[1]);
    const types = storeLd['@graph'].map(n => n['@type']);
    assert(types.includes('ClothingStore') && types.includes('FAQPage') && types.includes('HowTo') && types.includes('VideoObject'));
    // Local-entity contract (owner 10.12: ربط بروفايل جوجل): the Google Business
    // Profile must be a sameAs of the brand entities, the NAP city is Giza
    // (owner-stated), and the real service hours are 10:00–22:00 daily —
    // mirroring the profile so Google sees one consistent entity.
    const gbpUrl = 'https://www.google.com/maps?cid=302711004459660971';
    const brandEntities = storeLd['@graph'].filter(n => n['@type'] === 'ClothingStore' || n['@type'] === 'Organization');
    assert(brandEntities.length >= 2, 'brand + local store entities exist');
    for (const e of brandEntities) {
      assert(Array.isArray(e.sameAs) && e.sameAs.includes(gbpUrl), e['@type'] + ' must reference the Google Business Profile');
    }
    const gbpStoreNode = storeLd['@graph'].find(n => n['@type'] === 'ClothingStore');
    assert.strictEqual(gbpStoreNode.address.addressLocality, 'Giza', 'NAP city must be Giza (matches the GBP service area)');
    const gbpHours = gbpStoreNode.openingHoursSpecification;
    assert(gbpHours && gbpHours.length === 1 && String(gbpHours[0].opens) === '10:00' && String(gbpHours[0].closes) === '22:00',
      'opening hours must mirror the profile: daily 10:00–22:00');
    assert.strictEqual(gbpStoreNode.alternateName, 'Mavi Brand', 'store entity must carry the GBP listing name (فهمي GEO audit locks this)');
    const howTo = storeLd['@graph'].find(n => n['@type'] === 'HowTo');
    assert.equal(howTo.step.length, 7);
    assert(howTo.step.some(s => s.name.includes('عرض الكتف')));

    // GSC regression ("22 invalid items"): every Product entity on the home
    // page must be a complete rich-result candidate — url, brand, image and
    // an offer with price/currency/availability — wherever it sits in the graph.
    const homeProducts = [];
    (function walkLd(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walkLd);
      if (n['@type'] === 'Product') homeProducts.push(n);
      Object.values(n).forEach(walkLd);
    })(storeLd);
    assert(homeProducts.length >= 1, 'home page must expose Product entities');
    for (const p of homeProducts) {
      assert(p.name && p.sku, 'product missing name/sku');
      assert(p.url, `product ${p.sku} missing url`);
      assert(p.brand && p.brand.name, `product ${p.sku} missing brand`);
      assert(Array.isArray(p.image) && p.image.length && p.image[0], `product ${p.sku} missing image`);
      const o = p.offers;
      assert(o && o['@type'] === 'Offer', `product ${p.sku} missing offers`);
      assert(typeof o.price === 'number' && o.price > 0, `product ${p.sku} missing price`);
      assert.strictEqual(o.priceCurrency, 'EGP', `product ${p.sku} missing priceCurrency`);
      assert(o.availability, `product ${p.sku} missing availability`);
    }

    // Every Offer in the graph — inner (Product.offers) AND the outer
    // makesOffer wrapper — must carry the full field set GSC renders:
    // missing availability/seller/priceValidUntil on the wrapper showed up
    // as incomplete-field warnings in Search Console.
    const homeOffers = [];
    (function walkOffers(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walkOffers);
      if (n['@type'] === 'Offer') homeOffers.push(n);
      Object.values(n).forEach(walkOffers);
    })(storeLd);
    assert(homeOffers.length >= homeProducts.length, 'expected both offer levels');
    for (const o of homeOffers) {
      assert(typeof o.price === 'number' && o.price > 0, 'offer missing price');
      assert.strictEqual(o.priceCurrency, 'EGP', 'offer missing priceCurrency');
      assert(o.url && o.url.startsWith('https://'), 'offer missing url');
      assert(o.availability, 'offer missing availability');
      assert(o.itemCondition, 'offer missing itemCondition');
      assert(o.priceValidUntil, 'offer missing priceValidUntil');
      assert(o.seller && o.seller['@id'], 'offer missing seller');
      if ('itemOffered' in o) assert(o.itemOffered && o.itemOffered['@type'] === 'Product', 'outer offer bad itemOffered');
    }
    // The GEO wrapper level must exist too: ClothingStore.makesOffer carries
    // one complete offer per product (this is what AI engines read).
    const storeNode = (storeLd['@graph'] || []).find((n) => n && n['@type'] === 'ClothingStore');
    assert(storeNode && Array.isArray(storeNode.makesOffer) && storeNode.makesOffer.length === homeProducts.length,
      'ClothingStore.makesOffer must wrap every product');

    // 5. Verify /store/custom-design and /store/returns JSON-LD and content.
    for (const p of ['/store/custom-design', '/store/returns']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200);
      const html = await r.text();
      assert(!html.includes('ماڤي'));
      assert(html.includes('/brand/og-cover.jpg'));
      const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      assert(m, `missing JSON-LD on ${p}`);
      JSON.parse(m[1]);
    }
    const cdHtml = await (await fetch(base + '/store/custom-design')).text();
    assert(cdHtml.includes('عرض الكتف'));
    assert(cdHtml.includes('/brand/measurements-guide.mp4'));
    assert(cdHtml.includes('preload="none"'));

    // 6. Verify /api/store/me/measurements saves and returns shoulder + keeps legacy compatibility.
    const loginRes = await fetch(base + '/api/store/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '01012345678', password: 'mavi1234' })
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    const putMeas = await fetch(base + '/api/store/me/measurements', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ waist: 88, hip: 102, bust: 96, shoulder: 41, length: 142, sleeve: 59, arm: 31 })
    });
    assert.equal(putMeas.status, 200);
    const measJson = await putMeas.json();
    assert.equal(measJson.measurements.shoulder, 41);

    const badShoulder = await fetch(base + '/api/store/me/measurements', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ waist: 88, hip: 102, bust: 96, shoulder: 10, length: 142 })
    });
    assert.equal(badShoulder.status, 400);

    console.log('PASS: SEO, llms.txt, dynamic sitemap, JSON-LD, OG cover, WebP/video assets, and shoulder measurement tests all passed!');
  } finally {
    child.kill();
    /* Windows: the child's SQLite handle is released asynchronously after
       kill(); rmSync immediately after raced it (EBUSY flake on the shared
       data/seo-measurements-test.db path). Wait for the real exit, then
       retry — cleanup must never fail a test whose assertions all passed. */
    await new Promise((res) => {
      const t = setTimeout(res, 3000);
      child.once('exit', () => { clearTimeout(t); res(); });
    });
    for (const s of ['', '-wal', '-shm']) {
      for (let i = 0; ; i++) {
        try { fs.rmSync(dbPath + s, { force: true }); break; }
        catch (e) {
          if (e.code !== 'EBUSY' || i >= 9) { console.error('cleanup warning:', dbPath + s, e.code); break; }
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    }
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
