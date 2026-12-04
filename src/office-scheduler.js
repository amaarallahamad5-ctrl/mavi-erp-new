'use strict';
/* The marketing company runs itself — owner decision «شركة تسويق أوتوماتيكية»:
   فهمي (the OpenRouter/Alibaba assistants) prepares the daily + weekly marketing
   drafts on schedule, and the OWNER reviews and publishes. NOTHING in this
   module approves, publishes, sends, or spends: every job it enqueues still
   lands in `review` and waits for her decision, and financial kinds stay
   owner-only through the engine's unchanged RBAC.

   Cadence (chosen by the owner): daily + weekly, both Cairo-anchored:
   - daily   at/after 07:00 Cairo, once per Cairo day  -> up to 3 products,
             content_draft + an alternating reel/community brief, AI cap 4/day;
   - weekly  at/after 07:00 Cairo, once per ISO week   -> campaign_brief
             (financial, owner-only), funnel report, SEO check, landing check,
             care campaign.

   Execution: each enqueued job gets exactly ONE pass — one attempt per ready
   provider in the engine's honest order (OpenRouter first, then the Alibaba
   Qwen trial), no retry loops; a provider failure leaves the job honestly
   `failed` and the cycle moves on. Kinds the AI providers don't support (and
   any case with no provider configured) are prepared with the local fixture —
   zero network, honestly labeled «محلية — من بيانات النظام».
   A pass costs exactly ONE attempt: handing the row to the next provider (or
   to the local template) refunds that pass's own claim, so `maxAttempts = 3`
   means three full passes — both providers plus the local fallback in each —
   instead of the old accounting that burned two attempts per pass and locked
   the working provider out after a pass and a half.
   The NEXT tick (or manual run) may give a failed job one more bounded pass
   under the engine's own `_requeueProviderFailed` policy — deliberate stops
   (cost guard, kind-not-supported) and exhausted attempts (max 3) stay
   honestly failed until the owner presses «أعد التحضير» — so a provider
   outage at 07:00 can never strand a whole day's/week's drafts forever.

   Persistence & catch-up follow the geoWatch watcher pattern
   (office-fahmy.js: startGeoWatcher): settings-persisted last-run keys, so a
   server that was down at 07:00 catches the cycle up on its next tick, and
   deterministic idempotency keys (`auto:d:{day}:…` / `auto:w:{week}:…`) make
   re-running the same day/week enqueue nothing new.

   Off-switch: MAVI_OFFICE_SCHEDULER=0 (the timer never starts — tests use
   this). The owner's toggle (office_auto_enabled) gates ONLY the timer; her
   manual POST /scheduler/run always works. */
const { get, all, setting, setSetting } = require('./db');
const { cairoDate } = require('./business-date');
require('./office-cases'); // creates office_cases — funnel/care snapshots need it even if no route was loaded yet
const { defaultEngine: engine, makeActor } = require('./office-engine');
const { AI_SUPPORTED_KINDS } = require('./openrouter-client');

/* Enqueues on the owner's behalf (financial kinds require the owner role to
   CREATE — visibility and approval stay owner-only in the engine either way).
   The id shows up honestly in the audit trail as the creator. */
const ACTOR = makeActor('system:office-scheduler', 'owner');

const DAILY_AI_CAP = 4;
const KEYS = {
  enabled: 'office_auto_enabled',
  lastDaily: 'office_auto_last_daily',
  lastWeekly: 'office_auto_last_weekly',
  lastRun: 'office_auto_last_run',
  rotation: 'office_auto_rotation',
  rotationDay: 'office_auto_rotation_day',
};

let timerFirst = null;
let timerEvery = null;
let running = false;

/* ---------- time helpers (Cairo business day / ISO week) ---------- */
function cairoHour(now) {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23',
    }).format(now));
  } catch (_) {
    return 12; // never block the cycle on a formatting edge case
  }
}

