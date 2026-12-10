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
  // the renderer trusts the server's X-Creative-Provider: only the free
  // endpoint's photo gets its bottom logo strip trimmed, a clean Qwen
  // photo is never cropped
  assert.ok(uiSrc.includes('x-creative-provider'), 'the renderer reads which generator drew the photo');
  assert.ok(uiSrc.includes('photoTrim'), 'the trim is provider-aware, not unconditional');

  const cssSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.css'), 'utf8');
  assert.ok(cssSrc.includes('.of-kit-grid') && cssSrc.includes('.of-idea '), 'the calm styling lives in office.css');
  assert.ok(!/min-width:\s*(3[3-9]\d|[4-9]\d\d)px/.test(cssSrc), 'no rigid wide min-width sneaks into office.css');

  const src = fs.readFileSync(path.join(ROOT, 'src/office-fahmy.js'), 'utf8');
  assert.ok(src.includes('ad_json') && src.includes('image_spec_json'), 'the kit columns exist in the schema');
  assert.ok(src.includes('buildLocalPost') && src.includes('buildLocalAd') && src.includes('buildImageSpecForIdea'), 'the local kit builders exist');
  assert.ok(src.includes('LIMIT 7'), 'the local rotation skips the topics of the last 7 days');
  assert.ok(src.includes('normalizeAd') && src.includes('normalizeImageSpec'), 'engine-provided kit parts are validated in ONE place');

  // the photo chain (owner 10.12: «الصور المولد وحش جدا» → his Alibaba/Qwen
  // key generates the photo, the keyless free endpoint stays as the honest
  // fallback, the brand card as the last resort — never a broken box)
  const ciSrc = fs.readFileSync(path.join(ROOT, 'src/creative-image.js'), 'utf8');
  assert.ok(ciSrc.includes('/compatible-mode/v1/images/generations'), 'the Qwen image endpoint is the primary generator');
  assert.ok(ciSrc.includes('qwen-image-2.1-turbo'), 'a concrete image model id, no sentinel');
  assert.ok(ciSrc.includes('office_ds_api_key') && !ciSrc.includes('sk-'), 'the key comes from owner-only settings, never the repo');
  assert.ok(ciSrc.includes('image.pollinations.ai'), 'the keyless free endpoint stays as the fallback');
  assert.ok(ciSrc.includes('markQwenFailed'), 'a failing key is not hammered the same day');
  assert.ok(ciSrc.includes('X-Creative-Provider'), 'the served photo says which generator drew it');
  assert.ok(ciSrc.includes('creativeImageVersion'), 'the photo URL is cache-busted from the file itself (mtime+size)');
  assert.ok(ciSrc.includes('fahmy_photos'), 'the day photo also lives in the DB — the container disk is wiped by every restart');
  assert.ok(ciSrc.includes("'n' + Date.now()"), 'a photo that exists nowhere forces a fresh origin fetch, never the CDN stale copy');
  assert.ok(src.includes('creativeImageUrl(row.day)'), 'a stored spec re-versions the photo URL on every read, so no CDN can serve a stale photo');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'public/admin/index.html'), 'utf8');
  assert.ok(/office\.js\?v=office3\d/.test(htmlSrc), 'the admin bundle carries a cache-busted version');

  const faSrc = fs.readFileSync(path.join(ROOT, 'src/free-agent-client.js'), 'utf8');
  const orSrc = fs.readFileSync(path.join(ROOT, 'src/openrouter-client.js'), 'utf8');
  assert.ok(faSrc.includes('budget_egp') && orSrc.includes('budget_egp'), 'both engines are asked for the full ad details');
  assert.ok(faSrc.includes('avoid_recent_topics') && orSrc.includes('avoid_recent_topics'), 'both engines receive the recent-topic no-repeat list');

  // kit coherence (owner 10.12: a CARE post shipped with a channel photo +
  // a bestsellers headline): the idea's own COPY picks the family, in the
  // spec builders AND in the photo generator
  assert.ok(src.includes('TEXT_FAMILY_SIGNALS') && src.includes('familyFromText'), 'the copy decides the kit family');
  assert.ok(ciSrc.includes('TEXT_FAMILY_SIGNALS'), 'the photo scene follows the post subject too');
  // «إعادة البحث» must really rebuild: today's card + photo drop, AI runs again
  const routesSrc = fs.readFileSync(path.join(ROOT, 'src/office-routes.js'), 'utf8');
  assert.ok(routesSrc.includes('dropTodayIdea'), 'retry-ai drops today\'s card so a NEW idea is generated');
  assert.ok(ciSrc.includes('clearCreativeImage'), 'the day photo is dropped with the card');
  // writing quality (owner 10.12: «بيفكر بطريقة رجعيه جدا ومش كادمي»)
  assert.ok(faSrc.includes('جودة الكتابة') && orSrc.includes('جودة الكتابة'), 'both engines carry the modern writing-quality standard');
  assert.ok(src.includes('بعد الاستلام، العناية بسيطة وتكفي'), 'the care headline reads as care, not as bestsellers');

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
// the idea's own copy picks the kit family — a care post must never ship
// with a channel photo/headline (owner complaint 10.12)
const careRow = { topic: 'ai_research', plan_kind: 'channel',
  title_ar: 'حملة: عناية بفستانك بعد الاستلام',
  post_ar: 'بعد الاستلام راجعي بطاقة العناية وعلقي الفستان على علاقة مناسبة بعيدًا عن الشمس.',
  steps_json: '[]' };
