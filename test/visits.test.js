'use strict';
/* FIRST-PARTY VISITS BOARD (owner request 09.12 «لوحة النتائج والزيارات»):
   - the middleware records only real human page views: no bots, no healthz,
     no API calls, no static assets, no query strings, and only when the
     response succeeded (<400) — error pages never pollute the ledger
   - /api/admin/office/visits is owner-only and answers totals + 14-day
     trend + section funnel + top pages + referrer hosts
   - the report-hub payload carries the same ledger under `visits` */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NODE = process.execPath;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

function seedAt(dbPath) {
  const res = spawnSync(NODE, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(res.status, 0, res.stderr);
}

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-visits-'));
  try {
    // 1) pure classification rules — in a throwaway DB child so this process
    //    never holds a SQLite handle open (Windows file-lock friendly)
    const unitDb = path.join(tmpDir, 'unit.db');
    seedAt(unitDb);
    const unitScript = `
      process.env.DB_PATH = ${JSON.stringify(unitDb)};
      process.env.AUTO_SEED = '0';
      const assert = require('assert');
      const V = require(${JSON.stringify(path.join(ROOT, 'src/visits'))});
      assert.strictEqual(V.classifyPath('/'), 'home');
      assert.strictEqual(V.classifyPath('/store/'), 'store');
      assert.strictEqual(V.classifyPath('/store/product/DR-04'), 'product');
      assert.strictEqual(V.classifyPath('/store/cart'), 'cart');
      assert.strictEqual(V.classifyPath('/store/custom-design'), 'custom');
      assert.ok(V.isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), 'googlebot is a bot');
      assert.ok(V.isBot('facebookexternalhit/1.1'), 'facebook crawler is a bot');
      assert.ok(!V.isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'), 'a real browser is not a bot');
      assert.strictEqual(V.refHost('https://www.google.com/search?q=dress'), 'google.com', 'referrer keeps only the host, never the query');
      assert.strictEqual(V.refHost(''), '');
      assert.strictEqual(V.refHost('not a url'), '');
      assert.strictEqual(V.agentFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'mobile');
      assert.strictEqual(V.agentFamily('Mozilla/5.0 (X11; Linux x86_64) Firefox/121.0'), 'desktop');
      console.log('VISITS-UNIT-OK');
    `;
    const unit = spawnSync(NODE, ['-e', unitScript], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(unit.status, 0, unit.stdout + unit.stderr);
    assert.ok(unit.stdout.includes('VISITS-UNIT-OK'), unit.stdout);

    // 2) integration: real server, real page requests, owner-only readings
    const dbPath = path.join(tmpDir, 'visits.db');
    seedAt(dbPath);
    const port = await getFreePort();
    const BASE = `http://127.0.0.1:${port}`;
    const child = spawn(NODE, ['src/server.js'], {
      cwd: ROOT,
      env: { ...process.env, DB_PATH: dbPath, PORT: String(port), AUTO_SEED: '0', MAVI_OPENROUTER_ENABLED: '0' },
      stdio: 'ignore',
    });
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('server did not start')), 20000);
        const poll = async () => {
          try { const r = await fetch(`${BASE}/healthz`); if (r.ok) { clearTimeout(timer); return resolve(); } } catch (_) {}
          setTimeout(poll, 250);
        };
        poll();
      });

      const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
      const MOBILE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
      const BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
      const page = (p, ua, ref) => fetch(BASE + p, { headers: { 'User-Agent': ua, ...(ref ? { Referer: ref } : {}) } });

      // real views (referrer carries a query string — it must be stripped)
      assert.ok((await page('/', DESKTOP, 'https://www.google.com/search?q=%D9%81%D8%B3%D8%A7%D8%AA%D9%8A%D9%86')).ok);
      assert.ok((await page('/store/?product=DR-04', MOBILE)).ok);
      // things that must NEVER be counted
      assert.ok((await page('/healthz', DESKTOP)).ok);
      await page('/brand/og-cover.jpg', DESKTOP); // static asset (status irrelevant)
      await page('/api/store/products', DESKTOP); // API surface
      const botHome = await page('/', BOT); // crawler
      assert.ok(botHome.ok, 'the bot request itself succeeds — it just must not be recorded');
      const missing = await page('/definitely-not-a-page-404', DESKTOP); // 404
      assert.strictEqual(missing.status, 404, 'the fixture path must really 404');

      const login = async (email, password) => {
        const r = await fetch(`${BASE}/api/admin/auth/login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        assert.strictEqual(r.status, 200);
        return (await r.json()).token;
      };
      const ownerT = await login('owner@mavi.eg', 'mavi-owner');
      const staffT = await login('staff@mavi.eg', 'mavi-staff');
      const office = (p, token) => fetch(`${BASE}/api/admin/office${p}`, { headers: token ? { 'X-Mavi-Token': token } : {} });

      // access control: owner only, like every office reading surface
      assert.strictEqual((await office('/visits')).status, 401, 'no session must never read the ledger');
      assert.strictEqual((await office('/visits', staffT)).status, 403, 'staff must never read the ledger');

      const res = await office('/visits', ownerT);
      assert.strictEqual(res.status, 200);
      const v = await res.json();
      assert.ok(Number(v.today) >= 2, 'both real page views must be visible today, got ' + v.today);
      assert.ok(Number(v.d7) >= Number(v.today), 'the 7-day window contains today');
      assert.ok(Array.isArray(v.series) && v.series.length >= 1, 'the 14-day trend rides along');
      assert.ok(Array.isArray(v.top_paths) && v.top_paths.length >= 1, 'top pages ride along');
      const paths = v.top_paths.map(x => x.path);
      assert.ok(paths.includes('/'), 'the home page view must be recorded');
      assert.ok(paths.includes('/store/'), 'the store page view must be recorded');
      const home = v.top_paths.find(x => x.path === '/');
      assert.strictEqual(home.views, 1, 'the Googlebot request must NOT be recorded, got ' + home.views);
      assert.ok(!paths.includes('/healthz'), 'health probes must never count as visits');
      assert.ok(!paths.includes('/definitely-not-a-page-404'), 'error pages must never count (only <400 responses are recorded)');
      assert.ok(!paths.some(p => p.startsWith('/api/')), 'API calls must never count as visits');
      assert.ok(!paths.includes('/brand/og-cover.jpg'), 'static assets must never count as visits');
      assert.ok(v.by_kind.some(x => x.kind === 'home') && v.by_kind.some(x => x.kind === 'store'), 'the funnel carries the recorded sections');
      const homeKind = v.top_paths.find(x => x.path === '/').kind;
      assert.strictEqual(homeKind, 'home', 'the home page classifies as home');
      const refHosts = (v.top_refs || []).map(x => x.ref);
      assert.ok(!refHosts.some(r => r.includes('search?q=')), 'referrer hosts never leak the search query');

      // the report-hub payload carries the same ledger (fresh period around today)
      const iso = (offsetDays) => new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);
      const hub = await fetch(`${BASE}/api/admin/money/report-hub?from=${iso(-30)}&to=${iso(2)}`, { headers: { 'X-Mavi-Token': ownerT } });
      assert.strictEqual(hub.status, 200);
      const data = await hub.json();
      assert.ok(data.visits && typeof data.visits === 'object', 'the report hub response carries the visits ledger');
      assert.ok(Number(data.visits.period_views) >= 2, 'period visits count the recorded views, got ' + data.visits.period_views);
      assert.ok(Array.isArray(data.visits.top_refs), 'referrer hosts ride along for the board');
      assert.ok(Array.isArray(data.visits.series), 'the trend rides along for the board');

      console.log('VISITS-OK');
    } finally {
      child.kill('SIGKILL');
    }
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* rm-retry shim handles Windows locks */ }
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
