'use strict';
/* REAL DAILY CREATIVE — Qwen first (owner's Alibaba key), free endpoint as
   the honest fallback.

   History of complaints this file answers:
   1) 10.12 «مفيش توليد صور لسة بيحصل» — before it existed the kit's
      image_url pointed at the static brand card and NO photo was generated.
   2) same day «الصور المولد وحش جدا» — the keyless free endpoint's photos
      were ugly; the owner handed over his Alibaba key to generate with Qwen
      instead. Chain now: Qwen (his key, server-side only) → the free
      endpoint → 302 to the brand card (never a broken box).

   Properties kept from the first version:
      - ONE photo per Cairo day, cached on disk under data/ (git-ignored),
        so generation runs at most once and the day's creative is stable
      - served SAME-ORIGIN (/api/fahmy/creative/<day>.jpg) because the
        admin CSP is `img-src 'self'` and the canvas needs a same-origin
        image (cross-origin would taint it and break the 1080×1080 download)
      - the prompt varies by the idea's angle family + a day seed, so two
        days never produce the same picture

   New this version:
      - X-Creative-Provider response header tells the renderer whether the
        photo carries the free endpoint's bottom logo strip (legacy → trim
        at draw time, Qwen → never crop a clean photo)
      - a per-day failure marker: a key that answers 401/402 is not hammered
        again the same day, the legacy photo simply stays published
      - when a free-endpoint photo is already on disk but the Qwen key is
        available, the upgrade runs IN THE BACKGROUND and the request is
        answered instantly from the existing file */
const fs = require('fs');
const path = require('path');
const express = require('express');
const { get, setting, run: dbRun } = require('./db');
/* key/host validation reused from the chat client: same owner-only settings
   (office_ds_*), same "bare hostname only" rule, same key shape */
const { KEY_RE, HOST_RE, HOST_INTL, HOST_CN } = require('./alibaba-client');

const CREATIVE_PREFIX = '/api/fahmy/creative/';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const FILE_RE = /^(\d{4}-\d{2}-\d{2})\.jpg$/;
const CACHE_DIR = path.join(__dirname, '..', 'data', 'fahmy-creative');
const UPSTREAM = 'https://image.pollinations.ai/prompt/';
const TIMEOUT_MS = 30000;
const QWEN_TIMEOUT_MS = 40000; // under the route's 45s browser race
const MIN_BYTES = 4000;
const QWEN_PATH = '/compatible-mode/v1/images/generations';
const QWEN_MODEL_DEFAULT = 'qwen-image-2.1-turbo'; // 11s per photo in probe
const IMAGE_MODEL_RE = /^qwen[a-z0-9._-]{0,40}$/;
const QWEN_IMAGE_CAP = 1000; // runaway guard, provider trial stops much earlier

/* cache-busting version: the CDN/browser may hold the photo for a day (it
   did — Cloudflare served the legacy photo with Age: 11319 after the Qwen
   deploy), and the day's photo CHANGES when the legacy file is upgraded to
   Qwen. The version rides on the file's own mtime+size, so the URL changes
   the moment the bytes change and an old edge copy is never served. */
function creativeImageVersion(day) {
  for (const provider of ['qwen', 'pollinations']) {
    try {
      const st = fs.statSync(cacheFileFor(day, provider));
      if (st.size >= MIN_BYTES) return (provider === 'qwen' ? 'q' : 'f') + st.mtimeMs.toString(36) + '-' + st.size.toString(36);
    } catch (_) { /* not on disk (restart wiped it) */ }
  }
  // the disk is empty: the DB copy's own timestamp versions the URL
  const row = dbPhotoFor(day);
  if (row) return (row.provider === 'pollinations' ? 'f' : 'q') + (Number(row.updated_at) || 0).toString(36);
  // nothing anywhere yet (the day's first generation is in flight): force a
  // FRESH origin fetch — never the CDN's stale copy of an older photo
  return 'n' + Date.now().toString(36);
}

