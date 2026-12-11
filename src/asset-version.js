'use strict';
/* Content-hashed asset versions: every `?v=` a response serves is the hash of
   the file's CURRENT bytes, never the hand-written tag on disk.

   Why this exists (broken storefront in the owner's browser, 11.12):
   static JS/CSS leaves the origin with a short max-age, the edge in front of
   it rewrites that to hours for the browser, and both layers happily cache a
   PLAIN asset URL for up to a day. Editing a file without bumping its `?v=`
   tag therefore let a returning browser pair a FRESH html shell with a STALE
   script (or the reverse). The store shell dies before `boot()` when that
   happens and the SEO fallback list stays on screen — exactly the report.
   Incognito and other visitors were unaffected because they had no stale mix.

   The fix: stamping happens on the way OUT, so any file edit produces a
   brand-new URL no cache has ever seen (fresh copy for everyone, edge
   included), while an OLD shell keeps referencing OLD-hash URLs that resolve
   to the old copy still sitting in the same caches — every html/asset pairing
   stays self-consistent, so no combination can break. Tags on disk are left
   alone: tests read them, and the disk tag no longer decides what ships. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
/* abs path -> {mtimeMs, size, hash}: re-hash only when the file actually
   changed, so stamping a page costs a few stat() calls, not file reads. */
const hashCache = new Map();

function assetHash(absPath) {
  const st = fs.statSync(absPath);
  const hit = hashCache.get(absPath);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.hash;
  const hash = crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex').slice(0, 12);
  hashCache.set(absPath, { mtimeMs: st.mtimeMs, size: st.size, hash });
  return hash;
}

/* Root-relative URL -> absolute file under public/, or null (not a file we
   own: external URL, path traversal, missing asset — caller leaves it be). */
function resolvePublic(urlPath) {
  if (!/^\/[\w./-]+$/.test(urlPath)) return null;
  const abs = path.resolve(PUBLIC_DIR, '.' + urlPath);
  if (abs !== PUBLIC_DIR && !abs.startsWith(PUBLIC_DIR + path.sep)) return null;
  try { return fs.statSync(abs).isFile() ? abs : null; } catch (_) { return null; }
}

function stampAssetVersions(html) {
  let out = String(html);
  /* 1. existing tags: `<attr>="/x/y.js?v=anything&more=1"` -> `?v=<hash>&more=1`.
        Only same-origin root-relative src/href values whose file exists. */
  out = out.replace(/(\s(?:src|href)=")(\/[^"\s?#]+)\?v=([^"&\s]*)([^"]*)/g,
    (m, attr, urlPath, _tag, rest) => {
      const abs = resolvePublic(urlPath);
      return abs ? `${attr}${urlPath}?v=${assetHash(abs)}${rest}` : m;
    });
  /* 2. untagged local JS/CSS (`/store/reviews.js`, `/web-alerts.js`, ...):
        give them a content hash too — a versionless URL is exactly the kind
        of cache key that used to serve a stale script for a day. */
  out = out.replace(/(\s(?:src|href)=")(\/[^"\s?#]+\.(?:js|css))(")/g,
    (m, attr, urlPath, close) => {
      const abs = resolvePublic(urlPath);
      return abs ? `${attr}${urlPath}?v=${assetHash(abs)}${close}` : m;
    });
  return out;
}

module.exports = { stampAssetVersions, assetHash };
