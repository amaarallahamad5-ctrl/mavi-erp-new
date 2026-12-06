'use strict';
// Single source of truth for the canonical public origin of the storefront.
// Used by the SEO pages (canonical/OG/sitemap) and by IndexNow so both always
// announce the exact same URLs to search engines.
const DEFAULT_ORIGIN = 'https://9ev8jkxh7wzb-production-hkkaenim.us-central1.suga.run';

function getOrigin(env = process.env) {
  const raw = String(env.PUBLIC_ORIGIN || env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return DEFAULT_ORIGIN;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
  } catch (_) { /* fall through */ }
  return DEFAULT_ORIGIN;
}

module.exports = { DEFAULT_ORIGIN, getOrigin };
