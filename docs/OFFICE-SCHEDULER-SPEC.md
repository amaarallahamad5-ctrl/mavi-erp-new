# المكتب التسويقي التلقائي — Office Auto-Scheduler Spec (Project A)

Owner decision: «شركة تسويق أوتوماتيكية» — فهمي (OpenRouter/Alibaba assistants) executes
marketing work automatically on a **daily + weekly** cadence; the owner's role stays
**review & publish only**. Nothing is ever auto-approved, auto-published, or sent.

Cadence chosen by the owner: **مزيج يومي + أسبوعي (Recommended)**.

## 1. Goals / non-goals

Goals
- Enqueue marketing drafts on a schedule (settings-persisted, survives restarts, catches
  up missed schedules after downtime).
- Execute each enqueued job with **one attempt per ready AI provider** (OpenRouter first,
  then Alibaba — the engine's `_readyAiProviders()` order), **no retry loops**.
- Owner controls it with ONE toggle («تشغيل تلقائي») + sees «آخر تشغيل تلقائي وعدد المسودات».
- Free-tier friendly: **max 4 AI jobs per day**.

Non-goals (unchanged / out of scope)
- No auto-approval, no auto-publish, no external sends — every draft still lands in
  `review` and waits for the owner (approval/publish flows untouched).
- Financial jobs (`campaign_brief`, `paid_ad_setup_draft`, …) stay owner-only both in
  create and visibility (RBAC in `office-engine.enqueue` / `_assertKindAccess` unchanged).
- No auto-posting to Instagram/Facebook (owner publishes manually).
- Project B (Google add/accept/indexing/visibility) is a separate, later design.

## 2. Architecture

New file `src/office-scheduler.js`, mirroring the existing `geoWatch` watcher pattern
(`office-fahmy.js: startGeoWatcher`, wired at `server.js:28`):

```
startOfficeScheduler()          // called from src/server.js next to startGeoWatcher()
  ├─ env MAVI_OFFICE_SCHEDULER=0  → never starts (off-switch, tests use this)
  ├─ env MAVI_OFFICE_SCHEDULER_HOUR → morning gate hour (default 7; tests set 0)
  ├─ settings-persisted state (db.setting / db.setSetting)
  ├─ setTimeout(first tick) + setInterval(tick)  — both unref()'d, like geoWatch
  └─ tick():
       if (!enabled) return                     // the owner's toggle gates the TIMER only
       runDueCycles({ afterSeven: true, hourGate })
         dayKey  = cairoDate(now)               // src/business-date.js
         if (Cairo hour < hourGate) → defer (catch up on a later tick)
         if (dayKey !== last_daily)  → enqueueDaily(dayKey)
         if (weekKey !== last_weekly)→ enqueueWeekly(weekKey, dayKey)
         requeue failed `auto:` jobs (engine policy)      // bounded recovery
         sweep every queued job with key prefix `auto:`   // one execution pass each
         persist { last_daily, last_weekly, last_run, ... }
```

Missed schedules catch up: state stores the last **completed** day/week key, so a server
that was down at 07:00 runs the cycle on the next tick after boot (as long as it is ≥07:00
Cairo). Running the cycle twice for the same key is additionally impossible because every
enqueue uses a **deterministic idempotency key** (see §4) that `office-engine.enqueue`
deduplicates (`office-engine.js:1845`). The sweep deliberately matches **all** `auto:`
queued jobs, not just today's, so a draft enqueued right before a restart still gets its
pass instead of sitting `queued` forever. Before that pass it requeues **failed** `auto:`
jobs under `_requeueProviderFailed` (§4), so a provider outage at 07:00 cannot strand a
whole day's drafts forever.

### Settings keys (all in `settings` table)

| key | meaning |
|---|---|
| `office_auto_enabled` | `'1'` / `'0'` — owner toggle (default `'0'`) |
| `office_auto_last_daily` | last completed daily cycle dayKey (`YYYY-MM-DD`) |
| `office_auto_last_weekly` | last completed weekly cycle weekKey (`YYYY-Www`) |
| `office_auto_last_run` | JSON `{ at, scope: 'daily'\|'weekly'\|'daily+weekly'\|'sweep', day_key, enqueued, existing, skipped, requeued, swept, review, failed, ai_ok, local }` — shown in the UI |
| `office_auto_rotation` / `office_auto_rotation_day` | persisted product-rotation list + the Cairo day it last advanced on |

## 3. Cycles

### Daily (once per Cairo day, at/after 07:00 Cairo)

1. Pick up to **3 active catalogue products** that have **no auto draft today**
   (query pattern from `office-engine.js:2484` plus the snapshot's approval rule
   `office-engine.js:522` — `styles WHERE active=1 AND type='made' AND id NOT IN
   ('MANUAL-CUSTOM','CUSTOM-DESIGN') AND id NOT LIKE 'DEMO%'`; `type='made'` is
   required because `computeSubjectSnapshot` marks non-`made` styles
   `approvable:false` and `enqueue` rejects them with `subject_not_active`).
   Selection rotates across days — a persisted rotation list advanced once per
   Cairo day, so a same-day re-run picks the SAME products and the idempotency
   keys match (zero duplicates).
2. For each picked product, enqueue:
   - `content_draft` (employee `laila`) — payload `{ product_id, channel }`,
     channel alternates `instagram`/`facebook` by day parity;
   - `visual_reel_brief` (employee `maya`) — payload `{ product_id }` — **on even Cairo
     day-of-month**;
   - `community_followup_draft` (employee `jana`) — payload `{ product_id, channel }` —
     **on odd Cairo day-of-month** (the alternating third slot).
3. **AI cap 4/day**: count jobs enqueued today by the scheduler (idempotency prefix
   `auto:d:{dayKey}:`) — never enqueue more than 4 AI-capable jobs in one day. Non-AI
   kinds (the two checks below) do not count against the cap… they are weekly anyway.

### Weekly (once per ISO week, at/after 07:00 Cairo on the week's first tick)

Enqueue, each with its own deterministic key `auto:w:{weekKey}:{kind}:{subject}`:

| kind | employee | payload | notes |
|---|---|---|---|
| `campaign_brief` | karim | `{ product_id, channel, daily_budget_egp }` (budget = fixed planning cap 50, integer 1–100) | **financial → owner-only create/visibility** (engine RBAC) |
| `funnel_attribution_report` | farah | `{}` | ops report, local data |
| `seo_readiness_check` | nadine | `{ product_id }` | AI-capable |
| `landing_page_check` | adam | `{ product_id }` | AI-capable |
| `care_campaign_draft` | basma | `{}` | customer-care, local data |

Same product-rotation rule as daily (products not auto-covered this week first).

## 4. Execution after enqueue

For every job the scheduler enqueues it performs **exactly one execution pass**:

```js
// office-scheduler.js — executeOne(), per job, one attempt per provider
const providers = aiSupported(kind) ? engine._readyAiProviders() : []; // openrouter first, then alibaba
if (!providers.length) return engine.runOnce({ provider: 'fixture', jobId }); // honest local prepare
for (let i = 0; i < providers.length; i++) {
  step = await engine.runOnce({ provider: providers[i].name, jobId }); // ONE call, no retry of the same provider
  if (step.status === 'review') return step;
  // hand over to the next provider — refunding THIS pass's own claim (see below)
  if (i < providers.length - 1) engine._requeueProviderFailed(jobId, { continuePass: true });
}
```

- **One pass costs exactly ONE attempt.** Every `claim()` increments `attempts`, and
  handing the row to the next step (provider → next provider, provider → local
  template) calls `_requeueProviderFailed(id, { continuePass: true })`, which refunds
  the claim the pass just made. Without that refund one pass burned **2 of the 3**
  allowed attempts, so `maxAttempts = 3` lasted a pass and a half and the *second*
  (working) provider was locked out forever. With it, `maxAttempts = 3` means **three
  full passes** — both providers plus the local fallback in each — and the recovery
  pass (no refund, it starts a NEW pass) can never become a retry loop.
- `_readyAiProviders` (office-engine.js) returns the honest order — OpenRouter
  first, then the Alibaba Qwen trial; each provider gets **at most one attempt**, and
  a deliberate engine stop (`ai_provider_kind_not_supported`, cost-guard
  `unexpected_reported_cost_stop_and_check_dashboard`) is never retried or requeued
  (`_requeueProviderFailed` NO_FALLBACK_CODES, office-engine.js).
  `_attemptAiProviders` performs the same in-pass hand-over, so the second provider
  really runs there too (it previously returned `idle`, because `claim()` only picks
  `queued` rows while provider 1's failure had left the row `failed`).
- Jobs whose kind is not in `AI_SUPPORTED_KINDS` (`funnel_attribution_report`,
  `care_campaign_draft`), and every job when no provider is configured, are prepared
  with the local fixture directly — honest «محلية — من بيانات النظام» label, zero network.
- A provider failure leaves the job `failed` (honest `error_code`); **the cycle continues
  to the next job** — one bad draft never blocks the rest. Failed jobs stay visible in
  the archive filter for the owner.
- **Recovery**: the *next* run (timer tick or «تشغيل الآن») gives a failed **`auto:`**
  job one more bounded pass via the engine's own `_requeueProviderFailed` policy —
  deliberate stops (`ai_provider_kind_not_supported`, the cost guard) and jobs already at
  `maxAttempts = 3` are never touched, so this can't become a retry loop. Without it an
  outage at 07:00 would strand the whole day's (and the week's) drafts in `failed` with
  no recovery path anywhere in the API. Manual/legacy jobs are never resurrected; the
  count is reported as `requeued` in `last_run`. Nothing is ever auto-approved.
- **Owner's way back from the cap**: `POST /jobs/:id/requeue` (owner-only, exact body)
  — «أعد التحضير» puts a stopped job back on the queue with a **fresh** budget
  (`attempts = 0`, stale `error_code` cleared, `result` dropped), audited as
  `owner_requested_requeue`. It is explicit human action, so unlike the sweep it may
  touch any stopped job and it is the only thing that can reset the budget; staff get
  `403`.
- The sweep after enqueue covers **every `queued` job whose idempotency key starts
  `auto:`** (not only today's), so a draft enqueued right before a restart still gets
  its pass on the next tick instead of sitting queued forever.
- No `drainQueue`, no `aiFirstPrepare` loops inside the scheduler (those remain available
  on the owner's manual buttons).

The scheduler never calls `review(...)`, `approve`, `execute`, or any publish path.

## 5. Routes (`src/office-routes.js`, mounted under `/api/admin/office`)

| route | auth | body | behavior |
|---|---|---|---|
| `GET /scheduler` | `A.requireOwner` | — | `{ enabled, last_run, last_daily, last_weekly, ai_cap_per_day: 4, running }` |
| `POST /scheduler` | `A.requireOwner` | `{ enabled: boolean }` | exact-body check; persists `office_auto_enabled`; returns the same shape as GET |
| `POST /scheduler/run` | `A.requireOwner` | `{}` | runs the due cycle(s) **now** (catch-up style, respects the same day/week idempotency) so the owner can trigger/verify without waiting — still enqueues only, then one execution pass per job, still no approval |
| `POST /jobs/:id/requeue` | `A.requireOwner` | `{}` | «أعد التحضير»: a **stopped** job returns to the queue with a fresh attempt budget (`attempts = 0`), audited; non-stopped jobs → `409 job_not_failed` |

Staff get `403` (owner-only financial visibility is preserved — same policy as `/ai/config`).

## 6. UI (`public/admin/`, owner-only, inside the existing owner toolbar area)

- One compact box in the summary tab toolbar (next to the daily-cycle button):
  - toggle button «التشغيل التلقائي: مفعّل/متوقف» → `officeApi('/scheduler', { method:'POST', body:{ enabled } })`;
  - status line: «آخر تشغيل تلقائي: {date} — {n} مسودة» from `last_run`.
- Rendered only when `isOwner()`; `staff` never sees it.
- Must not violate `test/office-simplicity.test.js`: no third tab, no AI-settings
  surfaces, no chat, no `openrouter` mentions beyond the existing ≤4 (the box says
  «تشغيل تلقائي» only — provider names stay out of the UI).
- Cache-bust: bump `office.css?v=` and `office.js?v=` in `public/admin/index.html`.

## 7. Tests (`test/office-scheduler.test.js`)

Spawn-server harness (copy `test/office-ai-config.test.js`), isolated temp DB, seeded:

1. Staff `GET/POST /scheduler` and `POST /scheduler/run` → 403; owner GET →
   `enabled:false`, `last_run:null`, `ai_cap_per_day:4` initially.
2. Owner POST `{enabled:true}` → persisted (GET reflects it); exact-body enforced
   (extra field → 400, non-boolean `enabled` → 400, non-empty run body → 400).
3. Enable → **the spawned server's timer catches up the missed morning cycle after
   boot** (asserted by polling GET until `last_daily === today` and
   `last_run.scope === 'daily+weekly'`, with `swept >= 8`). The morning gate is
   pinned with `MAVI_OFFICE_SCHEDULER_HOUR=0` so this does not depend on wall clock.
4. Daily shape: exactly 3 jobs under `auto:d:{today}:` (2 `content_draft` + the
   alternating `visual_reel_brief`/`community_followup_draft` by day parity), ≤ 4 cap.
5. Weekly shape: exactly 5 jobs under `auto:w:{weekKey}:` incl. `campaign_brief`
   with `visibility='owner'`; staff `GET /jobs` never contains a `campaign_brief`.
6. Execution honesty: **every** `auto:%` job ends `review` — never `approved`.
7. Idempotency: `POST /scheduler/run` same day/week → `daily:null`, `weekly:null`,
   row counts unchanged.
8. Toggle gates ONLY the timer: with the toggle off, a stale day/week key stays
   untouched across ≥1 timer tick, while the manual run still executes it (0 new rows)
   and restores the keys.
9. In-process: default state off, toggle persists, morning gate defers without
   enqueueing, `MAVI_OFFICE_SCHEDULER=0` keeps `startOfficeScheduler()` a no-op, and
   start/stop/restart behave.
10. Recovery (9c): a failed `auto:` clone is requeued by the next run and completes
    to `review`; a `manual:` clone is never touched; `last_run.requeued >= 1`.
11. Attempt budget (9d) + `test/office-attempt-budget.test.js`: a job already at
    `maxAttempts = 3` stays `failed`; staff `POST /jobs/:id/requeue` → `403`; the
    owner's press → `queued` with `attempts = 0` and the very next pass prepares it
    to `review`. The unit suite additionally pins one-pass-one-attempt, the in-pass
    refund, provider 2 really running, and deliberate stops never being requeued.

## 8. Files touched

| file | change |
|---|---|
| `src/office-scheduler.js` | **new** — cycles, settings, timer, exports |
| `src/server.js` | `require('./office-scheduler').startOfficeScheduler();` next to line 28 |
| `src/office-routes.js` | 4 owner routes (`GET/POST /scheduler`, `POST /scheduler/run`, `POST /jobs/:id/requeue`) |
| `src/office-engine.js` | `_requeueProviderFailed(id, {continuePass})` refund, in-pass hand-over in `_attemptAiProviders`, `requeueFailedForOwner` |
| `public/admin/index.html` | bump `?v=` on office.css/office.js |
| `public/admin/office.js` | owner toggle box + handlers, «أعد التحضير» button |
| `public/admin/office.css` | tiny styles for the box |
| `test/office-scheduler.test.js` | **new** suite |
| `test/office-attempt-budget.test.js` | **new** suite — one-pass-one-attempt contract |
| `docs/OFFICE-SCHEDULER-SPEC.md` | this doc |

## 9. Verification plan

1. Full suite `scripts/run-tests.js` (backgrounded, alone) → 63/63 green.
2. `SHA256SUMS` regenerate + `--check`; commit (single-quote message) + push.
3. Restart local server; browser-verify: toggle on → `POST /scheduler/run` → drafts appear
   in «المسودات» with honest provenance; console 0 errors; simplicity test still green.
4. Then Project B (Google visibility) gets its own design.
