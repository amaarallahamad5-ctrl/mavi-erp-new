'use strict';
/* حزمة اليوم (owner request 09.12 «للاستخدام المباشر»): every daily idea
   ships a ready IMAGE + POST + AD, the فهمي modal is calm (idea → kit →
   skills → settings), and no idea repeats within a 7-day window (owner
   complaint: «بيلف ويدور في نفس الحاجة»). Locks:
   - kit schema columns (ad_json / image_spec_json) + local kit builders
   - GET /fahmy/today returns idea.ad (FULL details) + idea.image_spec + post
   - kit copy is PUBLIC-SAFE: no order codes, no customer data, no provider speak
   - the creative photo is a real served image (no invented image generation)
   - staff stays 403
   - anti-repetition: buildIdeaForDay skips topics used in the last 7 days and
     dailySteer carries a 7-title avoid list + the recent topic keys
   - UI: kit section, canvas renderer, download + one-tap copy buttons */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');

test('Fahmy kit: schema, builders, calm UI surface, anti-repetition rotation', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.js'), 'utf8');
  assert.ok(uiSrc.includes('officeFahmyKitHtml'), 'the ready-kit section exists in the modal');
  assert.ok(uiSrc.includes('جاهز للاستخدام المباشر'), 'the kit band is named for the owner');
  assert.ok(uiSrc.includes('officeRenderFahmyImage'), 'the image renderer exists');
  assert.ok(uiSrc.includes("'canvas'") || uiSrc.includes('"canvas"') || uiSrc.includes('canvas'), 'the image is drawn on canvas in her browser');
  assert.ok(uiSrc.includes('officeDownloadFahmyImage'), 'the ready image can be downloaded');
  assert.ok(uiSrc.includes('officeCopyFahmyAd'), 'the full ad is copyable in one tap');
  assert.ok(uiSrc.includes('of-kit-grid') && uiSrc.includes('of-skill-grid'), 'the calm kit + skills layout exists');
  assert.ok(uiSrc.includes('حزمة اليوم التسويقية'), 'the modal opens as a calm daily kit');

  const cssSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.css'), 'utf8');
  assert.ok(cssSrc.includes('.of-kit-grid') && cssSrc.includes('.of-idea '), 'the calm styling lives in office.css');
  assert.ok(!/min-width:\s*(3[3-9]\d|[4-9]\d\d)px/.test(cssSrc), 'no rigid wide min-width sneaks into office.css');

  const src = fs.readFileSync(path.join(ROOT, 'src/office-fahmy.js'), 'utf8');
  assert.ok(src.includes('ad_json') && src.includes('image_spec_json'), 'the kit columns exist in the schema');
  assert.ok(src.includes('buildLocalPost') && src.includes('buildLocalAd') && src.includes('buildImageSpecForIdea'), 'the local kit builders exist');
  assert.ok(src.includes('LIMIT 7'), 'the local rotation skips the topics of the last 7 days');
  assert.ok(src.includes('normalizeAd') && src.includes('normalizeImageSpec'), 'engine-provided kit parts are validated in ONE place');

  const faSrc = fs.readFileSync(path.join(ROOT, 'src/free-agent-client.js'), 'utf8');
  const orSrc = fs.readFileSync(path.join(ROOT, 'src/openrouter-client.js'), 'utf8');
  assert.ok(faSrc.includes('budget_egp') && orSrc.includes('budget_egp'), 'both engines are asked for the full ad details');
  assert.ok(faSrc.includes('avoid_recent_topics') && orSrc.includes('avoid_recent_topics'), 'both engines receive the recent-topic no-repeat list');

  // anti-repetition unit: a topic used today is skipped on the next pick
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-kit-unit-'));
  const dbPath = path.join(tmpDir, 'kit.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);
  const script = `
process.env.DB_PATH = ${JSON.stringify(dbPath)};
const assert = require('assert');
const F = require(${JSON.stringify(path.join(ROOT, 'src/office-fahmy'))});
const topics = F.topicsFromBrief(F.collectBrief());
assert.ok(topics.length >= 2, 'the seeded brief offers at least two angles, got ' + topics.length);
const pickA = F.buildIdeaForDay('2026-12-09', []);
assert.ok(pickA && pickA.topic && pickA.title, 'an angle is picked');
const pickB = F.buildIdeaForDay('2026-12-09', [pickA.topic]);
assert.notStrictEqual(pickB.topic, pickA.topic, 'a topic already used today is skipped: ' + pickA.topic);
const steer = F.dailySteer('2026-12-09', ['t1','t2','t3','t4','t5','t6','t7','t8'], ['late_promises']);
assert.strictEqual(steer.avoid.length, 7, 'seven recent titles ride along as the no-repeat list');
assert.deepStrictEqual(steer.topics, ['late_promises'], 'recent topic keys ride along too');
console.log('KIT-UNIT-OK');
`;
  const unit = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8', env: { ...process.env } });
  assert.strictEqual(unit.status, 0, unit.stdout + unit.stderr);
  assert.ok(unit.stdout.includes('KIT-UNIT-OK'), unit.stdout);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
});

