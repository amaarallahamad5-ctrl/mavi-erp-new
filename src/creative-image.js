'use strict';
/* REAL DAILY CREATIVE (owner complaint 10.12: «مفيش توليد صور لسة بيحصل»).
   Before this file existed, the kit's `image_url` pointed at the static brand
   card (/brand/og-cover.jpg): the canvas drew a brand card inside a card and
   NO image was ever generated — exactly what the owner saw and complained
   about. Now:
     - the server generates ONE real photo per Cairo day, keyless (the same
       free image endpoint this project already uses for text — no API key in
       the repo, no spend, nothing to leak),
     - the JPEG is cached on disk under data/ (git-ignored) so the day's
       creative is stable and generation runs at most once,
     - it is served SAME-ORIGIN (/api/fahmy/creative/<day>.jpg) because the
       admin CSP is `img-src 'self'` and the canvas needs a same-origin image
       (cross-origin would taint it and break the 1080×1080 download),
     - the prompt varies by the idea's angle family + a day seed, so two days
       never produce the same picture.
   Honest failure chain: upstream down / timeout / not-an-image → 302 to the
   brand card, so the kit NEVER shows a broken box and the renderer still
   composes the headline/kicker/footer on top. */
const fs = require('fs');
const path = require('path');
const express = require('express');
const { get } = require('./db');

const CREATIVE_PREFIX = '/api/fahmy/creative/';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const FILE_RE = /^(\d{4}-\d{2}-\d{2})\.jpg$/;
const CACHE_DIR = path.join(__dirname, '..', 'data', 'fahmy-creative');
const UPSTREAM = 'https://image.pollinations.ai/prompt/';
const TIMEOUT_MS = 30000;
const MIN_BYTES = 4000;

function creativeImageUrl(day) {
  return CREATIVE_PREFIX + day + '.jpg';
}

/* English scene per kit angle (the family behind the day's idea). English on
   purpose: the upstream renders photography prompts far more reliably in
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

/* the same angle mapping فهمي's kit copy uses (kept local on purpose: this
   module must not require ./office-fahmy, which requires THIS module) */
const PLAN_FAMILY = { ops: 'ops', loyalty: 'care', channel: 'channel', design: 'arrivals', content: 'arrivals', market: 'arrivals' };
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
  return PLAN_FAMILY[(row && row.plan_kind) || ''] || 'arrivals';
}

function promptFor(day, row) {
  const fam = familyOf(row);
  const scene = PROMPTS[fam] || PROMPTS.arrivals;
  const dayNum = Math.floor(new Date(day + 'T00:00:00Z').getTime() / 864e5);
  return `${scene}, palette of deep navy blue and warm gold, elegant modest fashion mood, vertical composition with calm empty space, day ${((dayNum % 7) + 7) % 7 + 1} of the MAVI collection`;
}

function cacheFileFor(day) {
  return path.join(CACHE_DIR, day + '.jpg');
}

const inflight = new Map();

function sleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    // never keep a process alive just to wait out the free endpoint's spacing
    if (t && typeof t.unref === 'function') t.unref();
  });
}

/* one upstream attempt. 402/499-style FREE_LIMIT answers are NOT failures —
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

/* Returns the absolute path of the day's generated JPEG, or null when the
   upstream stays unreachable (caller falls back to the brand card). Deduped
   per day: concurrent requests share ONE generation, and the free endpoint's
   45s spacing is respected via its own retry hint. */
function ensureCreativeImage(day, row) {
  if (!DAY_RE.test(String(day || ''))) return Promise.resolve(null);
  const file = cacheFileFor(day);
  try {
    if (fs.statSync(file).size >= MIN_BYTES) return Promise.resolve(file);
  } catch (_) { /* not generated yet */ }
  if (inflight.has(day)) return inflight.get(day);
  const job = (async () => {
    const dayNum = Math.floor(new Date(day + 'T00:00:00Z').getTime() / 864e5);
    const url = UPSTREAM + encodeURIComponent(promptFor(day, row)) +
      `?width=1080&height=1080&nologo=true&seed=${((dayNum * 7919) % 999983 + 999983) % 999983}`;
    for (let tries = 0; tries < 3; tries++) {
      const out = await attemptGenerate(url);
      if (out.ok) {
        try {
          fs.mkdirSync(CACHE_DIR, { recursive: true });
          const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
          fs.writeFileSync(tmp, out.buf);
          fs.renameSync(tmp, file);
          return file;
        } catch (_) { return null; }
      }
      if (tries < 2) await sleep(out.wait * 1000);
    }
    return null; // honest fallback: the brand card, never a broken box
  })().finally(() => inflight.delete(day));
  inflight.set(day, job);
  return job;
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
  let file = null;
  try {
    file = await Promise.race([
      ensureCreativeImage(day, row),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), 45000); }),
    ]);
  } catch (_) { file = null; }
  finally { if (timer) clearTimeout(timer); }
  if (!file) return res.redirect(302, '/brand/og-cover.jpg');
  res.set({
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=86400',
  });
  res.sendFile(file);
});

module.exports = { CREATIVE_PREFIX, creativeImageUrl, ensureCreativeImage, pub };