function creativeImageUrl(day) {
  const v = creativeImageVersion(day);
  return CREATIVE_PREFIX + day + '.jpg' + (v ? '?v=' + v : '');
}

/* English scene per kit angle (the family behind the day's idea). English on
   purpose: both generators render photography prompts far more reliably in
   English, and NOTHING Arabic is ever asked for — all Arabic copy (headline,
   kicker, footer, tags) is drawn by the renderer on top of the photo. */
const PROMPTS = {
  ops: 'elegant couture atelier scene, an evening dress in progress on a dress form, deep navy fabric, gold thread, scissors and a measuring tape on a wooden table, warm cinematic light, shallow depth of field, high quality fashion photography, no text, no letters, no watermark, no logo',
  care: 'calm still life of a freshly pressed modest evening dress folded on cream linen with a wooden hanger and dried flowers, soft daylight, elegant garment care mood, navy and gold tones, high quality photography, no text, no letters, no watermark, no logo',
  delivery: 'an elegant navy evening dress in a half-open garment bag next to a gold ribbon gift box, bright clean studio light, ready-to-ship mood, high quality fashion photography, no text, no letters, no watermark, no logo',
  custom: "fashion designer's desk with a hand-drawn evening dress sketch, navy and gold fabric swatches, a measuring tape and pencils, warm atelier light, high quality photography, no text, no letters, no watermark, no logo",
  channel: 'an elegant modest evening dress on a mannequin in a softly lit boutique window display, navy and gold palette, cinematic evening light, high quality fashion photography, no text, no letters, no watermark, no logo',
  season: 'a festive modest evening gown on a mannequin with golden bokeh lights and subtle celebration decor, warm cinematic light, navy and gold palette, high quality fashion photography, no text, no letters, no watermark, no logo',
  arrivals: 'a new elegant modest evening dress displayed on a mannequin in a luxury tailoring atelier, navy and gold palette, soft cinematic light, high quality fashion photography, no text, no letters, no watermark, no logo',
};

/* day-seeded lighting moods for Qwen: the free endpoint took a numeric seed,
   the image API has none — and a "day N of the collection" phrase in the
   prompt could coax a text-rendering model into drawing a caption, so the
   variety lives in light/composition words that never suggest lettering. */
const QWEN_LIGHT = [
  'soft diffused daylight from a large window',
  'warm golden-hour glow',
  'moody low-key evening light',
  'bright clean studio light',
  'gentle overcast light with no harsh shadows',
  'candlelit warm ambience',
  'crisp morning sun with long soft shadows',
];

/* the same angle mapping فهمي's kit copy uses (kept local on purpose: this
   module must not require ./office-fahmy, which requires THIS module) */
const PLAN_FAMILY = { ops: 'ops', loyalty: 'care', channel: 'channel', design: 'arrivals', content: 'arrivals', market: 'arrivals' };
/* owner complaint 10.12: an ai_research idea has no topic of its own — its
   subject lives in the copy (a CARE post shipped with a boutique-window
   photo). The idea's own text decides the photo's scene first; the day's
   plan kind is only the fallback. Same ordered signals as office-fahmy
   (duplicated here on purpose — no circular require). */
