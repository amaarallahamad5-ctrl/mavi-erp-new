'use strict';
/* FIRST-PARTY VISIT LEDGER (owner request 09.12 «لوحة النتائج والزيارات»).
   Why this exists: GA4 (G-JYBHFBY025) is consent-gated by design, so it only
   sees visitors who opted in — the owner's own board must show the FULL
   picture from day one, first-party and privacy-safe:
     - NO IP addresses stored, ever
     - NO full user agents, only a coarse family (desktop/mobile/other)
     - NO query strings, only the normalized path
   GA4 remains the detailed layer (events, funnels) for consented traffic. */
const { run, all, get } = require('./db');
const { cairoDate } = require('./business-date');

const RETENTION_DAYS = 120;
let ensured = false;

function ensure() {
  if (ensured) return;
  ensured = true;
  require('./db').db.exec(`CREATE TABLE IF NOT EXISTS page_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    path TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'other',
    ref TEXT NOT NULL DEFAULT '',
    agent TEXT NOT NULL DEFAULT 'other',
    created_at INTEGER NOT NULL
  )`);
  run('CREATE INDEX IF NOT EXISTS idx_page_views_day ON page_views(day)');
  run('CREATE INDEX IF NOT EXISTS idx_page_views_path ON page_views(path)');
  // keep the ledger light: everything older than the retention window is gone
  const cutoff = Date.now() - RETENTION_DAYS * 864e5;
  run('DELETE FROM page_views WHERE created_at < ?', cutoff);
}

function todayKey(offsetDays = 0) {
  return cairoDate(new Date(Date.now() - offsetDays * 864e5).toISOString());
}

/* Which part of the shop the visitor looked at — grouped so the board reads
   as a funnel (home → store → product → cart/custom) instead of raw URLs. */
function classifyPath(p) {
  const s = String(p || '/');
  if (s === '/' || s === '/index.html') return 'home';
  if (s.startsWith('/store/product/') || s.includes('/product/')) return 'product';
  if (s.startsWith('/store/custom') || s.includes('/custom-design')) return 'custom';
  if (s.startsWith('/store/cart') || s.includes('/checkout')) return 'cart';
  if (s.startsWith('/store')) return 'store';
  if (s.startsWith('/share/')) return 'share';
  if (s === '/llms.txt' || s === '/robots.txt' || s === '/sitemap.xml' || s.startsWith('/.well-known')) return 'meta';
  return 'other';
}

function agentFamily(ua) {
  const s = String(ua || '');
  if (/Mobile|Android|iPhone|iPod/i.test(s)) return 'mobile';
  if (/Windows|Macintosh|X11|Linux/i.test(s)) return 'desktop';
  return 'other';
}

function isBot(ua) {
  return /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|bingpreview|lighthouse|headless|curl|wget|python-requests|monitor|embedly|reddit|slack|discord|google page speed|storebot|bingbot/i.test(String(ua || ''));
}

/* referrer host only — never the full URL (it can carry search queries) */
function refHost(ref) {
  const raw = String(ref || '');
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return '';
    return u.hostname.replace(/^www\./, '').slice(0, 60);
  } catch (_) {
    return '';
  }
}

const SKIP_EXT = /\.(?:js|mjs|css|png|jpe?g|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|ogg|mp3|json|xml|txt|map|pdf|webmanifest)$/i;

/* Express middleware — mounted once, BEFORE every page-serving route.
   Recording is best-effort and fires only on a SUCCESSFUL response (<400),
   so error pages never pollute the ledger — and a ledger hiccup must NEVER
   break a page render. */
function middleware(req, res, next) {
  try {
    if (req.method === 'GET') {
      const p = req.path || '';
      if (p && !p.startsWith('/api/') && !p.startsWith('/admin') && !p.startsWith('/healthz')
        && !p.startsWith('/.well-known') && !SKIP_EXT.test(p) && !isBot(req.get('User-Agent'))) {
        const purpose = req.get('Sec-Purpose') || req.get('Purpose') || '';
        if (!/prefetch|prerender/i.test(purpose)) {
          const day = todayKey();
          const kind = classifyPath(p);
          const ref = refHost(req.get('Referer'));
          const agent = agentFamily(req.get('User-Agent'));
          const stamp = Date.now();
          res.on('finish', () => {
            try {
              if (res.statusCode < 400) {
                ensure();
                run('INSERT INTO page_views(day, path, kind, ref, agent, created_at) VALUES(?,?,?,?,?,?)',
                  day, p, kind, ref, agent, stamp);
              }
            } catch (_) { /* best-effort tracking */ }
          });
        }
      }
    }
  } catch (_) { /* best-effort tracking */ }
  return next();
}

function countSince(sinceDay) {
  const row = get('SELECT COUNT(*) AS n FROM page_views WHERE day >= ?', sinceDay);
  return Number((row && row.n) || 0);
}

function countBetween(fromDay, toDay) {
  const row = get('SELECT COUNT(*) AS n FROM page_views WHERE day >= ? AND day <= ?', fromDay, toDay);
  return Number((row && row.n) || 0);
}

/* The board payload: totals, a 14-day trend, the funnel by section, the top
   pages and the top referrer hosts for the selected period. */
function stats(from, to) {
  ensure();
  const today = todayKey();
  const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) ? String(from) : todayKey(29);
  const toDay = /^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) ? String(to) : today;
  const seriesFrom = todayKey(13);
  const series = all(
    'SELECT day, COUNT(*) AS views FROM page_views WHERE day >= ? GROUP BY day ORDER BY day',
    seriesFrom
  ).map(r => ({ day: r.day, views: Number(r.views) || 0 }));
  const byKind = all(
    'SELECT kind, COUNT(*) AS views FROM page_views WHERE day >= ? AND day <= ? GROUP BY kind ORDER BY views DESC',
    fromDay, toDay
  ).map(r => ({ kind: r.kind, views: Number(r.views) || 0 }));
  const topPaths = all(
    'SELECT path, kind, COUNT(*) AS views FROM page_views WHERE day >= ? AND day <= ? GROUP BY path ORDER BY views DESC LIMIT 12',
    fromDay, toDay
  ).map(r => ({ path: r.path, kind: r.kind, views: Number(r.views) || 0 }));
  const topRefs = all(
    `SELECT CASE WHEN ref = '' THEN '(direct)' ELSE ref END AS ref, COUNT(*) AS views
     FROM page_views WHERE day >= ? AND day <= ? GROUP BY ref ORDER BY views DESC LIMIT 8`,
    fromDay, toDay
  ).map(r => ({ ref: r.ref, views: Number(r.views) || 0 }));
  return {
    today: countSince(today),
    yesterday: countBetween(todayKey(1), todayKey(1)),
    d7: countSince(todayKey(6)),
    d30: countSince(todayKey(29)),
    period_views: countBetween(fromDay, toDay),
    period_days: Math.max(1, Math.round((new Date(toDay + 'T00:00:00Z') - new Date(fromDay + 'T00:00:00Z')) / 864e5) + 1),
    series,
    by_kind: byKind,
    top_paths: topPaths,
    top_refs: topRefs,
  };
}

module.exports = { middleware, stats, classifyPath, agentFamily, isBot, refHost, todayKey, ensure };
