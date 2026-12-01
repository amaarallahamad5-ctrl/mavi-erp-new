'use strict';
/* MARKETING SKILLS #4/#5 (owner request 1.12): فهمي helps with PUBLISHING
   and REACHING customers — ready-to-publish posts + WhatsApp outreach drafts.
   Standing law locked here: فهمي PREPARES, the owner SENDS. Nothing is ever
   sent or published automatically; both skills are 100% local (no provider,
   no outbound capability); customer names/phones never leave the system;
   no dates or amounts are invented. */
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');

test('Publish + outreach skills: she sends, فهمi only prepares, privacy and honesty locked', async () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'public/admin/office.js'), 'utf8');
  assert.ok(uiSrc.includes('officeFahmyPostsModal') && uiSrc.includes('منشورات جاهزة للنشر'), 'the ready-posts button must exist');
  assert.ok(uiSrc.includes('officeFahmyOutreachModal') && uiSrc.includes('رسايل وصول للعميلات'), 'the outreach button must exist');
  assert.ok(uiSrc.includes('officeCopyText'), 'copy-to-clipboard is her publishing action');
  assert.ok(uiSrc.includes('مفيش إرسال تلقائي'), 'the UI must state: no auto-send');
  // the AI itself writes the daily post inside the idea (manager → marketer)
  assert.ok(uiSrc.includes('officeCopyFahmyPost') && uiSrc.includes('[رابط المتجر]'), 'the daily AI post block exists with the store-link placeholder replacement');
  const faSrc = fs.readFileSync(path.join(ROOT, 'src/free-agent-client.js'), 'utf8');
  const orSrc = fs.readFileSync(path.join(ROOT, 'src/openrouter-client.js'), 'utf8');
  for (const [name, src] of [['free-agent', faSrc], ['openrouter', orSrc]]) {
    assert.ok(src.includes('post (بوست تسويقي جاهز للنشر'), `${name} must be asked for the ready-to-publish post`);
    assert.ok(src.includes("post_ar: post"), `${name} must return post_ar`);
    assert.ok(src.includes('ممنوع أسماء عميلات'), `${name} prompt must forbid customer names in the post`);
  }

  const engineSrc = fs.readFileSync(path.join(ROOT, 'src/office-fahmy.js'), 'utf8');
  const fnSlice = (name, next) => engineSrc.slice(engineSrc.indexOf(`function ${name}`), engineSrc.indexOf(next));
  const postsFn = engineSrc.slice(engineSrc.indexOf('function readyPosts'), engineSrc.indexOf('/* ---------- MARKETING SKILL #5'));
  const outreachFn = engineSrc.slice(engineSrc.indexOf('function outreachDrafts'), engineSrc.indexOf('function listRecent'));
  for (const [name, src] of [['readyPosts', postsFn], ['outreachDrafts', outreachFn]]) {
    assert.ok(!/fetch\(|createLiveTransport|free-agent-client|openrouter|require\(/.test(src), `${name} must be 100% local with zero outbound capability`);
    assert.ok(!/send|post\(/i.test(src.replace(/posts|outreachDrafts|spirit/g, '')), `${name} must never contain a send path`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mavi-pub-'));
  const dbPath = path.join(tmpDir, 'pub.db');
  const seeded = spawnSync(process.execPath, ['src/seed.js'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, DB_PATH: dbPath, AUTO_SEED: '0' },
  });
  assert.strictEqual(seeded.status, 0, seeded.stderr);

  const PORT = 3107;
  const BASE = `http://127.0.0.1:${PORT}`;
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MAVI_OPENROUTER_ENABLED: '0', MAVI_GEO_WATCH: '0' },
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
    const get2 = (p, token) => fetch(`${BASE}/api/admin/office${p}`, { headers: { 'X-Mavi-Token': token } });

    // staff never sees outreach drafts (customer names/phones!) or posts
    assert.strictEqual((await get2('/fahmy/skill/posts', staffT)).status, 403);
    assert.strictEqual((await get2('/fahmy/skill/outreach', staffT)).status, 403);

    // READY POSTS: grounded in the real catalogue, publishable as-is
    const postsRes = await get2('/fahmy/skill/posts', ownerT);
    assert.strictEqual(postsRes.status, 200);
    const postsBody = await postsRes.json();
    assert.ok(postsBody.ok && Array.isArray(postsBody.posts) && postsBody.posts.length >= 2, 'at least two ready posts');
    for (const p of postsBody.posts) {
      assert.ok(p.caption_ar && p.caption_ar.length >= 80, 'every caption is a full post');
      assert.ok(p.caption_ar.includes('#MAVI'), 'brand hashtag rides along');
      assert.ok(p.image_url.startsWith('http') && p.link_url.startsWith('http'), 'absolute links she can use anywhere');
      assert.ok(!/cost/i.test(p.caption_ar), 'no cost leaks into public posts');
    }
    // hero post must link to a LIVE published product page (made style)
    const hero = postsBody.posts.find(p => p.id === 'hero');
    assert.ok(hero, 'the hero post exists');
    const heroPage = await fetch(hero.link_url);
    assert.strictEqual(heroPage.status, 200, 'the hero post links to a live product page: ' + hero.link_url);
    const seasonRes = postsBody.season_ar;
    assert.ok(seasonRes && seasonRes.length > 10, 'the real season context rides along');

    // OUTREACH: real situations, Egyptian WhatsApp links, honest messages
    const outRes = await get2('/fahmy/skill/outreach', ownerT);
    assert.strictEqual(outRes.status, 200);
    const outBody = await outRes.json();
    assert.ok(Array.isArray(outBody.drafts) && outBody.drafts.length >= 1, 'drafts exist for real situations');
    const js = JSON.stringify(outBody);
    assert.ok(!js.includes('scrypt') && !js.includes('receipt') && !js.includes('unit_cost'), 'no secrets, receipts or costs in the drafts payload');
    for (const dr of outBody.drafts) {
      assert.ok(/^https:\/\/wa\.me\/20\d{9,11}\?text=/.test(dr.wa_link), 'Egyptian wa.me link without the leading zero: ' + dr.wa_link.slice(0, 30));
      assert.ok(dr.message_ar.includes(dr.customer_name), 'the message greets the customer by name');
      assert.ok(!/\d{4}-\d{2}-\d{2}/.test(dr.message_ar), 'NO invented dates inside the message');
      assert.ok(dr.situation_ar && dr.ref, 'each draft names its situation and order');
    }
    // a ready-for-delivery draft exists from the seeded plan
    assert.ok(outBody.drafts.some(d => d.kind === 'ready'), 'the ready-for-delivery situation is covered');

    // the LATE situation: an order with a past promise date gets an apology draft
    const Database = require('better-sqlite3');
    const db = new Database(dbPath);
    const cust = db.prepare('SELECT id, phone, name FROM customers ORDER BY id LIMIT 1').get();
    assert.ok(cust, 'a seeded customer exists');
    db.prepare("INSERT INTO orders(code,customer_id,channel,status,promise_date,created_at,updated_at) VALUES('MV-TEST-LATE', ?, 'whatsapp', 'sewing', '2026-01-01', '2026-01-05', '2026-01-05')")
      .run(cust.id);
    db.close();
    const out2 = await (await get2('/fahmy/skill/outreach', ownerT)).json();
    const late = out2.drafts.find(d => d.kind === 'late' && d.ref === 'MV-TEST-LATE');
    assert.ok(late, 'a late-promise order produces an apology draft');
    assert.ok(late.message_ar.includes('نعتذر'), 'the late message apologizes honestly');
    assert.ok(!late.message_ar.includes('غدا') && !late.message_ar.includes('بكرة وثبت'), 'no fake new-date promises');
  } finally {
    child.kill('SIGKILL');
  }

  console.log('PUBLISH-SKILLS-OK');
});