const TEXT_FAMILY_SIGNALS = [
  ['care', /عناية|بطاقة العناية|رش العطر|علقي الفستان|بعد الاستلام|غسيل|احفظيه|العناية بالفستان/],
  ['delivery', /موعد التسليم|تسليم|توصيل|شحن|استلمت/],
  ['custom', /تصميمك|تصميم خاص|ابعتيلنا تصميم|ابعتي التصميم|من رسمة|صورة تصميم/],
  ['season', /موسم|شتا|صيف|رمضان|أعياد|مناسبة كبيرة|جوازات/],
  ['arrivals', /وصل حديثًا|وصل جديد|أحدث|تشكيلة جديدة|قطع جديدة|جديد MAVI/],
  ['ops', /طلبات متأخرة|مخزون|فواتير|عمليات|متأخرة عن الموعد/],
  ['channel', /فيسبوك|إنستجرام|حملة|ترويج|قناة|محتوى|إعلان مدفوع/],
];
function familyFromText(row) {
  if (!row) return null;
  let steps = [];
  try { steps = JSON.parse(row.steps_json || '[]'); } catch (_) { steps = []; }
  const title = String(row.title_ar || '');
  const body = [row.post_ar, row.body_ar, row.analysis_ar, (Array.isArray(steps) ? steps : []).join(' ')]
    .filter(Boolean).join(' ');
  // the TITLE states the idea's subject and decides first — the body only
  // fills in when the title is neutral (a care paragraph inside a
  // winter-styling campaign must not drag the whole photo to care)
  for (const [fam, re] of TEXT_FAMILY_SIGNALS) if (re.test(title)) return fam;
  if (!body) return null;
  for (const [fam, re] of TEXT_FAMILY_SIGNALS) if (re.test(body)) return fam;
  return null;
}
function familyOf(row) {
  const t = row && row.topic;
  if (t && t !== 'ai_research') {
    if (t === 'late_promises' || t === 'missing_measurements' || t === 'no_deposit') return 'ops';
    if (t === 'care_reviews') return 'care';
    if (t === 'ready_to_deliver') return 'delivery';
    if (t === 'pending_quotes') return 'custom';
    if (t === 'weekly_channel' || t === 'channel_gap') return 'channel';
    if (t === 'season_push') return 'season';
    return 'arrivals';
  }
  return familyFromText(row) || PLAN_FAMILY[(row && row.plan_kind) || ''] || 'arrivals';
}

function dayIndex(day) {
  return Math.floor(new Date(day + 'T00:00:00Z').getTime() / 864e5);
}

function promptFor(day, row) {
  const fam = familyOf(row);
  const scene = PROMPTS[fam] || PROMPTS.arrivals;
  const dayNum = dayIndex(day);
  return `${scene}, palette of deep navy blue and warm gold, elegant modest fashion mood, vertical composition with calm empty space, day ${((dayNum % 7) + 7) % 7 + 1} of the MAVI collection`;
}

/* Qwen's prompt: same scene family, but the day variety rides on lighting
   words (never on anything that reads like a caption to a text-rendering
   model) and it always repeats the no-text demand. */
function promptForQwen(day, row) {
  const fam = familyOf(row);
  const scene = PROMPTS[fam] || PROMPTS.arrivals;
  const light = QWEN_LIGHT[((dayIndex(day) % 7) + 7) % 7];
  return `${scene}, palette of deep navy blue and warm gold, elegant modest fashion mood, ${light}, photorealistic, shallow depth of field`;
}

function cacheFileFor(day, provider) {
  return path.join(CACHE_DIR, provider === 'qwen' ? `${day}.qwen.jpg` : `${day}.jpg`);
}
function qwenFailedFile(day) {
  return path.join(CACHE_DIR, `${day}.qwen-failed`);
}

function fileSizeAt(file) {
  try { return fs.statSync(file).size; } catch (_) { return 0; }
}

/* newest usable photo: Qwen's file wins, the free endpoint's file (written
   before the key existed, or after Qwen failed) is the legacy fallback.
   The container's disk is EPHEMERAL — a restart wipes data/fahmy-creative
   while the DB (on the platform's volume) survives — so when the disk comes
   back empty the DB copy is rehydrated from there. */
function loadCached(day) {
  const q = cacheFileFor(day, 'qwen');
  if (fileSizeAt(q) >= MIN_BYTES) return { file: q, provider: 'qwen' };
  const legacy = cacheFileFor(day, 'pollinations');
  if (fileSizeAt(legacy) >= MIN_BYTES) return { file: legacy, provider: 'pollinations' };
  const row = dbPhotoFor(day);
  if (row) {
    const provider = row.provider === 'pollinations' ? 'pollinations' : 'qwen';
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const file = cacheFileFor(day, provider);
      const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
      fs.writeFileSync(tmp, row.data);
      fs.renameSync(tmp, file);
      return { file, provider };
    } catch (_) {
      return { buffer: row.data, provider }; // serve straight from the DB
    }
  }
  return null;
}

