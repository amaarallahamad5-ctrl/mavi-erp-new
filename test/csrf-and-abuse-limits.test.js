'use strict';
/* Abuse limits + CSRF on state-changing GETs (findings of the security audit):
   1. `/api/store/auth/register` had NO throttle at all — a script could mint
      unlimited customer rows (and sessions) and bloat the single-file DB.
   2. `/api/store/auth/request-code` throttled only per phone number, so rotating
      numbers allowed unlimited paid WhatsApp/SMS sends: harassment of any victim
      plus unbounded Twilio spend. Now: per-IP window + a hard daily send budget
      + no automatic send for a number that has no account (nothing to recover).
   3. Several GET endpoints mutated state while riding on the `SameSite=lax`
      admin cookie, which a cross-site navigation DOES send. Such a page can
      never set a custom header, so those routes now require one — the admin
      frontend already sends `X-Mavi-Token` on every request. */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 3137;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitPort(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.status < 502) return;
    } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-csrf-'));
  const dbPath = path.join(tmpDir, 'csrf.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);

  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      DB_PATH: dbPath,
      PORT: String(PORT),
      SHOW_OTP: '1',
      AUTO_SEED: '0',
      MAVI_OFFICE_SCHEDULER: '0', // the timer must never touch the queue here
      MAVI_OPENROUTER_ENABLED: '0',
    },
    stdio: 'ignore',
  });

  try {
    await waitPort(`${BASE}/store/`);

    const post = (p, body, headers = {}) => fetch(BASE + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const get = (p, headers = {}) => fetch(BASE + p, { headers });

    /* ---------------- 1. per-IP register limit ---------------- */
    let lastStatus = 0;
    let limitedAt = -1;
    for (let i = 0; i < 12; i++) {
      const phone = `010${String(70000000 + i)}`;
      const r = await post('/api/store/auth/register', { name: 'تجربة حدود', phone, password: 'testpass123' });
      lastStatus = r.status;
      if (r.status === 429) { limitedAt = i; break; }
      assert.ok([200, 409].includes(r.status), `register #${i} must not fail unexpectedly, got ${r.status}`);
    }
    assert.ok(limitedAt >= 10, `register must be allowed ~10 times per IP per hour then stop, stopped at #${limitedAt}`);
    const limitedBody = await (await post('/api/store/auth/register', { name: 'تجربة حدود', phone: '01079999999', password: 'testpass123' })).json();
    assert.strictEqual(limitedBody.error, 'too_many_requests', 'the limit must answer with its own honest code');

    /* ---------------- 2. per-IP OTP send limit ---------------- */
    // A number with no account must never trigger a paid automatic send.
    // (Checked FIRST: it consumes one slot of the per-IP window below.)
    const noAcct = await (await post('/api/store/auth/request-code', { phone: '01171234567' })).json();
    assert.strictEqual(noAcct.channel, 'brand', `a number without an account must not be messaged, got ${noAcct.channel}`);
    let otpLimitedAt = -1;
    for (let i = 0; i < 12; i++) {
      const r = await post('/api/store/auth/request-code', { phone: `011${String(70000000 + i)}` });
      if (r.status === 429) { otpLimitedAt = i; break; }
      assert.strictEqual(r.status, 200, `request-code #${i} must be accepted, got ${r.status}`);
    }
    // 10 allowed per IP per hour; the pre-check above already used one slot.
    assert.ok(otpLimitedAt >= 9, `request-code must be allowed ~10 times per IP per hour, stopped at #${otpLimitedAt}`);

    /* ---------------- 3. owner session + CSRF header ---------------- */
    const login = await post('/api/admin/auth/login', { email: 'owner@mavi.eg', password: 'mavi-owner' });
    assert.strictEqual(login.status, 200);
    const ownerToken = (await login.json()).token;
    const ownerCookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const hdrs = { 'X-Mavi-Token': ownerToken };
    const cookieOnly = { Cookie: ownerCookie };

    // 3a. backup: a cross-site navigation can carry the cookie but never the
    //     header, and it is browser-stamped `cross-site` — refused either way
    const backupCookie = await get('/api/admin/system/backup', cookieOnly);
    assert.strictEqual(backupCookie.status, 403, 'a bare cookie-only backup download must be refused');
    assert.strictEqual((await backupCookie.json()).error, 'same_origin_required');
    const backupCross = await get('/api/admin/system/backup', { ...cookieOnly, 'Sec-Fetch-Site': 'cross-site' });
    assert.strictEqual(backupCross.status, 403, 'a cross-site navigation must be refused');
    const backupSibling = await get('/api/admin/system/backup', { ...cookieOnly, 'Sec-Fetch-Site': 'same-site' });
    assert.strictEqual(backupSibling.status, 403, 'a sibling-subdomain request must be refused');
    const backupNone = await get('/api/admin/system/backup', { ...cookieOnly, 'Sec-Fetch-Site': 'none' });
    assert.strictEqual(backupNone.status, 403, 'unattributed metadata must fail closed');
    const backupForeignRef = await get('/api/admin/system/backup', { ...cookieOnly, Referer: 'https://evil.example/steal' });
    assert.strictEqual(backupForeignRef.status, 403, 'a foreign Referer must be refused');
    const backupOk = await get('/api/admin/system/backup', { ...cookieOnly, ...hdrs });
    assert.strictEqual(backupOk.status, 200, 'the real frontend must still download its backup');
    assert.ok(backupOk.headers.get('x-mavi-backup-sha256'), 'the backup must still be a real snapshot');
    await backupOk.arrayBuffer(); // release the stream

    // 3a'. THE PAGE-REFRESH SHAPE: after a reload the SPA holds no token in
    //      memory (the legacy localStorage token is deleted on purpose and /me
    //      returns only the user), so it calls the API cookie-only — but as our
    //      OWN page the browser stamps `Sec-Fetch-Site: same-origin`, which
    //      restores the backup button instead of breaking it.
    const backupRefreshed = await get('/api/admin/system/backup', { ...cookieOnly, 'Sec-Fetch-Site': 'same-origin' });
    assert.strictEqual(backupRefreshed.status, 200, 'the refreshed cookie-only admin page must still download its backup');
    assert.ok(backupRefreshed.headers.get('x-mavi-backup-sha256'), 'and it must still be a real snapshot');
    await backupRefreshed.arrayBuffer();
    const backupOwnRef = await get('/api/admin/system/backup', { ...cookieOnly, Referer: BASE + '/admin/' });
    assert.strictEqual(backupOwnRef.status, 200, 'a same-origin Referer is an accepted proof for older browsers');
    await backupOwnRef.arrayBuffer();

    // 3b. login-code (writes an audit entry)
    const codeCookie = await get('/api/admin/customers/1/login-code', cookieOnly);
    assert.strictEqual(codeCookie.status, 403, 'a cookie-only login-code read must be refused');
    const codeOk = await get('/api/admin/customers/1/login-code', { ...cookieOnly, ...hdrs });
    assert.ok(codeOk.status !== 403, `the header must restore access, got ${codeOk.status}`);
    const codeRefreshed = await get('/api/admin/customers/1/login-code', { ...cookieOnly, 'Sec-Fetch-Site': 'same-origin' });
    assert.ok(codeRefreshed.status !== 403, `the refreshed page must keep access, got ${codeRefreshed.status}`);

    // 3c. GET /office/jobs: the listing stays readable, the SIDE EFFECTS do not run
    const created = await post('/api/admin/office/jobs', {
      kind: 'daily_ops_triage', payload: {}, idempotency_key: 'csrf-side-effect-probe',
    }, hdrs);
    assert.strictEqual(created.status, 201, `job creation must work, got ${created.status}`);
    const probeId = (await created.json()).job.id;
    const listCookie = await (await get('/api/admin/office/jobs', cookieOnly)).json();
    assert.ok(Array.isArray(listCookie.jobs), 'a cookie-only listing must still work (it is read-only)');
    const cookieJob = listCookie.jobs.find((j) => j.id === probeId);
    assert.strictEqual(cookieJob.status, 'queued', 'a cross-site GET must NOT trigger the auto-prepare side effect');
    const listCross = await (await get('/api/admin/office/jobs', { ...cookieOnly, 'Sec-Fetch-Site': 'cross-site' })).json();
    assert.strictEqual(listCross.jobs.find((j) => j.id === probeId).status, 'queued', 'a cross-site navigation must NOT drive the queue');
    const listHdr = await (await get('/api/admin/office/jobs', { ...cookieOnly, ...hdrs })).json();
    const hdrJob = listHdr.jobs.find((j) => j.id === probeId);
    assert.strictEqual(hdrJob.status, 'review', `our own frontend must keep the side effect, got ${hdrJob.status}`);
    // ...and so must the refreshed cookie-only page (same-origin metadata)
    const created2 = await post('/api/admin/office/jobs', {
      kind: 'daily_ops_triage', payload: {}, idempotency_key: 'csrf-side-effect-probe-2',
    }, hdrs);
    const probe2Id = (await created2.json()).job.id;
    const listRefreshed = await (await get('/api/admin/office/jobs', { ...cookieOnly, 'Sec-Fetch-Site': 'same-origin' })).json();
    assert.strictEqual(listRefreshed.jobs.find((j) => j.id === probe2Id).status, 'review',
      'the refreshed admin page must keep the auto-prepare side effect');

    // 3d. staff still cannot reach the owner-only routes at all
    const staffLogin = await post('/api/admin/auth/login', { email: 'staff@mavi.eg', password: 'mavi-staff' });
    const staffToken = (await staffLogin.json()).token;
    assert.strictEqual((await get('/api/admin/system/backup', { 'X-Mavi-Token': staffToken })).status, 403);

    console.log('CSRF-AND-LIMITS-OK');
  } finally {
    child.kill('SIGKILL');
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
