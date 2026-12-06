'use strict';
/* IndexNow — push-notify search engines (Bing, Yandex, Naver, Seznam…) the
   moment a storefront URL changes, instead of waiting for the next crawl.

   Protocol: POST https://api.indexnow.org/indexnow with JSON
     { host, key, keyLocation, urlList }
   The key is public by design and must be fetchable from the site root as
   `/{key}.txt`; `store-search-pages` serves it (Yandex verifies it, Bing
   accepts the key inline).

   Safety rules (why this cannot leak requests from tests or staging):
   - Opt-in only: MAVI_INDEXNOW=1 AND NODE_ENV=production AND not staging.
     Several suites spawn production-mode servers, so the explicit flag is
     what keeps test runs fully offline.
   - Never throws into a request path: sends are fire-and-forget and every
     failure is logged, never propagated.
   - Coalesces bursts (debounce) and rate-limits itself (min interval) so a
     flurry of catalogue edits becomes one small batched ping. */
const { getOrigin } = require('./public-origin');

const KEY = 'a358adba4b96fa3848d32cfff9971c59f48973cba341634d6d5b1fb23204005f';
const KEY_PATH = '/' + KEY + '.txt';
const ENDPOINTS = ['https://api.indexnow.org/indexnow', 'https://yandex.com/indexnow'];
const MAX_URLS_PER_REQUEST = 10000;
const DEFAULT_DEBOUNCE_MS = 10000;
const MIN_INTERVAL_MS = 5 * 60 * 1000;

function isEnabled(env = process.env) {
  return env.MAVI_INDEXNOW === '1' && env.NODE_ENV === 'production' && env.MAVI_STAGING_MODE !== '1';
}

function create(opts = {}) {
  const env = opts.env || process.env;
  const enabled = typeof opts.enabled === 'boolean' ? opts.enabled : isEnabled(env);
  const origin = opts.origin || getOrigin(env);
  const fetchImpl = opts.fetchImpl || ((...args) => fetch(...args));
  const debounceMs = Number.isFinite(opts.debounceMs) ? opts.debounceMs : DEFAULT_DEBOUNCE_MS;
  const minIntervalMs = Number.isFinite(opts.minIntervalMs) ? opts.minIntervalMs : MIN_INTERVAL_MS;
  const listUrls = typeof opts.listUrls === 'function' ? opts.listUrls : () => [];
  const log = opts.log || console;

  const pending = new Set();
  let timer = null;
  let lastFlushAt = 0;

  // Lazy require: staging-guard reports the policy summary and would create a
  // cycle if it were required at module load.
  function telemetry(channel, outcome) {
    try { require('./staging-guard').recordOutboundTelemetry(channel, outcome); }
    catch (_) { /* telemetry must never break a ping */ }
  }

  function absolutize(pathOrUrl) {
    const s = String(pathOrUrl || '').trim();
    if (!s) return null;
    if (/^https?:\/\//i.test(s)) return s;
    return origin + (s.startsWith('/') ? s : '/' + s);
  }

  function schedule(delayMs) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
    if (timer.unref) timer.unref(); // never keep the process alive for a ping
  }

  function enqueue(paths) {
    if (!enabled) {
      if (env.MAVI_STAGING_MODE === '1') telemetry('indexnow', 'blocked_staging');
      return 0;
    }
    let added = 0;
    for (const p of Array.isArray(paths) ? paths : [paths]) {
      const url = absolutize(p);
      if (url && !pending.has(url)) { pending.add(url); added++; }
    }
    if (added) schedule(debounceMs);
    return added;
  }

  function notifyCatalogue() {
    try { return enqueue(listUrls()); }
    catch (err) { log.error('[indexnow] listUrls failed:', err && err.message); return 0; }
  }

  async function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!enabled || !pending.size) return { sent: 0 };
    const wait = lastFlushAt + minIntervalMs - Date.now();
    if (wait > 0) { schedule(wait); return { sent: 0, deferred: true }; }
    const urls = [...pending];
    pending.clear();
    lastFlushAt = Date.now();
    const host = new URL(origin).host;
    const body = JSON.stringify({
      host,
      key: KEY,
      keyLocation: origin + KEY_PATH,
      urlList: urls.slice(0, MAX_URLS_PER_REQUEST),
    });
    let sent = 0;
    for (const endpoint of ENDPOINTS) {
      try {
        telemetry('indexnow', 'network_attempt');
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body,
        });
        if (res && res.ok) sent++;
        else log.error('[indexnow] rejected by ' + endpoint + ': ' + (res ? res.status : 'no response'));
      } catch (err) {
        log.error('[indexnow] ' + endpoint + ' failed:', err && err.message);
      }
    }
    return { sent };
  }

  return { enabled, key: KEY, keyPath: KEY_PATH, origin, enqueue, notifyCatalogue, flush, size: () => pending.size };
}

module.exports = { KEY, KEY_PATH, ENDPOINTS, isEnabled, create };