test('Fahmy kit over the API: full ad + image spec + post, public-safe, owner-only', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-kit-api-'));
  const dbPath = path.join(tmpDir, 'kit-api.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);

  const PORT = 3113;
  const BASE = `http://127.0.0.1:${PORT}`;
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      DB_PATH: dbPath,
      PORT: String(PORT),
      MAVI_FREE_AGENT_ENABLED: '0',
      MAVI_OPENROUTER_ENABLED: '0',
    },
    stdio: 'ignore',
  });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('server did not start')), 20000);
      const poll = async () => {
        try { const r = await fetch(`${BASE}/store/`); if (r.status < 502) { clearTimeout(t); return resolve(); } } catch (_) {}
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
    const api = (method, p, token) => fetch(`${BASE}/api/admin/office${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Mavi-Token': token } : {}) },
    });

    const staffRes = await api('GET', '/fahmy/today', staffT);
    assert.strictEqual(staffRes.status, 403, 'staff never gets the kit');

    const r1 = await api('GET', '/fahmy/today', ownerT);
    assert.strictEqual(r1.status, 200);
    const b1 = await r1.json();
    assert.strictEqual(b1.ok, true);
    const idea = b1.idea;
    assert.ok(idea && idea.id && idea.day, 'an idea with id+day arrives');

    // 1) the ready POST
    assert.ok(idea.post_ar && idea.post_ar.length >= 60, 'the ready-to-publish post arrives: ' + String(idea.post_ar).slice(0, 60));
    assert.ok(idea.post_ar.includes('#MAVI'), 'the post carries the brand tag');
    assert.ok(idea.post_ar.includes('[رابط المتجر]'), 'the post carries the store-link placeholder');

    // 2) the full AD (details ready for direct use)
    const ad = idea.ad;
    assert.ok(ad && typeof ad === 'object', 'the full ad arrives with the idea');
    assert.ok(ad.headline.length >= 8 && ad.headline.length <= 120, 'ad headline is a real line');
    assert.ok(ad.primary_text.length >= 40 && ad.primary_text.length <= 700, 'ad primary text is full copy');
    assert.ok(ad.audience && ad.audience.length > 10, 'the audience is described');
    assert.ok(ad.placement && ad.placement.length > 5, 'the placement is named');
    assert.ok(ad.objective && ad.objective.length > 5, 'the objective is stated');
    assert.ok(ad.cta && ad.cta.length > 2, 'the CTA button text exists');
    assert.ok(ad.budget_egp >= 10 && ad.budget_egp <= 5000, 'the budget suggestion is a sane number');
    assert.ok(ad.duration_days >= 1 && ad.duration_days <= 30, 'the duration is a sane number');
    assert.strictEqual(ad.total_egp, ad.budget_egp * ad.duration_days, 'the total is budget × days');
    assert.ok(Array.isArray(ad.tips) && ad.tips.length >= 1, 'execution tips ride along');

    // 3) the IMAGE spec (drawn on canvas in her browser)
    const spec = idea.image_spec;
    assert.ok(spec && typeof spec === 'object', 'the image spec arrives');
    assert.ok(spec.headline && spec.headline.length >= 6, 'the creative has a headline');
    assert.ok(spec.subline && spec.subline.length > 5, 'the creative has a subline');
    assert.ok(String(spec.image_url).startsWith('/') || String(spec.image_url).startsWith('http'), 'the creative points at a real image');
    assert.ok(String(spec.link_url).startsWith('/'), 'the creative links to the real store');

    // 4) PUBLIC-SAFE: no internal codes / customer data / provider speak
    const kitText = [idea.post_ar, ad.headline, ad.primary_text, spec.headline, spec.subline].join(' ');
    assert.ok(!/MV-\d|CR-\d|SK-\d/.test(kitText), 'no order or request codes in the public kit copy');
    assert.ok(!/(GPT|OpenRouter|API key|نموذج لغوي|pollinations)/i.test(kitText), 'no provider-speak in the kit copy');

    // 5) the creative photo is a REAL served image (no invented generation)
    const img = await fetch(`${BASE}${spec.image_url}`);
    assert.strictEqual(img.status, 200, 'the creative photo actually serves: ' + spec.image_url);
    const imgType = img.headers.get('content-type') || '';
    assert.ok(imgType.startsWith('image/'), 'the creative is a real image, got: ' + imgType);

    // 6) idempotent: the same kit on the second call
    const r2 = await api('GET', '/fahmy/today', ownerT);
    const b2 = await r2.json();
    assert.strictEqual(b2.idea.id, idea.id, 'one kit per day (no duplicates)');
    assert.strictEqual(b2.idea.post_ar, idea.post_ar, 'the kit is stable within the day');

    console.log('FAHMY-KIT-OK');
  } finally {
    child.kill('SIGKILL');
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
});
