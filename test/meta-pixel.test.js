'use strict';
/* Meta Pixel activation (owner 10.12: «عايز أفعّل الميتا بيكسل»).
   The honest story it locks in:
   1. Raw storefront HTML stays 100% pixel-free (the locked !fbq contract
      survives) — crawlers and non-consenting visitors see clean pages.
   2. The pixel exists only as a consent-gated loader: /tracking-config tells
      the loader WHICH id; analytics-consent.js loads fbevents.js only after
      the banner opt-in AND a saved id. No id = pixel fully off.
   3. The owner alone configures the id (staff/customers cannot); the id is
      validated 15–16 digits; clearing disables it; every change is audited.
   4. CSP allow-lists Meta origins in the default policy so the consented
      pixel can actually run; staging keeps them stripped. */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = process.env.TEST_PORT || 3396;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');
let failures = 0, passes = 0;

function check(name, cond, extra) {
  if (cond) { passes++; console.log(`  ✓ ${name}`); }
  else { failures++; console.log(`  ✗ ${name}${extra ? '  → ' + JSON.stringify(extra).slice(0, 300) : ''}`); }
}
async function api(method, p, body, token) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* non-JSON */ }
  return { status: res.status, json };
}

(async () => {
  const TEST_DB = path.join(os.tmpdir(), `mavi-pixel-test-${process.pid}-${Date.now()}.db`);
  for (const s of ['', '-wal', '-shm']) fs.rmSync(TEST_DB + s, { force: true });
  await new Promise((resolve, reject) => {
    const s = spawn(process.execPath, [path.join(ROOT, 'src', 'seed.js')], {
      env: { ...process.env, DB_PATH: TEST_DB }, stdio: 'ignore',
    });
    s.on('exit', code => code === 0 ? resolve() : reject(new Error('seed failed')));
  });
  const server = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), SHOW_OTP: '1', DB_PATH: TEST_DB },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise(r => setTimeout(r, 1200));
  try {
    console.log('\n── 1. Default state: pixel fully off, pages clean ───');
    const cfg0 = await api('GET', '/api/store/tracking-config');
    check('tracking-config is public', cfg0.status === 200, cfg0.status);
    check('no id saved → pixel_id null', cfg0.json?.pixel_id === null, cfg0.json);
    const store = await (await fetch(BASE + '/store/')).text();
    check('storefront HTML has NO fbq (locked SEO/privacy contract)', !store.includes('fbq'));
    const consentSrc = fs.readFileSync(path.join(ROOT, 'public', 'store', 'analytics-consent.js'), 'utf8');
    check('loader does not auto-run the pixel', consentSrc.includes('stored()!==\'yes\' || !PIXEL_ID') || consentSrc.includes("stored()!=='yes' || !PIXEL_ID"));
    check('loader fetches the config id', consentSrc.includes("fetch('/api/store/tracking-config')"));
    check('loader injects fbevents only post-consent', consentSrc.includes('connect.facebook.net/en_US/fbevents.js') && consentSrc.includes('startMeta'));
    check('consent banner discloses Meta (ar+en)', consentSrc.includes('وMeta Pixel') && consentSrc.includes('and the Meta Pixel'));

    console.log('\n── 2. Permissions on the config endpoints ───────────');
    const owner = await api('POST', '/api/admin/auth/login', { email: 'owner@mavi.eg', password: 'mavi-owner' });
    const staff = await api('POST', '/api/admin/auth/login', { email: 'staff@mavi.eg', password: 'mavi-staff' });
    const ownerT = owner.json?.token, staffT = staff.json?.token;
    check('owner + staff logged in', !!ownerT && !!staffT);
    const phone = '012' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const reqCode = await api('POST', '/api/store/auth/request-code', { phone });
    const ver = await api('POST', '/api/store/auth/verify', { phone, code: reqCode.json.dev_code });
    const custT = ver.json?.token;
    const staffSet = await api('PUT', '/api/admin/pixel-config', { pixel_id: '123456789012345' }, staffT);
    check('staff cannot configure the pixel (403)', staffSet.status === 403, staffSet.status);
    const custSet = await api('PUT', '/api/admin/pixel-config', { pixel_id: '123456789012345' }, custT);
    check('customer cannot configure the pixel (401/403)', custSet.status === 401 || custSet.status === 403, custSet.status);
    const staffGet = await api('GET', '/api/admin/pixel-config', null, staffT);
    check('staff can see the config (quoting context)', staffGet.status === 200, staffGet.status);

    console.log('\n── 3. Owner configures a real-format id ─────────────');
    const bad1 = await api('PUT', '/api/admin/pixel-config', { pixel_id: 'abc' }, ownerT);
    const bad2 = await api('PUT', '/api/admin/pixel-config', { pixel_id: '1234' }, ownerT);
    const bad3 = await api('PUT', '/api/admin/pixel-config', { pixel_id: '12345678901234567890' }, ownerT);
    check('invalid ids rejected (400)', bad1.status === 400 && bad2.status === 400 && bad3.status === 400, [bad1.status, bad2.status, bad3.status]);
    const set = await api('PUT', '/api/admin/pixel-config', { pixel_id: '1234567890123456' }, ownerT);
    check('owner saves a 16-digit id', set.status === 200 && set.json?.pixel_id === '1234567890123456', set.json);
    const cfg1 = await api('GET', '/api/store/tracking-config');
    check('public config now serves the id for the loader', cfg1.json?.pixel_id === '1234567890123456', cfg1.json);
    const get2 = await api('GET', '/api/admin/pixel-config', null, ownerT);
    check('admin GET reflects the saved id', get2.json?.pixel_id === '1234567890123456', get2.json);
    const still = await (await fetch(BASE + '/store/')).text();
    check('raw HTML STILL has no fbq (id lives only in the config endpoint)', !still.includes('fbq') && !still.includes('1234567890123456'));

    console.log('\n── 4. Clearing disables fully ───────────────────────');
    const clear = await api('PUT', '/api/admin/pixel-config', { pixel_id: '' }, ownerT);
    check('owner clears the id', clear.status === 200 && clear.json?.pixel_id === null, clear.json);
    const cfg2 = await api('GET', '/api/store/tracking-config');
    check('public config back to null (pixel off)', cfg2.json?.pixel_id === null, cfg2.json);

    console.log('\n── 5. CSP + admin shell contracts ───────────────────');
    const cspRes = await fetch(BASE + '/store/');
    const csp = cspRes.headers.get('content-security-policy') || '';
    check('default CSP allow-lists connect.facebook.net (consented pixel can run)', csp.includes('connect.facebook.net'), csp.slice(0, 120));
    check('default CSP allows fbq beacons (img-src facebook)', csp.includes('img-src') && csp.includes('www.facebook.com'));
    const cspSrc = fs.readFileSync(path.join(ROOT, 'src', 'csp.js'), 'utf8');
    const stagingPart = cspSrc.slice(cspSrc.indexOf('STAGING_CSP'));
    check('staging CSP keeps Meta stripped', !stagingPart.includes('facebook'));
    const adminHtml = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'index.html'), 'utf8');
    check('admin ships the pixel manager module', adminHtml.includes('/admin/pixel-config.js?v=pixel1'));
    check('admin nav has the Meta Pixel view (owner-only)', adminHtml.includes("{k:'pixel',label:btAdminText('بيكسل ميتا','Meta Pixel')"));
    check('admin render dispatches the pixel view', adminHtml.includes("view==='pixel'&&isOwner()"));
    const pixelJs = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'pixel-config.js'), 'utf8');
    check('panel is honest when OFF (no fake measuring status)', pixelJs.includes('غير مفعل') && pixelJs.includes('OFF'));

    console.log(`\n${passes} passed, ${failures} failed`);
    if (failures) process.exitCode = 1;
  } finally {
    server.kill('SIGKILL');
    for (const s of ['', '-wal', '-shm']) fs.rmSync(TEST_DB + s, { force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