assert.strictEqual(F.familyFor(careRow), 'care', 'the copy decides the family, not the plan kind');
const campRow = { topic: 'ai_research', plan_kind: 'channel',
  title_ar: 'حملة إعلان مدفوع',
  post_ar: 'نشتغل حملة إعلان مدفوع على فيسبوك هذا الأسبوع بميزانية محدودة.',
  steps_json: '[]' };
assert.strictEqual(F.familyFor(campRow), 'channel', 'a true campaign still maps to channel');
// the TITLE decides first: a care paragraph inside a winter-styling
// campaign must not drag the whole kit to care (observed live 10.12)
const winterRow = { topic: 'ai_research', plan_kind: 'channel',
  title_ar: 'حملة فيسبوك: اختاري إطلالة مناسبتك الشتوية من تصاميم MAVI',
  post_ar: 'اختاري فستانك. بعد الاستلام احفظيه في مكان جاف واتبعي تعليمات العناية للقماش.',
  steps_json: '[]' };
assert.strictEqual(F.familyFor(winterRow), 'channel', 'the title states the subject and wins');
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
    // creative variety: a rotated composition + a headline that never echoes the ad
    assert.ok(Number.isInteger(spec.layout) && spec.layout >= 0 && spec.layout < 4, 'the creative carries a rotated layout');
    assert.ok(Number.isInteger(spec.theme) && spec.theme >= 0 && spec.theme < 3, 'the creative carries a rotated theme');
    assert.ok(String(spec.kicker || '').length > 3 && String(spec.footer || '').length > 5, 'rotating kicker + footer ride along');
    assert.notStrictEqual(spec.headline, ad.headline, 'the image never repeats the ad headline verbatim');
    assert.ok(!/^(لو بتحبي|إيه رأيك)/m.test(idea.post_ar), 'no formulaic opener in the daily post');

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