function qwenFailedToday(day) {
  return fileSizeAt(qwenFailedFile(day)) > 0;
}
function markQwenFailed(day) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(qwenFailedFile(day), String(Date.now()));
  } catch (_) { /* marker is best-effort: worst case we re-probe once */ }
}

/* the day's photo lives in the DB too: the disk dies with the container
   (a restart on 10.12 wiped it mid-day and the owner saw the CDN's stale
   copy — «لقيت الصورة القديم زي ما هي»), the DB survives. One generation
   per day, restart or not, and the photo never changes mid-day. */
function ensurePhotoTable() {
  try {
    dbRun('CREATE TABLE IF NOT EXISTS fahmy_photos(day TEXT PRIMARY KEY, provider TEXT NOT NULL, data BLOB NOT NULL, updated_at INTEGER NOT NULL)');
    return true;
  } catch (_) { return false; }
}
function persistPhoto(day, buf, provider) {
  if (!ensurePhotoTable()) return;
  try {
    dbRun(
      'INSERT INTO fahmy_photos(day, provider, data, updated_at) VALUES(?,?,?,?) ' +
      'ON CONFLICT(day) DO UPDATE SET provider = excluded.provider, data = excluded.data, updated_at = excluded.updated_at',
      day, provider, buf, Date.now()
    );
  } catch (_) { /* best-effort: the disk copy still serves */ }
}
function dbPhotoFor(day) {
  if (!ensurePhotoTable()) return null;
  try {
    const row = get('SELECT provider, data, updated_at FROM fahmy_photos WHERE day = ?', day);
    if (row && row.data && row.data.length >= MIN_BYTES) return row;
  } catch (_) { /* no table, no row — the chain continues */ }
  return null;
}

function savePhoto(day, buf, provider) {
  persistPhoto(day, buf, provider);
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const file = cacheFileFor(day, provider);
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, file);
    // the legacy file is deliberately NOT deleted: loadCached prefers the
    // qwen file, and keeping the older photo means a later restart still
    // serves a real image instead of a broken box
    return { file, provider };
  } catch (_) {
    return { buffer: buf, provider }; // disk full/locked: the DB copy serves
  }
}

const inflight = new Map();

function sleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    // never keep a process alive just to wait out the free endpoint's spacing
    if (t && typeof t.unref === 'function') t.unref();
  });
}

/* owner's Alibaba key, read from owner-only settings — it never leaves the
   server and never appears in the repo. Staging/disabled/bad key/model →
   null, and the chain simply starts at the free endpoint. */
function qwenImageConfig() {
  try {
    if (process.env.MAVI_STAGING_MODE === '1' || (typeof process.env.MAVI_STAGING === 'string' && process.env.MAVI_STAGING === '1')) return null;
    if (setting('office_ds_enabled') !== '1') return null;
    const key = String(setting('office_ds_api_key') || '');
    if (!KEY_RE.test(key)) return null;
    const region = String(setting('office_ds_region') || 'intl') === 'cn' ? 'cn' : 'intl';
    const customHost = String(setting('office_ds_host') || '').trim().toLowerCase();
    const host = HOST_RE.test(customHost) ? customHost : (region === 'cn' ? HOST_CN : HOST_INTL);
    const model = String(setting('office_ds_image_model') || '').trim() || QWEN_MODEL_DEFAULT;
    if (!IMAGE_MODEL_RE.test(model)) return null;
    const used = Number(setting('office_ds_images_used')) || 0;
    if (used >= QWEN_IMAGE_CAP) return null;
    return { key, host, model };
  } catch (_) { return null; }
}

