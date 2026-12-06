'use strict';
// CSP verification: `script-src 'unsafe-inline'` must be gone from every
// policy the app serves, and each response's own CSP header must carry a
// SHA-256 hash for EVERY executable inline <script> that response contains —
// otherwise the browser would block the page's own scripts. Inline event
// handlers (onclick=...) stay alive through `script-src-attr 'unsafe-inline'`.
// Extraction and hashing below are an independent re-implementation on
// purpose: the test never imports src/csp.js, so a bug in the module cannot
// make both sides agree.
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-csp-inline-'));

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

const EXECUTABLE_TYPES = ['text/javascript', 'application/javascript', 'module'];

function scriptType(attrs) {
  const m = String(attrs).match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  if (!m) return '';
  return (m[1] ?? m[2] ?? m[3] ?? '').trim().toLowerCase();
}

// Classified inventory of every <script> tag: executable inline / external
// src= / inert data block (JSON-LD). openCount must equal the sum, proving
// the regex neither swallowed nor invented a tag.
function classifyScripts(html) {
  const inv = { exec: [], external: 0, data: 0, openCount: (String(html).match(/<script\b/gi) || []).length };
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(String(html)))) {
    const attrs = m[1] || '';
    if (/(?:^|\s)src\s*=/i.test(attrs)) { inv.external++; continue; }
    const type = scriptType(attrs);
    if (type && !EXECUTABLE_TYPES.includes(type)) { inv.data++; continue; }
    inv.exec.push(m[2]);
  }
  return inv;
}

// SHA-256 of the source text as the browser sees it: the HTML tokenizer
// rewrites CR/CRLF to LF before the script source text exists.
function hashOf(code) {
  const normalized = String(code).replace(/\r\n?/g, '\n');
  return "'sha256-" + crypto.createHash('sha256').update(normalized, 'utf8').digest('base64') + "'";
}

function directive(csp, name) {
  for (const part of String(csp || '').split(';')) {
    const t = part.trim();
    if (t === name || t.startsWith(name + ' ')) return t;
  }
  return '';
}

function assertCspHeader(label, csp) {
  assert.ok(csp, `${label}: missing Content-Security-Policy header`);
  const scriptSrc = directive(csp, 'script-src');
  assert.ok(scriptSrc, `${label}: missing script-src directive`);
  assert.ok(!scriptSrc.includes("'unsafe-inline'"),
    `${label}: script-src must not contain 'unsafe-inline': ${scriptSrc}`);
  assert.ok(scriptSrc.includes("'self'"), `${label}: script-src must keep 'self'`);
  assert.ok(!csp.includes("'unsafe-eval'"), `${label}: CSP must not allow 'unsafe-eval'`);
  assert.strictEqual(directive(csp, 'script-src-attr'), "script-src-attr 'unsafe-inline'",
    `${label}: inline event handlers rely on script-src-attr 'unsafe-inline'`);
  assert.ok(directive(csp, 'style-src').includes("'unsafe-inline'"),
    `${label}: style-src keeps 'unsafe-inline' by design`);
}

function assertHashesCover(label, html, csp) {
  const inv = classifyScripts(html);
  assert.strictEqual(inv.exec.length + inv.external + inv.data, inv.openCount,
    `${label}: <script> tag accounting mismatch (${inv.openCount} opens, exec=${inv.exec.length} external=${inv.external} data=${inv.data})`);
  for (const code of inv.exec) {
    const h = hashOf(code);
    assert.ok(csp.includes(h),
      `${label}: CSP is missing hash ${h} for inline script ${JSON.stringify(code.slice(0, 70))}`);
  }
  return inv;
}

let dbSeq = 0;
async function startServer(extraEnv) {
  const dbPath = path.join(TMP_DIR, `csp-${++dbSeq}.db`);
  const seed = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT,
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
    encoding: 'utf8',
  });
  assert.strictEqual(seed.status, 0, seed.stderr);

  const port = await getFreePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['src/bootstrap.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      DB_PATH: dbPath,
      AUTO_SEED: '0',
      SHOW_OTP: '0',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', d => logs.push(d));
  child.stderr.on('data', d => logs.push(d));

  let up = false;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) { up = true; break; }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(up, `server on :${port} never became healthy; logs:\n${Buffer.concat(logs).toString('utf8').slice(-3000)}`);
  return { child, base, logs };
}

