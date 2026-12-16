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
      // English reader summary (owner 10.12: كل الصفحات بالإنجليزي، كلام آدمي):
      // honest, human-toned, derived from the article's own facts
      assert(typeof p.en === 'string' && p.en.length >= 120 && p.en.length <= 400,
        p.slug + ': en summary missing or out of bounds');
      assert(!/[تج]/.test(p.en.slice(0, 5)), p.slug + ': en summary must be English');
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
    assert(idxRes.headers.get('cache-control').includes('no-cache'),
      'journal must revalidate every load (owner edits + deploys appear instantly; ETag keeps it cheap)');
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
    // English reader panel (owner 10.12)
    assert(idxHtml.includes('note-en') && idxHtml.includes('lang="en" dir="ltr"'), 'index must ship the English in-brief panel');
    assert(idxHtml.includes('IN BRIEF — FOR OUR ENGLISH READERS'), 'the English panel heading must be present');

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
      assert(html.includes('note-en') && html.includes(p.en.slice(0, 40)), url + ': must ship the English in-brief panel');      // JSON-LD: BlogPosting + Breadcrumb + FAQ, all parseable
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
    assert(missHtml.includes('aria-label="مسار الصفحة"'), 'the 404 shell keeps the visible breadcrumb');

    // --- winter strip reflects the LIVE catalogue (owner 10.12: «كل ما
    //     فستان يضاف يظهر بسكرول») ------------------------------------------
    {
      const winterRows = [
        { id: 'DR-04', name: 'فستان مخمل شتوي', price: 900, sale_price: null },
        { id: 'ST-01', name: 'فستان جوخ', price: 800, sale_price: 700 },
      ];
      const app2 = express();
      app2.use(require('../src/store-search-pages')({
        get: (sql) => (String(sql).includes('FROM styles WHERE')
          ? { id: 'DR-04', name: 'فستان مخمل شتوي', note: 'كم طويل بقصّة واسعة', price: 900, sale_price: null, created_at: '2026-12-01 10:00:00' }
          : null),
        all: (sql) => {
          if (String(sql).includes('JOIN style_fabrics')) return winterRows;
          if (String(sql).includes('FROM style_images')) return [{ style_id: 'DR-04', id: 5 }, { style_id: 'ST-01', id: 9 }];
          if (String(sql).includes('FROM style_fabrics')) return [{ name: 'قطيفه مضلع قطن' }];
          if (String(sql).includes('FROM style_colours')) return [{ name: 'نبيتي' }, { name: 'أسود' }];
          return [];
        },
      }));
      const server2 = app2.listen(0, '127.0.0.1');
      await new Promise((res) => server2.once('listening', res));
      try {
        const base2 = 'http://127.0.0.1:' + server2.address().port;
        const wRes = await fetch(base2 + '/store/blog/winter-occasion-dresses');
        assert.equal(wRes.status, 200);
        const wHtml = await wRes.text();
        assert(wHtml.includes('fig-strip'), 'winter guide must list the real catalogue styles in a scroll strip');
        assert(wHtml.includes('fig-nav'), 'the strip must ship scroll buttons');
        assert(wHtml.includes('/store/product/DR-04') && wHtml.includes('/store/product/ST-01'),
          'strip cards must link the real product pages');
        assert(wHtml.includes('/api/catalogue/images/5') && wHtml.includes('/api/catalogue/images/9'),
          'strip cards must use the real primary photos');
        assert(wHtml.includes('بتتحدّث تلقائيًا مع كل إضافة للكتالوج'), 'the strip caption must state the dynamic behaviour');
        const wLd = JSON.parse(wHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
        const wPost = wLd['@graph'].find((n) => n['@type'] === 'BlogPosting');
        assert(Array.isArray(wPost.image) && wPost.image.some((u) => String(u).includes('/api/catalogue/images/')),
          'winter BlogPosting.image must include the real catalogue photos');
        // with an empty catalogue the same article falls back to the fabric summary — never a placeholder
        const empty = await fetch(base + '/store/blog/winter-occasion-dresses');
        const emptyHtml = await empty.text();
        assert(emptyHtml.includes('fig-chip'), 'no winter styles → fabric summary fallback');

        // product page («اكتشفي لكل فستان») shares the journal design — SEO contracts intact
        const prodRes = await fetch(base2 + '/store/product/DR-04');
        assert.equal(prodRes.status, 200);
        const prodHtml = await prodRes.text();
        assert(prodHtml.includes('/assets/fonts/noto-kufi-arabic.css'), 'product page must load the brand font');
        assert(prodHtml.includes('aria-current="page"'), 'product page must show the styled breadcrumb');
        const prodLd = JSON.parse(prodHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
        const prodTypes = prodLd['@graph'].map((n) => n['@type']);
        assert(prodTypes.includes('Product') && prodTypes.includes('BreadcrumbList'), 'product JSON-LD contracts must survive the restyle');
        // owner 10.12 polish: value chips + a lone extra photo fills one column
        assert(prodHtml.includes('val-chips') && prodHtml.includes('class="chip">قطيفه مضلع قطن</span>'),
          'fabrics must render as value chips, not a bare comma paragraph');
        assert(prodHtml.includes('class="chip">نبيتي</span>'), 'colours must render as chips too');
        assert(prodHtml.includes('gallery-extra one'), 'a single extra photo must fill one clean column');
        const prodCol = JSON.stringify(prodLd['@graph'].find((n) => n['@type'] === 'Product').material || '');
        assert(prodCol.includes('قطيفه'), 'JSON-LD material must stay derived from the live fabric rows');
        assert(prodHtml.includes('note-en') && prodHtml.includes('MADE TO MEASURE, IN ENGLISH'),
          'product page must ship the English note for English readers');
        assert(prodHtml.includes('lang-pill" href="#note-en"') && prodHtml.includes('id="note-en"'),
          'product page pill must jump to the English note');
        // owner 15.12 reach round: share bar on product pages too (7 networks,
        // plain crawlable links + honest copy fallback), URL = absolute product URL
        assert(prodHtml.includes('class="share-bar"') && prodHtml.includes('شارك الموديل'),
          'product page must ship the share bar');
        const prodShareCount = (prodHtml.match(/class="share-btn share-/g) || []).length;
        assert.equal(prodShareCount, 7, 'product share bar must expose all 7 networks');
        const waShare = (prodHtml.match(/href="(https:\/\/wa\.me\/\?[^"]+)"/) || [])[1];
        assert(waShare, 'product share bar must ship the WhatsApp intent');
        assert(decodeURIComponent(waShare).includes('/store/product/DR-04'),
          'share intents must carry the absolute product URL');
        assert(prodHtml.includes('data-done="تم النسخ ✓"'), 'copy button needs its honest fallback labels');
        for (const h of [prodHtml]) {
          const blocks = h.match(/<style>[\s\S]*?<\/style>/g) || [];
          // anchor on a productCss-only rule: the head block also carries
          // .related-grid{, so that anchor was ambiguous between the two
          const prodBlock = blocks.find((s) => s.includes('.gallery-extra.one img')) || '';
          assert(prodBlock.includes('.share-btn{'),
            'product share CSS must live in the product <style> block (the productCss lesson)');
        }
      } finally { server2.close(); }
    }

    // --- returns page joins the brand design (owner 10.12 screenshot) ------
    {
      const retRes = await fetch(base + '/store/returns');
      assert.equal(retRes.status, 200);
      const retHtml = await retRes.text();
      assert(retHtml.includes('/assets/fonts/noto-kufi-arabic.css'), 'returns page must load the brand font');
      assert(retHtml.includes('aria-current="page"'), 'returns page must show the styled breadcrumb');
      assert(retHtml.includes('policy-steps'), 'returns page must use the numbered-step layout');
      for (const t of ['إبلاغنا بالمشكلة', 'لو المشكلة بسبب MAVI', 'لا نقدم استبدالًا'])
        assert(retHtml.includes(t), 'policy text must stay verbatim: ' + t);
      assert(retHtml.includes('policy-en') && retHtml.includes('Custom-made items are not exchanged'),
        'the English policy block must stay, styled');
      assert(retHtml.includes('/store/blog/care-after-delivery'), 'returns must link the care guide (real hub link)');
      const retLd = JSON.parse(retHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      const retTypes = retLd['@graph'].map((n) => n['@type']);
      for (const t of ['MerchantReturnPolicy', 'FAQPage', 'BreadcrumbList'])
        assert(retTypes.includes(t), 'returns JSON-LD must keep ' + t);
      const pol = retLd['@graph'].find((n) => n['@type'] === 'MerchantReturnPolicy');
      assert.equal(pol.merchantReturnDays, 14, 'return-window fact must stay untouched');
    }

    // --- custom-design page ships its English panel ------------------------
    {
      const cdRes = await fetch(base + '/store/custom-design');
      assert.equal(cdRes.status, 200);
      const cdHtml = await cdRes.text();
      assert(cdHtml.includes('note-en') && cdHtml.includes('CUSTOM DESIGN — IN ENGLISH'),
        'custom-design page must ship the English panel');
      assert(cdHtml.includes('5–14 working days'), 'the English panel must state the real lead time');
    }

    // --- discovery: sitemap + robots + llms --------------------------------
    const sm = await (await fetch(base + '/sitemap.xml')).text();
    assert(sm.includes('/store/blog<'), 'sitemap must list the index');
    for (const p of POSTS) assert(sm.includes('/store/blog/' + p.slug + '<'), 'sitemap missing ' + p.slug);
    // GSC rejects the sitemap with "قيمة علامة غير صالحة" when any tag renders
    // as the string "undefined" (the EN altEntry once shipped without
    // changefreq/priority -> 16 invalid tags) — every entry must be well-formed.
    assert(!sm.includes('undefined'), 'sitemap must never emit "undefined" as a tag value');
    assert.equal((sm.match(/<changefreq>/g) || []).length, (sm.match(/<loc>/g) || []).length, 'every sitemap entry needs a changefreq');
    assert.equal((sm.match(/<priority>/g) || []).length, (sm.match(/<loc>/g) || []).length, 'every sitemap entry needs a priority');

    // --- language pills (owner 10.12: التحويل لازم يكمّل إنجليزي) -----------
    assert(idxHtml.includes('lang-pill" href="/en/store/blog"'), 'AR index must offer the EN journal pill');
    for (const p of POSTS) {
      const h = await (await fetch(base + '/store/blog/' + p.slug)).text();
      assert(h.includes(`lang-pill" href="/en/store/blog/${p.slug}" hreflang="en"`), 'AR article must pill its EN twin: ' + p.slug);
    }
    const enIdx2 = await (await fetch(base + '/en/store/blog')).text();
    assert(enIdx2.includes('lang-pill" href="/store/blog"'), 'EN index must offer the AR journal pill');
    const enArt2 = await (await fetch(base + '/en/store/blog/care-after-delivery')).text();
    assert(enArt2.includes('lang-pill" href="/store/blog/care-after-delivery" hreflang="ar-EG"'), 'EN article must pill its AR twin');
    // storefront: when the shopper is in EN, the journal links route to /en
    const homeSrc = fs.readFileSync(path.join(ROOT, 'public', 'store', 'index.html'), 'utf8');
    assert(homeSrc.includes("forEach(a=>a.setAttribute('href','/en/store/blog'))"), 'EN home must route the journal links to /en/store/blog');

    // --- English journal (owner 10.12: «طبعا اعمل الصح») --------------------
    {
      const enIdx = await fetch(base + '/en/store/blog');
      assert.equal(enIdx.status, 200);
      const enIdxHtml = await enIdx.text();
      assert(enIdxHtml.includes('<html lang="en" dir="ltr">'), 'EN index must be lang=en, dir=ltr');
      assert(enIdxHtml.includes('<link rel="canonical" href="' + "https://9ev8jkxh7wzb-production-hkkaenim.us-central1.suga.run" + '/en/store/blog">'), 'EN index self-canonical');
      assert.equal((enIdxHtml.match(/rel="alternate" hreflang=/g) || []).length, 3, 'EN index must ship the hreflang trio (ar-EG/en/x-default)');
      assert(enIdxHtml.includes('og:locale" content="en_US"'), 'EN index og:locale en_US');
      const enIdxLd = JSON.parse(enIdxHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      const enIdxTypes = enIdxLd['@graph'].map((n) => n['@type']);
      assert(enIdxTypes.includes('Blog') && enIdxTypes.includes('ItemList') && enIdxTypes.includes('BreadcrumbList'), 'EN index JSON-LD entities');
      for (const p of POSTS) assert(enIdxHtml.includes('/en/store/blog/' + p.slug), 'EN index missing card: ' + p.slug);
      for (const p of POSTS) assert(enIdxHtml.includes(p.enFull.title), 'EN index missing EN title: ' + p.slug);
      for (const p of POSTS) {
        const r = await fetch(base + '/en/store/blog/' + p.slug);
        assert.equal(r.status, 200, 'EN ' + p.slug + ' must render');
        const h = await r.text();
        assert(h.includes('<html lang="en" dir="ltr">'), 'EN ' + p.slug + ' must be lang=en');
        assert(h.includes(`<link rel="canonical" href="${"https://9ev8jkxh7wzb-production-hkkaenim.us-central1.suga.run"}/en/store/blog/${p.slug}">`), 'EN ' + p.slug + ' self-canonical');
        assert.equal((h.match(/rel="alternate" hreflang=/g) || []).length, 3, 'EN ' + p.slug + ' hreflang trio');
        assert(h.includes('<h1>' + p.enFull.title + '</h1>'), 'EN ' + p.slug + ' h1 must be the EN title');
        assert(h.includes('note-en') && h.includes('النسخة العربية'), 'EN ' + p.slug + ' must cross-link the Arabic original');
        const eld = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
        const eg = eld['@graph'];
        const epost = eg.find((n) => n['@type'] === 'BlogPosting');
        assert.equal(epost.headline, p.enFull.title, 'EN ' + p.slug + ' BlogPosting headline');
        assert.equal(epost.inLanguage, 'en', 'EN ' + p.slug + ' inLanguage en');
        assert(eg.some((n) => n['@type'] === 'FAQPage'), 'EN ' + p.slug + ' FAQPage');
        assert(eg.some((n) => n['@type'] === 'BreadcrumbList'), 'EN ' + p.slug + ' BreadcrumbList');
        const fig = h.match(/<figure class="blog-figure[\s\S]*?<\/figure>/);
        assert(fig, 'EN ' + p.slug + ' must ship its visual guide');
        assert(!/MV-\d{4}-\d{3}/.test(fig[0]) && !/01[0125]\d{8}/.test(fig[0]), 'EN ' + p.slug + ' figure must not leak internal data');
        const slash = await fetch(base + '/en/store/blog/' + p.slug + '/', { redirect: 'manual' });
        assert.equal(slash.status, 301, 'EN ' + p.slug + '/ must 301');
      }
      const enMiss = await fetch(base + '/en/store/blog/not-a-post');
      assert.equal(enMiss.status, 404, 'EN unknown slug must 404');
      assert((await enMiss.text()).includes('noindex'), 'EN 404 must be noindex');
      // AR pages carry the hreflang trio + the EN cross-link
      assert.equal((idxHtml.match(/rel="alternate" hreflang=/g) || []).length, 3, 'AR index must ship the hreflang trio');
      const arArt = await (await fetch(base + '/store/blog/' + POSTS[0].slug)).text();
      assert.equal((arArt.match(/rel="alternate" hreflang=/g) || []).length, 3, 'AR article must ship the hreflang trio');
      assert(arArt.includes('/en/store/blog/' + POSTS[0].slug), 'AR article must cross-link its EN version');
      // discovery: sitemap alternates + robots + llms + IndexNow
      assert(sm.includes('/en/store/blog<'), 'sitemap must list the EN index');
      for (const p of POSTS) assert(sm.includes('/en/store/blog/' + p.slug + '<'), 'sitemap missing EN ' + p.slug);
      assert(sm.includes('xhtml:link'), 'sitemap must carry hreflang alternates');
      const robots2 = fs.readFileSync(path.join(ROOT, 'public', 'robots.txt'), 'utf8');
      assert(robots2.includes('Allow: /en/store/blog'), 'robots must allow the EN journal');
      const llms2 = fs.readFileSync(path.join(ROOT, 'public', 'llms.txt'), 'utf8');
      assert(llms2.includes('/en/store/blog'), 'llms.txt must expose the EN journal');
      const serverSrc2 = fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8');
      assert(serverSrc2.includes("'/en/store/blog'"), 'IndexNow must ping /en/store/blog');
    }

    const robots = fs.readFileSync(path.join(ROOT, 'public', 'robots.txt'), 'utf8');
    assert(robots.includes('Allow: /store/blog'), 'robots must allow the journal');

    const llms = fs.readFileSync(path.join(ROOT, 'public', 'llms.txt'), 'utf8');
    assert(llms.includes('/store/blog'), 'llms.txt must expose the journal');
    assert(llms.includes('www.google.com/maps?cid=302711004459660971'), 'llms.txt must expose the Google Business Profile (GEO linking)');
    assert(llms.includes('Giza') && llms.includes('10:00–22:00'), 'llms.txt NAP + hours must match the profile');

    const llmsFull = await (await fetch(base + '/llms-full.txt')).text();
    assert(llmsFull.includes('/store/blog'), 'llms-full.txt must expose the journal');

    // IndexNow pings the journal too
    const serverSrc = fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8');
    assert(serverSrc.includes("'/store/blog'"), 'IndexNow must ping /store/blog');
    assert(serverSrc.includes('store-blog-content'), 'IndexNow must ping every article');

    // --- reach additions (owner 15.12 «أدوات وصول جديدة»): RSS + share bar ---
    const rssRes = await fetch(base + '/store/blog/rss.xml');
    assert.equal(rssRes.status, 200, 'RSS feed must render 200');
    assert((rssRes.headers.get('content-type') || '').includes('application/rss+xml'), 'RSS must ship application/rss+xml');
    const rss = await rssRes.text();
    assert(rss.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'RSS must declare UTF-8');
    assert(rss.includes('<rss version="2.0">'), 'RSS 2.0 root required');
    assert(rss.includes('<channel>'), 'RSS needs a channel');
    assert.equal((rss.match(/<item>/g) || []).length, POSTS.length, 'RSS must carry every article exactly once');
    assert.equal((rss.match(/<pubDate>/g) || []).length, POSTS.length, 'every RSS item needs a pubDate');
    for (const p of POSTS) assert(rss.includes('/store/blog/' + p.slug + '<'), 'RSS missing item link: ' + p.slug);
    assert(!rss.includes('ماڤي'), 'RSS brand must stay MAVI');
    // conditional GET: same ETag answers 304 (routerCache discipline)
    const rssEtag = rssRes.headers.get('etag');
    assert(rssEtag, 'RSS must ship an ETag');
    const rss304 = await fetch(base + '/store/blog/rss.xml', { headers: { 'if-none-match': rssEtag } });
    assert.equal(rss304.status, 304, 'RSS must honour If-None-Match');
    // conventional /feed.xml alias: hard 301 to the journal feed
    const feedRes = await fetch(base + '/feed.xml', { redirect: 'manual' });
    assert.equal(feedRes.status, 301, '/feed.xml must 301');
    assert.equal(feedRes.headers.get('location'), '/store/blog/rss.xml', '/feed.xml must point at the journal feed');
    // content negotiation (owner 16.12 «بردو بيفتح كود»): a HUMAN opening the
    // feed URL in a browser lands on the friendly subscribe page, while every
    // real reader/crawler (default */* Accept, like the assertions above) still
    // gets the raw XML — so the feed itself must never disappear.
    const navRes = await fetch(base + '/store/blog/rss.xml', {
      redirect: 'manual',
      headers: { 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    });
    assert.equal(navRes.status, 302, 'a browser navigation to rss.xml must redirect');
    assert.equal(navRes.headers.get('location'), '/store/blog/subscribe', 'browser must land on the subscribe page');
    const readerRes = await fetch(base + '/store/blog/rss.xml', { headers: { 'Accept': 'application/rss+xml,application/xml;q=0.9,*/*;q=0.8' } });
    assert.equal(readerRes.status, 200, 'a feed reader must still get the XML');
    assert((readerRes.headers.get('content-type') || '').includes('application/rss+xml'), 'reader response must stay RSS typed');
    // browser-style navigation that also carries Sec-Fetch-Dest: document
    const secRes = await fetch(base + '/store/blog/rss.xml', { redirect: 'manual', headers: { 'Accept': 'text/html,*/*;q=0.8', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate' } });
    assert.equal(secRes.status, 302, 'Sec-Fetch-Dest document must redirect too');
    // discovery: every journal head advertises the feed, hreflang trio untouched
    const rssIdxAr = await (await fetch(base + '/store/blog')).text();
    const rssArtAr = await (await fetch(base + '/store/blog/' + POSTS[0].slug)).text();
    const rssIdxEn = await (await fetch(base + '/en/store/blog')).text();
    const rssArtEn = await (await fetch(base + '/en/store/blog/' + POSTS[0].slug)).text();
    for (const h of [rssIdxAr, rssArtAr, rssIdxEn, rssArtEn]) {
      assert(h.includes('<link rel="alternate" type="application/rss+xml"'), 'journal head must advertise the RSS feed');
      assert.equal((h.match(/rel="alternate" hreflang=/g) || []).length, 3, 'RSS link must not disturb the hreflang trio');
    }
    assert(llms.includes('/store/blog/rss.xml'), 'llms.txt must expose the RSS feed');
    assert(llmsFull.includes('/store/blog/rss.xml'), 'llms-full.txt must expose the RSS feed');
    // visible subscribe chip on both journal indexes: crawlable <a>, no JS,
    // and its CSS must sit inside the blog <style> block (the productCss lesson).
    // Owner 16.12: the chip used to open the raw XML file («بيفتح كوود») — it
    // must now land on the friendly subscribe page, never on rss.xml directly.
    assert(rssIdxAr.includes('class="rss-sub-btn"') && rssIdxAr.includes('href="/store/blog/subscribe"'),
      'AR journal index needs the visible RSS subscribe button pointing at /subscribe');
    assert(rssIdxEn.includes('href="/en/store/blog/subscribe"'),
      'EN journal index needs the subscribe button pointing at the EN subscribe page');
    assert(rssIdxAr.includes('اشتركي في RSS'), 'AR subscribe label missing');
    assert(rssIdxEn.includes('Subscribe via RSS'), 'EN subscribe label missing');
    for (const [h, chip] of [[rssIdxAr, '/store/blog/rss.xml'], [rssIdxEn, '/store/blog/rss.xml']]) {
      const m = h.match(/class="rss-sub-btn" href="([^"]+)"/) || h.match(/href="([^"]+)"[^>]*class="rss-sub-btn"/);
      assert(m && m[1] !== chip, 'subscribe chip must not link straight to the raw feed XML');
    }
    // the subscribe landing pages themselves: 200, the feed URL, a copy button,
    // two web readers — and no raw XML body
    for (const p of ['/store/blog/subscribe', '/en/store/blog/subscribe']) {
      const res = await fetch(base + p);
      assert.equal(res.status, 200, p + ' must be a real page');
      const html = await res.text();
      assert(html.includes('/store/blog/rss.xml'), p + ' must show the feed URL');
      assert(html.includes('share-copy'), p + ' needs the copy-the-feed-URL button');
      assert(html.includes('feedly.com'), p + ' must offer at least one web reader');
      assert(!html.startsWith('<?xml'), p + ' must not serve raw XML');
      assert(html.includes('<link rel="canonical"'), p + ' needs a canonical');
    }
    // /store/blog/subscribe must win over the :slug route (registered first)
    assert.equal((await fetch(base + '/store/blog/subscribe')).headers.get('content-type').includes('html'), true);
    for (const h of [rssIdxAr, rssIdxEn]) {
      const blocks = h.match(/<style>[\s\S]*?<\/style>/g) || [];
      const blogBlock = blocks.find((s) => s.includes('.blog-hero{')) || '';
      assert(blogBlock.includes('.rss-sub-btn{'), 'RSS subscribe CSS must live in the blog <style> block');
    }
    // share bar on both languages: plain crawlable links, no third-party script
    assert(rssArtAr.includes('class="share-bar"'), 'AR article must ship the share bar');
    assert(rssArtEn.includes('class="share-bar"'), 'EN article must ship the share bar');
    // the share STYLES must ship inside blogCss (the <style> block articles
    // render) — putting them in productCss leaves the bar unstyled (15.12 bug:
    // buttons piled on top of each other). Assert the rule, not just the class.
    for (const h of [rssArtAr, rssArtEn]) {
      const styleBlocks = h.match(/<style>[\s\S]*?<\/style>/g) || [];
      const blogBlock = styleBlocks.find((s) => s.includes('.blog-hero{')) || '';
      assert(blogBlock.includes('.share-bar{display:flex'), 'share CSS must live in the blog <style> block');
      assert(blogBlock.includes('.share-btn{'), 'share button CSS missing from the blog <style> block');
      assert(!blogBlock.includes('.gallery-extra.one img{height:400px}'), 'blog block must not be productCss');
    }
    for (const h of [rssArtAr, rssArtEn]) {
      for (const net of ['wa.me/?text=', 'facebook.com/sharer/sharer.php', 'twitter.com/intent/tweet', 't.me/share/url', 'pinterest.com/pin/create/button', 'mailto:?subject=', 'share-copy']) {
        assert(h.includes(net), 'share bar missing ' + net);
      }
      assert((h.match(/target="_blank" rel="noopener noreferrer"/g) || []).length >= 5, 'share links must open safely in a new tab');
      assert(!/<script[^>]+share/i.test(h), 'share bar must not pull a third-party script');
      // copy button: inline handler only (rides script-src-attr 'unsafe-inline'),
      // no <script> tag, clipboard guarded with an execCommand fallback and an
      // explicit failure label — a denied clipboard must never lie "Copied".
      const copyBtn = (h.match(/<button type="button" class="share-btn share-copy"[^>]*>/) || [''])[0];
      assert(copyBtn.includes('onclick="var b=this,u=location.href'),
        'copy button must carry the guarded inline handler');
      assert(copyBtn.includes('navigator.clipboard.writeText(u).then(s,f):f()'),
        'copy button must fall back when the async clipboard API is missing');
      assert(copyBtn.includes("document.execCommand('copy')"),
        'copy button needs the execCommand fallback');
      assert(copyBtn.includes('b.textContent=ok?b.dataset.done:b.dataset.fail'),
        'copy button must report failure honestly, not fake success');
      assert(copyBtn.includes('data-done=') && copyBtn.includes('data-fail='),
        'copy button needs done AND fail labels');
      // Pinterest pins the real cover image, not an empty media param
      assert(/pinterest\.com\/pin\/create\/button\/\?url=[^"&]+&media=[^"&]+/.test(h), 'pinterest share must carry media');
    }
    assert(rssArtAr.includes('تم النسخ') && rssArtAr.includes('انسخي الرابط يدويًا'), 'AR copy labels missing');
    assert(rssArtEn.includes('Copied') && rssArtEn.includes('Copy the link manually'), 'EN copy labels missing');
    // Open Graph article meta — scrapers (Facebook/LinkedIn/Pinterest) read
    // article:* off og:type=article pages; dates + section must ship on both
    // languages, and the journal index (og:type=website) must NOT carry them.
    for (const h of [rssArtAr, rssArtEn]) {
      assert(h.includes('property="og:type" content="article"'), 'article page must declare og:type=article');
      assert(h.includes('property="og:image"'), 'article page must ship og:image');
      assert(h.includes('property="article:published_time" content="20'), 'article:published_time missing');
      assert(h.includes('property="article:modified_time" content="20'), 'article:modified_time missing');
      assert(/property="article:section" content="[^"]+"/.test(h), 'article:section missing');
    }
    const idxOgType = (rssIdxAr.match(/property="og:type" content="([^"]+)"/) || [])[1];
    assert.equal(idxOgType, 'website', 'journal index stays og:type=website');
    assert(!rssIdxAr.includes('article:published_time'), 'journal index must not carry article dates');

    console.log('PASS: journal index + ' + POSTS.length + ' articles + JSON-LD + sitemap/robots/llms discovery + RSS + share bar + honesty locks');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