function isoWeekKey(dayKey) {
  const target = new Date(`${dayKey}T00:00:00Z`);
  target.setUTCDate(target.getUTCDate() + 4 - (target.getUTCDay() || 7)); // nearest Thursday
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/* ---------- product rotation ----------
   Deterministic per Cairo day: the rotation advances ONCE per day, so a re-run
   on the same day picks the SAME products and the idempotency keys match
   (zero duplicates). Weekly peeks at the NEXT triple (offset 3) so its checks
   don't all target today's daily products when the catalogue is big enough. */
const ACTIVE_PRODUCTS_SQL =
  "SELECT id FROM styles WHERE active = 1 AND type = 'made' AND id NOT IN ('MANUAL-CUSTOM','CUSTOM-DESIGN') AND id NOT LIKE 'DEMO%' ORDER BY id ASC";

function rotationFor(dayKey, offset = 0) {
  const active = all(ACTIVE_PRODUCTS_SQL).map((r) => r.id);
  let rot = null;
  try { rot = JSON.parse(setting(KEYS.rotation) || 'null'); } catch (_) { rot = null; }
  if (!Array.isArray(rot) || !rot.length) {
    rot = active.slice();
  } else {
    const activeSet = new Set(active);
    rot = rot.filter((id) => activeSet.has(id));
    for (const id of active) if (!rot.includes(id)) rot.push(id);
  }
  if (setting(KEYS.rotationDay) !== dayKey) {
    const n = Math.min(3, rot.length);
    if (n > 0) rot = rot.slice(n).concat(rot.slice(0, n));
    setSetting(KEYS.rotationDay, dayKey);
  }
  setSetting(KEYS.rotation, JSON.stringify(rot));
  const total = rot.length;
  if (!total) return [];
  const out = [];
  for (let i = 0; i < Math.min(3, total); i++) out.push(rot[(offset + i) % total]);
  return out;
}

function countPrefix(prefix) {
  const r = get('SELECT COUNT(*) AS n FROM office_jobs WHERE idempotency_key LIKE ?', `${prefix}%`);
  return r ? Number(r.n) || 0 : 0;
}

/* ---------- the two cycles (enqueue only) ---------- */
async function enqueueDaily(dayKey) {
  const prefix = `auto:d:${dayKey}:`;
  let used = countPrefix(prefix); // already-enqueued jobs count against the cap too
  let existing = 0;
  let skipped = 0;
  const enqueued = [];

  const products = rotationFor(dayKey, 0);
  const dayNum = Number(dayKey.slice(8, 10)) || 1;
  const channel = dayNum % 2 === 0 ? 'instagram' : 'facebook';
  const other = channel === 'instagram' ? 'facebook' : 'instagram';

  const plans = [];
  if (products[0]) {
    plans.push({ kind: 'content_draft', pid: products[0], payload: { product_id: products[0], channel } });
  }
  if (products[1]) {
    plans.push(dayNum % 2 === 0
      ? { kind: 'visual_reel_brief', pid: products[1], payload: { product_id: products[1] } }
      : { kind: 'community_followup_draft', pid: products[1], payload: { product_id: products[1], channel } });
  }
  if (products[2]) {
    plans.push({ kind: 'content_draft', pid: products[2], payload: { product_id: products[2], channel: other } });
  }

  for (const plan of plans) {
    if (used >= DAILY_AI_CAP) { skipped++; continue; }
    const key = `${prefix}${plan.kind}:${plan.pid}`.slice(0, 100);
    try {
      const before = get('SELECT id FROM office_jobs WHERE idempotency_key = ?', key);
      const row = engine.enqueue(plan.kind, plan.payload, key, ACTOR);
      if (before) existing++;
      else { used++; enqueued.push(row.id); }
    } catch (_) {
      skipped++; // e.g. a product was deactivated between rotation and enqueue — honest skip, the cycle continues
    }
  }
  return { enqueued: enqueued.length, enqueued_job_ids: enqueued, existing, skipped, products: products.length };
}

async function enqueueWeekly(weekKey, dayKey) {
  const prefix = `auto:w:${weekKey}:`;
  let existing = 0;
  let skipped = 0;
  const enqueued = [];
  const products = rotationFor(dayKey, 3);

  const plans = [
    products[0]
      ? { kind: 'campaign_brief', pid: products[0], payload: { product_id: products[0], channel: 'instagram', daily_budget_egp: 50 } }
      : null,
    { kind: 'funnel_attribution_report', pid: 'ops', payload: {} },
    products[1] ? { kind: 'seo_readiness_check', pid: products[1], payload: { product_id: products[1] } } : null,
    products[2] ? { kind: 'landing_page_check', pid: products[2], payload: { product_id: products[2] } } : null,
    { kind: 'care_campaign_draft', pid: 'care', payload: {} },
  ];

  for (const plan of plans) {
    if (!plan) { skipped++; continue; }
    const key = `${prefix}${plan.kind}:${plan.pid}`.slice(0, 100);
    try {
      const before = get('SELECT id FROM office_jobs WHERE idempotency_key = ?', key);
      const row = engine.enqueue(plan.kind, plan.payload, key, ACTOR);
      if (before) existing++;
      else enqueued.push(row.id);
    } catch (_) {
      skipped++;
    }
  }
  return { enqueued: enqueued.length, enqueued_job_ids: enqueued, existing, skipped, products: products.length };
}

/* ---------- execution: one pass per job, one attempt per provider ---------- */
async function executeOne(jobId, kind) {
  const aiKind = AI_SUPPORTED_KINDS.includes(kind);
  let providers = [];
  if (aiKind) {
    try { providers = engine._readyAiProviders(); } catch (_) { providers = []; }
  }
  if (!providers.length) {
    // No provider configured (or not an AI kind): honest local prepare, zero network.
    return engine.runOnce({ provider: 'fixture', jobId });
  }
  let last = null;
  for (let i = 0; i < providers.length; i++) {
    try {
      last = await engine.runOnce({ provider: providers[i].name, jobId });
    } catch (err) {
      last = { status: 'failed', error_code: (err && err.code) || 'provider_connection_failed_no_automatic_retry' };
    }
    if (last && last.status === 'review') return last;
    /* One attempt per provider, never a retry of the same one: hand the job to
       the NEXT provider with a single requeue. Deliberate engine stops (cost
       guard, kind-not-supported) and exhausted attempts stay failed — the
       cycle simply moves on to the next job. */
    if (i < providers.length - 1) {
      /* `continuePass`: the claim this attempt counted is refunded, so one pass
         costs ONE attempt — the working second provider keeps getting its turn
         instead of being locked out after a pass and a half. */
      try { engine._requeueProviderFailed(jobId, { continuePass: true }); } catch (_) { /* best-effort */ }
      const st = get('SELECT status FROM office_jobs WHERE id = ?', jobId);
      if (!st || st.status !== 'queued') break;
    }
  }
  return last || { status: 'idle' };
}

async function sweepQueued() {
  /* Recovery pass FIRST: an automatic job that failed only because no provider
     was available (rate limit, outage, key not saved yet) gets ONE more bounded
     pass under the ENGINE's own policy — `_requeueProviderFailed` refuses to
     touch deliberate stops (cost guard, kind-not-supported) and jobs whose
     attempts are already spent (max 3), so this can never become a retry loop.
     Without it a provider outage at 07:00 would strand the whole day's (and
     the week's) drafts in `failed` with no recovery path anywhere in the API.
     Only `auto:` keys are eligible — the owner's manual and legacy jobs are
     never resurrected, and nothing is ever approved. */
  const failedRows = all(
    `SELECT id FROM office_jobs
     WHERE status = 'failed' AND idempotency_key LIKE 'auto:%'
     ORDER BY created_at ASC, id ASC`
  );
  let requeued = 0;
  for (const row of failedRows) {
    try { engine._requeueProviderFailed(row.id); } catch (_) { /* best-effort */ }
    const st = get('SELECT status FROM office_jobs WHERE id = ?', row.id);
    if (st && st.status === 'queued') requeued++;
  }

  /* ALL queued automatic jobs, not just today's: a draft enqueued before a
     restart (or a provider outage) gets its one pass on the next tick instead
     of sitting queued forever. */
  const rows = all(
    `SELECT id, kind FROM office_jobs
     WHERE status = 'queued' AND idempotency_key LIKE 'auto:%'
     ORDER BY created_at ASC, id ASC`
  );
  const out = { requeued, swept: 0, review: 0, failed: 0, other: 0, ai_ok: 0, local: 0 };
  for (const row of rows) {
    let step = null;
    try {
      step = await executeOne(row.id, row.kind);
    } catch (err) {
      step = { status: 'failed', error_code: (err && err.code) || 'executor_error' };
    }
    out.swept++;
    if (step && step.status === 'review') {
      out.review++;
      if (step.mode === 'openrouter' || step.mode === 'alibaba') out.ai_ok++;
      else out.local++;
    } else if (step && step.status === 'failed') {
      out.failed++;
    } else {
      out.other++;
    }
  }
  return out;
}

/* ---------- owner-visible state (settings-persisted) ---------- */
function schedulerStatus() {
  let lastRun = null;
  try { lastRun = JSON.parse(setting(KEYS.lastRun) || 'null'); } catch (_) { lastRun = null; }
  return {
    enabled: setting(KEYS.enabled) === '1',
    running,
    last_daily: setting(KEYS.lastDaily),
    last_weekly: setting(KEYS.lastWeekly),
    last_run: lastRun && typeof lastRun === 'object' ? lastRun : null,
    ai_cap_per_day: DAILY_AI_CAP,
  };
}

function setAutoEnabled(enabled) {
  setSetting(KEYS.enabled, enabled ? '1' : '0');
  return schedulerStatus();
}

function recordRun(scope, dayKey, stats) {
  setSetting(KEYS.lastRun, JSON.stringify({
    at: Date.now(),
    scope,
    day_key: dayKey,
    enqueued: stats.enqueued || 0,
    existing: stats.existing || 0,
    skipped: stats.skipped || 0,
    requeued: stats.requeued || 0,
    swept: stats.swept || 0,
    review: stats.review || 0,
    failed: stats.failed || 0,
    ai_ok: stats.ai_ok || 0,
    local: stats.local || 0,
  }));
}

/* ---------- the cycle entry point (timer + owner's «تشغيل الآن») ---------- */
async function runDueCycles(opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date();
  const afterSeven = opts.afterSeven === true;
  const hourGate = Number.isFinite(Number(opts.hourGate)) ? Number(opts.hourGate) : 7;
  if (running) return Object.assign({ daily: null, weekly: null, skipped: 'already_running' }, schedulerStatus());
  running = true;
  try {
    const out = { daily: null, weekly: null };
    const dayKey = cairoDate(now.toISOString());
    if (!dayKey) return Object.assign(out, { error: 'bad_clock' }, schedulerStatus());
    // The timer waits for the Cairo morning; the owner's manual run never does.
    if (afterSeven && cairoHour(now) < hourGate) {
      return Object.assign(out, { deferred: 'before_07_cairo' }, schedulerStatus());
    }
    const weekKey = isoWeekKey(dayKey);
    const dueDaily = setting(KEYS.lastDaily) !== dayKey;
    const dueWeekly = setting(KEYS.lastWeekly) !== weekKey;

    if (dueDaily) out.daily = await enqueueDaily(dayKey);
    if (dueWeekly) out.weekly = await enqueueWeekly(weekKey, dayKey);
    const sweep = await sweepQueued();

    if (dueDaily) setSetting(KEYS.lastDaily, dayKey);
    if (dueWeekly) setSetting(KEYS.lastWeekly, weekKey);

    const scopes = [...(dueDaily ? ['daily'] : []), ...(dueWeekly ? ['weekly'] : [])];
    if (scopes.length || sweep.swept > 0) {
      recordRun(scopes.join('+') || 'sweep', dayKey, {
        enqueued: (out.daily ? out.daily.enqueued : 0) + (out.weekly ? out.weekly.enqueued : 0),
        existing: (out.daily ? out.daily.existing : 0) + (out.weekly ? out.weekly.existing : 0),
        skipped: (out.daily ? out.daily.skipped : 0) + (out.weekly ? out.weekly.skipped : 0),
        requeued: sweep.requeued, // surfaced to the owner's panel line (was dropped here)
        swept: sweep.swept, review: sweep.review, failed: sweep.failed,
        ai_ok: sweep.ai_ok, local: sweep.local,
      });
    }
    const status = schedulerStatus();
    status.running = false; // the response describes the completed run, not a lock we still hold
    return Object.assign(out, sweep, status);
  } finally {
    running = false;
  }
}

/* ---------- the watcher (geoWatch pattern) ---------- */
function startOfficeScheduler() {
  if (process.env.MAVI_OFFICE_SCHEDULER === '0' || timerEvery) return false;
  const firstMs = Math.max(1000, Number(process.env.MAVI_OFFICE_SCHEDULER_FIRST_MS) || 20000);
  const everyMs = Math.max(0.05, Number(process.env.MAVI_OFFICE_SCHEDULER_MINUTES) || 10) * 60000;
  /* Cairo morning gate (default 07:00). Tests set MAVI_OFFICE_SCHEDULER_HOUR=0 so
     the catch-up assertion does not depend on the wall clock of the machine. */
  const hourGate = Number.isFinite(Number(process.env.MAVI_OFFICE_SCHEDULER_HOUR))
    ? Number(process.env.MAVI_OFFICE_SCHEDULER_HOUR)
    : 7;
  const tick = () => {
    if (setting(KEYS.enabled) !== '1') return; // the owner's toggle gates the timer only
    runDueCycles({ afterSeven: true, hourGate }).catch(() => { /* best-effort tick */ });
  };
  try {
    const t = setTimeout(tick, firstMs);
    if (t.unref) t.unref();
    timerFirst = t;
    timerEvery = setInterval(tick, everyMs);
    if (timerEvery.unref) timerEvery.unref();
  } catch (_) {
    return false; // timers are best-effort
  }
  return true;
}

function stopOfficeScheduler() {
  if (timerFirst) { clearTimeout(timerFirst); timerFirst = null; }
  if (timerEvery) { clearInterval(timerEvery); timerEvery = null; }
}

module.exports = {
  startOfficeScheduler,
  stopOfficeScheduler,
  schedulerStatus,
  setAutoEnabled,
  runDueCycles,
  DAILY_AI_CAP,
};
