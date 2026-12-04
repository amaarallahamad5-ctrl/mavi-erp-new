'use strict';
/* Attempt-budget contract — the fix for «جولة واحدة بتاكل محاولتين»:
   - ONE pass costs exactly ONE attempt: handing the row to the NEXT provider
     (or to the local template) refunds that pass's own claim, so
     `maxAttempts = 3` means three FULL passes (both providers + the local
     fallback each) instead of the old accounting that burned two attempts per
     pass and locked the working provider out after a pass and a half.
   - `_attemptAiProviders` must actually REACH provider 2: it used to hand back
     `idle` because `claim()` only ever picks `queued` rows while provider 1's
     failure left the row `failed`.
   - Deliberate stops (cost guard, kind-not-supported) and a spent budget are
     never resurrected by the automatic path.
   - The owner's explicit «أعد التحضير» is the only way back from the cap —
     it grants a FRESH budget, and staff are refused.
   Offline by contract: mock transports only, no real provider is contacted. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-attempts-'));
const dbPath = path.join(tmpDir, 'attempts.db');

process.env.DB_PATH = dbPath;
process.env.AUTO_SEED = '0';
// Offline by contract: without this flag the first OpenRouter attempt would
// hit /api/v1/models for real and swap the 'openrouter/free' sentinel.
process.env.MAVI_OFFICE_AI_NO_MODEL_DISCOVERY = '1';
delete process.env.MAVI_STAGING_MODE;
delete process.env.MAVI_OFFICE_AI_DISABLED;

const seeded = spawnSync(process.execPath, ['src/seed.js'], {
  cwd: ROOT, encoding: 'utf8',
  env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
});
assert.strictEqual(seeded.status, 0, seeded.stderr);

const { OfficeEngine, makeActor } = require(path.join(ROOT, 'src', 'office-engine'));
require(path.join(ROOT, 'src', 'office-cases'));
const { run, get, all } = require(path.join(ROOT, 'src', 'db'));

const engine = new OfficeEngine({});
const owner = makeActor('user:1', 'owner');
const staff = makeActor('user:2', 'staff');

const set = (k, v) => run(
  'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);

// Both providers READY (valid key/model/enabled) so `_readyAiProviders()` is honest.
set('office_ai_api_key', 'test-key-abcdefghijklmnop');
set('office_ai_enabled', '1');
set('office_ai_model', 'openrouter/free');
set('office_ds_api_key', 'sk-valid-key-123456789');
set('office_ds_enabled', '1');
set('office_ds_model', 'qwen-flash');
set('office_ds_tokens_used', '0');
run("INSERT OR IGNORE INTO styles(id,name,type,price,lead_days,active) VALUES('DRESS1','فستان قطني','made',900,7,1)");

/* One transport, two behaviours: it tells the providers apart by host, so the
   SAME function can fail OpenRouter and succeed Alibaba inside one pass. */
function transportFor({ openrouterOk, alibabaOk }) {
  return async (body, secret, opts) => {
    const host = String((opts && opts.host) || '');
    const ok = host.includes('openrouter') ? openrouterOk : alibabaOk;
    if (!ok) return { status: 500, raw: Buffer.from('{"error":{"message":"provider down"}}') };
    const isAlibaba = !host.includes('openrouter');
    return {
      status: 200,
      raw: Buffer.from(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ title: 'مسودة اختبار', text: 'نص الاختبار للمراجعة.', review_checklist: ['راجعي'] }) }, finish_reason: 'stop' }],
        model: isAlibaba ? 'qwen-flash' : 'test/vendor:free',
        usage: isAlibaba ? { total_tokens: 120 } : { cost: 0, total_tokens: 42 },
      })),
    };
  };
}