function recordQwenImage() {
  try {
    dbRun("INSERT INTO settings(key,value) VALUES('office_ds_images_used','1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)");
  } catch (_) { /* counter is best-effort; the provider's own trial stops spend */ }
}

/* one Qwen attempt. Auth / quota / model errors are FATAL for the day (the
   marker stops the hammering); timeouts and 5xx are transient. */
async function attemptQwen(cfg, prompt) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), QWEN_TIMEOUT_MS);
  try {
    const res = await fetch(`https://${cfg.host}${QWEN_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({ model: cfg.model, prompt, size: '1024x1024', n: 1, response_format: 'b64_json' }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      const fatal = res.status === 401 || res.status === 403 || res.status === 402 || res.status === 404 || res.status === 400;
      return { ok: false, fatal, wait: res.status === 429 ? 15 : 5 };
    }
    const body = await res.json();
    const item = body && body.data && body.data[0];
    let buf = null;
    if (item && item.b64_json) buf = Buffer.from(item.b64_json, 'base64');
    else if (item && item.url) {
      const ir = await fetch(item.url, { signal: ctl.signal, redirect: 'follow' });
      if (ir.ok) buf = Buffer.from(await ir.arrayBuffer());
    }
    if (!buf || buf.length < MIN_BYTES) return { ok: false, fatal: false, wait: 5 };
    return { ok: true, buf };
  } catch (_) {
    return { ok: false, fatal: false, wait: 10 }; // network/timeout — retry once
  } finally {
    clearTimeout(timer);
  }
}

/* one free-endpoint attempt. 402/499-style FREE_LIMIT answers are NOT failures —
   the endpoint allows ONE image every ~45s per IP, so we read its own
   "Retry after Ns" hint and let the caller wait exactly that long. */
async function attemptGenerate(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
    const type = String(res.headers.get('content-type') || '');
    if (res.ok) {
      if (!type.startsWith('image/')) return { ok: false, wait: 5 };
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < MIN_BYTES) return { ok: false, wait: 5 };
      return { ok: true, buf };
    }
    let wait = res.status === 429 || res.status === 402 ? 15 : 5;
    if (res.status === 402 || res.status === 429) {
      try {
        const body = await res.text();
        const m = /Retry after (\d+)s/i.exec(body);
        if (m) wait = Math.min(Math.max(Number(m[1]), 5), 45);
      } catch (_) { /* keep the default wait */ }
    }
    return { ok: false, wait };
  } catch (_) {
    return { ok: false, wait: 5 }; // network/timeout — retry once more
  } finally {
    clearTimeout(timer);
  }
}

/* Qwen-only background job: upgrades an already-published legacy photo.
   Never runs the free endpoint (the legacy photo on disk IS the fallback),
   never blocks the response, deduped per day like every other job. */
function upgradeCreativeImage(day, row, qcfg) {
  if (inflight.has(day)) return inflight.get(day);
  const job = (async () => {
    const prompt = promptForQwen(day, row);
    for (let tries = 0; tries < 2; tries++) {
      const out = await attemptQwen(qcfg, prompt);
      if (out.ok) {
        recordQwenImage();
        return savePhoto(day, out.buf, 'qwen');
      }
      if (out.fatal) { markQwenFailed(day); return null; }
      if (tries < 1) await sleep(out.wait * 1000);
    }
    return null; // transient: retried on the next request, legacy stays published
  })().finally(() => inflight.delete(day));
  inflight.set(day, job);
  return job;
}

/* Returns { file, provider } for the day's photo, or null when NOTHING could
   be generated (caller falls back to the brand card). Deduped per day:
   concurrent requests share ONE generation. */
function ensureCreativeImage(day, row) {
  if (!DAY_RE.test(String(day || ''))) return Promise.resolve(null);
  const cached = loadCached(day);
  if (cached) {
    if (cached.provider === 'qwen') return Promise.resolve(cached);
    // a free-endpoint photo is published but the owner's key can do better:
    // upgrade in the background, answer THIS request instantly
    const qcfg = qwenImageConfig();
    if (!qcfg || qwenFailedToday(day)) return Promise.resolve(cached);
    upgradeCreativeImage(day, row, qcfg);
    return Promise.resolve(cached);
  }
  if (inflight.has(day)) return inflight.get(day);
  const job = (async () => {
    const qcfg = qwenImageConfig();
    if (qcfg) {
      const prompt = promptForQwen(day, row);
      for (let tries = 0; tries < 2; tries++) {
        const out = await attemptQwen(qcfg, prompt);
        if (out.ok) {
          recordQwenImage();
          const saved = savePhoto(day, out.buf, 'qwen');
          if (saved) return saved;
          break; // disk write failed — nothing the free endpoint can fix, but try
        }
        if (out.fatal) { markQwenFailed(day); break; }
        if (tries < 1) await sleep(out.wait * 1000);
      }
    }
    // honest fallback: the keyless free endpoint, then the brand card
    const url = UPSTREAM + encodeURIComponent(promptFor(day, row)) +
      `?width=1080&height=1080&nologo=true&seed=${((dayIndex(day) * 7919) % 999983 + 999983) % 999983}`;
    for (let tries = 0; tries < 3; tries++) {
      const out = await attemptGenerate(url);
      if (out.ok) {
        const saved = savePhoto(day, out.buf, 'pollinations');
        if (saved) return saved;
        break;
      }
      if (tries < 2) await sleep(out.wait * 1000);
    }
    return null; // honest fallback: the brand card, never a broken box
  })().finally(() => inflight.delete(day));
  inflight.set(day, job);
  return job;
}

/* the owner drops today's kit to get a NEW one — the photo goes too, so the
   next fetch regenerates a scene that matches the NEW post's subject */
function clearCreativeImage(day) {
  if (!DAY_RE.test(String(day || ''))) return false;
  let touched = false;
  for (const provider of ['qwen', 'pollinations']) {
    try { fs.unlinkSync(cacheFileFor(day, provider)); touched = true; } catch (_) { /* not there */ }
  }
  try { ensurePhotoTable(); dbRun('DELETE FROM fahmy_photos WHERE day = ?', day); touched = true; } catch (_) { /* no table/row */ }
  try { fs.unlinkSync(qwenFailedFile(day)); } catch (_) { /* allow a fresh key attempt */ }
  return touched;
}

const pub = express.Router();
pub.get('/:file', async (req, res) => {
  const m = FILE_RE.exec(String(req.params.file || ''));
  if (!m) return res.redirect(302, '/brand/og-cover.jpg');
  const day = m[1];
  // only days that actually have a فهمي idea are generated (no arbitrary dates)
  let row = null;
  try { row = get('SELECT * FROM fahmy_ideas WHERE day = ?', day); } catch (_) { row = null; }
  if (!row) return res.redirect(302, '/brand/og-cover.jpg');
  // one generation at a time per day; never hold the browser longer than 45s
  // (the job keeps running in the background and caches for the next open)
  let timer = null;
  let out = null;
  try {
    out = await Promise.race([
      ensureCreativeImage(day, row),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), 45000); }),
    ]);
  } catch (_) { out = null; }
  finally { if (timer) clearTimeout(timer); }
  if (!out || !out.file) {
    // generation still in flight / failed: publish whatever is already on
    // disk rather than the brand card, else the honest 302
    const stale = loadCached(day);
    out = stale;
  }
  if (!out) return res.redirect(302, '/brand/og-cover.jpg');
  res.set({
    'Content-Type': 'image/jpeg',
    // tells the renderer whether to trim the free endpoint's bottom logo
    // strip (legacy) or draw the clean Qwen photo untouched
    'X-Creative-Provider': out.provider || 'pollinations',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=86400',
  });
  if (out.buffer) return res.send(out.buffer); // served straight from the DB
  res.sendFile(out.file);
});

module.exports = { CREATIVE_PREFIX, creativeImageUrl, ensureCreativeImage, clearCreativeImage, pub };
