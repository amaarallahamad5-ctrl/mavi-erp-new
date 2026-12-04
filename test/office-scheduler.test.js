'use strict';
/* The owner's automatic marketing company (Project A — «شركة تسويق أوتوماتيكية»):
   - owner-only scheduler endpoints (staff get 403, exact-body enforced);
   - the timer catches up a missed morning cycle after boot: daily (3 jobs,
     2 content + the alternating reel/community slot, cap 4) + weekly (5 jobs
     incl. the owner-only financial campaign_brief);
   - deterministic idempotency keys: re-running the same day/week enqueues
     NOTHING new, every job lands in `review` (never approved), and the
     campaign brief stays owner-visible;
   - the toggle gates ONLY the timer — the owner's manual run works while off;
   - MAVI_OFFICE_SCHEDULER=0 keeps the timer from ever starting (in-process). */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const PORT = 3111;
const BASE = `http://127.0.0.1:${PORT}`;

const cairoToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

function isoWeekKey(dayKey) {
  const target = new Date(`${dayKey}T00:00:00Z`);
  target.setUTCDate(target.getUTCDate() + 4 - (target.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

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
  /* ---- Phase 0 (in-process, isolated DB): the env off-switch + state API ---- */
  const unitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-sched-unit-'));
  process.env.DB_PATH = path.join(unitDir, 'unit.db');
  process.env.AUTO_SEED = '0';
  const sched = require(path.join(ROOT, 'src', 'office-scheduler.js'));

  const st0 = sched.schedulerStatus();
  assert.strictEqual(st0.enabled, false, 'the toggle must default to OFF');
  assert.strictEqual(st0.last_daily, null);
  assert.strictEqual(st0.ai_cap_per_day, 4, 'the free-tier AI cap is 4 jobs/day');
  assert.strictEqual(sched.setAutoEnabled(true).enabled, true);
  assert.strictEqual(sched.schedulerStatus().enabled, true, 'the toggle must persist');
  sched.setAutoEnabled(false);

  // The timer's morning gate: a tick before the Cairo gate defers without touching the queue.
  const deferred = await sched.runDueCycles({ afterSeven: true, hourGate: 24 });
  assert.strictEqual(deferred.deferred, 'before_07_cairo', 'a tick before the morning gate must defer, not enqueue');
  assert.strictEqual(deferred.daily, null);

  process.env.MAVI_OFFICE_SCHEDULER = '0';
  assert.strictEqual(sched.startOfficeScheduler(), false, 'MAVI_OFFICE_SCHEDULER=0 must keep the timer from starting');
  sched.stopOfficeScheduler();
  delete process.env.MAVI_OFFICE_SCHEDULER;
  assert.strictEqual(sched.startOfficeScheduler(), true, 'the timer must start without the off-switch');
  assert.strictEqual(sched.startOfficeScheduler(), false, 'a second start while running must be a no-op');
  sched.stopOfficeScheduler();
  assert.strictEqual(sched.startOfficeScheduler(), true, 'the timer must restart after stop');
  sched.stopOfficeScheduler();

  /* ---- Phase 1 (spawned server, isolated seeded DB): the HTTP contract ---- */
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-scheduler-'));
  const dbPath = path.join(tmpDir, 'sched.db');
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
      SHOW_OTP: '0',
      AUTO_SEED: '0',
      MAVI_OPENROUTER_ENABLED: '0',
      MAVI_OFFICE_SCHEDULER_FIRST_MS: '1500',
      MAVI_OFFICE_SCHEDULER_MINUTES: '0.05',
      MAVI_OFFICE_SCHEDULER_HOUR: '0', // the timer's morning gate is wall-clock independent in tests
    },
    stdio: 'ignore',
  });

  try {
    await waitPort(`${BASE}/store/`);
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
    const api = (method, p, token, body) => fetch(`${BASE}/api/admin/office${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Mavi-Token': token },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const q = (sql, ...params) => {
      const d = new Database(dbPath, { readonly: true });
      try { return d.prepare(sql).all(...params); } finally { d.close(); }
    };
    const exec = (sql, ...params) => {
      const d = new Database(dbPath);
      try { return d.prepare(sql).run(...params); } finally { d.close(); }
    };
    const countLike = (pattern) => Number(q('SELECT COUNT(*) AS n FROM office_jobs WHERE idempotency_key LIKE ?', pattern)[0].n);

    // 1. Owner-only endpoints: staff never sees or drives the automation
    assert.strictEqual((await api('GET', '/scheduler', staffT)).status, 403);
    assert.strictEqual((await api('POST', '/scheduler', staffT, { enabled: true })).status, 403);
    assert.strictEqual((await api('POST', '/scheduler/run', staffT, {})).status, 403);

    // 2. Owner GET: honest initial state
    const s0 = await (await api('GET', '/scheduler', ownerT)).json();
    assert.strictEqual(s0.enabled, false, 'the toggle must start OFF on a fresh DB');
    assert.strictEqual(s0.last_daily, null);
    assert.strictEqual(s0.last_weekly, null);
    assert.strictEqual(s0.last_run, null);
    assert.strictEqual(s0.ai_cap_per_day, 4);
    assert.strictEqual(s0.running, false);

    // 3. Exact-body contract
    assert.strictEqual((await api('POST', '/scheduler', ownerT, { enabled: true, extra: 1 })).status, 400, 'extra fields must be rejected');
    assert.strictEqual((await api('POST', '/scheduler', ownerT, { enabled: 'yes' })).status, 400, 'non-boolean enabled must be rejected');
    assert.strictEqual((await api('POST', '/scheduler/run', ownerT, { provider: 'x' })).status, 400, 'the run body must stay empty');

    // 4. Enable -> the timer catches up the missed morning cycle after boot
    const s1 = await (await api('POST', '/scheduler', ownerT, { enabled: true })).json();
    assert.strictEqual(s1.enabled, true);
    const s1b = await (await api('GET', '/scheduler', ownerT)).json();
    assert.strictEqual(s1b.enabled, true, 'the toggle must persist');

    const today = cairoToday();
    const weekKey = isoWeekKey(today);
    let s2 = null;
    for (let i = 0; i < 40; i++) {
      s2 = await (await api('GET', '/scheduler', ownerT)).json();
      if (s2.last_daily === today && s2.last_run && s2.last_run.scope === 'daily+weekly') break;
      await sleep(250);
    }
    assert.ok(s2 && s2.last_daily === today, 'the timer must catch up the missed daily cycle after boot');
    assert.strictEqual(s2.last_weekly, weekKey, 'the timer must also run the due weekly cycle');
    assert.ok(s2.last_run && s2.last_run.scope === 'daily+weekly', 'the run must be recorded only after enqueue AND execution');
    assert.ok(Number(s2.last_run.swept) >= 8, `all 8 jobs must have been executed (swept=${s2.last_run.swept})`);

    // 5. Daily shape: 3 jobs (2 content + the alternating slot), under the AI cap
    const dailyRows = q('SELECT kind, status FROM office_jobs WHERE idempotency_key LIKE ?', `auto:d:${today}:%`);
    assert.strictEqual(dailyRows.length, 3, `the daily cycle must enqueue exactly 3 jobs, got ${dailyRows.length}`);
    assert.ok(dailyRows.length <= 4, 'the daily cycle must respect the 4-jobs AI cap');
    assert.strictEqual(dailyRows.filter((r) => r.kind === 'content_draft').length, 2, 'two products get a content draft');
    const dayNum = Number(today.slice(8, 10));
    const altKind = dayNum % 2 === 0 ? 'visual_reel_brief' : 'community_followup_draft';
    assert.strictEqual(dailyRows.filter((r) => r.kind === altKind).length, 1, `the alternating slot must be ${altKind} today`);

    // 6. Weekly shape: 5 jobs, financial brief owner-only
    const weeklyRows = q('SELECT kind, status, visibility FROM office_jobs WHERE idempotency_key LIKE ?', `auto:w:${weekKey}:%`);
    assert.strictEqual(weeklyRows.length, 5, `the weekly cycle must enqueue exactly 5 jobs, got ${weeklyRows.length}`);
    for (const kind of ['campaign_brief', 'funnel_attribution_report', 'seo_readiness_check', 'landing_page_check', 'care_campaign_draft']) {
      assert.ok(weeklyRows.some((r) => r.kind === kind), `the weekly cycle must include ${kind}`);
    }
    const brief = weeklyRows.find((r) => r.kind === 'campaign_brief');
    assert.strictEqual(brief.visibility, 'owner', 'the financial campaign brief must stay owner-only');
    const staffJobs = await (await api('GET', '/jobs', staffT)).json();
    assert.ok(!staffJobs.jobs.some((j) => j.kind === 'campaign_brief'), 'staff must never see the financial campaign brief');

    // 7. Execution honesty: one local pass per job, everything waits for the owner
    const allSched = q("SELECT status FROM office_jobs WHERE idempotency_key LIKE 'auto:%'");
    assert.ok(allSched.length >= 8, 'scheduler jobs must exist');
    for (const row of allSched) {
      assert.strictEqual(row.status, 'review', `every scheduler job must land in review for the owner (got ${row.status})`);
    }

    // 8. Re-running the same day enqueues NOTHING new
    const before8 = countLike(`auto:d:${today}:%`) + countLike(`auto:w:${weekKey}:%`);
    const run1 = await (await api('POST', '/scheduler/run', ownerT, {})).json();
    assert.strictEqual(run1.ok, true);
    assert.strictEqual(run1.daily, null, 'the daily cycle must not re-run on the same day');
    assert.strictEqual(run1.weekly, null, 'the weekly cycle must not re-run in the same week');
    const after8 = countLike(`auto:d:${today}:%`) + countLike(`auto:w:${weekKey}:%`);
    assert.strictEqual(after8, before8, 'a same-day re-run must enqueue nothing new');

    // 9. The toggle gates ONLY the timer; manual runs work while it is off
    const sOff = await (await api('POST', '/scheduler', ownerT, { enabled: false })).json();
    assert.strictEqual(sOff.enabled, false);

    // 9a. stale weekly -> manual run executes it (0 new: keys already exist)
    exec("INSERT INTO settings(key,value) VALUES('office_auto_last_weekly','2000-W01') ON CONFLICT(key) DO UPDATE SET value='2000-W01'");
    const runW = await (await api('POST', '/scheduler/run', ownerT, {})).json();
    assert.ok(runW.weekly, 'a manual run must execute a stale weekly cycle even with the toggle off');
    assert.strictEqual(runW.weekly.enqueued, 0, 'the same week must never enqueue twice');
    assert.strictEqual(countLike(`auto:w:${weekKey}:%`), 5, 'the weekly job count must not grow');

    // 9b. stale daily + waiting through timer ticks: the disabled timer must NOT run it
    exec("INSERT INTO settings(key,value) VALUES('office_auto_last_daily','2000-01-01') ON CONFLICT(key) DO UPDATE SET value='2000-01-01'");
    const frozen = countLike(`auto:d:${today}:%`);
    await sleep(4500); // >= one 3s timer tick
    assert.strictEqual(countLike(`auto:d:${today}:%`), frozen, 'a disabled timer must not run the due daily cycle');
    const runD = await (await api('POST', '/scheduler/run', ownerT, {})).json();
    assert.ok(runD.daily, 'the manual run must still work while the toggle is off');
    assert.strictEqual(runD.daily.enqueued, 0, 'the same day must never enqueue twice');
    assert.strictEqual(countLike(`auto:d:${today}:%`), frozen, 'the manual re-run must not grow the daily count');
    // 9c. Recovery: a failed `auto:` job (provider outage / key not saved yet)
    //     gets ONE more bounded pass on the next run; manual jobs never do.
    const donor = q("SELECT * FROM office_jobs WHERE idempotency_key LIKE 'auto:d:%' AND status = 'review' LIMIT 1")[0];
    assert.ok(donor, 'a reviewed auto job must exist to clone the failure from');
    const clone = (id, key) => exec(
      `INSERT INTO office_jobs (id, idempotency_key, request_hash, kind, employee_id, visibility,
         subject_type, subject_ref, subject_snapshot_hash, subject_fast_hash, subject_staff_hash,
         payload, status, revision, input_revision, attempts, error_code, created_by, execution,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, 'failed', 1, 1, 1, ?,
               ?, '', strftime('%s','now')*1000, strftime('%s','now')*1000)`,
      id, key, `${donor.request_hash}-probe`, donor.kind, donor.employee_id, donor.visibility,
      donor.subject_type, donor.subject_ref, donor.subject_snapshot_hash,
      donor.payload, 'provider_rate_limited_no_automatic_retry', donor.created_by
    );
    clone('rec-probe-1', `auto:d:${today}:recovery-probe`);
    clone('rec-probe-2', 'manual:never-touch');
    const runR = await (await api('POST', '/scheduler/run', ownerT, {})).json();
    assert.strictEqual(runR.ok, true);
    assert.ok(runR.requeued >= 1, `a failed auto: job must be requeued once, got requeued=${runR.requeued}`);
    // …and the recovery count must reach her panel line (last_run), not just this response.
    const stAfterR = await (await api('GET', '/scheduler', ownerT)).json();
    assert.ok(stAfterR.last_run && Number(stAfterR.last_run.requeued) >= 1,
      `last_run must surface the recovery count, got ${JSON.stringify(stAfterR.last_run)}`);
    const rec1 = q("SELECT status FROM office_jobs WHERE id = 'rec-probe-1'")[0];
    assert.strictEqual(rec1.status, 'review', `the recovered job must complete to review, got ${rec1.status}`);
    const rec2 = q("SELECT status FROM office_jobs WHERE id = 'rec-probe-2'")[0];
    assert.strictEqual(rec2.status, 'failed', 'a manual job must never be resurrected by the sweep');
    exec("DELETE FROM office_jobs WHERE id IN ('rec-probe-1','rec-probe-2')");

    // 9d. Attempt budget + the owner's only way back: ONE pass costs ONE attempt
    //     (the in-pass hand-over refunds its own claim), so a job already at the
    //     cap stays failed — until the OWNER presses «أعد التحضير» (staff: 403).
    const donorB = q("SELECT * FROM office_jobs WHERE idempotency_key LIKE 'auto:d:%' AND status = 'review' LIMIT 1")[0];
    assert.ok(donorB, 'a reviewed auto job must exist to clone the budget probe from');
    exec(
      `INSERT INTO office_jobs (id, idempotency_key, request_hash, kind, employee_id, visibility,
         subject_type, subject_ref, subject_snapshot_hash, subject_fast_hash, subject_staff_hash,
         payload, status, revision, input_revision, attempts, error_code, created_by, execution,
         created_at, updated_at)
       VALUES ('budget-cap', ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, 'failed', 1, 1, 3, ?,
               ?, '', strftime('%s','now')*1000, strftime('%s','now')*1000)`,
      `auto:d:${today}:budget-probe`, `${donorB.request_hash}-budget`, donorB.kind, donorB.employee_id, donorB.visibility,
      donorB.subject_type, donorB.subject_ref, donorB.subject_snapshot_hash,
      donorB.payload, 'provider_rate_limited_no_automatic_retry', donorB.created_by
    );
    const runCap = await (await api('POST', '/scheduler/run', ownerT, {})).json();
    assert.strictEqual(runCap.ok, true);
    const capRow = q("SELECT status, attempts FROM office_jobs WHERE id = 'budget-cap'")[0];
    assert.strictEqual(capRow.status, 'failed', `a job at the attempt cap must stay honestly failed, got ${capRow.status}`);
    // Staff cannot reset it (owner-only financial-grade control).
    assert.strictEqual((await api('POST', '/jobs/budget-cap/requeue', staffT, {})).status, 403);
    assert.strictEqual(q("SELECT status FROM office_jobs WHERE id = 'budget-cap'")[0].status, 'failed', 'the refused staff call must change nothing');
    // The owner's explicit press grants a fresh budget…
    const ownerReset = await (await api('POST', '/jobs/budget-cap/requeue', ownerT, {})).json();
    assert.strictEqual(ownerReset.job && ownerReset.job.status, 'queued', `owner reset must requeue, got ${JSON.stringify(ownerReset).slice(0, 200)}`);
    assert.strictEqual(q("SELECT attempts FROM office_jobs WHERE id = 'budget-cap'")[0].attempts, 0, 'an owner reset must restore a fresh budget');
    // …and the very next pass prepares it.
    const runAfter = await (await api('POST', '/scheduler/run', ownerT, {})).json();
    assert.strictEqual(runAfter.ok, true);
    const doneB = q("SELECT status FROM office_jobs WHERE id = 'budget-cap'")[0];
    assert.strictEqual(doneB.status, 'review', `the reset job must be prepared on the next pass, got ${doneB.status}`);
    exec("DELETE FROM office_jobs WHERE id = 'budget-cap'");

    const sFinal = await (await api('GET', '/scheduler', ownerT)).json();
    assert.strictEqual(sFinal.last_daily, today, 'the manual run must restore the day key');
    assert.strictEqual(sFinal.enabled, false, 'the toggle must stay off');

    console.log('SCHEDULER-HTTP-OK');
  } finally {
    child.kill('SIGKILL');
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
    try { fs.rmSync(unitDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
})().catch((err) => { console.error(err); process.exit(1); });
