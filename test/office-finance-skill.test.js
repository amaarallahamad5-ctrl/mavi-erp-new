'use strict';
/* FIN SKILL: مهارة فهمي المالية (owner request 29.11 — apply the "FinSkills"
   methodology to her business). The skill is 100% LOCAL: money and costs
   never leave the system (no provider call on the path). The brief's numbers
   must equal what the raw DB rows say, and the owner-only route must refuse
   staff. The UI gets a one-tap «💰 مهارة فهمي المالية» button. */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');

test('Fahmy FIN skill: local financial brief matches the real DB, owner-only, privacy locked', async () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.js'), 'utf8');
  assert.ok(uiSrc.includes('officeFahmyFinanceModal') && uiSrc.includes('مهارة فهمي المالية'), 'the one-tap finance skill button must exist');
  assert.ok(uiSrc.includes('مش بتخرج من نظامك أبدًا'), 'the privacy promise must be visible: money never leaves');
  const routesSrc = fs.readFileSync(path.join(ROOT, 'src/office-routes.js'), 'utf8');
  const finSection = routesSrc.slice(routesSrc.indexOf("'/fahmy/finance'") - 400, routesSrc.indexOf("'/fahmy/finance'") + 400);
  assert.ok(!/fetch\(|createLiveTransport|transport\(/.test(finSection), 'the finance skill path must have NO outbound capability');
  const engineSrc = fs.readFileSync(path.join(ROOT, 'src/office-fahmy.js'), 'utf8');
  const finFn = engineSrc.slice(engineSrc.indexOf('function collectFinanceBrief'), engineSrc.indexOf('function financeBrief'));
  assert.ok(!/fetch\(|transport|require\('\.\/free-agent-client'\)|openrouter/.test(finFn), 'the finance engine computes locally only');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-fin-'));
  const dbPath = path.join(tmpDir, 'fin.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);

  const PORT = 3101;
  const BASE = `http://127.0.0.1:${PORT}`;
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MAVI_OPENROUTER_ENABLED: '0' },
    stdio: 'ignore',
  });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('server did not start')), 20000);
      const poll = async () => {
        try { const r = await fetch(`${BASE}/store/`); if (r.status < 502) return resolve(); } catch (_) {}
        setTimeout(poll, 250);
      };
      poll();
    });
    const login = async (email, password) => {
      const r = await fetch(`${BASE}/api/admin/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      assert.strictEqual(r.status, 200);
      return (await r.json()).token;
    };
    const ownerT = await login('owner@mavi.eg', 'mavi-owner');
    const staffT = await login('staff@mavi.eg', 'mavi-staff');
    const api = (p, token) => fetch(`${BASE}/api/admin/office${p}`, { headers: { 'X-Mavi-Token': token } });

    const staffRes = await api('/fahmy/finance', staffT);
    assert.strictEqual(staffRes.status, 403, 'staff must never see the financial brief');

    const res = await api('/fahmy/finance', ownerT);
    assert.strictEqual(res.status, 200);
    const { brief } = await res.json();

    // ground truth straight from the seeded DB
    const Database = require('better-sqlite3');
    const db = new Database(dbPath, { readonly: true });
    const rows = db.prepare(
      `SELECT o.delivery_fee,
         COALESCE((SELECT SUM(oi.unit_price * oi.qty) FROM order_items oi WHERE oi.order_id = o.id), 0) AS goods,
         COALESCE((SELECT SUM(oi.unit_cost * oi.qty) FROM order_items oi WHERE oi.order_id = o.id), 0) AS cost,
         COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
       FROM orders o WHERE o.status != 'cancelled'`
    ).all();
    db.close();
    const invoiced = rows.reduce((a, r) => a + r.goods + r.delivery_fee, 0);
    const paid = rows.reduce((a, r) => a + r.paid, 0);
    const cogs = rows.reduce((a, r) => a + r.cost, 0);

    assert.strictEqual(brief.invoiced_total, Math.round(invoiced), 'the brief invoiced total must equal the raw DB sum');
    assert.strictEqual(brief.paid_total, Math.round(paid), 'the collected total must equal the raw payments sum');
    assert.strictEqual(brief.cogs_total, Math.round(cogs), 'the cost total must equal the raw costs sum');
    assert.strictEqual(brief.gross_profit, Math.round(invoiced - cogs), 'gross profit must be invoiced minus costs');
    assert.strictEqual(brief.outstanding_total, Math.round(Math.max(0, invoiced - paid)), 'outstanding must be invoiced minus collected');
    assert.ok(brief.margin_pct === Math.round(((invoiced - cogs) / invoiced) * 100), 'the margin is computed from real totals');
    assert.ok(brief.summary_ar.includes('جنيه'), 'the summary speaks plain Arabic with real money');
    assert.ok(Array.isArray(brief.alerts) && brief.alerts.length >= 1, 'honest alerts ride along');
    assert.ok(Array.isArray(brief.recommendations) && brief.recommendations.length >= 1, 'actionable recommendations ride along');
  } finally {
    child.kill('SIGKILL');
  }

  console.log('FIN-SKILL-OK');
});
