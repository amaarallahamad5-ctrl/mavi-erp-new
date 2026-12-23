'use strict';
/* Content-Security-Policy without `script-src 'unsafe-inline'`.
   Every executable inline <script> the app serves is allow-listed by the
   SHA-256 hash of its exact source text, so an injected <script> block can
   no longer run. Inline event-handler attributes (onclick=... — 376 of them
   across the storefront/admin shells and office.js) keep working through the
   dedicated `script-src-attr 'unsafe-inline'` fallback, which overrides
   script-src for attribute checks (Chrome/Edge 75+, Firefox 108+,
   Safari 15.4+ — Baseline widely available; older browsers fall back to
   script-src and would only lose inline handlers, never page loads).
   `style-src 'unsafe-inline'` stays: CSS injection is not a script vector
   and restyling the whole UI would be a rewrite for no security gain. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Script types the browser actually executes. Anything else inside <script>
// (application/ld+json, application/json, ...) is an inert data block that is
// never checked against script-src — hashing it would be pointless.
const EXECUTABLE_TYPES = new Set(['text/javascript', 'application/javascript', 'module']);

const SCRIPT_SRC_ATTR = "script-src-attr 'unsafe-inline'";

/* The HTML tokenizer rewrites CR and CRLF to LF BEFORE the script's source
   text exists, so hashes must be computed over the normalized text — a CRLF
   file would otherwise hash differently in the browser than here. */
function normalizeScriptSource(code) {
  return String(code).replace(/\r\n?/g, '\n');
}

function sha256Source(code) {
  const digest = crypto.createHash('sha256').update(normalizeScriptSource(code), 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

function scriptType(attrs) {
  const m = String(attrs).match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  if (!m) return '';
  return (m[1] ?? m[2] ?? m[3] ?? '').trim().toLowerCase();
}

/* Executable inline <script> bodies in `html`, in document order.
   External src= scripts are governed by the 'self' origin, not by hashes. */
function extractInlineScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(String(html)))) {
    const attrs = m[1] || '';
    if (/(?:^|\s)src\s*=/i.test(attrs)) continue;
    const type = scriptType(attrs);
    if (type && !EXECUTABLE_TYPES.has(type)) continue;
    out.push(m[2]);
  }
  return out;
}

function inlineScriptHashes(html) {
  return [...new Set(extractInlineScripts(html).map(sha256Source))];
}

/* Server-injected inline scripts live here so the CSP hash and the served
   markup can never drift apart: server.js interpolates these constants. */
const SHARE_CARD_PRINT_SCRIPT = "if(location.search.includes('print'))window.print();";
const SANDBOX_PREVIEW_FLAG_SCRIPT = 'window.__MAVI_SANDBOX_PREVIEW=true;';

/* Hashes for everything that can execute inline: the three static shells
   (served verbatim or with script-free preview bars) plus the two injected
   snippets above. SEO/search pages and the sandbox portal landing carry only
   data blocks and external scripts, so they need no hash of their own. */
function collectScriptHashes() {
  const shells = ['index.html', path.join('store', 'index.html'), path.join('admin', 'index.html')];
  const hashes = new Set();
  for (const rel of shells) {
    const file = path.join(__dirname, '..', 'public', rel);
    for (const h of inlineScriptHashes(fs.readFileSync(file, 'utf8'))) hashes.add(h);
  }
  hashes.add(sha256Source(SHARE_CARD_PRINT_SCRIPT));
  hashes.add(sha256Source(SANDBOX_PREVIEW_FLAG_SCRIPT));
  return [...hashes].sort();
}

const SCRIPT_HASHES = collectScriptHashes();
const HASHED_SCRIPT_SRC = ["'self'", ...SCRIPT_HASHES].join(' ');

const DEFAULT_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob: https://www.facebook.com https://www.facebook.net",
  "media-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `script-src ${HASHED_SCRIPT_SRC} https://www.googletagmanager.com https://connect.facebook.net`,
  SCRIPT_SRC_ATTR,
  "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://*.google-analytics.com https://www.googletagmanager.com https://analytics.google.com https://*.analytics.google.com https://connect.facebook.net https://www.facebook.com",
  "worker-src 'self'",
  "manifest-src 'self'",
].join('; ');

/* Meta origins are allow-listed for the CONSENT-GATED pixel only (owner 10.12):
   nothing loads before the banner opt-in, and staging keeps them stripped.
   Allowing an origin in CSP never loads anything by itself. */

// Interactive sandbox previews embed the storefront in an iframe.
const PREVIEW_CSP = DEFAULT_CSP.replace("frame-ancestors 'none'", 'frame-ancestors *');

// Staging strips every Google origin (see staging-guard) but serves the very
// same HTML shells, so it needs the same inline-script hashes.
const STAGING_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `script-src ${HASHED_SCRIPT_SRC}`,
  SCRIPT_SRC_ATTR,
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
].join('; ');

module.exports = {
  DEFAULT_CSP,
  PREVIEW_CSP,
  STAGING_CSP,
  SCRIPT_SRC_ATTR,
  SCRIPT_HASHES,
  SHARE_CARD_PRINT_SCRIPT,
  SANDBOX_PREVIEW_FLAG_SCRIPT,
  sha256Source,
  extractInlineScripts,
  inlineScriptHashes,
};