test('Fahmy voice variety: a different style every day, rotated creative, KIT_REV heal', async () => {
  // 1) both engines are told WHICH voice to use today and which openers to avoid
  const faSrc = fs.readFileSync(path.join(ROOT, 'src/free-agent-client.js'), 'utf8');
  const orSrc = fs.readFileSync(path.join(ROOT, 'src/openrouter-client.js'), 'utf8');
  assert.ok(faSrc.includes('post_style') && orSrc.includes('post_style'), 'both engines receive the daily style object');
  assert.ok(faSrc.includes('avoid_recent_openers') && orSrc.includes('avoid_recent_openers'), 'both engines receive the recent openers to avoid');
  assert.ok(faSrc.includes('temperature: 0.6') && orSrc.includes('temperature: 0.6'), 'enough temperature for a human voice, not a template');

  const fahmySrc = fs.readFileSync(path.join(ROOT, 'src/office-fahmy.js'), 'utf8');
  assert.ok(fahmySrc.includes('const KIT_REV'), 'the kit revision constant exists');
  assert.ok(fahmySrc.includes('kit_rev INTEGER NOT NULL DEFAULT 0'), 'the kit revision column exists in the schema');

  const uiSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.js'), 'utf8');
  assert.ok(uiSrc.includes('OF_PALETTES'), 'the renderer carries the brand palettes');
  assert.ok(uiSrc.includes('layout === 1') && uiSrc.includes('layout === 2') && uiSrc.includes('layout === 3'), 'the renderer draws FOUR distinct compositions');

  // 2) unit: eight consecutive days never repeat an opener, never use the
  //    banned formulas, keep the link + tags, and rotate layouts/themes
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-voice-'));
  const dbPath = path.join(tmpDir, 'voice.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);
  const script = `
process.env.DB_PATH = ${JSON.stringify(dbPath)};
process.env.MAVI_FREE_AGENT_ENABLED = '0';
process.env.MAVI_OPENROUTER_ENABLED = '0';
const assert = require('assert');
const F = require(${JSON.stringify(path.join(ROOT, 'src/office-fahmy'))});
const topics = ['season_push','ready_to_deliver','care_reviews','pending_quotes','channel_gap','late_promises','weekly_channel','arrivals'];
const days = [];
for (let i = 0; i < 8; i++) days.push('2026-12-' + String(10 + i).padStart(2, '0'));
const posts = days.map((d, i) => F.buildLocalPost({ day: d, topic: topics[i] }));
const openers = posts.map(p => p.split('\\n')[0]);
for (let i = 1; i < openers.length; i++) {
  assert.notStrictEqual(openers[i], openers[i - 1], 'consecutive days must open differently: ' + openers[i]);
}
for (const p of posts) {
  assert.ok(p.includes('[رابط المتجر]') && p.includes('#MAVI'), 'every post keeps the link + brand tags');
  assert.ok(!/^(لو بتحبي|إيه رأيك)/.test(p.split('\\n')[0]), 'no formulaic opener: ' + p.split('\\n')[0]);
}
const styleKeys = new Set(days.map(d => F.dailySteer(d).style.key));
assert.ok(styleKeys.size >= 4, 'several distinct voices rotate, got ' + styleKeys.size);
const steer = F.dailySteer('2026-12-17', [], [], posts);
assert.strictEqual(steer.avoidOpeners.length, 7, 'seven recent openers ride along');
assert.ok(steer.style && steer.style.rules && steer.style.rules.length > 20, 'the style rules ride along for the AI');
// creative rotation: layout/theme never repeat on consecutive days
const specs = days.map((d, i) => F.buildImageSpecForIdea({ day: d, topic: topics[i] }));
for (let i = 1; i < specs.length; i++) {
  assert.ok(!(specs[i - 1].layout === specs[i].layout && specs[i - 1].theme === specs[i].theme),
    'consecutive creatives differ in composition');
}
for (let i = 0; i < specs.length; i++) {
  assert.ok(specs[i].layout >= 0 && specs[i].layout < 4 && specs[i].theme >= 0 && specs[i].theme < 3, 'layout/theme in range');
  assert.ok(specs[i].kicker && specs[i].footer, 'rotating kicker + footer');
  const ad = F.buildLocalAd({ day: days[i], topic: topics[i], post_ar: posts[i] });
  assert.notStrictEqual(specs[i].headline, ad.headline, 'image headline differs from ad headline on ' + days[i]);
}
// 3) KIT_REV: a stored idea from the OLD copy engine is regenerated on sight
const db = require(${JSON.stringify(path.join(ROOT, 'src/db'))});
const today = F.todayKey();
const oldPost = '🌸 القديم القالب — جديد MAVI: نفس الصيغة كل يوم بدون أي تغيير يُذكر إطلاقًا';
db.run(
  "INSERT OR REPLACE INTO fahmy_ideas(id, day, topic, title_ar, body_ar, facts_json, steps_json, source, is_new, created_at, post_ar, ad_json, image_spec_json, kit_rev) VALUES(?,?,?,?,?,?,?,?,1,?,?,'{}','{}',0)",
  'fahmy-' + today, today, 'arrivals', 'عنوان الفكرة', 'جسم الفكرة الكامل بما يكفي لخطة تنفيذ واضحة اليوم',
  '[]', JSON.stringify(['خطوة أولى', 'خطوة تانية']), 'real-data', Date.now(), oldPost
);
(async () => {
  const idea = await F.ensureTodayIdea({
    transport: () => Promise.reject(new Error('no network in test')),
    freeTransport: () => Promise.reject(new Error('no network in test')),
  });
  assert.ok(idea.post_ar && idea.post_ar !== oldPost, 'the old formulaic post was replaced by the new voice');
  assert.ok(!/^(لو بتحبي|إيه رأيك)/m.test(idea.post_ar), 'the healed post opens fresh');
  assert.ok(Number.isInteger(idea.image_spec.layout), 'the healed creative carries a layout');
  const healed = db.get("SELECT kit_rev FROM fahmy_ideas WHERE day = ?", today);
  assert.ok(Number(healed.kit_rev) >= 2, 'the heal records the new kit revision');
  console.log('VOICE-UNIT-OK');
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
`;
  const unit = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8', env: { ...process.env } });
  assert.strictEqual(unit.status, 0, unit.stdout + unit.stderr);
  assert.ok(unit.stdout.includes('VOICE-UNIT-OK'), unit.stdout);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
});
