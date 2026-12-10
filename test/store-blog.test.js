'use strict';
/* The MAVI journal (/store/blog) — owner request 10.12: «صفحة زي بلوج
   للمنشورات فيما يخص التفصيل والقماش والمجال كامل» as a search asset.
   Locks:
   - the index + every article render 200 with self-canonical + JSON-LD
     (Blog / BlogPosting / BreadcrumbList / FAQPage)
   - every article is a HUB: links back to /store/ and a service page
   - the sitemap, robots.txt and llms.txt all expose the journal
   - content honesty: unique slugs/titles, sane description lengths, real
     dates, and NO invented facts (no order codes, no customer phones)
   - unknown slugs 404 with noindex; trailing slash 301s to the clean URL */
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const path = require('path');

const { POSTS } = require('../src/store-blog-content');
const ROOT = path.join(__dirname, '..');

const app = express();
app.use(require('../src/store-search-pages')({ get: () => null, all: () => [] }));

const server = app.listen(0, '127.0.0.1', async () => {
  try {
    const base = 'http://127.0.0.1:' + server.address().port;

    // --- content model: unique, dated, sane, honest -----------------------
    const slugs = new Set(), titles = new Set();
    for (const p of POSTS) {
      assert(/^[a-z0-9-]{3,60}$/.test(p.slug), 'bad slug: ' + p.slug);
      assert(!slugs.has(p.slug), 'duplicate slug: ' + p.slug);
      slugs.add(p.slug);
      assert(!titles.has(p.title), 'duplicate title: ' + p.title);
      titles.add(p.title);
      assert(/^\d{4}-\d{2}-\d{2}$/.test(p.date), 'bad date on ' + p.slug);
      assert(p.description && p.description.length >= 80 && p.description.length <= 165,
        `description length out of range on ${p.slug}: ${p.description.length}`);
      assert(Array.isArray(p.sections) && p.sections.length >= 4, p.slug + ' needs >=4 sections');
      for (const s of p.sections) {
        assert(s.h && s.h.length > 5, p.slug + ': weak section heading');
        assert(s.html && /<p>|<ul>/.test(s.html), p.slug + ': section without content');
        // honesty: the journal never quotes an order code or a customer phone
        assert(!/MV-\d{4}-\d{3}/.test(s.html), p.slug + ': order code leaked');
        assert(!/01[0125]\d{8}/.test(s.html), p.slug + ': customer phone leaked');
        assert(!/ماڤي/.test(s.html), p.slug + ': brand must stay MAVI');
      }
      assert(Array.isArray(p.faq) && p.faq.length >= 2, p.slug + ' needs >=2 FAQs');
      // hub, not island: every article links home + a service page
      const allHtml = p.sections.map((s) => s.html).join(' ');
      assert(allHtml.includes('href="/store/"'), p.slug + ': no link back to /store/');
      assert(/href="\/store\/(custom-design|returns)"/.test(allHtml), p.slug + ': no service link');
    }
    assert(POSTS.length >= 6, 'the journal needs at least 6 launch articles');

    // --- index ------------------------------------------------------------
    const idxRes = await fetch(base + '/store/blog');
    assert.equal(idxRes.status, 200);
    assert(idxRes.headers.get('cache-control').includes('public'));
    const idxHtml = await idxRes.text();
    assert(idxHtml.includes('<link rel="canonical" href="'), 'index needs a canonical');
    assert(idxHtml.includes('/store/blog"'), 'index canonical must be the clean URL');
    const idxLd = JSON.parse(idxHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const idxTypes = idxLd['@graph'].map((n) => n['@type']);
    assert(idxTypes.includes('Blog') && idxTypes.includes('ItemList') && idxTypes.includes('BreadcrumbList'),
      'index JSON-LD missing: ' + idxTypes.join(','));
    for (const p of POSTS) assert(idxHtml.includes('/store/blog/' + p.slug), 'index missing card: ' + p.slug);
    // --- journal design contracts (owner 10.12: «شكلها يليق بجوجل») --------
    assert(idxHtml.includes('/assets/fonts/noto-kufi-arabic.css'), 'index must load the brand font Noto Kufi Arabic');
    assert(idxHtml.includes('blog-hero'), 'index must have the journal hero');
    assert(idxHtml.includes('aria-label="مسار الصفحة"'), 'index must show a visible breadcrumb');

    // --- every article ----------------------------------------------------
    for (const p of POSTS) {
      const url = '/store/blog/' + p.slug;
      const r = await fetch(base + url);
      assert.equal(r.status, 200, url + ' must render');
      const html = await r.text();
      assert(html.includes(`<link rel="canonical" href="https://9ev8jkxh7wzb-production-hkkaenim.us-central1.suga.run${url}">`),
        url + ': self-canonical required');
      assert(html.includes('<meta name="robots" content="index, follow'), url + ': must be indexable');
      assert(html.includes('og:type" content="article"'), url + ': og:type article required');
      assert(html.includes('<h1>' + p.title.replace(/&/g, '&amp;') + '</h1>'), url + ': h1 must be the title');
      assert(html.includes('/assets/fonts/noto-kufi-arabic.css'), url + ': must load the brand font Noto Kufi Arabic');
      assert(html.includes('aria-label="مسار الصفحة"'), url + ': must show a visible breadcrumb');
      // JSON-LD: BlogPosting + Breadcrumb + FAQ, all parseable
      const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      assert(m, url + ': missing JSON-LD');
      const graph = JSON.parse(m[1])['@graph'];
      const types = graph.map((n) => n['@type']);
      assert(types.includes('BlogPosting'), url + ': BlogPosting required');
      assert(types.includes('BreadcrumbList'), url + ': breadcrumb required');
      assert(types.includes('FAQPage'), url + ': FAQPage required');
      const post = graph.find((n) => n['@type'] === 'BlogPosting');
      assert.equal(post.headline, p.title);
      assert.equal(post.datePublished, p.date);
      // hub links visible in the body
      assert(html.includes('href="/store/"'), url + ': must link home');
      assert(/href="\/store\/(custom-design|returns)"/.test(html), url + ': must link a service page');
      assert(html.includes('/store/blog/'), url + ': must cross-link the journal');
      // visual guide (owner 10.12: استرشادات فيديو أو صور حسب الملائم) — one
      // honest figure per article, no invented facts, same-origin assets only
      const fig = html.match(/<figure class="blog-figure[\s\S]*?<\/figure>/);
      assert(fig, url + ': must ship a visual guide figure');
      assert(!/MV-\d{4}-\d{3}/.test(fig[0]) && !/01[0125]\d{8}/.test(fig[0]), url + ': figure must not leak internal data');
      if (p.slug === 'measurements-at-home') {
        assert(html.includes('/brand/measurements-guide.mp4'), 'measurements guide must embed the real MAVI video');
        const video = graph.find((n) => n['@type'] === 'VideoObject');
        assert(video, 'measurements guide needs VideoObject JSON-LD');
        assert.equal(video.duration, 'PT2M26S');
        assert(String(video.thumbnailUrl).includes('/brand/measurements-poster.webp'), 'VideoObject thumbnail must be the real poster');
      }
      // trailing-slash hygiene
      const slash = await fetch(base + url + '/', { redirect: 'manual' });
      assert.equal(slash.status, 301, url + '/ must 301');
      assert.equal(slash.headers.get('location'), url);
    }

    // --- unknown slug -----------------------------------------------------
    const miss = await fetch(base + '/store/blog/not-a-post');
    assert.equal(miss.status, 404);
    const missHtml = await miss.text();
    assert(missHtml.includes('noindex'), 'unknown slug must be noindex');

    // --- discovery: sitemap + robots + llms --------------------------------
    const sm = await (await fetch(base + '/sitemap.xml')).text();
    assert(sm.includes('/store/blog<'), 'sitemap must list the index');
    for (const p of POSTS) assert(sm.includes('/store/blog/' + p.slug + '<'), 'sitemap missing ' + p.slug);

    const robots = fs.readFileSync(path.join(ROOT, 'public', 'robots.txt'), 'utf8');
    assert(robots.includes('Allow: /store/blog'), 'robots must allow the journal');

    const llms = fs.readFileSync(path.join(ROOT, 'public', 'llms.txt'), 'utf8');
    assert(llms.includes('/store/blog'), 'llms.txt must expose the journal');

    const llmsFull = await (await fetch(base + '/llms-full.txt')).text();
    assert(llmsFull.includes('/store/blog'), 'llms-full.txt must expose the journal');

    // IndexNow pings the journal too
    const serverSrc = fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8');
    assert(serverSrc.includes("'/store/blog'"), 'IndexNow must ping /store/blog');
    assert(serverSrc.includes('store-blog-content'), 'IndexNow must ping every article');

    console.log('PASS: journal index + ' + POSTS.length + ' articles + JSON-LD + sitemap/robots/llms discovery + honesty locks');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