async function stopServer(child) {
  if (child && child.exitCode === null) {
    await new Promise(resolve => {
      child.once('exit', resolve);
      child.kill('SIGTERM');
    });
  }
}

(async () => {
  let serverA = null;
  let serverB = null;
  let serverC = null;
  try {
    /* ---------- 1. Normal mode: every page's scripts are hash-covered ---------- */
    serverA = await startServer();

    const rootRes = await fetch(`${serverA.base}/`, { redirect: 'manual' });
    assert.ok([301, 302].includes(rootRes.status), `GET / should redirect, got ${rootRes.status}`);
    assertCspHeader('/', rootRes.headers.get('content-security-policy'));

    // Static landing shell (served at /index.html; also used from the filesystem)
    const idxRes = await fetch(`${serverA.base}/index.html`);
    assert.strictEqual(idxRes.status, 200);
    const idxHtml = await idxRes.text();
    const idxCsp = idxRes.headers.get('content-security-policy');
    assertCspHeader('/index.html', idxCsp);
    const idxInv = assertHashesCover('/index.html', idxHtml, idxCsp);
    assert.strictEqual(idxInv.exec.length, 1, 'landing shell has exactly one inline script');
    assert.strictEqual(idxInv.exec[0], "location.replace('/store/');");

    // Storefront shell: main app script + service-worker registration + JSON-LD
    const storeRes = await fetch(`${serverA.base}/store/`);
    assert.strictEqual(storeRes.status, 200);
    const storeHtml = await storeRes.text();
    const storeCsp = storeRes.headers.get('content-security-policy');
    assertCspHeader('/store/', storeCsp);
    const storeInv = assertHashesCover('/store/', storeHtml, storeCsp);
    assert.ok(storeInv.exec.length >= 2, `storefront needs main+SW inline scripts, got ${storeInv.exec.length}`);
    assert.ok(storeInv.external >= 4, `storefront external scripts missing, got ${storeInv.external}`);
    assert.ok(storeInv.data >= 1, 'storefront JSON-LD data block missing');

    // Product SEO page: JSON-LD + external analytics only — zero executable inline scripts
    const prodRes = await fetch(`${serverA.base}/store/product/SK-01`);
    assert.strictEqual(prodRes.status, 200);
    const prodHtml = await prodRes.text();
    const prodCsp = prodRes.headers.get('content-security-policy');
    assertCspHeader('/store/product/SK-01', prodCsp);
    const prodInv = assertHashesCover('/store/product/SK-01', prodHtml, prodCsp);
    assert.strictEqual(prodInv.exec.length, 0, 'SEO product page must not need inline-script hashes');
    assert.ok(prodInv.data >= 1, 'SEO product page JSON-LD missing');

    // Admin shell: giant app script + service-worker registration
    const adminRes = await fetch(`${serverA.base}/admin/`);
    assert.strictEqual(adminRes.status, 200);
    const adminHtml = await adminRes.text();
    const adminCsp = adminRes.headers.get('content-security-policy');
    assertCspHeader('/admin/', adminCsp);
    const adminInv = assertHashesCover('/admin/', adminHtml, adminCsp);
    assert.ok(adminInv.exec.length >= 2, `admin shell needs main+SW inline scripts, got ${adminInv.exec.length}`);
    assert.ok(adminInv.external >= 10, `admin external scripts missing, got ${adminInv.external}`);

    // Share-card page: server-injected inline print script
    const login = await fetch(`${serverA.base}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: serverA.base },
      body: JSON.stringify({ email: 'owner@mavi.eg', password: 'mavi-owner' }),
    });
    assert.strictEqual(login.status, 200, 'owner login failed: ' + (await login.text()));
    const ownerCookie = login.headers.get('set-cookie').split(';')[0];
    const cardRes = await fetch(`${serverA.base}/api/admin/system/share-card`, { headers: { Cookie: ownerCookie } });
    assert.strictEqual(cardRes.status, 200);
    const cardHtml = await cardRes.text();
    const cardCsp = cardRes.headers.get('content-security-policy');
    assertCspHeader('/api/admin/system/share-card', cardCsp);
    const cardInv = assertHashesCover('/api/admin/system/share-card', cardHtml, cardCsp);
    assert.strictEqual(cardInv.exec.length, 1, 'share-card has exactly one inline script');
    assert.strictEqual(cardInv.exec[0], "if(location.search.includes('print'))window.print();",
      'share-card print script changed — update SHARE_CARD_PRINT_SCRIPT in src/csp.js');

    await stopServer(serverA.child);
    serverA = null;

    /* ---------- 2. Sandbox preview: landing portal + injected preview flag ---------- */
    serverB = await startServer({ MAVI_SANDBOX_PREVIEW: '1' });

    const portalRes = await fetch(`${serverB.base}/`);
    assert.strictEqual(portalRes.status, 200, 'preview mode serves the portal landing at /');
    const portalHtml = await portalRes.text();
    const portalCsp = portalRes.headers.get('content-security-policy');
    assert.ok(portalHtml.includes('بوابة المعاينة التجريبية'), 'portal landing HTML missing');
    assertCspHeader('preview /', portalCsp);
    const portalInv = assertHashesCover('preview /', portalHtml, portalCsp);
    assert.strictEqual(portalInv.exec.length, 0, 'portal landing must not need inline-script hashes');

    // /store/ in preview is served by store-search-pages (mounted before the
    // preview-bar handler) — same shell, same hashes, no injected bar.
    const pvStoreRes = await fetch(`${serverB.base}/store/`);
    assert.strictEqual(pvStoreRes.status, 200);
    const pvStoreHtml = await pvStoreRes.text();
    const pvStoreCsp = pvStoreRes.headers.get('content-security-policy');
    assertCspHeader('preview /store/', pvStoreCsp);
    const pvStoreInv = assertHashesCover('preview /store/', pvStoreHtml, pvStoreCsp);
    assert.ok(pvStoreInv.exec.length >= 2, 'preview storefront keeps its inline scripts');

    const pvAdminRes = await fetch(`${serverB.base}/admin/`);
    assert.strictEqual(pvAdminRes.status, 200);
    const pvAdminHtml = await pvAdminRes.text();
    const pvAdminCsp = pvAdminRes.headers.get('content-security-policy');
    assertCspHeader('preview /admin/', pvAdminCsp);
    const pvAdminInv = assertHashesCover('preview /admin/', pvAdminHtml, pvAdminCsp);
    assert.ok(pvAdminHtml.includes('window.__MAVI_SANDBOX_PREVIEW=true;'), 'preview flag script missing on /admin/');
    assert.ok(pvAdminInv.exec.some(code => code.trim() === 'window.__MAVI_SANDBOX_PREVIEW=true;'),
      'preview flag must be classified as an executable inline script');
    assert.ok(pvAdminInv.exec.length >= 3, 'preview admin = flag + main + SW inline scripts');

    await stopServer(serverB.child);
    serverB = null;

    /* ---------- 3. Auto-admin preview: /store/?shop=1 with the injected bar ---------- */
    serverC = await startServer({ MAVI_SANDBOX_PREVIEW: '1', MAVI_PREVIEW_AUTO_ADMIN: '1' });

    const barRes = await fetch(`${serverC.base}/store/?shop=1`);
    assert.strictEqual(barRes.status, 200);
    const barHtml = await barRes.text();
    const barCsp = barRes.headers.get('content-security-policy');
    assert.ok(barHtml.includes('أنتِ الآن في واجهة المتجر'), 'preview bar missing on /store/?shop=1');
    assertCspHeader('auto-admin preview /store/?shop=1', barCsp);
    const barInv = assertHashesCover('auto-admin preview /store/?shop=1', barHtml, barCsp);
    assert.ok(barInv.exec.length >= 2, 'bar-injected storefront keeps its inline scripts');

    await stopServer(serverC.child);
    serverC = null;

    console.log('PASS: CSP hash coverage verified on landing/store/SEO/admin/share-card + sandbox preview variants; no unsafe-inline in any script-src.');
  } finally {
    await stopServer(serverA && serverA.child);
    await stopServer(serverB && serverB.child);
    await stopServer(serverC && serverC.child);
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
