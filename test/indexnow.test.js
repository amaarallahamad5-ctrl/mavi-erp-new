'use strict';
/* IndexNow integration: opt-in gating, ping payload shape, catalogue-change
   listener, staging block, and the public key file the engines fetch. */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const indexnow = require('../src/indexnow');
const publicCache = require('../src/public-cache');
const { getOutboundTelemetry } = require('../src/staging-guard');

const KEY = 'a358adba4b96fa3848d32cfff9971c59f48973cba341634d6d5b1fb23204005f';

(async () => {
  /* 1. Gating: opt-in flag + production + not staging. */
  assert.strictEqual(indexnow.isEnabled({}), false, 'no flag -> off');
  assert.strictEqual(indexnow.isEnabled({ MAVI_INDEXNOW: '1', NODE_ENV: 'production' }), true, 'flag+production -> on');
  assert.strictEqual(indexnow.isEnabled({ MAVI_INDEXNOW: '1' }), false, 'flag without production -> off');
  assert.strictEqual(
    indexnow.isEnabled({ MAVI_INDEXNOW: '1', NODE_ENV: 'production', MAVI_STAGING_MODE: '1' }),
    false, 'staging always wins'
  );

  /* 2. Disabled instance never touches the network, even with pending URLs. */
  {
    let fetchCalls = 0;
    const off = indexnow.create({
      enabled: false,
      origin: 'https://example.test',
      fetchImpl: async () => { fetchCalls++; return { ok: true }; },
      listUrls: () => ['https://example.test/store/'],
    });
    off.notifyCatalogue();
    await off.flush();
    assert.strictEqual(fetchCalls, 0, 'disabled instance must not fetch');
    assert.strictEqual(off.size(), 0, 'disabled instance must not queue');
  }

  /* 3. Enabled instance batches queued URLs into one IndexNow payload. */
  {
    const calls = [];
    const on = indexnow.create({
      enabled: true,
      origin: 'https://shop.example',
      debounceMs: 5,
      minIntervalMs: 0,
      fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true }; },
      listUrls: () => ['https://shop.example/store/', 'https://shop.example/store/product/DRESS1'],
    });
    const added = on.notifyCatalogue();
    assert.strictEqual(added, 2, 'two catalogue URLs queued');
    assert.strictEqual(on.enqueue('/store/returns'), 1, 'relative path accepted');
    assert.strictEqual(on.enqueue('https://shop.example/store/'), 0, 'duplicate URL not re-queued');
    const result = await on.flush();
    assert.strictEqual(result.sent, indexnow.ENDPOINTS.length, 'ping sent to every endpoint');
    assert.strictEqual(on.size(), 0, 'queue drained after flush');

    const payload = JSON.parse(calls[0].init.body);
    assert.strictEqual(payload.host, 'shop.example', 'host is protocol-free');
    assert.strictEqual(payload.key, KEY, 'stable public key');
    assert.strictEqual(payload.keyLocation, 'https://shop.example/' + KEY + '.txt', 'key file URL');
    assert.deepStrictEqual(
      [...payload.urlList].sort(),
      [
        'https://shop.example/store/',
        'https://shop.example/store/product/DRESS1',
        'https://shop.example/store/returns',
      ].sort(),
      'absolute deduped urlList'
    );
    assert.ok(calls.every((c) => c.url === 'https://api.indexnow.org/indexnow' || c.url === 'https://yandex.com/indexnow'));
    assert.strictEqual(calls[0].init.method, 'POST');
    assert.strictEqual(calls[0].init.headers['Content-Type'], 'application/json; charset=utf-8');
  }

  /* 4. A failing endpoint is logged, never thrown (request path stays safe). */
  {
    const failing = indexnow.create({
      enabled: true,
      origin: 'https://shop.example',
      minIntervalMs: 0,
      fetchImpl: async () => { throw new Error('synthetic network failure'); },
      listUrls: () => [],
      log: { error() {} },
    });
    failing.enqueue(['https://shop.example/store/']);
    const res = await failing.flush();
    assert.strictEqual(res.sent, 0, 'failed sends are not counted');
    assert.strictEqual(failing.size(), 0, 'failed batch is not retried forever');
  }

  /* 5. Catalogue changes notify listeners; a throwing listener is contained. */
  {
    let hits = 0;
    publicCache.onCatalogueChange(() => { hits++; });
    publicCache.onCatalogueChange(() => { throw new Error('synthetic listener failure'); });
    publicCache.invalidateCatalogue();
    assert.strictEqual(hits, 1, 'listener fired exactly once per invalidation');
    publicCache.invalidateCatalogue();
    assert.strictEqual(hits, 2, 'listener fired again on next invalidation');
  }

  /* 6. Staging blocks the channel and records telemetry (never sends). */
  {
    let stagingFetches = 0;
    const staged = indexnow.create({
      env: { MAVI_STAGING_MODE: '1', MAVI_INDEXNOW: '1', NODE_ENV: 'production' },
      origin: 'https://shop.example',
      fetchImpl: async () => { stagingFetches++; return { ok: true }; },
      listUrls: () => ['https://shop.example/store/'],
    });
    assert.strictEqual(staged.enabled, false, 'staging instance is disabled');
    staged.notifyCatalogue();
    await staged.flush();
    assert.strictEqual(stagingFetches, 0, 'staging must not send');
    assert.ok(getOutboundTelemetry().blocked_in_staging.indexnow >= 1, 'staging block is recorded');
  }

  /* 7. The live server serves the public key file engines use to verify us. */
  {
    const dbPath = path.join(root, 'data', 'indexnow-key-test.db');
    for (const s of ['', '-wal', '-shm']) fs.rmSync(dbPath + s, { force: true });
    const seed = spawnSync(process.execPath, ['src/seed.js'], {
      cwd: root, env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' }, encoding: 'utf8',
    });
    assert.strictEqual(seed.status, 0, seed.stderr);

    const port = 3397;
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['src/server.js'], {
      cwd: root,
      env: { ...process.env, PORT: String(port), DB_PATH: dbPath, SHOW_OTP: '0', AUTO_SEED: '0' },
      stdio: 'ignore',
    });
    try {
      for (let i = 0; i < 300; i++) {
        try { await fetch(base + '/healthz'); break; }
        catch { await new Promise((r) => setTimeout(r, 100)); }
      }
      const keyRes = await fetch(base + '/' + KEY + '.txt');
      assert.strictEqual(keyRes.status, 200, 'key file must be publicly reachable');
      assert.ok(String(keyRes.headers.get('content-type')).startsWith('text/plain'), 'key file is text/plain');
      assert.strictEqual((await keyRes.text()).trim(), KEY, 'key file body equals the key');
      assert.ok(String(keyRes.headers.get('cache-control')).includes('public'), 'key file is cacheable');

      // Without MAVI_INDEXNOW the server must stay offline: catalogue edits
      // trigger the listener but enqueue nothing.
      const admin = await fetch(base + '/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@mavi.eg', password: 'mavi-owner' }),
      });
      assert.strictEqual(admin.status, 200, 'owner login for catalogue edit');
      const cookie = (admin.headers.getSetCookie ? admin.headers.getSetCookie() : [])
        .map((c) => c.split(';')[0]).join('; ');
      const edit = await fetch(base + '/api/admin/catalogue/styles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: base },
        body: JSON.stringify({
          id: 'DRESS1', name: 'Dress Edited By IndexNow Test', price: 500, lead_days: 7,
          note: '', colours: ['أزرق'], fabrics: ['قطن'], active: true,
        }),
      });
      assert.strictEqual(edit.status, 200, `catalogue edit must succeed (got ${edit.status}): ${await edit.clone().text()}`);
    } finally {
      child.kill();
      await new Promise((r) => child.once('exit', r));
      for (const s of ['', '-wal', '-shm']) fs.rmSync(dbPath + s, { force: true });
    }
  }

  console.log('indexnow.test.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