(async () => {
  const providers = engine._readyAiProviders();
  assert.strictEqual(providers.length, 2, `both providers must be ready, got ${JSON.stringify(providers.map((p) => p.name))}`);

  /* ---- A. provider 1 fails -> provider 2 really runs, and the pass costs ONE attempt ---- */
  const jA = engine.enqueue('content_draft', { product_id: 'DRESS1', channel: 'instagram' }, 'ab-pass-a', owner);
  const stepA = await engine._attemptAiProviders(providers, jA.id, transportFor({ openrouterOk: false, alibabaOk: true }));
  assert.strictEqual(stepA.status, 'review', `provider 2 must finish the job, got ${JSON.stringify(stepA)}`);
  assert.strictEqual(stepA.provider, 'alibaba', 'the SECOND provider must actually run when the first fails');
  const rowA = get('SELECT status, attempts FROM office_jobs WHERE id = ?', jA.id);
  assert.strictEqual(rowA.status, 'review');
  assert.strictEqual(rowA.attempts, 1, `ONE pass must cost ONE attempt, got ${rowA.attempts}`);
  const claimsA = all("SELECT COUNT(*) AS n FROM office_job_audit WHERE job_id = ? AND event = 'claimed'", jA.id);
  assert.strictEqual(Number(claimsA[0].n), 2, 'both providers must have claimed the job inside the single pass');

  /* ---- B. both providers fail -> still ONE attempt, honestly failed ---- */
  const jB = engine.enqueue('content_draft', { product_id: 'DRESS1', channel: 'facebook' }, 'ab-pass-b', owner);
  const stepB = await engine._attemptAiProviders(providers, jB.id, transportFor({ openrouterOk: false, alibabaOk: false }));
  assert.notStrictEqual(stepB && stepB.status, 'review');
  const rowB = get('SELECT status, attempts, error_code FROM office_jobs WHERE id = ?', jB.id);
  assert.strictEqual(rowB.status, 'failed');
  assert.strictEqual(rowB.attempts, 1, `a failing pass must still cost ONE attempt, got ${rowB.attempts}`);

  /* ---- C. the recovery pass starts a NEW pass: no refund, budget untouched ---- */
  engine._requeueProviderFailed(jB.id);
  let stB = get('SELECT status, attempts FROM office_jobs WHERE id = ?', jB.id);
  assert.strictEqual(stB.status, 'queued', 'a bounded recovery pass must requeue a spent-less job');
  assert.strictEqual(stB.attempts, 1, 'a NEW pass must not refund the previous pass\'s attempt');

  /* ---- D. at the cap: the automatic path never resurrects, but the in-pass
          hand-over refund still lets provider 2 have its FINAL turn ---- */
  run("UPDATE office_jobs SET status='failed', attempts=3, error_code='provider_rate_limited_no_automatic_retry' WHERE id=?", jB.id);
  engine._requeueProviderFailed(jB.id);
  stB = get('SELECT status, attempts FROM office_jobs WHERE id = ?', jB.id);
  assert.strictEqual(stB.status, 'failed', 'a spent budget is never resurrected by the automatic path');
  engine._requeueProviderFailed(jB.id, { continuePass: true }); // 3 -> 2 after refund
  stB = get('SELECT status, attempts FROM office_jobs WHERE id = ?', jB.id);
  assert.strictEqual(stB.status, 'queued', 'the in-pass refund must still hand the row to the next provider');
  assert.strictEqual(stB.attempts, 2, `the claim of THIS pass must be refunded, got ${stB.attempts}`);

  /* ---- E. deliberate stops are never requeued, not even in-pass ---- */
  run("UPDATE office_jobs SET status='failed', attempts=0, error_code='ai_provider_kind_not_supported' WHERE id=?", jB.id);
  engine._requeueProviderFailed(jB.id, { continuePass: true });
  stB = get('SELECT status FROM office_jobs WHERE id = ?', jB.id);
  assert.strictEqual(stB.status, 'failed', 'a deliberate stop must stay honestly failed');

  /* ---- F. owner-only «أعد التحضير»: fresh budget for her, 403 for staff ---- */
  run("UPDATE office_jobs SET status='failed', attempts=3, error_code='provider_rate_limited_no_automatic_retry' WHERE id=?", jB.id);
  assert.throws(
    () => engine.requeueFailedForOwner(jB.id, staff),
    (err) => err && err.code === 'caller_not_permitted',
    'staff must never reset the attempt budget'
  );
  assert.strictEqual(get('SELECT status FROM office_jobs WHERE id = ?', jB.id).status, 'failed', 'the refused staff call must change nothing');
  const reset = engine.requeueFailedForOwner(jB.id, owner);
  assert.strictEqual(reset.status, 'queued');
  const afterReset = get('SELECT status, attempts, error_code FROM office_jobs WHERE id = ?', jB.id);
  assert.strictEqual(afterReset.status, 'queued');
  assert.strictEqual(afterReset.attempts, 0, 'an owner reset must restore a FRESH budget');
  assert.strictEqual(afterReset.error_code, null, 'the stale failure reason must be cleared');
  const audited = all("SELECT COUNT(*) AS n FROM office_job_audit WHERE job_id = ? AND event = 'owner_requested_requeue'", jB.id);
  assert.strictEqual(Number(audited[0].n), 1, 'the owner reset must be in the audit trail');
  assert.throws(
    () => engine.requeueFailedForOwner(jA.id, owner), // jA is in `review`
    (err) => err && err.code === 'job_not_failed',
    'only a STOPPED job can be re-prepared'
  );

  /* ---- G. static guards: the route exists owner-only, the UI button exists ---- */
  const routesSrc = fs.readFileSync(path.join(ROOT, 'src', 'office-routes.js'), 'utf8');
  assert.ok(routesSrc.includes("router.post('/jobs/:id/requeue', A.requireOwner"), 'the reset endpoint must exist and be owner-only');
  const uiSrc = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'office.js'), 'utf8');
  assert.ok(uiSrc.includes('officeRequeueJob') && uiSrc.includes('data-requeue-job'), 'the owner panel must offer «أعد التحضير»');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'index.html'), 'utf8');
  assert.ok(/office\.js\?v=office3\d/.test(htmlSrc), 'the office bundle version must be bumped for the new button');

  console.log('ATTEMPT-BUDGET-OK');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
