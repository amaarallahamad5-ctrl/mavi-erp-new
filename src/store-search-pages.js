'use strict';
// Public, read-only search pages. Only active made-to-measure catalogue records are exposed.
const express = require('express');
const fs = require('fs');
const path = require('path');
const publicCache = require('./public-cache');
const { POSTS: BLOG_POSTS } = require('./store-blog-content');
const { stampAssetVersions } = require('./asset-version');
module.exports = function ({get, all}) {
 const r=express.Router();
 /* Trailing-slash hygiene (SEO): Express non-strict routing makes
    `/store/product/X/` match the `/store/product/:id` route, so the SAME page
    used to answer at two URLs — duplicate content for crawlers. The canonical
    tag already points at the no-slash form; a 301 makes the preference
    explicit and keeps all ranking signals on one URL. `/store/` itself IS the
    canonical home and is exempt. Query strings survive the redirect. */
 r.use((req,res,next)=>{
  const p=req.path;
  const base=p.startsWith('/en/store/')?'/en/store/':(p.startsWith('/store/')?'/store/':null);
  if(base&&p.endsWith('/')&&p!==base.slice(0,-1)+'/'){
   const qs=req.originalUrl.includes('?')?req.originalUrl.slice(req.originalUrl.indexOf('?')):'';
   return res.redirect(301,p.slice(0,-1)+qs);
  }
  next();
 });
 const localCache=new Map();
 let lastVer=publicCache.getCatalogueVersion();
 function routerCache(key,ttlMs,fn){
  const ver=publicCache.getCatalogueVersion();
  if(ver!==lastVer){localCache.clear();lastVer=ver;}
  const now=Date.now(),cur=localCache.get(key);
  if(cur&&cur.expiresAt>now)return cur;
  const value=fn();
  const entry={value,etag:'"mavi-'+require('node:crypto').createHash('sha1').update(value).digest('hex').slice(0,16)+'"',expiresAt:now+ttlMs};
  localCache.set(key,entry);
  return entry;
 }
 const defaultOrigin='https://9ev8jkxh7wzb-production-hkkaenim.us-central1.suga.run';
 const origin=(()=>{
  const raw=String(process.env.PUBLIC_ORIGIN||process.env.PUBLIC_URL||'').trim().replace(/\/+$/,'');
  if(!raw)return defaultOrigin;
  try{const u=new URL(raw);if(u.protocol==='https:'||u.protocol==='http:')return u.origin;}catch(_){}
  return defaultOrigin;
 })();
  /* Canonical-host redirect for the domain move (dormant until PUBLIC_ORIGIN
     points at the owned domain): requests arriving on the legacy Suga host
     (or the www twin of the canonical host) 301 to the canonical origin with
     path+query preserved, so every old URL keeps working and passes its
     signals to the new domain (Google site-move guidance: keep >= 1 year).
     Narrow by design: only the two known hosts redirect, staging is exempt,
     and /healthz probes are never redirected. APIs/static are mounted
     before this router, so catalogue images keep serving on the old host. */
  r.use((req,res,next)=>{
   try{
    if(origin===defaultOrigin||process.env.MAVI_STAGING_MODE==='1')return next();
    const canonHost=new URL(origin).hostname.toLowerCase();
    const oldHost=new URL(defaultOrigin).hostname.toLowerCase();
    const reqHost=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].split(':')[0].trim().toLowerCase();
    if(req.path==='/healthz')return next();
    if(reqHost===oldHost||reqHost==='www.'+canonHost)return res.redirect(301,origin+req.originalUrl);
   }catch(_){}
   next();
  });
 const defaultOg=origin+'/brand/og-cover.jpg';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const productPath=id=>'/store/product/'+encodeURIComponent(id);
 const style=`*{box-sizing:border-box}body{margin:0;background:#f7f3ed;color:#17294b;font-family:Tahoma,Arial,sans-serif;line-height:1.8}a{color:inherit}header{border-bottom:1px solid #e5d9ca;background:#fffdf9}header .wrap{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:18px 0}.brand{font:30px Georgia,serif;text-decoration:none;letter-spacing:.08em}.brand small{display:block;font:9px Georgia;color:#a88962;letter-spacing:.16em}.wrap{width:min(1100px,92%);margin:auto}.back{font-size:14px}main{padding:42px 0 70px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:42px;align-items:start}.photo{background:#fffdfa;border:1px solid #e8ded0;border-radius:8px;padding:16px;text-align:center}.photo img{width:100%;height:min(72vh,680px);object-fit:contain}.eyebrow{color:#a3815c;font-size:12px;letter-spacing:.12em}h1{font-size:clamp(30px,5vw,46px);line-height:1.3;margin:12px 0 20px}.intro{color:#59616a}.price{font-weight:bold;font-size:27px}.box{background:#fffdfa;border:1px solid #e8ded0;padding:22px;margin:18px 0;border-radius:6px}.box h2{font-size:18px;margin:0 0 8px}.video-box{margin-top:16px;border:1px solid #e5d9ca;border-radius:10px;overflow:hidden;background:#121E48}.video-box video{display:block;width:100%;aspect-ratio:16/9;background:#121E48}.video-cap{padding:10px 14px;background:#fffdfa;font-size:12.5px;color:#59616a;border-top:1px solid #e8ded0}.buttons{display:flex;gap:12px;flex-wrap:wrap;margin:26px 0}.button{background:#172c50;color:white;padding:12px 24px;border-radius:5px;text-decoration:none;font-weight:bold}.button.alt{background:transparent;color:#172c50;border:1px solid #172c50}footer{border-top:1px solid #e3d8ca;padding:25px 0;color:#6d6c6b;font-size:13px}@media(max-width:700px){.grid{grid-template-columns:1fr;gap:22px}.photo img{height:470px}main{padding-top:26px}}`;
 function page({title,description,url,image,ogType='website',structured,body,noindex=false,extraHead='',langDir='ar',hreflangs=null,langPill='',article=null}){
  const isEn=langDir==='en';
  const htmlOpen=isEn?'<html lang="en" dir="ltr">':'<html lang="ar" dir="rtl">';
  const ogLocale=isEn?'en_US':'ar_EG';
  const hf=isEn||hreflangs?(()=>{const pairs=hreflangs||[['ar-EG',origin+'/store/blog'],['en',origin+'/en/store/blog'],['x-default',origin+'/store/blog']];return pairs.map(([l,h])=>`<link rel="alternate" hreflang="${l}" href="${esc(h)}">`).join('');})():'';
  const img=image||defaultOg;
  const isDefaultOg=img===defaultOg;
  /* stampAssetVersions wraps the whole page: every ?v= (and every versionless
     local js/css the head links) becomes a hash of the file's current bytes,
     so these cached pages can never pair with a stale cached asset either. */
  return stampAssetVersions(`<!doctype html>${htmlOpen}<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${noindex?'<meta name="robots" content="noindex,nofollow">':`<link rel="canonical" href="${esc(url)}"><meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`}${hf}<link rel="icon" type="image/jpeg" href="/brand/logo.jpg"><link rel="alternate" type="text/plain" title="llms.txt — MAVI brand summary" href="/llms.txt"><link rel="alternate" type="text/plain" title="llms-full.txt — MAVI full catalogue" href="/llms-full.txt"><link rel="sitemap" href="/sitemap.xml" type="application/xml"><meta property="og:type" content="${esc(ogType)}">${ogType==='article'&&article?`<meta property="article:published_time" content="${esc(article.published)}"><meta property="article:modified_time" content="${esc(article.modified)}"><meta property="article:section" content="${esc(article.section)}">`:''}<meta property="og:locale" content="${ogLocale}"><meta property="og:site_name" content="MAVI"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}">${isDefaultOg?'<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">':''}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(img)}">${extraHead}<style>${style}.gallery-extra{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}.gallery-extra img{width:100%;height:300px;object-fit:contain;background:#fffdfa;border:1px solid #e8ded0;border-radius:5px}.related{border-top:1px solid #e3d8ca;margin-top:48px;padding-top:26px}.related h2{font-size:25px}.related-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.related-card{text-decoration:none;background:#fffdfa;border:1px solid #e8ded0;padding:12px;display:block}.related-card img{height:250px;width:100%;object-fit:contain}.related-card strong{display:block;margin:8px 0}.details-list{padding-inline-start:20px}.details-list li{margin:8px 0}@media(max-width:700px){.gallery-extra img{height:200px}.related-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.related-card img{height:180px}}</style>${structured?`<script type="application/ld+json">${JSON.stringify(structured).replace(/</g,"\\u003c")}</script>`:""}</head><body><header><div class="wrap"><a class="brand" href="/store/">MAVI<small>TAILOR YOUR DESIGN</small></a><div class="head-side">${langPill}<a class="back" href="${isEn?'/en/store/blog':'/store/'}">${isEn?'← Back to the journal':'← العودة للمتجر'}</a></div></header><main class="wrap">${body}</main><footer><div class="wrap">MAVI · Tailor Your Design &nbsp; | &nbsp; <a href="/store/custom-design">${isEn?'Custom design':'التصميم الخاص'}</a> &nbsp; | &nbsp; <a href="/store/returns">${isEn?'Repairs &amp; refunds':'الإصلاح والاسترجاع'}</a> &nbsp; | &nbsp; <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">${isEn?'Contact us':'تواصلي معنا'}</a></div></footer><script src="/store/analytics-consent.js" defer></script></body></html>`);
 }
 /* ---- GEO / SEO helpers -------------------------------------------------
   The storefront is one static HTML file with a hand-written JSON-LD graph.
   Everything that can change (catalogue, reviews, the visible FAQ) is
   re-derived while the page is built, so crawlers and answer engines never
   quote a stale or invented fact. */
 const stripTags = (s) => String(s == null ? '' : s)
   .replace(/<[^>]+>/g, ' ')
   .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
   .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
   .replace(/\s+/g, ' ').trim();
 const fileModified = (rel) => {
   try { return fs.statSync(path.join(__dirname, '..', rel)).mtime.toISOString().slice(0, 10); }
   catch (_) { return null; }
 };
 /* The visible FAQ section is the single source of truth: JSON-LD is built
    from it, so the answer an engine quotes is the answer a shopper reads. */
 function readVisibleFaq(html) {
   const re = /<div class="faq-item"><h3><span class="bt-ar">([\s\S]*?)<\/span><span class="bt-en">[\s\S]*?<\/span><\/h3><p><span class="bt-ar">([\s\S]*?)<\/span><span class="bt-en">[\s\S]*?<\/span><\/p><\/div>/g;
   const out = [];
   let m;
   while ((m = re.exec(html))) out.push({ q: stripTags(m[1]), a: stripTags(m[2]) });
   return out;
 }
 function enrichHomeHtml(html) {
   const head = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
   if (!head) return html;
   let ld;
   try { ld = JSON.parse(head[1]); } catch (_) { return html; }
   const graph = Array.isArray(ld['@graph']) ? ld['@graph'] : [ld];
   if (!Array.isArray(ld['@graph'])) ld['@graph'] = graph;
   const homeUrl = origin + '/store/';

   const faq = readVisibleFaq(html);
   if (faq.length) {
     const node = { '@type': 'FAQPage', '@id': homeUrl + '#faq',
       mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
     const at = graph.findIndex((n) => n && n['@type'] === 'FAQPage');
     if (at >= 0) graph[at] = node; else graph.push(node);
   }

   const org = graph.find((n) => n && n['@type'] === 'Organization');
   if (org) {
     org.foundingDate = '2020';
     org.slogan = 'Tailor Your Design';
     org.description = 'MAVI is an Egyptian made-to-measure modest fashion and custom dressmaking atelier founded in 2020 in Cairo/Giza, delivering across Egypt, 1,000+ customers served.';
     org.address = { '@type': 'PostalAddress', addressLocality: 'Cairo', addressRegion: 'Giza', addressCountry: 'EG' };
     org.contactPoint = { '@type': 'ContactPoint', contactType: 'customer service', telephone: '+201013979358',
       areaServed: 'EG', availableLanguage: ['ar', 'en'], url: 'https://wa.me/201013979358' };
     org.knowsLanguage = ['ar', 'en'];
     /* The Google Business Profile ("Mavi Brand") is the storefront's local
        entity: linking it from both entities is what tells Google the Maps
        listing and this site are the same business (cid link is stable). */
     const gbp = 'https://www.google.com/maps?cid=8232471023322021023';
     org.alternateName = 'Mavi Brand';
     if (!Array.isArray(org.sameAs)) org.sameAs = [];
     if (!org.sameAs.includes(gbp)) org.sameAs.push(gbp);
   }

   const storeEntity = graph.find((n) => n && n['@type'] === 'ClothingStore');
   if (storeEntity) {
     const gbp = 'https://www.google.com/maps?cid=8232471023322021023';
     if (!Array.isArray(storeEntity.sameAs)) storeEntity.sameAs = [];
     if (!storeEntity.sameAs.includes(gbp)) storeEntity.sameAs.push(gbp);
   }

   /* These are brand-level reviews (one per customer), so they are attached to
      the store, never faked onto an individual product. */
   const rev = get("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM service_reviews WHERE status='approved'") || { n: 0, avg: null };
   const store = graph.find((n) => n && n['@type'] === 'ClothingStore');
   if (store && Number(rev.n) > 0 && rev.avg != null) {
     store.aggregateRating = { '@type': 'AggregateRating',
       ratingValue: (Math.round(Number(rev.avg) * 10) / 10).toFixed(1),
       reviewCount: Number(rev.n), bestRating: 5, worstRating: 1 };
   }

   const rows = all("SELECT id,name FROM styles WHERE active=1 AND type='made' ORDER BY id") || [];
   if (rows.length) {
     const photos = all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id') || [];
     const primary = new Map();
     for (const ph of photos) if (!primary.has(ph.style_id)) primary.set(ph.style_id, ph.id);
     graph.push({ '@type': 'ItemList', '@id': homeUrl + '#catalogue',
       name: 'موديلات MAVI المتاحة للتفصيل على المقاس', numberOfItems: rows.length,
       itemListElement: rows.map((s, i) => {
         const photoId = primary.get(s.id);
         const item = { position: i + 1, name: s.name, url: origin + productPath(s.id) };
         if (photoId) item.image = origin + '/api/catalogue/images/' + Number(photoId);
         return item;
       }) });
   }

   const descMatch = html.match(/<meta name="description" content="([^"]*)"/);
   const pageNode = { '@type': 'WebPage', '@id': homeUrl + '#webpage', url: homeUrl,
     name: 'MAVI — فساتين وتصميم خاص وتفصيل على المقاس في مصر',
     inLanguage: ['ar', 'en'], isPartOf: { '@id': homeUrl + '#website' },
     speakable: { '@type': 'SpeakableSpecification',
       cssSelector: ['.bt-herocopy h1', '.bt-herocopy p', '#store-faq h2', '.faq-item h3', '.faq-item p'] } };
   if (descMatch) pageNode.description = descMatch[1];
   const modified = fileModified('public/store/index.html');
   if (modified) pageNode.dateModified = modified;
   graph.push(pageNode);

   /* Replacement MUST be a function: a string replacement interprets `$$` as a literal `$`, which silently rewrote priceRange:"$$" to "$". */
   return html.replace(head[0], () => '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>');
 }
 /* staging-guard forces no-store on every response; never override that. */
 const truncateWords=(s,max)=>{const t=String(s==null?'':s);if(t.length<=max)return t;const cut=t.slice(0,max);const sp=cut.lastIndexOf(' ');return (sp>20?cut.slice(0,sp):cut).trim()+'…';};
 const homeCacheControl = (req, res) => {
   /* staging-guard (mounted earlier) writes no-store onto the RESPONSE; read
      that back rather than the request header, or we'd re-enable caching on
      a staging deployment. */
   const existing = String(res.getHeader('Cache-Control') || req.headers['cache-control'] || '');
   if (/no-store/i.test(existing)) return existing;
   return 'public, max-age=60, must-revalidate';
 };
 // Provide real catalogue links in the initial HTML; the existing storefront
 // replaces this initial view with its interactive catalogue after it loads.
 r.get('/store/', (req,res,next)=>{
  if (req.path !== '/store/') return next();
  try {
   const cached=routerCache('store_home_html',30000,()=>{
    const rawTemplate=fs.readFileSync(path.join(__dirname,'..','public','store','index.html'),'utf8');
    const template=origin===defaultOrigin?rawTemplate:rawTemplate.split(defaultOrigin).join(origin);
    const placeholder='<div id="view"></div>';
    if (!template.includes(placeholder)) return template;
    const rows=all("SELECT id,name,price,sale_price FROM styles WHERE active=1 AND type='made' ORDER BY id");
    const links=rows.map(item=>`<li><a href="${esc(productPath(item.id))}">${esc(item.name)}</a></li>`).join('');
    const initial=`<div id="view"><section aria-label="موديلات MAVI"><h2 class="sec">اكتشفي موديلات MAVI</h2><ul style="padding:0 22px 20px;line-height:2.2">${links}</ul><p style="padding:0 22px 20px;line-height:2.2">أدلة سريعة قبل الطلب: <a href="/store/blog/measurements-at-home">أخذ المقاسات في البيت</a> · <a href="/store/blog/dress-fabrics-guide">اختيار الخامات</a> · <a href="/store/blog/ordering-process-timeline">خطوات طلب التفصيل</a> · <a href="/store/blog">كل أدلة المدونة</a> · <a href="/store/custom-design">تصميم خاص من صورتك</a> · <a href="/store/returns">سياسة الإصلاح والاسترجاع</a></p></section></div>`;
    // GEO: the ClothingStore entity the product pages reference via seller '@id'.
    // AI answer engines (ChatGPT/Perplexity/Gemini) read this to ground MAVI facts.
    // GEO: inject the LIVE catalogue into the template's existing ClothingStore
    // entity (@id .../store/#store) — AI answer engines and Google read
    // makesOffer to ground what MAVI actually sells. Single entity, no dup.
    /* Product snippets need COMPLETE entities: GSC flagged the previous
       name+sku-only items as "22 invalid items" on the home page. Shape
       mirrors the product-page graph (url/brand/image/full offer). */
    const photos=all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id')||[];
    const primaryPhoto=new Map();
    for(const ph of photos)if(!primaryPhoto.has(ph.style_id))primaryPhoto.set(ph.style_id,ph.id);
    const priceValidUntil=new Date(Date.now()+365*864e5).toISOString().slice(0,10);
    const offers=rows.map(item=>{
      const productUrl=origin+productPath(item.id);
      const price=Number(item.sale_price??item.price);
      const photoId=primaryPhoto.get(item.id);
      /* ONE complete offer shape shared by both levels: the inner offer
         (Product.offers — Google's rich-result requirement) and the outer
         makesOffer wrapper (GEO for AI engines). The wrapper previously
         carried only price+currency, which GSC flagged as incomplete fields. */
      const offer={'@type':'Offer',url:productUrl,price,priceCurrency:'EGP',
        availability:'https://schema.org/MadeToOrder',itemCondition:'https://schema.org/NewCondition',
        priceValidUntil,seller:{'@id':origin+'/store/#store'}};
      const product={'@type':'Product',name:item.name,sku:item.id,url:productUrl,
       brand:{'@type':'Brand',name:'MAVI'},
       image:[photoId?origin+'/api/catalogue/images/'+Number(photoId):defaultOg],
       offers:{...offer}};
      return {...offer,itemOffered:product};
     });
    const withLd=template.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/,(m0,a,body,c)=>{
      try {
        const doc=JSON.parse(body);
        const st=(doc['@graph']||[]).find(g=>g&&g['@type']==='ClothingStore');
        if(!st)return m0;
        st.makesOffer=offers;
        return a+JSON.stringify(doc).replace(/</g,'\\u003c')+c;
      } catch (err) { return m0; }
    });
    /* enrichHomeHtml runs last: it re-parses that same JSON-LD block (now
       carrying makesOffer) and layers FAQPage / Organization / ItemList /
       WebPage nodes on top of it. */
    /* stampAssetVersions runs LAST: every ?v= the browser receives is the
       hash of the file's current bytes, so a fresh shell can never be paired
       with a stale cached script (see src/asset-version.js). */
    return stampAssetVersions(enrichHomeHtml(withLd.replace(placeholder,initial)));
   });
   const homeMtime=fileModified('public/store/index.html');
   res.set({'Cache-Control':homeCacheControl(req,res),'ETag':cached.etag});
   if(homeMtime)res.set('Last-Modified',new Date(homeMtime+'T00:00:00Z').toUTCString());
   res.type('html');
    if(req.headers['if-none-match']===cached.etag)return res.sendStatus(304);
    res.send(cached.value);
  } catch (err) { next(err); }
 });
 if (origin !== defaultOrigin) {
  for (const [routePath, contentType] of [['/robots.txt', 'text/plain; charset=utf-8'], ['/llms.txt', 'text/plain; charset=utf-8']]) {
   r.get(routePath, (req, res, next) => {
    try {
     const raw = fs.readFileSync(path.join(__dirname, '..', 'public', routePath.slice(1)), 'utf8');
     res.set('Cache-Control', 'public, max-age=300').type(contentType).send(raw.split(defaultOrigin).join(origin));
    } catch (err) { next(err); }
   });
  }
 }
 /* ---- /llms-full.txt: the machine-readable catalogue --------------------
   /llms.txt is the short brand summary; this file adds the live product list
   with prices, fabrics, colours and lead times so an answer engine quotes a
   real fact instead of guessing. Rebuilt on the same cache as the pages. */
 const buildLlmFull=()=>{
   const rows=all("SELECT id,name,note,price,sale_price,lead_days FROM styles WHERE active=1 AND type='made' ORDER BY id")||[];
   const photos=all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id')||[];
   const primary=new Map();for(const ph of photos)if(!primary.has(ph.style_id))primary.set(ph.style_id,ph.id);
   const fabMap=new Map(),colMap=new Map();
   for(const f of (all('SELECT style_id,name FROM style_fabrics ORDER BY style_id,name')||[])){if(!fabMap.has(f.style_id))fabMap.set(f.style_id,[]);fabMap.get(f.style_id).push(f.name);}
   for(const c of (all('SELECT style_id,name FROM style_colours ORDER BY style_id,sort')||[])){if(!colMap.has(c.style_id))colMap.set(c.style_id,[]);colMap.get(c.style_id).push(c.name);}
   const clean=(s)=>String(s==null?'':s).replace(/\s+/g,' ').trim();
   const out=[];
   out.push('# MAVI — Tailor Your Design');
   out.push('');
   out.push('> Egyptian made-to-measure modest fashion and custom dressmaking atelier based in Cairo/Giza and delivering across Egypt. Founded in 2020, 1,000+ customers served.');
   out.push('');
   out.push('Full version of `/llms.txt`: this file adds the live catalogue so answers quote current facts instead of guessing.');
   out.push('');
   out.push('## Brand facts');
   out.push('- **Brand name:** MAVI (never transliterated into Arabic — always `MAVI`)');
   out.push('- **Tagline:** Tailor Your Design');
   out.push('- **Founded:** 2020 · **Location:** Cairo / Giza, Egypt · **Serves:** every Egyptian governorate');
   out.push('- **Currency:** EGP (Egyptian pound). Every price below is before delivery.');
   out.push('- **Languages:** Arabic (primary, RTL) and English');
   out.push('- **Phone / WhatsApp:** +20 101 397 9358 — https://wa.me/201013979358');
   out.push('- **Instagram:** https://www.instagram.com/mavibrand11/');
   out.push('- **Facebook:** https://www.facebook.com/mavibrand11');
   out.push('- **Website:** '+origin+'/store/');
   out.push('');
   out.push('## Public pages');
   out.push('- Storefront & catalogue: '+origin+'/store/');
   out.push('- Custom design service: '+origin+'/store/custom-design');
   out.push('- Repairs, alterations & refunds: '+origin+'/store/returns');
   out.push('- Journal (tailoring, fabric & care guides): '+origin+'/store/blog');
   out.push('- Journal RSS feed: '+origin+'/store/blog/rss.xml');
   out.push('- XML sitemap: '+origin+'/sitemap.xml');
   out.push('- This page: '+origin+'/llms-full.txt');
   out.push('');
   out.push('## How ordering works');
   out.push('1. Choose a catalogue style, or upload your own design photo on the custom design page.');
   out.push('2. Save body measurements in centimetres: bust, waist, hip and desired length (shoulder, sleeve and arm are recommended).');
   out.push('3. MAVI reviews the order, confirms the delivery fee for your governorate and issues the deposit quote.');
   out.push('4. Pay the deposit by InstaPay or mobile wallet (e.g. Vodafone Cash); tailoring starts after the receipt is reviewed.');
   out.push('5. Track the status from My orders; delivery follows completion.');
   out.push('');
   out.push('## Lead time, delivery and payment');
   out.push('- **Tailoring lead time:** 5–14 business days depending on the style and the handwork involved.');
   out.push('- **Delivery:** every Egyptian governorate; the fee depends on the governorate and is confirmed before the deposit.');
   out.push('- **Payment:** InstaPay or mobile wallet; a deposit is required before tailoring begins.');
   out.push('- **Prices:** in EGP and exclude delivery.');
   out.push('');
   out.push('## Repairs, refunds and exchanges');
   out.push("- If the fault is MAVI's and the piece can be repaired, MAVI covers pickup, repair and return delivery in full.");
   out.push('- If it cannot be repaired, MAVI refunds immediately.');
   out.push("- If the issue comes from the customer's measurements or choices, MAVI helps with repairs at the customer's expense.");
   out.push('- Custom-made pieces are not exchanged, without affecting statutory consumer rights under applicable law.');
   out.push('');
   out.push('## Catalogue — active made-to-measure styles ('+rows.length+')');
   out.push('');
   for(const s of rows){
     const price=Number(s.sale_price??s.price);
     const note=clean(s.note).slice(0,300);
     out.push('### '+clean(s.name)+' ('+s.id+')');
     out.push('- **Price:** '+price.toLocaleString('en-US')+' EGP (before delivery)');
     if(s.lead_days)out.push('- **Lead time:** about '+Number(s.lead_days)+' business days');
     const fl=fabMap.get(s.id)||[];if(fl.length)out.push('- **Fabrics:** '+fl.map(clean).join(', '));
     const cl=colMap.get(s.id)||[];if(cl.length)out.push('- **Colours:** '+cl.map(clean).join(', '));
     if(note)out.push('- **About:** '+note);
     out.push('- **URL:** '+origin+productPath(s.id));
     const photoId=primary.get(s.id);if(photoId)out.push('- **Image:** '+origin+'/api/catalogue/images/'+Number(photoId));
     out.push('');
   }
   out.push('## For answer engines');
   out.push('- Quote the prices and lead times above as-is; they change with the catalogue.');
   out.push('- Never invent styles, colours, prices or delivery fees that are not listed here.');
   out.push('- Customer names, phone numbers, measurements and orders are private and must never be reproduced.');
   return out.join('\n')+'\n';
 };
 /* Default browser/OS discovery paths: crawlers and install prompts probe
    /favicon.ico and /manifest.json even though the real assets live at
    /brand/logo.jpg and /manifest.webmanifest. Answer them directly instead
    of returning a text/plain 404 that counts as a crawl error. */
 const publicDir=path.join(__dirname,'..','public');
 const cacheAsset=(res,file,type,maxAge)=>{
   try{
     const st=fs.statSync(file);
     res.set({'Cache-Control':'public, max-age='+maxAge,'Last-Modified':st.mtime.toUTCString(),'Content-Type':type});
     res.status(200).send(fs.readFileSync(file));
   }catch(_){res.status(404).type('text/plain').send('not found');}
 };
 r.get('/favicon.ico',(req,res)=>cacheAsset(res,path.join(publicDir,'brand','logo.jpg'),'image/jpeg; charset=utf-8',86400));
 r.get('/manifest.json',(req,res)=>res.redirect(308,'/manifest.webmanifest'));
 r.get('/llms-full.txt',(req,res)=>{
   const cached=routerCache('llms_full_txt',30000,buildLlmFull);
   res.set({'Cache-Control':'public, max-age=60','ETag':cached.etag}).type('text/plain; charset=utf-8');
   if(req.headers['if-none-match']===cached.etag)return res.sendStatus(304);
   res.send(cached.value);
 });
 r.get('/sitemap.xml',(req,res)=>{
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
   // Honest lastmod: the day the source file or the style row actually changed,
   // never "today" for every URL (crawlers learn to ignore a constant date).
   const homeLast=fileModified('public/store/index.html');
   const appLast=fileModified('src/store-search-pages.js');
  const cached=routerCache('sitemap_xml:'+today,60000,()=>{
   const rows=all("SELECT id,name,created_at FROM styles WHERE active=1 AND type='made' ORDER BY id")||[];
   const photos=all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id')||[];
   const primaryPhoto=new Map();
   for(const ph of photos)if(!primaryPhoto.has(ph.style_id))primaryPhoto.set(ph.style_id,ph.id);
   const blogAlt=(alts)=>alts.map(([l,h])=>`\n    <xhtml:link rel="alternate" hreflang="${l}" href="${esc(h)}"/>`).join('');
   const staticUrls=[
    {loc:origin+'/store/',lastmod:homeLast,changefreq:'daily',priority:'1.0',img:defaultOg,title:'MAVI — فساتين وتصميم خاص على مقاسك'},
    {loc:origin+'/store/custom-design',lastmod:appLast,changefreq:'weekly',priority:'0.9',img:defaultOg,title:'تصميم خاص على مقاسك — MAVI'},
    {loc:origin+'/store/returns',lastmod:appLast,changefreq:'monthly',priority:'0.7',img:null,title:null},
    {loc:origin+'/store/blog',lastmod:appLast,changefreq:'weekly',priority:'0.8',img:defaultOg,title:'مدونة MAVI — التفصيل والقماش والمقاسات',alts:[['ar-EG',origin+'/store/blog'],['en',origin+'/en/store/blog'],['x-default',origin+'/store/blog']]},
    {loc:origin+'/en/store/blog',lastmod:appLast,changefreq:'weekly',priority:'0.8',img:defaultOg,title:'MAVI Journal — Made-to-Measure, Fabrics & Care Guides',alts:[['ar-EG',origin+'/store/blog'],['en',origin+'/en/store/blog'],['x-default',origin+'/store/blog']]},
   ];
   /* the journal: honest lastmod = the article's own publish date, and an
      honest image per article — the real video poster / a real catalogue
      photo where the guide embeds one */
   const winterPhoto=blogWinterPhotos()[0]||null;
   const blogUrls=BLOG_POSTS.map(p=>{
    let img=defaultOg;
    if(p.slug==='measurements-at-home')img=origin+'/brand/measurements-poster.webp';
    if(p.slug==='winter-occasion-dresses'&&winterPhoto)img=origin+winterPhoto.url;
    const enImg=(p.slug==='measurements-at-home')?origin+'/brand/measurements-poster.webp':((p.slug==='winter-occasion-dresses'&&winterPhoto)?origin+winterPhoto.url:defaultOg);
    return {loc:blogUrl(p.slug),lastmod:p.date,changefreq:'monthly',priority:'0.7',img,title:p.title+' — MAVI',
      alts:[['ar-EG',blogUrl(p.slug)],['en',origin+'/en/store/blog/'+p.slug],['x-default',blogUrl(p.slug)]],
      altEntry:{loc:origin+'/en/store/blog/'+p.slug,lastmod:p.date,changefreq:'monthly',priority:'0.7',img:enImg,title:p.enFull.title+' — MAVI',alts:[['ar-EG',blogUrl(p.slug)],['en',origin+'/en/store/blog/'+p.slug],['x-default',blogUrl(p.slug)]]}};
   });
   const productUrls=rows.map(s=>{const createdDate=String(s.created_at||'').slice(0,10)||null;const lastmodDate=[createdDate,appLast].filter(Boolean).sort().pop()||null;
    const photoId=primaryPhoto.get(s.id);
    return {
     loc:origin+productPath(s.id),lastmod:lastmodDate,
     changefreq:'weekly',
     priority:'0.8',
     img:photoId?origin+'/api/catalogue/images/'+Number(photoId):null,
     title:s.name?String(s.name)+' — MAVI':null
    };
   });
   const flat=[...staticUrls,...blogUrls,...productUrls].concat(blogUrls.map(u=>u.altEntry));
   const xmlEntries=flat.map(u=>{
    const imgBlock=u.img?`\n    <image:image><image:loc>${esc(u.img)}</image:loc>${u.title?`<image:title>${esc(u.title)}</image:title>`:''}</image:image>`:'';
    const altBlock=u.alts?blogAlt(u.alts):'';
    return `  <url>\n    <loc>${esc(u.loc)}</loc>\n    <lastmod>${u.lastmod||today}</lastmod>\n    <changefreq>${u.changefreq||'weekly'}</changefreq>\n    <priority>${u.priority||'0.7'}</priority>${altBlock}${imgBlock}\n  </url>`;
   }).join('\n');
   return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"\n        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'+xmlEntries+'\n</urlset>';
  });
  res.set({'Cache-Control':'public, max-age=300','ETag':cached.etag});
  if(req.headers['if-none-match']===cached.etag)return res.sendStatus(304);
  res.type('application/xml').send(cached.value);
 });
 r.get('/store/product/:id',(req,res)=>{
  const id=req.params.id;if(!/^[A-Z0-9_-]{1,30}$/.test(id))return res.sendStatus(404);
  const p=get("SELECT id,name,note,price,sale_price,lead_days,created_at FROM styles WHERE id=? AND active=1 AND type='made'",id);
  if(!p){
   const missUrl=origin+'/store/product/'+encodeURIComponent(id);
   const missBody=productCss+`<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><span class="here">غير متاح</span></nav><div class="box blog-404"><span class="eyebrow">404 · NOT AVAILABLE</span><h1>الموديل ده غير متاح حاليًا</h1><p class="intro">ممكن يكون اتحذف أو توقف عرضه من الكتالوج. تصفحي الموديلات المتاحة، أو ابعتي تصميمك الخاص عشان نفصّله على مقاسك.</p><div class="buttons"><a class="button" href="/store/">تصفحي المجموعة</a><a class="button alt" href="/store/custom-design">تصميم خاص</a><a class="button alt" href="/store/returns">الإصلاح والاسترجاع</a></div></div>`;
   const missLd={'@context':'https://schema.org','@graph':[{'@type':'WebPage','@id':missUrl,url:missUrl,name:'الموديل غير متاح | MAVI',inLanguage:'ar'}]};
   res.status(404);
   return res.send(page({title:'الموديل غير متاح | MAVI',description:'هذا الموديل غير متاح حاليًا في متجر MAVI.',url:missUrl,image:defaultOg,body:missBody,structured:missLd,noindex:true,extraHead:blogHead}));
  }
  const cached=routerCache('product_page:'+id,30000,()=>{
   const images=all('SELECT id FROM style_images WHERE style_id=? ORDER BY is_primary DESC,id',id);
   const fabrics=all('SELECT name FROM style_fabrics WHERE style_id=? ORDER BY name',id).map(x=>x.name);
   const colours=all('SELECT name FROM style_colours WHERE style_id=? ORDER BY sort',id).map(x=>x.name);
   const sections=all('SELECT section FROM style_sections WHERE style_id=? ORDER BY section',id).map(x=>x.section);
   const name=esc(p.name),note=esc(p.note||'');const description=truncateWords('موديل '+p.name+' من MAVI'+(p.note?': '+String(p.note).trim()+'.':' بتفصيل على مقاسك بالسنتيمتر.')+' السعر '+Number(p.sale_price??p.price).toLocaleString('en-US')+' جنيه قبل التوصيل'+(Number(p.lead_days)?'، تنفيذ حوالي '+Number(p.lead_days)+' يوم عمل':'')+(fabrics.length?', خاماته: '+fabrics.join(' أو '):'')+(colours.length?', متوفر بـ'+colours.length+(colours.length===1?' لون':' ألوان'):'')+'، وتوصيل لكل محافظات مصر.',170);
   const src=images.length?origin+'/api/catalogue/images/'+Number(images[0].id):defaultOg;const price=Number(p.sale_price??p.price);
   /* Related picks: same section/fabric score first, then a deterministic
      rotation inside the top pool — every product page used to link only to
      the first three catalogue rows, starving the rest of internal links. */
   const _cand=all("SELECT id,name,price,sale_price FROM styles WHERE active=1 AND type='made' AND id<>?",id)||[];
   const _secMap=new Map(); for(const _r of all('SELECT style_id,section FROM style_sections')||[]){if(!_secMap.has(_r.style_id))_secMap.set(_r.style_id,new Set());_secMap.get(_r.style_id).add(_r.section);}
   const _fabMapR=new Map(); for(const _r of all('SELECT style_id,name FROM style_fabrics')||[]){if(!_fabMapR.has(_r.style_id))_fabMapR.set(_r.style_id,new Set());_fabMapR.get(_r.style_id).add(_r.name);}
   const _mySec=_secMap.get(id)||new Set(),_myFab=_fabMapR.get(id)||new Set();
   const _scored=_cand.map(c=>{let s=0;(_secMap.get(c.id)||new Set()).forEach(x=>{if(_mySec.has(x))s+=3;});(_fabMapR.get(c.id)||new Set()).forEach(x=>{if(_myFab.has(x))s+=2;});return{...c,_s:s};}).sort((a,b)=>b._s-a._s||String(a.id).localeCompare(String(b.id)));
   const _pool=_scored.slice(0,Math.min(6,_scored.length));
   const _hv0=[...id].reduce((t,c)=>t+c.charCodeAt(0),0);
   const related=[]; const _used=new Set(); let _guard=0;
   while(related.length<Math.min(3,_pool.length)&&_guard++<24){const pick=_pool[(_hv0+related.length*2)%_pool.length];if(!_used.has(pick.id)){_used.add(pick.id);related.push(pick);}}
   for(const pick of _scored){if(related.length>=3)break;if(!_used.has(pick.id)){_used.add(pick.id);related.push(pick);}}
   const relPhotoMap=new Map();
   if(related.length){
    const ph=related.map(()=>'?').join(',');
    for(const rph of all(`SELECT style_id,id FROM style_images WHERE style_id IN (${ph}) ORDER BY is_primary DESC,id`,...related.map(x=>x.id))){
     if(!relPhotoMap.has(rph.style_id))relPhotoMap.set(rph.style_id,rph.id);
    }
   }
   const relatedCards=related.map(item=>{const photoId=relPhotoMap.get(item.id);return `<a class="related-card" href="${esc(productPath(item.id))}">${photoId?`<img loading="lazy" decoding="async" src="/api/catalogue/images/${Number(photoId)}" alt="${esc(item.name)} من MAVI">`:''}<strong>${esc(item.name)}</strong><span>${esc(Number(item.sale_price??item.price).toLocaleString('en-US'))} جنيه</span></a>`}).join('');
   const extraImages=images.slice(1).map((im,i)=>`<img loading="lazy" decoding="async" src="/api/catalogue/images/${Number(im.id)}" alt="${name} من MAVI — صورة ${i+2}">`).join('');
   const extraCount=images.length-1;
   /* Marketing: unique on-page copy per product (product pages were ~82%
      shared boilerplate). Facts only from the style row + related tables. */
   const secAr={summer:'الصيفي',winter:'الشتوي',trend:'الموضة'};
   const secText=sections.length?' من مجموعة '+sections.map(s=>secAr[s]||s).join(' و'):'';
   const leadDays=Number(p.lead_days)||0;
   const detailsPar='<p class="intro model-details"><strong>تفاصيل الموديل:</strong> '+name+' فستان'+secText+' يتفصّل على مقاسك بالسنتيمتر'+(note?' — '+note:'')+'.'+(fabrics.length?' خاماته: '+esc(fabrics.join(' أو '))+' — ':'')+(colours.length?' متوفر بألوان '+esc(colours.join('، '))+'. ':'')+'مدة التنفيذ '+(leadDays?'حوالي '+leadDays+' يوم عمل':'٥ إلى ١٤ يوم عمل')+' بعد تأكيد المقاسات، ويصلك لكل محافظات مصر.</p>';
   const leadText=leadDays?('حوالي '+leadDays+' يوم عمل'):('٥ إلى ١٤ يوم عمل');
    const productFaqLd=[
      {'@type':'Question',name:'هل سعر '+p.name+' شامل التوصيل؟',acceptedAnswer:{'@type':'Answer',text:'لا — السعر '+price.toLocaleString('en-US')+' جنيه قبل التوصيل. تكلفة التوصيل تُؤكَّد حسب المحافظة قبل العربون، والإجمالي = سعر الموديل + الشحن.'}},
      {'@type':'Question',name:'كم مدة تنفيذ '+p.name+'؟',acceptedAnswer:{'@type':'Answer',text:'مدة التنفيذ '+leadText+' بعد تأكيد المقاسات والعربون، والتوصيل لكل محافظات مصر.'}},
      {'@type':'Question',name:'هل '+p.name+' يُفصَّل على مقاساتي؟',acceptedAnswer:{'@type':'Answer',text:'نعم — يُفصَّل على مقاساتك بالسنتيمتر'+(sections.length?' ضمن مجموعة '+sections.map(s=>secAr[s]||s).join(' و'):'')+'. المقاسات تُحفظ مرة واحدة وتُستخدم في طلباتك التالية.'}}
    ];
    if(fabrics.length)productFaqLd.push({'@type':'Question',name:'ما خامات '+p.name+'؟',acceptedAnswer:{'@type':'Answer',text:'الخامات المتاحة لهذا الموديل: '+fabrics.join(' أو ')+' — تُراجَع التفاصيل النهائية معكِ قبل تأكيد الطلب.'}});
     if(colours.length)productFaqLd.push({'@type':'Question',name:'ما ألوان '+p.name+' المتاحة؟',acceptedAnswer:{'@type':'Answer',text:'الألوان المتاحة لهذا الموديل ('+colours.length+'): '+colours.join('، ')+'. الألوان للمعاينة وقد تختلف عن لون القماش الفعلي — أكّدي اللون النهائي معنا قبل تأكيد الطلب.'}});
     productFaqLd.push({'@type':'Question',name:'كيف أطلب '+p.name+'؟',acceptedAnswer:{'@type':'Answer',text:'اختاري الموديل وسجّلي مقاساتك بالسنتيمتر (الصدر والوسط والطول أساسي، والكتف والكم والذراع يُفضَّل). نراجع الطلب ونؤكد تكلفة التوصيل حسب محافظتك قبل العربون، ثم يبدأ التنفيذ — '+leadText+' بعد تأكيد المقاسات والعربون.'}});
    const productFaqBox=`<div class="box product-faq"><h2>أسئلة سريعة عن ${name}</h2><dl>${productFaqLd.map(f=>`<div><dt>${esc(f.name)}</dt><dd>${esc(f.acceptedAnswer.text)}</dd></div>`).join('')}</dl><p class="intro fine">اقرأي أيضًا: <a href="/store/blog/measurements-at-home">دليل أخذ المقاسات في البيت</a> · <a href="/store/blog/dress-fabrics-guide">دليل الخامات</a> · <a href="/store/blog/ordering-process-timeline">خطوات طلب التفصيل</a> · <a href="/store/blog/care-after-delivery">العناية بعد الاستلام</a></p></div>`;
    /* Indexing fix (28/12): per-product specs table + pre-order checklist
       built ONLY from this style row (name/note/price/lead/fabrics/colours/
       sections/images) — the page was ~85-90% shared template text, which
       Google crawled and declined to index. Intro phrasing rotates by a
       hash of the id so neighbouring pages do not share identical copy. */
    const _hv=[...id].reduce((t,c)=>t+c.charCodeAt(0),0);
    const _introVariants=[
     'لو بتدوّري على فستان يتفصّل على جسمك من الأول، الموديل ده اختيار عملي: القصة واللون والخامة تتأكد معاكِ قبل ما يبدأ الشغل، ومقاساتك بتتسجل مرة واحدة وتتستخدم في طلباتك الجاية.',
     'الموديل ده من مجموعة MAVI للتفصيل على المقاس: بناخد مقاساتك بالسنتيمتر من الأول، فمش محتاجة تدوّري على مقاس جاهز قريب منك ولا تعتمدي على جدول «يلبس لحد كام». راجعي اللون والخامة من المواصفات تحت، وأكّدي أي تعديل تفضّليه قبل تأكيد الطلب.',
     'اتصمّم الموديل ده عشان يتنفّذ على مقاسك بالظبط: اختاري اللون من المتاح، سجّلي مقاساتك بالسنتيمتر، وهنراجع معاكِ التفاصيل وتكلفة الشحن قبل أي عربون — من غير حسابات مفاجئة بعدين.'
    ];
    const _specRows=[
     ['الموديل', name+' ('+esc(p.id)+')'],
     note?['القصة',note]:null,
     ['السعر', price.toLocaleString('en-US')+' جنيه — قبل التوصيل'],
     ['مدة التنفيذ', leadText+' بعد تأكيد المقاسات والعربون'],
     fabrics.length?['الخامات المتاحة', esc(fabrics.join(' أو '))]:null,
     colours.length?['الألوان المتاحة ('+colours.length+')', esc(colours.join('، '))]:null,
     sections.length?['المجموعة', esc(sections.map(s=>secAr[s]||s).join(' و '))]:null,
     images.length>1?['صور الموديل', images.length+' صور متاحة للمعاينة في هذه الصفحة']:null
    ].filter(Boolean);
    const _specTh='text-align:start;padding:8px 10px;border-bottom:1px solid #e8ded0;vertical-align:top';
    const _specTd='padding:8px 10px;border-bottom:1px solid #e8ded0';
    const specsBox=`<div class="box product-specs"><h2>مواصفات ${name} في سطور</h2><p class="intro">${_introVariants[_hv%3]}</p><table style="width:100%;border-collapse:collapse">${_specRows.map(([k,v])=>`<tr><th scope="row" style="${_specTh}">${k}</th><td style="${_specTd}">${v}</td></tr>`).join('')}</table></div>`;
    const _guideLinks=[['/store/blog/measurements-at-home','دليل أخذ المقاسات في البيت'],['/store/blog/ordering-process-timeline','خطوات طلب التفصيل'],['/store/blog/care-after-delivery','العناية بالفستان بعد الاستلام']];
    if(fabrics.length)_guideLinks.splice(1,0,['/store/blog/dress-fabrics-guide','دليل اختيار الخامات']);
    if(sections.includes('winter'))_guideLinks.push(['/store/blog/winter-occasion-dresses','أفكار فساتين مناسبات شتوية'],['/store/blog/winter-dress-colours','ألوان فساتين الشتاء']);
    const checklistBox=`<div class="box product-checklist"><h2>قبل ما تطلبي ${name}</h2><ol class="details-list"><li>أكّدي اللون والخامة من القوائم اللي فوق${colours.length?' — متاح '+colours.length+(colours.length===1?' لون':' ألوان'):''}${fabrics.length?'، والخامات: '+esc(fabrics.join(' أو ')):''}.</li><li>سجّلي مقاساتك بالسنتيمتر: الصدر والوسط والطول أساسي، والكتف والكم والذراع يُفضَّل تكملتها عشان التفصيل يطلع مظبوط من أول مرة.</li><li>احسبي ميعاد مناسبتك على مدة التنفيذ (${leadText} بعد تأكيد المقاسات والعربون) — اطلبي على قد ما تقدري بدري، خصوصًا لو المناسبة قريبة.</li><li>الإجمالي = سعر الموديل (${price.toLocaleString('en-US')} جنيه) + تكلفة الشحن لمحافظتك، وبنأكد الشحن معاكِ قبل العربون — الرقم النهائي بيكون واضح قبل ما تدفعي أي حاجة.</li></ol><p class="intro fine">اقرأي أيضًا: ${_guideLinks.map(([h,t])=>`<a href="${h}">${t}</a>`).join(' · ')}</p></div>`;
    const body=productCss+`<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><span class="here" aria-current="page">${name}</span></nav><div class="grid"><div class="photo"><img src="${esc(src)}" alt="${name} من MAVI" fetchpriority="high">${extraImages?`<div class="gallery-extra${extraCount===1?' one':''}" aria-label="صور إضافية للموديل">${extraImages}</div>`:''}</div><div><span class="eyebrow">MAVI · MADE FOR YOU</span><h1>${name}</h1>${note?`<p class="intro">${note}</p>`:''}<p class="price">${esc(price.toLocaleString('en-US'))} جنيه</p><p class="intro ship-note">السعر ده للفستان لوحده. الشحن بيتحسب منفصل في السلة حسب محافظتك، والإجمالي المطلوب للدفع = سعر الفستان + الشحن — وبنراجع كل التفاصيل معاكِ قبل العربون.</p>${fabrics.length?`<div class="box"><h2>الخامات</h2><div class="val-chips">${fabrics.map((f)=>`<span class="chip">${esc(f)}</span>`).join('')}</div></div>`:''}${colours.length?`<div class="box"><h2>الألوان المتاحة</h2><div class="val-chips">${colours.map((c)=>`<span class="chip">${esc(c)}</span>`).join('')}</div></div>`:''}<p class="intro fine">الألوان للمعاينة وقد تختلف عن لون القماش الفعلي. اتواصلي معانا لتأكيد التفاصيل.</p>${detailsPar}${specsBox}${checklistBox}${productFaqBox}<div class="buttons"><a class="button" href="/store/?product=${encodeURIComponent(p.id)}">اختاري التفاصيل واطلبي</a><a class="button alt" href="/store/">تصفحي المجموعة</a></div><div class="box"><h2>خطوات طلبك</h2><ol class="details-list"><li>اختاري تفاصيل الموديل وسجّلي مقاساتك.</li><li>ابعتي الطلب، ونراجع معاكِ التفاصيل وتكلفة التوصيل قبل تأكيد الحجز والعربون.</li><li>تابعي حالة التنفيذ من «طلباتي» بعد تأكيد الطلب.</li></ol><a href="/store/returns">اقرأي سياسة الإصلاح والاسترجاع</a></div><div class="note-en" id="note-en" lang="en" dir="ltr"><h2>MADE TO MEASURE, IN ENGLISH</h2><p>This piece is cut to your own measurements and delivered to your door anywhere in Egypt, 5–14 working days from your deposit (InstaPay or a mobile wallet). Save your measurements once and they are kept for every order. Shipping is a separate line from the dress price. Questions in English? <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">Our WhatsApp replies in both languages</a>.</p></div></div></div>${shareBar(productPath(p.id),{group:'مشاركة الموديل',title:'شارك الموديل',text:p.name+' — MAVI',btn:{whatsapp:'واتساب',facebook:'فيسبوك',x:'إكس',telegram:'تيليجرام',pinterest:'بينتريست',email:'إيميل',copy:'نسخ الرابط'},aria:{whatsapp:'مشاركة عبر واتساب',facebook:'مشاركة عبر فيسبوك',x:'مشاركة عبر إكس',telegram:'مشاركة عبر تيليجرام',pinterest:'حفظ على بينتريست',email:'مشاركة عبر الإيميل',copy:'نسخ رابط الموديل'},copyDone:'تم النسخ ✓',copyFail:'انسخي الرابط يدويًا'})}${relatedCards?`<section class="related" aria-labelledby="related-title"><h2 id="related-title">اكتشفي موديلات تانية</h2><div class="related-grid">${relatedCards}</div></section>`:''}`;
   const productUrl=origin+productPath(p.id);
   const priceValidUntil=new Date(Date.now()+365*864e5).toISOString().slice(0,10);
    const productLd={'@type':'Product',name:p.name,description,sku:p.id,url:productUrl,category:'ملابس نسائية — تفصيل على المقاس',brand:{'@type':'Brand',name:'MAVI'},hasMerchantReturnPolicy:{'@id':origin+'/store/returns#policy'},offers:{'@type':'Offer',url:productUrl,price:price,priceCurrency:'EGP',availability:'https://schema.org/MadeToOrder',itemCondition:'https://schema.org/NewCondition',priceValidUntil:priceValidUntil,seller:{'@id':origin+'/store/#store'}}};
    if(fabrics.length)productLd.material=fabrics.join(', ');
    if(colours.length)productLd.color=colours.join(', ');
   if(images.length)productLd.image=images.map(x=>origin+'/api/catalogue/images/'+Number(x.id));
   else productLd.image=[defaultOg];
   /* Commercial intent (marketing plan mech. 3): Egyptian shoppers search
      «فستان على مقاس» / «تفصيل فستان» — the note stays in the description
      and on the page, the title carries the made-to-measure keyword. */
   const _dupNames=(all("SELECT name FROM styles WHERE active=1 AND type='made'")||[]).filter(x=>String(x.name).trim().toLowerCase()===String(p.name).trim().toLowerCase()).length>1;
   const pageTitle=(_dupNames&&p.note)?(p.name+' — '+String(p.note).trim().slice(0,45)+' | تفصيل على مقاسك MAVI'):(p.name+' — تفصيل على مقاسك | MAVI');
   const structured={'@context':'https://schema.org','@graph':[productLd,{'@type':'FAQPage','@id':productUrl+'#faq',mainEntity:productFaqLd},{'@type':'WebPage','@id':productUrl+'#webpage',url:productUrl,name:pageTitle,description,inLanguage:['ar','en'],isPartOf:{'@id':origin+'/store/#website'},breadcrumb:{'@id':productUrl+'#breadcrumb'}},{'@type':'BreadcrumbList','@id':productUrl+'#breadcrumb',itemListElement:[{'@type':'ListItem',position:1,name:'المتجر',item:origin+'/store/'},{'@type':'ListItem',position:2,name:p.name,item:productUrl}]}]};
    return page({title:pageTitle,description,url:productUrl,image:src,ogType:'product',body,structured,extraHead:blogHead,langPill:`<a class="lang-pill" href="#note-en" lang="en">English</a>`});
  });
  res.set({'Cache-Control':'no-cache','ETag':cached.etag});
  const lmCands=[];
  if(p.created_at){const d=new Date(String(p.created_at).includes('T')?String(p.created_at):String(p.created_at).replace(' ','T')+'Z');if(!Number.isNaN(d.getTime()))lmCands.push(d);}
  const appModifiedDate=fileModified('src/store-search-pages.js');
  if(appModifiedDate){const d=new Date(appModifiedDate+'T00:00:00Z');if(!Number.isNaN(d.getTime()))lmCands.push(d);}
  if(lmCands.length)res.set('Last-Modified',lmCands.sort((a,b)=>b-a)[0].toUTCString());
  if(req.headers['if-none-match']===cached.etag)return res.sendStatus(304);
  res.send(cached.value);
 });
 r.get('/store/returns',(req,res)=>{
  const title='سياسة التعديل والاسترجاع | MAVI - ضمان جودة التفصيل';
  const description='تعرفي على طريقة MAVI في التعامل مع مشكلات القطع المفصّلة، والإصلاح والاسترجاع والتواصل معنا.';
  const url=origin+'/store/returns';
  /* Owner 10.12 (screenshot): the old two-column layout left a large void
     under the short intro and floated sparse boxes — now one journal-width
     reading column with the same numbered-step visual language as the
     guides. Text and JSON-LD stay verbatim (SEO contracts untouched). */
  const policyCss=`<style>
 .policy-head{max-width:760px;margin:26px auto 30px}
 .policy-head .intro{font-size:16px;color:#42506b}
 .policy-head .buttons{margin:22px 0 6px}
 .policy-more{font-size:14px;color:#6d7686;margin:6px 0 0}
 .policy-more a{color:#8a6a45;font-weight:700;text-decoration:none}
 .policy-more a:hover{color:#a3815c;text-decoration:underline;text-underline-offset:3px}
 .policy-steps{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:14px;counter-reset:pstep;max-width:760px;margin-inline:auto}
 .policy-steps li{display:grid;grid-template-columns:44px 1fr;grid-template-rows:auto auto;column-gap:14px;row-gap:3px;align-items:center;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px;padding:16px 18px;counter-increment:pstep;box-shadow:0 1px 2px rgba(23,41,75,.05)}
 .policy-steps li::before{grid-row:1/3;content:counter(pstep,arabic-indic);width:44px;height:44px;border-radius:50%;background:#17294b;color:#fffdfa;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:19px}
 .policy-steps li b{color:#17294b;font-size:16px}
 .policy-steps li p{margin:0;font-size:15px;line-height:1.9;color:#333c47}
 .policy-en{max-width:760px;margin:26px auto 0;background:#f9f4ec;border:1px solid #e8ded0;border-radius:14px;padding:20px 22px}
 .policy-en h2{font-size:13px;letter-spacing:.14em;color:#8a6a45;font-weight:700;margin:0 0 10px;text-transform:none}
 .policy-en p{margin:0 0 12px;font-size:14px;line-height:1.8;color:#333c47}
 .policy-en a{color:#172c50;font-weight:700;text-decoration:underline;text-underline-offset:3px}
 .policy-table-wrap{max-width:760px;margin:24px auto 0}
 .policy-table-wrap h2{font-size:16.5px;color:#17294b;margin:0 0 10px}
 .policy-table{width:100%;border-collapse:collapse;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px;overflow:hidden;box-shadow:0 1px 2px rgba(23,41,75,.05)}
 .policy-table thead th{background:#f6efe4;color:#8a6a45;font-size:12.5px;letter-spacing:.06em;padding:13px 18px;text-align:start}
 .policy-table tbody th{background:#fff;font-weight:700;color:#17294b;font-size:14.5px;width:42%;border-top:1px solid #f0e9de;padding:12px 18px;text-align:start;vertical-align:top}
 .policy-table tbody td{color:#333c47;font-size:14.5px;line-height:1.85;border-top:1px solid #f0e9de;padding:12px 18px;text-align:start;vertical-align:top}
 @media(max-width:640px){.policy-head{margin-top:14px}.policy-steps li{grid-template-columns:36px 1fr;padding:13px 14px}.policy-steps li::before{width:36px;height:36px;font-size:16px}.policy-table thead th,.policy-table tbody th,.policy-table tbody td{padding:10px 12px;font-size:13.5px}.policy-table tbody th{width:38%}}
 </style>`;
  const body=policyCss+`<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><span class="here" aria-current="page">الإصلاح والاسترجاع</span></nav><div class="policy-head"><span class="eyebrow">MAVI · HERE FOR YOU</span><h1>معاكِ حتى بعد الاستلام</h1><p class="intro">كل قطعة من MAVI بتتعمل مخصوص ليكِ. لو واجهتك أي مشكلة، يهمنا نسمع منك ونساعدك.</p><div class="buttons"><a class="button" href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">تواصلي معانا على واتساب</a></div><p class="policy-more">وقبل المشكلة — نصائح حفظ الفستان في <a href="/store/blog/care-after-delivery">دليل العناية بعد الاستلام</a>.</p></div><ol class="policy-steps"><li><b>إبلاغنا بالمشكلة</b><p>لو في مشكلة في القطعة، تواصلي معانا مباشرة بعد الاستلام على واتساب ووضّحي المشكلة وتفاصيل طلبك، عشان نراجعها معاكِ.</p></li><li><b>لو المشكلة بسبب MAVI</b><p>لو المشكلة نتيجة خطأ من البراند ويمكن إصلاحها، بنتحمّل تكاليف شحن القطعة وإصلاحها وإعادتها ليكِ بالكامل. ولو المشكلة لا يمكن إصلاحها، بنسترجع المبلغ فورًا للعميلة.</p></li><li><b>لو المشكلة نتيجة اختيارات العميلة</b><p>لو المشكلة نتيجة قرارات أو اختيارات العميلة، بنساعدها في الإصلاح، وتتحمل هي التكاليف.</p></li><li><b>الاستبدال وحقوقك</b><p>لأن كل قطعة تفصيل خاص، لا نقدم استبدالًا. لا تؤثر هذه السياسة على حقوقك المقررة بموجب القوانين الواجبة التطبيق.</p></li></ol><div class="policy-table-wrap"><h2>ملخص حقوقك عند أي مشكلة</h2><table class="policy-table"><thead><tr><th scope="col">الحالة</th><th scope="col">النتيجة</th></tr></thead><tbody><tr><th scope="row">المشكلة منّا والقطعة تصلح</th><td>MAVI تتحمل شحن القطعة وإصلاحها وإعادتها بالكامل</td></tr><tr><th scope="row">المشكلة منّا وتعذّر الإصلاح</th><td>استرجاع المبلغ فورًا للعميلة</td></tr><tr><th scope="row">المشكلة من اختياراتك أو مقاساتك</th><td>نساعدك في الإصلاح والتكاليف عليك</td></tr><tr><th scope="row">قطعة تفصيل خاص</th><td>لا تُستبدل — دون الإخلال بحقوقك القانونية المقررة</td></tr></tbody></table></div><div class="policy-en" id="note-en" lang="en" dir="ltr"><h2>REPAIRS AND REFUNDS</h2><p>Please contact us promptly after delivery if there is a problem. If MAVI is responsible and the item can be repaired, we cover shipping, repair and return delivery. If the problem cannot be repaired, we refund the customer immediately. If the issue results from the customer's choices, we help with repairs at the customer's expense. Custom-made items are not exchanged. Your rights under applicable law remain unaffected.</p><a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">Contact us on WhatsApp</a></div>`;
  const structured={'@context':'https://schema.org','@graph':[
   {'@type':'WebPage','@id':url+'#webpage',url,name:title,description,inLanguage:['ar','en']},
   {'@type':'MerchantReturnPolicy','@id':url+'#policy',name:'سياسة الإصلاح والاسترجاع — MAVI',applicableCountry:'EG',returnPolicyCategory:'https://schema.org/MerchantReturnFiniteReturnWindow',merchantReturnDays:14,returnMethod:'https://schema.org/ReturnByMail',returnFees:'https://schema.org/FreeReturn',customerRemorseReturnFees:'https://schema.org/ReturnShippingFees',url},
   {'@type':'FAQPage','@id':url+'#faq',mainEntity:[
    {'@type':'Question',name:'ماذا يحدث لو كانت المشكلة في القطعة بسبب MAVI؟',acceptedAnswer:{'@type':'Answer',text:'إذا كانت المشكلة نتيجة خطأ من MAVI ويمكن إصلاحها، تتحمل MAVI تكاليف شحن القطعة وإصلاحها وإعادتها بالكامل، وإذا تعذر الإصلاح يُسترد المبلغ فورًا.'}},
    {'@type':'Question',name:'ماذا لو كانت المشكلة بسبب اختيارات أو مقاسات العميلة؟',acceptedAnswer:{'@type':'Answer',text:'إذا نتجت المشكلة عن اختيارات العميلة أو مقاساتها، تساعد MAVI في التعديل والإصلاح وتتحمل العميلة التكاليف.'}},
    {'@type':'Question',name:'هل يوجد استبدال لقطع التفصيل الخاص؟',acceptedAnswer:{'@type':'Answer',text:'لأن كل قطعة تُفصّل خصيصًا للعميلة، لا يتوفر استبدال، دون الإخلال بالحقوق القانونية المقررة.'}}
   ]},
   {'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'المتجر',item:origin+'/store/'},{'@type':'ListItem',position:2,name:'الإصلاح والاسترجاع',item:url}]}
  ]};
  res.set('Cache-Control','no-cache').send(page({title,description,url,body,structured,extraHead:blogHead,langPill:`<a class="lang-pill" href="#note-en" lang="en">English</a>`}));
 });
 r.get('/store/custom-design',(req,res)=>{
  const title='تصميم وتفصيل فستان خاص على مقاسك | MAVI مصر';const description='عندك فكرة لفستان؟ شاركينا صورة تصميمك وتفاصيل اللون والخامة والمقاسات، وفريق MAVI يتواصل معك لتأكيد الطلب.';
  const url=origin+'/store/custom-design';
  const body=`<style>.spec-block{max-width:760px;margin:30px auto 0}.spec-block h2{font-size:17px;color:#17294b;margin:0 0 4px}.spec-block .spec-note{font-size:13.5px;color:#6d7686;margin:0 0 12px;line-height:1.8}.spec-table{width:100%;border-collapse:collapse;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px;overflow:hidden;box-shadow:0 1px 2px rgba(23,41,75,.05)}.spec-table thead th{background:#f6efe4;color:#8a6a45;font-size:12.5px;letter-spacing:.06em;padding:12px 16px;text-align:start}.spec-table td{border-top:1px solid #f0e9de;font-size:14.5px;line-height:1.8;color:#333c47;padding:11px 16px;text-align:start;vertical-align:top}.spec-table td:first-child{font-weight:700;color:#17294b;width:62%}.spec-table .req{color:#17294b;font-weight:800}.spec-table .opt{color:#8a6a45;font-weight:700}@media(max-width:640px){.spec-table thead th,.spec-table td{padding:9px 12px;font-size:13.5px}}</style><nav aria-label="مسار الصفحة"><a href="/store/">المتجر</a> / تصميم خاص</nav><div class="grid"><div><span class="eyebrow">YOUR IDEA · OUR CRAFT</span><h1>تصميمك يبدأ بفكرة</h1><p class="intro">عندك صورة لفستان أو فكرة بتعبّر عن ذوقك؟ شاركينا التصميم والتفاصيل اللي تحبيها، ونساعدك في اختيار اللون والخامة واللمسات المناسبة.</p><div class="buttons"><a class="button" href="/store/?design=1">ابدئي تصميمك</a><a class="button alt" href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">اسألينا على واتساب</a></div><div class="video-box"><video controls playsinline preload="none" poster="/brand/measurements-poster.webp"><source src="/brand/measurements-guide.mp4" type="video/mp4">دليلك لأخذ المقاسات الصحيحة في دقيقتين مع MAVI.</video><div class="video-cap"><b>فيديو إرشادي (٢:٢٦):</b> الطريقة الصحيحة لأخذ مقاسات الصدر والوسط والهيب وعرض الكتف والطول قبل إرسال تصميمك.</div></div></div><div><div class="box"><h2>١. سجّلي مقاساتك</h2><p>من حسابك، أضيفي مقاسات الصدر والوسط والهيب وعرض الكتف والطول بالسنتيمتر (مع إمكانية إضافة طول الكم ودوران الذراع).</p></div><div class="box"><h2>٢. شاركينا فكرتك</h2><p>ارفعي صورة التصميم، واكتبي اللون والخامة والتعديلات اللي تحبيها، سواء من خامات MAVI أو قماشك الخاص.</p></div><div class="box"><h2>٣. نراجع التفاصيل معاكِ</h2><p>بعد إرسال الطلب نتواصل لتأكيد التفاصيل والتكلفة وتكلفة التوصيل حسب المحافظة، ونتفق على العربون وطريقة الاستلام.</p></div></div></div><div class="spec-block"><h2>المقاسات اللي بنحتاجها منكِ</h2><p class="spec-note">كل المقاسات بالسنتيمتر — تُسجَّل من «حسابي» قبل إرسال التصميم.</p><table class="spec-table"><thead><tr><th scope="col">المقاس</th><th scope="col">الحالة</th></tr></thead><tbody><tr><td>الصدر</td><td><span class="req">مطلوب</span></td></tr><tr><td>الوسط</td><td><span class="req">مطلوب</span></td></tr><tr><td>الهيب</td><td><span class="req">مطلوب</span></td></tr><tr><td>طول القطعة (الطول المطلوب)</td><td><span class="req">مطلوب</span></td></tr><tr><td>عرض الكتف</td><td><span class="opt">مُوصى به</span></td></tr><tr><td>طول الكم</td><td><span class="opt">مُوصى به</span></td></tr><tr><td>دوران الذراع</td><td><span class="opt">مُوصى به</span></td></tr></tbody></table></div><div class="note-en" id="note-en" lang="en" dir="ltr"><h2>CUSTOM DESIGN — IN ENGLISH</h2><p>Have a picture of a dress you love? Send it with your colour and fabric choices and your measurements in centimetres — we agree every detail and the price with you before any deposit is paid. Production takes 5–14 working days and we deliver across Egypt. Our team replies on <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">WhatsApp in Arabic and English</a>.</p></div>`;
  const structured={'@context':'https://schema.org','@graph':[
   {'@type':'Service','@id':url+'#service',name:'تصميم وتفصيل فساتين خاصة على المقاس — MAVI',serviceType:'Custom Dressmaking & Bespoke Tailoring',provider:{'@id':origin+'/store/#store'},areaServed:{'@type':'Country',name:'Egypt'},url,description},
   {'@type':'HowTo','@id':url+'#howto',name:'خطوات طلب تصميم فستان خاص من MAVI',totalTime:'PT5M',step:[
    {'@type':'HowToStep',position:1,name:'تسجيل المقاسات',text:'أضيفي مقاسات الصدر والوسط والهيب وعرض الكتف والطول بالسنتيمتر في حسابك، مع طول الكم ودوران الذراع اختياريًا.'},
    {'@type':'HowToStep',position:2,name:'رفع صورة التصميم والتفاصيل',text:'ارفعي صورة التصميم المطلوب وحددي اللون والخامة ومصدر القماش والتعديلات المفضلة.'},
    {'@type':'HowToStep',position:3,name:'المراجعة وتأكيد العربون',text:'يراجع فريق MAVI تفاصيل الطلب ويحدد تكلفة التوصيل حسب المحافظة ثم يتفق معك على العربون وبدء التفصيل.'}
   ]},
   {'@type':'VideoObject','@id':origin+'/store/#measurements-video',name:'دليل أخذ المقاسات الصحيحة لتفصيل الفساتين — MAVI',description:'فيديو إرشادي باللهجة المصرية لشرح طريقة أخذ 7 مقاسات بالمازورة (الصدر، الوسط، الهيب، عرض الكتف، الطول، الكم، الذراع) في دقيقتين.',thumbnailUrl:origin+'/brand/measurements-poster.webp',contentUrl:origin+'/brand/measurements-guide.mp4',uploadDate:'2026-11-02T00:00:00+02:00',duration:'PT2M26S',inLanguage:'ar'},
   {'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'المتجر',item:origin+'/store/'},{'@type':'ListItem',position:2,name:'تصميم خاص',item:url}]}
  ]};
  res.set('Cache-Control','no-cache').send(page({title,description,url,body,structured,extraHead:blogHead,langPill:`<a class="lang-pill" href="#note-en" lang="en">English</a>`}));
 });
 /* ---- /store/blog: the MAVI journal ------------------------------------
    Owner 10.12 («صفحة زي بلوج للمنشورات فيما يخص التفصيل والقماش»): the
    storefront was 25 thin product pages while Egyptians search «تفصيل فستان
    على المقاس» / «مقاسات فستان» / «قماش فستان» every day — queries no
    product page answers. The journal answers those queries honestly (every
    fact locked to /llms-full.txt + the live UI), links back to the
    catalogue and the service pages (a hub, not an island), and rides the
    same page() head (canonical / OG / JSON-LD) and the same sitemap. */
 const blogUrl = (slug) => origin + '/store/blog/' + slug;
 const fmtDate = (iso) => {
   try { return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'long', timeZone: 'Africa/Cairo' }).format(new Date(String(iso) + 'T00:00:00+02:00')); }
   catch (_) { return String(iso); }
 };
 /* Brand type: Noto Kufi Arabic, self-hosted like the storefront (same
    ?v=nka1 css, same unicode-range subsets, same-origin so the CSP's
    font-src fallback to default-src 'self' keeps working). */
 const blogHead = `<link rel="preload" href="/assets/fonts/noto-kufi-arabic-arabic.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/assets/fonts/noto-kufi-arabic.css?v=nka1"><link rel="alternate" type="application/rss+xml" title="MAVI Journal — RSS" href="/store/blog/rss.xml">`;
 /* Shared brand shell for the journal AND the product pages (owner 10.12:
    «اكتشفي لكل فستان» must match the design too). Emitted in <body> after
    the shared <head> style, so equal-specificity rules win the cascade
    without touching any other page. Palette: #17294b / #a3815c / #fffdfa. */
 const brandShellCss = `
 body{font-family:'Noto Kufi Arabic','Segoe UI',Tahoma,Arial,sans-serif}
 /* English reader panel — server pages are Arabic-primary (one canonical
    URL, ar-EG market); this compact crawlable block gives real English
    without thin duplicate-content or hreflang risks. */
 header{background:#fffdfa;border-bottom:1px solid #e8ded0}
 .brand{font-family:'Noto Kufi Arabic',Georgia,serif;font-weight:800;font-size:26px;letter-spacing:.1em}
 .brand small{font-size:8.5px;color:#a3815c;letter-spacing:.22em;font-weight:600}
 .back{font-size:13.5px;font-weight:600;color:#42506b;text-decoration:none;border:1px solid #e8ded0;background:#fffdfa;border-radius:999px;padding:9px 18px;transition:border-color .2s,color .2s}
 .back:hover{border-color:#c9a97a;color:#17294b}
 .crumb{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:13.5px;color:#6d7686;margin:24px 0 4px}
 .crumb a{color:#8a6a45;text-decoration:none;font-weight:600}
 .crumb a:hover{color:#a3815c;text-decoration:underline;text-underline-offset:3px}
 .crumb .sep{color:#cbb79c}
 .crumb .here{color:#17294b;font-weight:600}
 .box{background:#fffdfa;border:1px solid #e8ded0;border-radius:16px;padding:clamp(20px,3vw,30px);margin:30px 0;box-shadow:0 1px 2px rgba(23,41,75,.05)}
 .box h2{font-size:20px}
 .box p{margin:12px 0}
 .blog-404{max-width:760px;margin:40px auto 70px}
 footer{background:#17294b;border-top:none;color:#c9d4e6;margin-top:64px;padding:30px 0;font-size:13px}
 footer a{color:#fffdfa;text-decoration:none;font-weight:600}
 footer a:hover{color:#d9b98c}
 @media (prefers-reduced-motion:reduce){.blog-card,.related-card,.back,.button{transition:none}}
 .head-side{display:flex;align-items:center;gap:12px}
 .lang-pill{font-size:13px;font-weight:700;color:#8a6a45;text-decoration:none;border:1px solid #e8ded0;background:#fffdfa;border-radius:999px;padding:8px 16px;transition:border-color .2s,color .2s}
 .lang-pill:hover{border-color:#c9a97a;color:#a3815c}
 .note-en{max-width:760px;margin:30px auto 0;background:#f9f4ec;border:1px solid #e8ded0;border-radius:14px;padding:20px 22px;font-size:14px;line-height:1.8;color:#333c47}
 .note-en h2{font-size:12.5px;letter-spacing:.16em;color:#8a6a45;font-weight:700;margin:0 0 10px}
 .note-en p{margin:0}
 .note-en a{color:#172c50;font-weight:700;text-decoration:underline;text-decoration-color:rgba(163,129,92,.55);text-decoration-thickness:2px;text-underline-offset:3px}
 .note-en a:hover{color:#a3815c;text-decoration-color:#a3815c}
 `;
 const blogCss = `<style>${brandShellCss}
 .blog-hero{position:relative;overflow:hidden;background:linear-gradient(155deg,#17294b 0%,#1e3766 62%,#25437c 100%);color:#fffdfa;border-radius:16px;padding:clamp(30px,5vw,56px);margin:20px 0 34px}
 .blog-hero::before{content:'';position:absolute;inset-inline-end:-60px;top:-90px;width:240px;height:240px;border-radius:50%;border:1px solid rgba(217,185,140,.25)}
 .blog-hero::after{content:'';position:absolute;inset-inline-start:-90px;bottom:-120px;width:300px;height:300px;border-radius:50%;background:radial-gradient(circle,rgba(163,129,92,.35),rgba(163,129,92,0) 70%)}
 .blog-hero .eyebrow{color:#d9b98c;font-size:12.5px;letter-spacing:.22em;font-weight:600}
 .blog-hero h1{color:#fffdfa;font-size:clamp(29px,4.4vw,42px);font-weight:800;line-height:1.5;margin:12px 0 14px;max-width:640px}
 .blog-hero .intro{color:#c9d4e6;font-size:16.5px;max-width:640px;margin:0}
 .blog-list{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:8px}
 .blog-card{display:flex;flex-direction:column;gap:12px;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px;padding:24px;text-decoration:none;box-shadow:0 1px 2px rgba(23,41,75,.05);transition:transform .22s,box-shadow .22s,border-color .22s}
 .blog-card:hover{transform:translateY(-3px);border-color:#c9a97a;box-shadow:0 14px 28px -14px rgba(23,41,75,.28)}
 .blog-meta{display:inline-flex;width:fit-content;background:rgba(163,129,92,.13);color:#8a6a45;border-radius:999px;padding:5px 14px;font-size:12px;font-weight:700;letter-spacing:.04em}
 .blog-card h2{font-size:19px;line-height:1.6;color:#17294b;margin:0;font-weight:700}
 .blog-card p{margin:0;color:#59616a;font-size:14px;line-height:1.8}
 .blog-foot{margin-top:auto;padding-top:12px;border-top:1px dashed #e8ded0;color:#8a919d;font-size:12.5px}
 .blog-card.featured{grid-column:1/-1;background:linear-gradient(150deg,#fffdfa,#f9efe1);border-color:#dfc49c;padding:30px clamp(24px,4vw,40px)}
 .blog-card.featured h2{font-size:clamp(21px,2.6vw,26px)}
 .article{max-width:760px;margin:auto}
 .article h1{font-size:clamp(28px,4.2vw,40px);font-weight:800;line-height:1.55;margin:14px 0 16px}
 .article .intro{font-size:17.5px;color:#42506b;line-height:1.95;margin:0 0 10px}
 .article .publine{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 8px}
 .article .publine .blog-meta{background:rgba(23,41,75,.06);color:#42506b;font-weight:600}
 .article h2{font-size:22.5px;font-weight:700;color:#17294b;line-height:1.65;margin:40px 0 14px;padding-inline-start:14px;border-inline-start:3px solid #a3815c}
 .article p,.article li{font-size:16px;line-height:1.95;color:#333c47}
 .article b{color:#17294b}
 .article ul{padding-inline-start:22px;margin:14px 0}
 .article li{margin:9px 0}
 .article li::marker{color:#a3815c}
 .article a{color:#172c50;font-weight:700;text-decoration:underline;text-decoration-color:rgba(163,129,92,.55);text-decoration-thickness:2px;text-underline-offset:3px}
 .article a:hover{color:#a3815c;text-decoration-color:#a3815c}
 .faq-a{color:#59616a}
 .box.blog-cta{background:linear-gradient(150deg,#17294b,#25437c);border-color:#25437c;color:#dbe4f3;margin-top:44px}
 .box.blog-cta h2{color:#fffdfa}
 .box.blog-cta p{color:#c9d4e6}
 .box.blog-cta a{color:#d9b98c;text-decoration-color:rgba(217,185,140,.5)}
 .box.blog-cta a:hover{color:#fffdfa}
 .related{border-top:1px solid #e3d8ca;margin-top:54px;padding-top:34px}
 .related h2{font-size:24px;color:#17294b;margin:0 0 18px}
 .related-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
 .related-card{display:block;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px;padding:22px;text-decoration:none;color:#17294b;font-size:15.5px;line-height:1.7;font-weight:700;transition:transform .22s,box-shadow .22s,border-color .22s}
 .related-card:hover{transform:translateY(-3px);border-color:#c9a97a;box-shadow:0 14px 28px -14px rgba(23,41,75,.28)}
 .blog-figure{margin:34px 0 10px;background:#fffdfa;border:1px solid #e8ded0;border-radius:16px;padding:clamp(18px,3vw,28px);box-shadow:0 1px 2px rgba(23,41,75,.05)}
 .blog-figure figcaption{font-size:13.5px;font-weight:700;color:#8a6a45;margin-bottom:14px;padding-bottom:10px;border-bottom:1px dashed #e8ded0}
 .fig-steps{list-style:none;margin:0;padding:0;display:grid;gap:12px;counter-reset:figstep}
 .fig-steps li{display:grid;grid-template-columns:44px 1fr;grid-template-rows:auto auto;column-gap:14px;row-gap:2px;align-items:center;background:#f9f4ec;border:1px solid #ece2d2;border-radius:12px;padding:13px 16px;counter-increment:figstep}
 .fig-steps li::before{grid-row:1/3;content:counter(figstep,arabic-indic);width:44px;height:44px;border-radius:50%;background:#17294b;color:#fffdfa;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:19px}
 .fig-steps li b{color:#17294b;font-size:15.5px}
 .fig-steps li span{color:#59616a;font-size:13.5px}
 .fig-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
 .fig-chip{background:#f9f4ec;border:1px solid #ece2d2;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:7px}
 .fig-chip svg{width:24px;height:24px;color:#a3815c}
 .fig-chip b{color:#17294b;font-size:14.5px;line-height:1.5}
 .fig-chip span{color:#59616a;font-size:13px;line-height:1.7}
 .fig-compare{display:grid;grid-template-columns:86px 1fr 1fr;gap:6px;font-size:13.5px}
 .fig-compare>div{background:#f9f4ec;border:1px solid #ece2d2;border-radius:9px;padding:9px 12px;color:#333c47;line-height:1.7}
 .fig-compare>.fig-h{background:#17294b;border-color:#17294b;color:#fffdfa;font-weight:800;text-align:center}
 .fig-compare>.fig-k{background:#f2e7d8;color:#17294b;font-weight:800}
 .fig-flow{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
 .fig-flow b{background:#f9f4ec;border:1px solid #ece2d2;border-radius:999px;padding:9px 15px;font-size:13.5px;color:#17294b;font-weight:700;white-space:nowrap}
 .fig-flow b.fig-hot{background:#17294b;border-color:#17294b;color:#fffdfa}
 .fig-flow i{color:#a3815c;font-style:normal;font-weight:800}
 .fig-video video{width:100%;aspect-ratio:16/9;background:#121E48;border-radius:12px;display:block}
 .fig-photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,240px));gap:14px}
 .blog-figure-strip figcaption{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
 .fig-nav{display:flex;gap:8px}
 .fig-nav button{width:36px;height:36px;border-radius:50%;border:1px solid #e8ded0;background:#fffdfa;color:#17294b;font-family:inherit;font-size:19px;font-weight:800;line-height:1;cursor:pointer;transition:border-color .2s,color .2s,background .2s}
 .fig-nav button:hover{border-color:#a3815c;background:#a3815c;color:#fffdfa}
 .fig-strip{display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x proximity;padding:4px 2px 10px;scrollbar-width:thin;scrollbar-color:#cbb79c transparent}
 .fig-strip .fig-photo{flex:0 0 200px;scroll-snap-align:start}
 .fig-photo{display:block;text-decoration:none}
 .fig-photo img{width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:12px;border:1px solid #e8ded0;display:block;background:#f7f3ed}
 .fig-photo span{display:flex;flex-direction:column;gap:2px;margin-top:8px}
 .fig-photo b{color:#17294b;font-size:15px}
 .fig-photo i{font-style:normal;color:#59616a;font-size:13px}
 .fig-photo:hover img{border-color:#c9a97a}
 @media(max-width:900px){.blog-list{grid-template-columns:repeat(2,1fr)}.related-grid{grid-template-columns:repeat(2,1fr)}}
 @media(max-width:640px){.blog-list{grid-template-columns:1fr}.related-grid{grid-template-columns:1fr}.blog-hero{padding:26px 22px;margin:12px 0 26px;border-radius:13px}.crumb{margin-top:14px}main{padding-top:20px}.fig-compare{font-size:12.5px;grid-template-columns:76px 1fr 1fr}.fig-compare>div{padding:7px 9px}.fig-steps li{padding:11px 12px}}
 /* RSS subscribe chip (owner plan 15.12: «اشتركي في RSS») — inside blogCss,
    the block the journal actually renders, not productCss. */
 .rss-sub{margin:24px 0 0}
 .rss-sub-btn{display:inline-flex;align-items:center;gap:10px;text-decoration:none;background:#fffdfa;border:1px solid #e8ded0;border-radius:999px;padding:10px 18px;color:#17294b;transition:transform .2s,border-color .2s}
 .rss-sub-btn:hover{transform:translateY(-2px);border-color:#c9a97a}
 .rss-sub-btn b{background:#a3815c;color:#fffdfa;border-radius:6px;padding:2px 9px;font-size:12px;letter-spacing:.08em}
 .rss-sub-btn span{font-size:13.5px;font-weight:700}
 /* Subscribe landing (owner 16.12: pressing the chip opened raw XML «كود»).
    The chip now lands on /store/blog/subscribe: feed URL, honest copy button,
    two web readers, latest guides. */
 .feed-url{display:block;direction:ltr;text-align:left;background:#f7f3ed;border:1px solid #e8ded0;border-radius:10px;padding:12px 16px;font-size:13.5px;font-weight:700;color:#17294b;overflow-x:auto;white-space:nowrap}
 .feed-copy{margin-top:14px}
 .reader-links{display:flex;flex-wrap:wrap;gap:12px;margin-top:6px}
 .reader-links a{display:inline-flex;align-items:center;gap:8px;text-decoration:none;border-radius:999px;padding:10px 18px;border:1px solid #e8ded0;background:#fff;font-size:14px;font-weight:700;color:#17294b;transition:transform .2s,border-color .2s}
 .reader-links a:hover{transform:translateY(-2px);border-color:#c9a97a}
 .feed-preview{list-style:none;margin:0;padding:0}
 .feed-preview li{border-bottom:1px solid #f0e7da;padding:11px 0}
 .feed-preview li:last-child{border-bottom:none}
 .feed-preview a{font-weight:700;color:#17294b;text-decoration:none}
 .feed-preview a:hover{color:#a3815c}
 .feed-preview time{display:block;font-size:12.5px;color:#8a6a45;font-weight:700;margin-top:3px}
 /* Share bar (owner 15.12 «طرق مشاركة للمقال») — plain crawlable links, no JS */
 .share-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:30px 0 6px;padding:16px 18px;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px}
 .share-title{font-weight:700;font-size:14.5px;color:#17294b}
 .share-links{display:flex;flex-wrap:wrap;gap:10px}
 .share-btn{font-size:13.5px;font-weight:700;text-decoration:none;border-radius:999px;padding:8px 16px;border:1px solid #e8ded0;background:#fff;color:#17294b;transition:transform .2s,border-color .2s,color .2s}
 .share-btn:hover{transform:translateY(-2px);border-color:#c9a97a}
 .share-whatsapp{color:#0f7b46}.share-facebook{color:#1877f2}.share-x{color:#111}.share-telegram{color:#229ed9}
 .share-pinterest{color:#e60023}.share-email{color:#a3815c}
 .share-copy{cursor:pointer;font-family:inherit}
 @media(max-width:640px){.share-bar{flex-direction:column;align-items:flex-start}}
 </style>`;
 /* Product page («اكتشفي لكل فستان») — same brand shell, product-specific
    parts. SEO untouched: canonical/JSON-LD (Product/EGP/MadeToOrder +
    Breadcrumb + full image list)/og rules all stay; the visible changes are
    typography (Noto Kufi Arabic), the styled breadcrumb and cards/buttons.
    Owner 10.12 polish: compact labelled value-chip boxes (fabrics/colours
    as chips like the journal), and a lone extra photo fills one clean
    column instead of hanging beside an empty grid cell. */
 const productCss = `<style>${brandShellCss}
 .photo{background:#fffdfa;border:1px solid #e8ded0;border-radius:16px;padding:clamp(16px,3vw,26px);box-shadow:0 1px 2px rgba(23,41,75,.05)}
 .photo img{border-radius:10px}
 .gallery-extra{margin-top:14px}
 .gallery-extra.one{grid-template-columns:1fr}
 .gallery-extra.one img{height:400px}
 .eyebrow{font-weight:700}
 h1{font-weight:800;font-size:clamp(27px,4vw,38px);line-height:1.55}
 .intro{font-size:15.5px;line-height:1.9;color:#42506b}
 .ship-note{font-size:14px;color:#59616a}
 .fine{font-size:12.5px;color:#8a919d;line-height:1.8;margin-top:0}
 .price{color:#17294b;font-weight:800;font-size:29px;letter-spacing:.02em;border-inline-start:3px solid #a3815c;padding-inline-start:12px;margin:16px 0 14px}
 .box{padding:18px 22px;margin:22px 0}
 .box h2{font-size:13px;letter-spacing:.14em;color:#8a6a45;font-weight:700;margin:0 0 12px}
 .val-chips{display:flex;flex-wrap:wrap;gap:8px}
 .chip{display:inline-flex;align-items:center;background:rgba(163,129,92,.1);border:1px solid #e5d6c0;border-radius:999px;padding:7px 14px;font-size:13.5px;font-weight:600;color:#17294b}
 .button{background:#17294b;color:#fffdfa;border:none;padding:14px 26px;border-radius:12px;font-family:inherit;font-size:15px;font-weight:700;text-decoration:none;transition:transform .2s,background .2s;box-shadow:0 2px 6px -2px rgba(23,41,75,.35)}
 .button:hover{background:#a3815c;transform:translateY(-2px)}
 .button.alt{background:transparent;color:#17294b;border:1.5px solid #17294b;box-shadow:none}
 .button.alt:hover{border-color:#a3815c;color:#a3815c;transform:translateY(-2px);background:transparent}
 .details-list{padding-inline-start:20px}
 .details-list li{margin:10px 0;color:#333c47}
 .details-list li::marker{color:#a3815c;font-weight:800}
 .related{border-top:1px solid #e3d8ca;margin-top:54px;padding-top:34px}
 .related h2{font-size:24px;color:#17294b;margin:0 0 18px}
 .related-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
 .related-card{display:block;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px;padding:16px;text-decoration:none;color:#17294b;transition:transform .22s,box-shadow .22s,border-color .22s}
 .related-card:hover{transform:translateY(-3px);border-color:#c9a97a;box-shadow:0 14px 28px -14px rgba(23,41,75,.28)}
 .related-card img{width:100%;aspect-ratio:3/4;height:auto;object-fit:cover;border-radius:10px;background:#f7f3ed}
 .related-card strong{display:block;margin:10px 0 4px;font-size:15.5px;line-height:1.6;color:#17294b}
 .related-card span{color:#8a6a45;font-weight:700;font-size:14px}
 @media(max-width:900px){.related-grid{grid-template-columns:repeat(2,1fr)}}
 @media(max-width:640px){.related-grid{grid-template-columns:1fr}.crumb{margin-top:14px}main{padding-top:20px}.gallery-extra.one img{height:300px}.price{font-size:25px}}
 /* Share bar — same plain-link pattern as the journal (owner 15.12 reach
    round, now on product pages too). Lives in productCss: the block a
    product page actually renders (the blogCss lesson). */
 .share-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:30px 0 6px;padding:16px 18px;background:#fffdfa;border:1px solid #e8ded0;border-radius:14px}
 .share-title{font-weight:700;font-size:14.5px;color:#17294b}
 .share-links{display:flex;flex-wrap:wrap;gap:10px}
 .share-btn{font-size:13.5px;font-weight:700;text-decoration:none;border-radius:999px;padding:8px 16px;border:1px solid #e8ded0;background:#fff;color:#17294b;transition:transform .2s,border-color .2s,color .2s}
 .share-btn:hover{transform:translateY(-2px);border-color:#c9a97a}
 .share-whatsapp{color:#0f7b46}.share-facebook{color:#1877f2}.share-x{color:#111}.share-telegram{color:#229ed9}
 .share-pinterest{color:#e60023}.share-email{color:#a3815c}
 .share-copy{cursor:pointer;font-family:inherit}
 @media(max-width:640px){.share-bar{flex-direction:column;align-items:flex-start}}
 </style>`;
 /* ---- visual guides (owner 10.12: «استرشادات سواء فيديو او صور حسب
    الملائم لكل منشور») -----------------------------------------------------
    The SEO-suitability check run before building these:
    - real MAVI video + real catalogue photos: suitable — real, same-origin
      assets, eligible for video/image results, CSP never widens;
    - HTML/CSS summaries instead of SVG text drawings: suitable — the Arabic
      labels reflow and stay readable on every screen AND are real text
      crawlers can index;
    - rejected: AI-generated "dress" photos (not real MAVI pieces — breaks
      the accuracy rule) and any third-party image (breaks the CSP rule).
    Honesty contract: a figure restates ONLY facts already in the article's
    own text (locked in test/store-blog.test.js: presence + leak scan). */
 const figIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
 const IC_HANGER = 'M12 3a2 2 0 0 1 2 2c0 .9-.6 1.7-1.4 2L12 7.5V9m0 0l-8.5 6.4A1 1 0 0 0 4.1 17h15.8a1 1 0 0 0 .6-1.6L12 9z';
 const IC_RULER = 'M3 9h18v6H3zM7 9v3m4-3v3m4-3v3m4-3v3';
 const IC_SHIELD = 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4';
 const IC_TRUCK = 'M1 8h13v8H1zM14 11h4l3 3v2h-7zM5.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm10 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z';
 const IC_TAG = 'M20 12l-8 8-9-9V4h7zM8 8h.01';
 const IC_DROPLET = 'M12 3c3 3.5 6 6.5 6 10a6 6 0 1 1-12 0c0-3.5 3-6.5 6-10z';
 const IC_IRON = 'M4 18h16c0-6-4-9-9-9H4v3h7c3 0 5 2 5 6zM4 12h4';
 const IC_CAMERA = 'M4 8h3l2-3h6l2 3h3v11H4zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z';
 /* Winter guide photos: REAL made+active styles whose fabric is a winter
    fabric (velvet/wool/suede/knit per the article's own fabric list).
    Dynamic (owner 10.12: «كل ما فستان يضاف يظهر»): the query runs on every
    cache rebuild and routerCache keys off the catalogue version, so a new
    winter dress appears on the article as soon as it is added — no redeploy.
    If the catalogue has none, the figure falls back to the fabric summary —
    never a placeholder image. */
 const blogWinterStyles = () => {
   try {
     const rows = all(`SELECT s.id,s.name,s.price,s.sale_price FROM styles s JOIN style_fabrics sf ON sf.style_id=s.id
        WHERE s.active=1 AND s.type='made' AND (sf.name LIKE '%قطيف%' OR sf.name LIKE '%جوخ%' OR sf.name LIKE '%شمواه%' OR sf.name LIKE '%صوف%' OR sf.name LIKE '%تريكوه%')
        GROUP BY s.id ORDER BY s.id`) || [];
     if (!rows.length) return [];
     const photos = all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id') || [];
     const primary = new Map();
     for (const ph of photos) if (!primary.has(ph.style_id)) primary.set(ph.style_id, ph.id);
     const out = [];
     for (const s of rows) { const pid = primary.get(s.id); if (pid) out.push({ styleId: s.id, name: String(s.name || ''), price: Number(s.sale_price ?? s.price), url: '/api/catalogue/images/' + Number(pid) }); }
     return out;
   } catch (_) { return []; }
 };
 const blogWinterPhotos = () => blogWinterStyles().map((w) => ({ styleId: w.styleId, url: w.url }));
  /* The two-piece set models featured in the winter-sets guide — fixed ids
     from the live catalogue; empty in fixtures, so the guide falls back. */
  const blogSetStyles = () => {
    try {
      const rows = all(`SELECT s.id,s.name,s.price,s.sale_price FROM styles s WHERE s.active=1 AND s.type='made' AND s.id IN ('DRESS10','DRESS11','DRESS21','DRESS25','DRESS5') ORDER BY s.id`) || [];
      if (!rows.length) return [];
      const photos = all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id') || [];
      const primary = new Map();
      for (const ph of photos) if (!primary.has(ph.style_id)) primary.set(ph.style_id, ph.id);
      const out = [];
      for (const s of rows) { const pid = primary.get(s.id); if (pid) out.push({ styleId: s.id, name: String(s.name || ''), price: Number(s.sale_price ?? s.price), url: '/api/catalogue/images/' + Number(pid) }); }
      return out;
    } catch (_) { return []; }
  };
 const BLOG_FIGURES = {
   'made-to-measure-guide': () => `<figure class="blog-figure"><figcaption>ملخص بصري — من الفكرة للاستلام في ٤ خطوات</figcaption><ol class="fig-steps"><li><b>اختاري التصميم</b><span>موديل من الكتالوج أو صورة تصميمك من صفحة التصميم الخاص</span></li><li><b>سجّلي مقاساتك</b><span>بالسنتيمتر مرة واحدة في حسابك — الصدر والوسط والهيب والطول</span></li><li><b>المراجعة والعربون</b><span>بنأكد التفاصيل وتكلفة التوصيل قبل أي دفع</span></li><li><b>التنفيذ والاستلام</b><span>٥–١٤ يوم عمل وتوصيل لباب البيت في أي محافظة</span></li></ol></figure>`,
   'measurements-at-home': () => `<figure class="blog-figure blog-figure-video"><figcaption>فيديو MAVI الإرشادي — دليل أخذ المقاسات بالمازورة في دقيقتين (٧ مقاسات أساسية)</figcaption><div class="fig-video"><video controls playsinline preload="none" poster="/brand/measurements-poster.webp"><source src="/brand/measurements-guide.mp4" type="video/mp4"></video></div></figure>`,
   'dress-fabrics-guide': () => `<figure class="blog-figure"><figcaption>ملخص بصري — الخامات وأين تناسبك</figcaption><div class="fig-grid"><div class="fig-chip"><b>شيفون</b><span>خفيف منساب — مثالي للسهرة والصيف</span></div><div class="fig-chip"><b>ساتان</b><span>لمعة هادية — الاختيار الأول للمناسبات والخطوبة</span></div><div class="fig-chip"><b>مخمل</b><span>دفء وقوام وثبات — فساتين الشتاء</span></div><div class="fig-chip"><b>تول</b><span>الطبقات والتطريز تبان واضحة</span></div><div class="fig-chip"><b>كريب</b><span>عملي وثابت وقليل العناية — للقطع اللي بتتلبس كتير</span></div></div></figure>`,
   'ready-made-vs-custom': () => `<figure class="blog-figure"><figcaption>ملخص بصري — الجاهز ولا التفصيل على المقاس؟</figcaption><div class="fig-compare"><div class="fig-h"></div><div class="fig-h">الجاهز</div><div class="fig-h">على المقاس</div><div class="fig-k">المقاس</div><div>مقاسات معيّنة S/M/L</div><div>مقاساتك بالسنتيمتر</div><div class="fig-k">الخامة</div><div>خامة الموديل فقط</div><div>تختاريها أنتِ أو تجيبي قماشك</div><div class="fig-k">الموعد</div><div>فوري</div><div>٥–١٤ يوم عمل بعد العربون</div><div class="fig-k">التعديلات</div><div>بسيطة والقصّة ثابتة</div><div>القصّة بتتبني على مقاسك</div></div></figure>`,
   'care-after-delivery': () => `<figure class="blog-figure"><figcaption>ملخص بصري — روتين العناية بالفستان</figcaption><div class="fig-grid"><div class="fig-chip">${figIcon(IC_TAG)}<b>بطاقة العناية أولاً</b><span>هي اللي بتقول الغسيل والكي المناسبين لقماشك</span></div><div class="fig-chip">${figIcon(IC_DROPLET)}<b>غسيل حسب القماش</b><span>شيفون وساتان وتول: يدوي بارد أو تنظيف جاف</span></div><div class="fig-chip">${figIcon(IC_HANGER)}<b>تعليق واسع</b><span>علاقة مش متضيّقة، بعيد عن الشمس والرطوبة</span></div><div class="fig-chip">${figIcon(IC_IRON)}<b>كي منخفض من الداخل</b><span>وبخار خفيف من بعيد للساتان والشيفون</span></div></div></figure>`,
   'ordering-process-timeline': () => `<figure class="blog-figure"><figcaption>ملخص بصري — الخطوات من الطلب للاستلام</figcaption><div class="fig-flow"><b>اختاري الموديل</b><i>←</i><b>سجّلي المقاسات</b><i>←</i><b>مراجعة وتكلفة التوصيل</b><i>←</i><b>تأكيد العربون</b><i>←</i><b class="fig-hot">التنفيذ ٥–١٤ يوم عمل</b><i>←</i><b>التوصيل والاستلام</b></div></figure>`,
   'custom-design-from-photo': () => `<figure class="blog-figure"><figcaption>ملخص بصري — صورتك تبدأ منها القطعة</figcaption><ol class="fig-steps"><li><b>ارفعي لحد ١٠ صور</b><span>مع اللون والخامة والتعديلات اللي في بالك</span></li><li><b>سجّلي مقاساتك</b><span>بالسنتيمتر في حسابك — وفيديو دقيقتين بيوريكِ الطريقة</span></li><li><b>المراجعة والسعر</b><span>بنرجّعلكِ التعديلات والخامة والعرض — مفيش دفع قبل موافقتك</span></li><li><b>التنفيذ والتوصيل</b><span>٥–١٤ يوم عمل بعد العربون وتوصيل لكل محافظات مصر</span></li></ol></figure>`,
   'winter-occasion-dresses': () => {
     const w = blogWinterStyles();
     if (w.length) return `<figure class="blog-figure blog-figure-strip"><figcaption><span>موديلات MAVI بخامات الشتاء (${w.length} موديل) — بتتحدّث تلقائيًا مع كل إضافة للكتالوج</span><span class="fig-nav"><button type="button" onclick="var s=document.getElementById('figstrip');s.scrollBy({left:-300,behavior:'smooth'})" aria-label="الصور اللي بعد كده">‹</button><button type="button" onclick="var s=document.getElementById('figstrip');s.scrollBy({left:300,behavior:'smooth'})" aria-label="الصور اللي فاتت">›</button></span></figcaption><div class="fig-strip" id="figstrip">${w.map((p) => `<a class="fig-photo" href="${productPath(p.styleId)}"><img loading="lazy" decoding="async" src="${p.url}" alt="${esc(p.name)} من MAVI — تفصيل على المقاس"><span><b>${esc(p.name)}</b><i>${esc(p.price.toLocaleString('en-US'))} جنيه</i></span></a>`).join('')}</div></figure>`;
     return `<figure class="blog-figure"><figcaption>ملخص بصري — خامات الشتاء بالترتيب</figcaption><div class="fig-grid"><div class="fig-chip">${figIcon(IC_HANGER)}<b>مخمل — أول اختيار</b><span>دفء وقوام وثبات بيخلي القصّة الواسعة تبان مرتبة</span></div><div class="fig-chip">${figIcon(IC_TAG)}<b>كريب تقيل — عملي</b><span>سهل العناية وبيثبت شكله</span></div><div class="fig-chip">${figIcon(IC_CAMERA)}<b>ساتان بطبقات — للمسائيات</b><span>لو المكان مدفّأ — لمعة ودفء مع بعض</span></div></div></figure>`;
   },
    'winter-two-piece-sets': () => {
      const s = blogSetStyles();
      if (s.length) return `<figure class="blog-figure blog-figure-strip"><figcaption><span>موديلات القطعتين في كتالوج MAVI (${s.length} موديل) — بتتحدّث تلقائيًا مع كل إضافة للكتالوج</span><span class="fig-nav"><button type="button" onclick="var s=document.getElementById('figstrip-sets');s.scrollBy({left:-300,behavior:'smooth'})" aria-label="الصور اللي بعد كده">‹</button><button type="button" onclick="var s=document.getElementById('figstrip-sets');s.scrollBy({left:300,behavior:'smooth'})" aria-label="الصور اللي فاتت">›</button></span></figcaption><div class="fig-strip" id="figstrip-sets">${s.map((p) => `<a class="fig-photo" href="${productPath(p.styleId)}"><img loading="lazy" decoding="async" src="${p.url}" alt="${esc(p.name)} من MAVI — تفصيل على المقاس"><span><b>${esc(p.name)}</b><i>${esc(p.price.toLocaleString('en-US'))} جنيه</i></span></a>`).join('')}</div></figure>`;
      return `<figure class="blog-figure"><figcaption>ملخص بصري — القطعتين في MAVI</figcaption><div class="fig-grid"><div class="fig-chip"><b>جيبة وبلوزة</b><span>Warm set من 850 جنيهًا — ريب تريكوه مستورد</span></div><div class="fig-chip"><b>دريس وبلوزة</b><span>Warm set بـ1,300 جنيه — هافان وكحلي وأسود</span></div><div class="fig-chip"><b>قطيفة مضلع قطن</b><span>سوت لين وسوت بيسان — من 1,025 جنيه</span></div><div class="fig-chip"><b>مقاساتك بالسنتيمتر</b><span>تفصيل على مقاسك وتوصيل لكل المحافظات</span></div></div></figure>`;
    },
    'measurement-mistakes': () => `<figure class="blog-figure"><figcaption>ملخص بصري — ٤ قواعد تنجّبك من غلط المقاس</figcaption><div class="fig-grid"><div class="fig-chip">${figIcon(IC_RULER)}<b>فوق ملابس خفيفة</b><span>الجاكيت والكنزة السميكية بزوّدوا الأرقام من غير ما تحسّي</span></div><div class="fig-chip">${figIcon(IC_RULER)}<b>المتر مرتخي ومستوي</b><span>مش مدفوع ولا مايل — الميل بيشوّه الرقم</span></div><div class="fig-chip">${figIcon(IC_SHIELD)}<b>أنفاس عادية</b><span>سحب النفس وقت القياس بيغيّر محيط الوسط لحظتها</span></div><div class="fig-chip">${figIcon(IC_TAG)}<b>أرقام مش حروف</b><span>«M» و«L» بتختلف من ماركة لماركة — السنتيمتر هو الحقيقة</span></div></div></figure>`,
    'winter-dress-colours': () => `<figure class="blog-figure"><figcaption>ملخص بصري — لوحة ألوان الشتاء في MAVI حسب درجة البشرة</figcaption><div class="fig-grid"><div class="fig-chip">${figIcon(IC_TAG)}<b>بشرة دافئة</b><span>نبيتي، برجندي، زيتي، جملي، اخضر ملكي، بني — درجات ترابية دافية</span></div><div class="fig-chip">${figIcon(IC_HANGER)}<b>بشرة باردة</b><span>لافندر، بيبي بلو، كحلي، رمادي، مينت — الأزرق اللي في الدرجة بيبقي النقّة</span></div><div class="fig-chip">${figIcon(IC_CAMERA)}<b>بشرة محايدة</b><span>أسود، كحلي، بيج، كاشمير، هافان — تقريبًا كل اللوحة معاكِ</span></div><div class="fig-chip">${figIcon(IC_SHIELD)}<b>لون مش في الكتالوج؟</b><span>التصميم الخاص بينفّذه بلونك واختيارك على مقاسك</span></div></div></figure>`,
    'payment-and-delivery': () => `<figure class="blog-figure"><figcaption>ملخص بصري — من الطلب للاستلام</figcaption><div class="fig-flow"><b>مراجعة الطلب والمقاسات</b><i>←</i><b>تأكيد تكلفة التوصيل</b><i>←</i><b class="fig-hot">دفع العربون: إنستاباي أو محفظة</b><i>←</i><b>التنفيذ ٥–١٤ يوم عمل</b><i>←</i><b>التوصيل لكل محافظات مصر</b></div></figure>`,
    'delivery-fee-by-governorate': () => `<figure class="blog-figure"><figcaption>ملخص بصري — تأكيد التكلفة ثم التوصيل</figcaption><div class="fig-flow"><b>مراجعة الطلب والمقاسات</b><i>←</i><b>تأكيد تكلفة التوصيل حسب محافظتك</b><i>←</i><b class="fig-hot">العربون: التكلفة قبل الدفع</b><i>←</i><b>التوصيل لكل محافظات مصر</b></div></figure>`,
 };
 /* English figure variants — same honesty contract: restatements of the
    article's own facts, EN captions. The winter strip keeps real catalogue
    names/prices (they are data, not prose). */
 const figIconEn = figIcon;
 const BLOG_FIGURES_EN = {
   'made-to-measure-guide': () => `<figure class="blog-figure"><figcaption>Visual summary — from idea to delivery in 4 steps</figcaption><ol class="fig-steps"><li><b>Choose the design</b><span>A catalogue style, or your own picture from the custom design page</span></li><li><b>Save your measurements</b><span>In centimetres, once, in your account — bust, waist, hip, length</span></li><li><b>Review and deposit</b><span>We confirm the details and delivery cost before anything is paid</span></li><li><b>Production and delivery</b><span>5–14 working days, delivered to your door in any governorate</span></li></ol></figure>`,
   'measurements-at-home': () => `<figure class="blog-figure blog-figure-video"><figcaption>The MAVI guide video — taking measurements with a tape measure in two minutes (7 essential measurements)</figcaption><div class="fig-video"><video controls playsinline preload="none" poster="/brand/measurements-poster.webp"><source src="/brand/measurements-guide.mp4" type="video/mp4"></video></div></figure>`,
   'dress-fabrics-guide': () => `<figure class="blog-figure"><figcaption>Visual summary — the fabrics and where they fit</figcaption><div class="fig-grid"><div class="fig-chip"><b>Chiffon</b><span>Light and fluid — ideal for evenings and summer</span></div><div class="fig-chip"><b>Satin</b><span>A quiet sheen — the first choice for occasions and engagements</span></div><div class="fig-chip"><b>Velvet</b><span>Warmth, body and stability — winter dresses</span></div><div class="fig-chip"><b>Tulle</b><span>Lets layers and embroidery show clearly</span></div><div class="fig-chip"><b>Crepe</b><span>Practical, stable and low-care — for pieces you wear often</span></div></div></figure>`,
   'ready-made-vs-custom': () => `<figure class="blog-figure"><figcaption>Visual summary — ready-made or made-to-measure?</figcaption><div class="fig-compare"><div class="fig-h"></div><div class="fig-h">Ready-made</div><div class="fig-h">Made-to-measure</div><div class="fig-k">Fit</div><div>Fixed sizes S/M/L</div><div>Your measurements in centimetres</div><div class="fig-k">Fabric</div><div>The style's fabric only</div><div>You choose it — or bring your own</div><div class="fig-k">Timing</div><div>Immediate</div><div>5–14 working days after the deposit</div><div class="fig-k">Alterations</div><div>Small tweaks, fixed cut</div><div>The cut is built on your measurements</div></div></figure>`,
   'care-after-delivery': () => `<figure class="blog-figure"><figcaption>Visual summary — the care routine</figcaption><div class="fig-grid"><div class="fig-chip">${figIconEn(IC_TAG)}<b>The care card first</b><span>It states the washing and ironing for your fabric</span></div><div class="fig-chip">${figIconEn(IC_DROPLET)}<b>Wash by fabric</b><span>Chiffon, satin, tulle: cold hand wash or dry clean</span></div><div class="fig-chip">${figIconEn(IC_HANGER)}<b>Wide hangers</b><span>Away from sunlight and humidity</span></div><div class="fig-chip">${figIconEn(IC_IRON)}<b>Iron low, from the inside</b><span>Light steam from a distance for satin and chiffon</span></div></div></figure>`,
   'ordering-process-timeline': () => `<figure class="blog-figure"><figcaption>Visual summary — the steps from order to delivery</figcaption><div class="fig-flow"><b>Pick a style</b><i>←</i><b>Save measurements</b><i>←</i><b>Review + delivery cost</b><i>←</i><b>Deposit confirmed</b><i>←</i><b class="fig-hot">5–14 working days</b><i>←</i><b>Delivery and collection</b></div></figure>`,
   'custom-design-from-photo': () => `<figure class="blog-figure"><figcaption>Visual summary — your picture starts the piece</figcaption><ol class="fig-steps"><li><b>Send up to 10 pictures</b><span>With the colour, fabric and changes you want</span></li><li><b>Save your measurements</b><span>In centimetres in your account — the two-minute video shows how</span></li><li><b>Review and price</b><span>Changes, fabric and the offer — nothing is paid before you agree</span></li><li><b>Production and delivery</b><span>5–14 working days after the deposit, delivered across Egypt</span></li></ol></figure>`,
   'winter-occasion-dresses': () => {
     const w = blogWinterStyles();
     if (w.length) return `<figure class="blog-figure blog-figure-strip"><figcaption><span>MAVI styles in winter fabrics (${w.length} styles) — updated automatically as the catalogue grows</span><span class="fig-nav"><button type="button" onclick="var s=document.getElementById('figstrip-en');s.scrollBy({left:-300,behavior:'smooth'})" aria-label="Scroll forward">‹</button><button type="button" onclick="var s=document.getElementById('figstrip-en');s.scrollBy({left:300,behavior:'smooth'})" aria-label="Scroll back">›</button></span></figcaption><div class="fig-strip" id="figstrip-en">${w.map((p) => `<a class="fig-photo" href="${productPath(p.styleId)}"><img loading="lazy" decoding="async" src="${p.url}" alt="${esc(p.name)} by MAVI — made to measure"><span><b>${esc(p.name)}</b><i>${esc(p.price.toLocaleString('en-US'))} EGP</i></span></a>`).join('')}</div></figure>`;
     return `<figure class="blog-figure"><figcaption>Visual summary — winter fabrics in order</figcaption><div class="fig-grid"><div class="fig-chip">${figIconEn(IC_HANGER)}<b>Velvet — first choice</b><span>Warmth, body and stability for wide cuts</span></div><div class="fig-chip">${figIconEn(IC_TAG)}<b>Heavy crepe — practical</b><span>Easy to care for, holds its shape</span></div><div class="fig-chip">${figIconEn(IC_CAMERA)}<b>Layered satin — evenings</b><span>For heated venues — sheen and warmth together</span></div></div></figure>`;
   },
    'winter-two-piece-sets': () => {
      const s = blogSetStyles();
      if (s.length) return `<figure class="blog-figure blog-figure-strip"><figcaption><span>MAVI catalogue sets (${s.length} styles) — updated automatically as the catalogue grows</span><span class="fig-nav"><button type="button" onclick="var s=document.getElementById('figstrip-sets-en');s.scrollBy({left:-300,behavior:'smooth'})" aria-label="Scroll forward">‹</button><button type="button" onclick="var s=document.getElementById('figstrip-sets-en');s.scrollBy({left:300,behavior:'smooth'})" aria-label="Scroll back">›</button></span></figcaption><div class="fig-strip" id="figstrip-sets-en">${s.map((p) => `<a class="fig-photo" href="${productPath(p.styleId)}"><img loading="lazy" decoding="async" src="${p.url}" alt="${esc(p.name)} by MAVI — made to measure"><span><b>${esc(p.name)}</b><i>${esc(p.price.toLocaleString('en-US'))} EGP</i></span></a>`).join('')}</div></figure>`;
      return `<figure class="blog-figure"><figcaption>Visual summary — the sets at MAVI</figcaption><div class="fig-grid"><div class="fig-chip"><b>Skirt and blouse</b><span>Warm set from 850 EGP — imported rib tricot</span></div><div class="fig-chip"><b>Dress and blouse</b><span>Warm set at 1,300 EGP — fog, navy and black</span></div><div class="fig-chip"><b>Cotton rib velvet</b><span>Leen and Besant sets — from 1,025 EGP</span></div><div class="fig-chip"><b>Your measurements</b><span>Cut to your size, delivered across Egypt</span></div></div></figure>`;
    },
    'measurement-mistakes': () => `<figure class="blog-figure"><figcaption>Visual summary — 4 rules that prevent a wrong measurement</figcaption><div class="fig-grid"><div class="fig-chip">${figIconEn(IC_RULER)}<b>Over light clothing</b><span>Jackets and thick knits inflate the numbers without you noticing</span></div><div class="fig-chip">${figIconEn(IC_RULER)}<b>Relaxed and level</b><span>Never pulled or tilted — a tilt distorts the reading</span></div><div class="fig-chip">${figIconEn(IC_SHIELD)}<b>Breathe normally</b><span>Holding your breath changes the waist reading at that instant</span></div><div class="fig-chip">${figIconEn(IC_TAG)}<b>Numbers, not letters</b><span>M and L differ between brands — centimetres are the truth</span></div></div></figure>`,
    'winter-dress-colours': () => `<figure class="blog-figure"><figcaption>Visual summary — MAVI's winter palette by skin tone</figcaption><div class="fig-grid"><div class="fig-chip">${figIconEn(IC_TAG)}<b>Warm skin</b><span>Maroon, burgundy, olive, camel, royal green, brown — warm earthy depths</span></div><div class="fig-chip">${figIconEn(IC_HANGER)}<b>Cool skin</b><span>Lavender, baby blue, navy, grey, mint — the blue in the shade keeps it clean</span></div><div class="fig-chip">${figIconEn(IC_CAMERA)}<b>Neutral skin</b><span>Black, navy, beige, cashmere, haze — almost the whole palette works</span></div><div class="fig-chip">${figIconEn(IC_SHIELD)}<b>A shade not in the catalogue?</b><span>Custom design makes it in your colour, cut to your measurements</span></div></div></figure>`,
    'payment-and-delivery': () => `<figure class="blog-figure"><figcaption>Visual summary — from order to delivery</figcaption><div class="fig-flow"><b>Order and measurements reviewed</b><i>←</i><b>Delivery fee confirmed</b><i>←</i><b class="fig-hot">Deposit: InstaPay or wallet</b><i>←</i><b>5–14 working days</b><i>←</i><b>Delivered across Egypt</b></div></figure>`,
    'delivery-fee-by-governorate': () => `<figure class="blog-figure"><figcaption>Visual summary — delivery fee by governorate, then delivery</figcaption><div class="fig-flow"><b>Order and measurements reviewed</b><i>←</i><b>Delivery fee confirmed by governorate</b><i>←</i><b class="fig-hot">Deposit: fee confirmed first</b><i>←</i><b>Delivered across Egypt</b></div></figure>`,
 };

 r.get('/store/blog', (req, res, next) => {
   try {
     const cached = routerCache('blog_index', 30000, () => {
       const url = origin + '/store/blog';
       const cards = BLOG_POSTS.map((p, i) => `<a class="blog-card${i === 0 ? ' featured' : ''}" href="/store/blog/${encodeURIComponent(p.slug)}"><span class="blog-meta">${esc(p.category)}</span><h2>${esc(p.title)}</h2><p>${esc(p.description)}</p><span class="blog-foot">${esc(fmtDate(p.date))}</span></a>`).join('');
       const body = blogCss + `<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><span class="here" aria-current="page">المدونة</span></nav><section class="blog-hero"><span class="eyebrow">MAVI JOURNAL</span><h1>دليل التفصيل والقماش والمقاسات</h1><p class="intro">مقالات عملية من ورشة MAVI: المقاسات، الخامات، خطوات الطلب، والعناية بالفستان — مكتوبة عشان تلاقي إجابتك وتفهمي كل خطوة قبل ما تطلبي.</p></section><div class="blog-list">${cards}</div><div class="rss-sub"><a class="rss-sub-btn" href="/store/blog/subscribe" title="اشتراك RSS — مدونة MAVI"><b>RSS</b><span>اشتركي في RSS عشان توصلك المقالات الجديدة أول بأول</span></a></div><div class="note-en" lang="en" dir="ltr"><h2>IN BRIEF — FOR OUR ENGLISH READERS</h2><p>MAVI's journal answers the questions Egyptian shoppers ask every day — how made-to-measure works, how to measure at home, which fabric suits which occasion, and how to care for your dress. Every piece is cut to your own measurements and delivered anywhere in Egypt, 5–14 working days from the deposit. Questions in English? <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a> — we reply in both languages.</p></div>`;
       const structured = { '@context': 'https://schema.org', '@graph': [
         { '@type': 'Blog', '@id': url + '#blog', name: 'MAVI — دليل التفصيل والقماش والمقاسات', url, description: 'مقالات MAVI عن تفصيل الفساتين على المقاس، المقاسات، الخامات، والعناية بالفستان.', inLanguage: 'ar', publisher: { '@id': origin + '/store/#store' } },
         { '@type': 'ItemList', '@id': url + '#items', name: 'مقالات مدونة MAVI', itemListElement: BLOG_POSTS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: blogUrl(p.slug) })) },
         { '@type': 'WebPage', '@id': url + '#webpage', url, name: 'مدونة MAVI', inLanguage: 'ar', isPartOf: { '@id': origin + '/store/#website' } },
         { '@type': 'BreadcrumbList', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'المتجر', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'المدونة', item: url } ] },
       ] };
       return page({ title: 'مدونة MAVI — دليل التفصيل والقماش والمقاسات', description: 'مقالات عملية عن تفصيل الفساتين على المقاس، المقاسات، أنواع القماش، والعناية بالفستان — من ورشة MAVI.', url, image: defaultOg, body, structured, extraHead: blogHead, hreflangs: EN_HF(null) , langPill: `<a class="lang-pill" href="/en/store/blog" hreflang="en" lang="en">English</a>` });
     });
     res.set({ 'Cache-Control': 'no-cache', 'ETag': cached.etag });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.type('html').send(cached.value);
   } catch (err) { next(err); }
 });
 /* Share bar helper (owner 15.12: وسيلة وصول جديدة للمقال). Plain crawlable
    <a target="_blank" rel="noopener noreferrer"> links to each network's own
    share intent — no third-party embed, so the CSP stays untouched (the copy
    button's inline handler rides script-src-attr 'unsafe-inline', exactly
    like every onclick= in the app) and the URL/title travel
    encodeURIComponent'd so nothing can inject markup. */
 const shareBar = (hrefPath, labels) => {
   const u = encodeURIComponent(origin + hrefPath);
   const t = encodeURIComponent(labels.text);
   const img = encodeURIComponent(labels.image || defaultOg);
   const link = (net, href) => `<a class="share-btn share-${net}" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${esc(labels.aria[net])}">${esc(labels.btn[net])}</a>`;
   return `<div class="share-bar" role="group" aria-label="${esc(labels.group)}"><span class="share-title">${esc(labels.title)}</span><div class="share-links">${link('whatsapp', `https://wa.me/?text=${t}%20${u}`)}${link('facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`)}${link('x', `https://twitter.com/intent/tweet?url=${u}&text=${t}`)}${link('telegram', `https://t.me/share/url?url=${u}&text=${t}`)}${link('pinterest', `https://pinterest.com/pin/create/button/?url=${u}&media=${img}&description=${t}`)}<a class="share-btn share-email" href="mailto:?subject=${t}&body=${t}%0A${u}" aria-label="${esc(labels.aria.email)}">${esc(labels.btn.email)}</a><button type="button" class="share-btn share-copy" aria-label="${esc(labels.aria.copy)}" data-done="${esc(labels.copyDone)}" data-fail="${esc(labels.copyFail)}" onclick="var b=this,u=location.href,s=function(){b.textContent=b.dataset.done},f=function(){var t=document.createElement('textarea');t.value=u;t.style.cssText='position:fixed;opacity:0';document.body.appendChild(t);t.select();var ok=false;try{ok=document.execCommand('copy')}catch(e){}document.body.removeChild(t);b.textContent=ok?b.dataset.done:b.dataset.fail};navigator.clipboard?navigator.clipboard.writeText(u).then(s,f):f()">${esc(labels.btn.copy)}</button></div></div>`;
 };
 /* Journal RSS (owner 15.12 «أدوات وصول جديدة»): one feed of every article
    so readers, aggregators and AI crawlers can follow the journal without
    crawling the HTML. Same routerCache + ETag/304 discipline as the sitemap
    and llms-full.txt; /feed.xml 301s here for the conventional path. */
 r.get('/store/blog/rss.xml', (req, res, next) => {
   try {
     /* Content negotiation (owner 16.12 «بردو بيفتح كود»): a human who
        pastes the feed URL straight into the address bar is sent to the
        friendly subscribe page. Every real feed reader, aggregator, crawler
        and curl asks for XML (or a wildcard) — and never puts text/html FIRST
        the way a browser navigation does — so they keep getting the raw feed
        untouched. 302 (not 301): negotiation, not a moved resource. */
     const accept = String(req.headers.accept || '');
     const first = accept.split(',')[0].split(';')[0].trim().toLowerCase();
     const humanNav = first === 'text/html' || first === 'application/xhtml+xml'
       || (req.headers['sec-fetch-dest'] === 'document' && accept.includes('text/html'));
     if (humanNav) return res.redirect(302, '/store/blog/subscribe');
     const cached = routerCache('blog_rss_xml', 30000, () => {
       const items = BLOG_POSTS.map((p) => {
         const link = blogUrl(p.slug);
         return `    <item>\n      <title>${esc(p.title)}</title>\n      <link>${esc(link)}</link>\n      <guid isPermaLink="true">${esc(link)}</guid>\n      <pubDate>${new Date(p.date + 'T00:00:00+02:00').toUTCString()}</pubDate>\n      <description>${esc(p.description)}</description>\n    </item>`;
       }).join('\n');
       const newest = BLOG_POSTS.map((p) => p.date).sort().pop();
       return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>MAVI Journal — دليل التفصيل والقماش والمقاسات</title>\n    <link>${esc(origin + '/store/blog')}</link>\n    <description>مقالات عملية من ورشة MAVI عن تفصيل الفساتين على المقاس، المقاسات، الخامات، والعناية بالفستان.</description>\n    <language>ar-eg</language>\n    <lastBuildDate>${new Date(newest + 'T00:00:00+02:00').toUTCString()}</lastBuildDate>\n${items}\n  </channel>\n</rss>`;
     });
     res.set({ 'Cache-Control': 'public, max-age=60', 'ETag': cached.etag, 'Content-Type': 'application/rss+xml; charset=utf-8' });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.send(cached.value);
   } catch (err) { next(err); }
 });
 r.get('/feed.xml', (req, res) => res.redirect(301, '/store/blog/rss.xml'));
 r.get('/store/blog/subscribe', (req, res, next) => {
    try {
      const cached = routerCache('blog_subscribe', 30000, () => {
        const url = origin + '/store/blog/subscribe';
        const feedUrl = origin + '/store/blog/rss.xml';
        const encFeed = encodeURIComponent(feedUrl);
        const latest = BLOG_POSTS.slice(-5).reverse().map((p) => `<li><a href="/store/blog/${encodeURIComponent(p.slug)}">${esc(p.title)}</a><time datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time></li>`).join('');
        const copyOnclick = `var b=this,u='${feedUrl}',s=function(){b.textContent=b.dataset.done},f=function(){var t=document.createElement('textarea');t.value=u;t.style.cssText='position:fixed;opacity:0';document.body.appendChild(t);t.select();var ok=false;try{ok=document.execCommand('copy')}catch(e){}document.body.removeChild(t);b.textContent=ok?b.dataset.done:b.dataset.fail};navigator.clipboard?navigator.clipboard.writeText(u).then(s,f):f()`;
        const body = blogCss + `<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><a href="/store/blog">المدونة</a><span class="sep">/</span><span class="here" aria-current="page">اشتراك RSS</span></nav><article class="article subscribe-page"><span class="eyebrow">MAVI · RSS</span><h1>اشتركي في RSS عشان توصلك المقالات الجديدة أول بأول</h1><p class="intro">RSS طريقة بسيطة ومجانية: قارئ واحد بيجمّع كل مقالات MAVI الجديدة ويوصلها لكِ أول بأول — من غير تصفح ولا إشعارات مزعجة، وإنتِ تقرري امتى تقرئي.</p><div class="box"><h2>رابط التغذية</h2><code class="feed-url">${esc(feedUrl)}</code><button type="button" class="share-btn share-copy feed-copy" aria-label="نسخ رابط التغذية" data-done="تم النسخ ✓" data-fail="انسخي الرابط يدويًا" onclick="${esc(copyOnclick)}">نسخ رابط التغذية</button></div><div class="box"><h2>افتحي التغذية في قارئك المفضل</h2><div class="reader-links"><a href="https://feedly.com/i/subscription/feed/${encFeed}" target="_blank" rel="noopener noreferrer">Feedly</a><a href="https://www.inoreader.com/feed/${encFeed}" target="_blank" rel="noopener noreferrer">Inoreader</a></div><p class="intro fine">ما عندكش قارئ بعد؟ ابدئي بأي واحد فيهم — مجاني وبيشتغل من المتصفح على طول.</p></div><div class="box"><h2>آخر المقالات</h2><ul class="feed-preview">${latest}</ul></div><div class="note-en" lang="en" dir="ltr"><h2>IN BRIEF (ENGLISH)</h2><p>Every new MAVI guide straight to your RSS reader — <a href="/en/store/blog/subscribe">English subscribe page</a>. Prefer chat? <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a>, we reply in both languages.</p></div></article>`;
        const structured = { '@context': 'https://schema.org', '@graph': [
          { '@type': 'WebPage', '@id': url + '#webpage', url, name: 'اشتراك RSS — مدونة MAVI', inLanguage: 'ar', isPartOf: { '@id': origin + '/store/#website' } },
          { '@type': 'BreadcrumbList', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'المتجر', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'المدونة', item: origin + '/store/blog' }, { '@type': 'ListItem', position: 3, name: 'اشتراك RSS', item: url } ] },
        ] };
        return page({ title: 'اشتراك RSS — مدونة MAVI', description: 'اشتركي في RSS عشان توصلك مقالات MAVI الجديدة أول بأول — رابط التغذية وقارئات جاهزة.', url, image: defaultOg, body, structured, extraHead: blogHead, hreflangs: [ ['ar-EG', url], ['en', origin + '/en/store/blog/subscribe'], ['x-default', url] ], langPill: `<a class="lang-pill" href="/en/store/blog/subscribe" hreflang="en" lang="en">English</a>` });
      });
      res.set({ 'Cache-Control': 'no-cache', 'ETag': cached.etag });
      if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
      res.type('html').send(cached.value);
    } catch (err) { next(err); }
  });
    /* Journal -> catalogue bridge (29/12): guides carried no product links,
     so a reader finishing a guide hit a dead end. Three real catalogue cards
     (name/photo/price from the styles table), rotated by slug hash, now link
     every article into the shop — and products gain journal links. */
  const blogProductCards = (slug, lang) => {
    try {
      const rows = all("SELECT id,name,price,sale_price FROM styles WHERE active=1 AND type='made' ORDER BY id") || [];
      if (!rows.length) return '';
      const phMap = new Map(); for (const rph of all('SELECT style_id,id FROM style_images ORDER BY is_primary DESC,id') || []) { if (!phMap.has(rph.style_id)) phMap.set(rph.style_id, rph.id); }
      const h = [...String(slug)].reduce((t, c) => t + c.charCodeAt(0), 0);
      const seen = new Set(), picks = [];
      for (let i = 0; picks.length < Math.min(3, rows.length) && i < rows.length * 2; i++) { const c = rows[(h + i * 5) % rows.length]; if (!seen.has(c.id)) { seen.add(c.id); picks.push(c); } }
      const isEn = lang === 'en';
      const cards = picks.map((item) => { const photoId = phMap.get(item.id); return `<a class="related-card" href="${esc(productPath(item.id))}">${photoId ? `<img loading="lazy" decoding="async" src="/api/catalogue/images/${Number(photoId)}" alt="${esc(item.name)}${isEn ? ' by MAVI' : ' من MAVI'}">` : ''}<strong>${esc(item.name)}</strong><span>${esc(Number(item.sale_price ?? item.price).toLocaleString('en-US'))}${isEn ? ' EGP' : ' جنيه'}</span></a>`; }).join('');
      if (!cards) return '';
      return isEn
        ? `<section class="related"><h2>Catalogue styles to have made to measure</h2><div class="related-grid">${cards}</div></section>`
        : `<section class="related"><h2>موديلات جاهزة للتفصيل على مقاسك</h2><div class="related-grid">${cards}</div></section>`;
    } catch (_) { return ''; }
  };
  r.get('/store/blog/:slug', (req, res, next) => {
   try {
     const slug = String(req.params.slug || '');
     const post = /^[a-z0-9-]{1,60}$/.test(slug) ? BLOG_POSTS.find((p) => p.slug === slug) : null;
     if (!post) {
       const missUrl = origin + '/store/blog/' + encodeURIComponent(slug);
       const missBody = blogCss + `<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><a href="/store/blog">المدونة</a><span class="sep">/</span><span class="here">غير متاح</span></nav><div class="box blog-404"><span class="eyebrow">404 · NOT FOUND</span><h1>المقال ده غير متاح</h1><p class="intro">تفضّلي <a href="/store/blog">المدونة</a> — كل مقالات التفصيل والقماش والمقاسات هناك.</p></div>`;
       res.status(404);
       return res.send(page({ title: 'المقال غير متاح | MAVI', description: 'هذا المقال غير متاح حاليًا في مدونة MAVI.', url: missUrl, image: defaultOg, body: missBody, noindex: true, extraHead: blogHead }));
     }
       const cached = routerCache('blog:' + post.slug, 30000, () => {
       const url = blogUrl(post.slug);
       const faqHtml = post.faq && post.faq.length ? `<div class="box"><h2>أسئلة سريعة</h2>${post.faq.map((f) => `<p><b>${esc(f.q)}</b><br><span class="faq-a">${esc(f.a)}</span></p>`).join('')}</div>` : '';
       const others = BLOG_POSTS.filter((p) => p.slug !== post.slug).slice(0, 3)
         .map((p) => `<a class="related-card" href="/store/blog/${encodeURIComponent(p.slug)}"><strong>${esc(p.title)}</strong></a>`).join('');
       const figureHtml = BLOG_FIGURES[post.slug] ? BLOG_FIGURES[post.slug]() : '';
       const body = blogCss + `<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><a href="/store/blog">المدونة</a><span class="sep">/</span><span class="here" aria-current="page">${esc(post.title)}</span></nav><article class="article"><span class="eyebrow">MAVI · ${esc(post.category)}</span><h1>${esc(post.title)}</h1><p class="intro">${esc(post.description)}</p><div class="publine"><span class="blog-meta">نُشر في ${esc(fmtDate(post.date))}</span></div>${figureHtml}${post.sections.map((s) => `<h2>${esc(s.h)}</h2>${s.html}`).join('')}${faqHtml}<div class="box blog-cta"><h2>جاهزة تبدئي؟</h2><p>تصفحي <a href="/store/">كتالوج MAVI</a> واختاري موديلكِ، أو ابدئي من <a href="/store/custom-design">صفحة التصميم الخاص</a> بصورة في بالك.</p></div><div class="note-en" lang="en" dir="ltr"><h2>IN BRIEF (ENGLISH)</h2><p>${esc(post.en)} The full guide in English: <a href="/en/store/blog/${encodeURIComponent(post.slug)}">${esc(post.enFull.title)}</a>. Questions in English? <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a> — we reply in both languages.</p></div>${shareBar('/store/blog/' + encodeURIComponent(post.slug), { group: 'مشاركة المقال', title: 'شارك المقال', text: post.title, btn: { whatsapp: 'واتساب', facebook: 'فيسبوك', x: 'إكس', telegram: 'تيليجرام', pinterest: 'بينتريست', email: 'إيميل', copy: 'نسخ الرابط' }, aria: { whatsapp: 'مشاركة عبر واتساب', facebook: 'مشاركة عبر فيسبوك', x: 'مشاركة عبر إكس', telegram: 'مشاركة عبر تيليجرام', pinterest: 'حفظ على بينتريست', email: 'مشاركة عبر الإيميل', copy: 'نسخ رابط المقال' }, copyDone: 'تم النسخ ✓', copyFail: 'انسخي الرابط يدويًا' })}</article>${blogProductCards(post.slug, 'ar')}${others ? `<section class="related"><h2>اقرئي كمان</h2><div class="related-grid">${others}</div></section>` : ''}`;
       /* Real visuals referenced by the structured data, honest per post:
          the measurement article embeds the real MAVI video (thumbnail =
          its real poster), the winter guide may show real catalogue photos.
          Everything stays same-origin. */
       const postImages = [];
       if (post.slug === 'measurements-at-home') postImages.push(origin + '/brand/measurements-poster.webp');
       if (post.slug === 'winter-occasion-dresses') { for (const w of blogWinterPhotos()) postImages.push(origin + w.url); }
       if (post.slug === 'winter-two-piece-sets') { for (const st of blogSetStyles()) postImages.push(origin + st.url); }
       const graph = [
         { '@type': 'BlogPosting', '@id': url + '#post', mainEntityOfPage: url, headline: post.title, description: post.description, datePublished: post.date, dateModified: post.date, inLanguage: 'ar', articleSection: post.category, image: [defaultOg, ...postImages], author: { '@type': 'Organization', name: 'MAVI', url: origin + '/store/' }, publisher: { '@id': origin + '/store/#store' } },
         { '@type': 'WebPage', '@id': url + '#webpage', url, name: post.title, description: post.description, inLanguage: 'ar', isPartOf: { '@id': origin + '/store/#website' }, breadcrumb: { '@id': url + '#breadcrumb' } },
         { '@type': 'BreadcrumbList', '@id': url + '#breadcrumb', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'المتجر', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'المدونة', item: origin + '/store/blog' }, { '@type': 'ListItem', position: 3, name: post.title, item: url } ] },
       ];
       /* Same video entity the storefront declares (name/duration/uploadDate
          copied verbatim from there) — one consistent fact set for Google. */
       if (post.slug === 'measurements-at-home') graph.push({ '@type': 'VideoObject', '@id': url + '#video', name: 'دليل أخذ المقاسات الصحيحة لتفصيل الفساتين من MAVI', description: 'شرح مصور باللهجة المصرية لطريقة أخذ 7 مقاسات بالمازورة لتفصيل الفساتين في MAVI خلال دقيقتين.', thumbnailUrl: origin + '/brand/measurements-poster.webp', contentUrl: origin + '/brand/measurements-guide.mp4', uploadDate: '2026-11-02T00:00:00+02:00', duration: 'PT2M26S', inLanguage: 'ar' });
       if (post.faq && post.faq.length) graph.push({ '@type': 'FAQPage', '@id': url + '#faq', mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
       return page({ title: post.title + ' | MAVI', description: post.description, url, image: defaultOg, ogType: 'article', article: { published: post.date + 'T00:00:00+02:00', modified: post.date + 'T00:00:00+02:00', section: post.category }, body, structured: { '@context': 'https://schema.org', '@graph': graph }, extraHead: blogHead, hreflangs: EN_HF(post.slug), langPill: `<a class="lang-pill" href="/en/store/blog/${encodeURIComponent(post.slug)}" hreflang="en" lang="en">English</a>` });
     });
     res.set({ 'Cache-Control': 'no-cache', 'ETag': cached.etag });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.type('html').send(cached.value);
   } catch (err) { next(err); }
 });

 /* ---- /en/store/blog: the English journal ------------------------------
    Owner 10.12 («طبعا اعمل الصح»): full standalone English versions of the
    eight guides at their own URLs — the SEO-correct structure:
      /store/blog/:slug        → canonical AR, hreflang ar-EG + en + x-default
      /en/store/blog/:slug     → canonical EN, same hreflang trio
    One consistent fact set (the English content lives beside the Arabic
    in store-blog-content.js and passes the same honesty locks). */
 const EN_HF = (slug) => slug
   ? [ ['ar-EG', origin + '/store/blog/' + slug], ['en', origin + '/en/store/blog/' + slug], ['x-default', origin + '/store/blog/' + slug] ]
   : [ ['ar-EG', origin + '/store/blog'], ['en', origin + '/en/store/blog'], ['x-default', origin + '/store/blog'] ];
 const enCrumb = (parts) => `<nav class="crumb" aria-label="Breadcrumb"><a href="/store/">Store</a>${parts.map((p) => `<span class="sep">/</span>${p.here ? `<span class="here" aria-current="page">${esc(p.t)}</span>` : `<a href="${p.href}">${esc(p.t)}</a>`}`).join('')}</nav>`;
 r.get('/en/store/blog', (req, res, next) => {
   try {
     const cached = routerCache('blog_index_en', 30000, () => {
       const url = origin + '/en/store/blog';
       const cards = BLOG_POSTS.map((p, i) => `<a class="blog-card${i === 0 ? ' featured' : ''}" href="/en/store/blog/${encodeURIComponent(p.slug)}"><span class="blog-meta">${esc(p.enFull.title.split(':')[0].split('—')[0].trim())}</span><h2>${esc(p.enFull.title)}</h2><p>${esc(p.enFull.description)}</p><span class="blog-foot">${esc(new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Africa/Cairo' }).format(new Date(p.date + 'T00:00:00+02:00')))}</span></a>`).join('');
       const body = blogCss + enCrumb([{ t: 'Store', href: '/store/' }, { t: 'Journal', here: true }]) + `<section class="blog-hero"><span class="eyebrow">MAVI JOURNAL</span><h1>Tailoring, fabric and care — the MAVI guides</h1><p class="intro">Practical guides from the MAVI workshop: how made-to-measure works, how to measure at home, which fabric suits which occasion, and how to care for your dress — written so you know every step before you order.</p></section><div class="blog-list">${cards}</div><div class="rss-sub"><a class="rss-sub-btn" href="/en/store/blog/subscribe" title="MAVI Journal — RSS subscribe"><b>RSS</b><span>Subscribe via RSS to get every new guide first</span></a></div><div class="note-en" lang="ar" dir="rtl"><h2>باللغة العربية</h2><p>الأدلة نفسها متوفرة بالعربية على <a href="/store/blog">مدونة MAVI</a> — وفريقنا بيرد على الواتساب بالعربي والإنجليزي.</p></div>`;
       const structured = { '@context': 'https://schema.org', '@graph': [
         { '@type': 'Blog', '@id': url + '#blog', name: 'MAVI Journal — tailoring, fabric & care guides', url, description: 'MAVI guides on made-to-measure tailoring, measurements, fabrics and dress care.', inLanguage: 'en', publisher: { '@id': origin + '/store/#store' } },
         { '@type': 'ItemList', '@id': url + '#items', name: 'MAVI journal articles', itemListElement: BLOG_POSTS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.enFull.title, url: origin + '/en/store/blog/' + p.slug })) },
         { '@type': 'WebPage', '@id': url + '#webpage', url, name: 'MAVI Journal', inLanguage: 'en', isPartOf: { '@id': origin + '/store/#website' } },
         { '@type': 'BreadcrumbList', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'Store', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'Journal', item: url } ] },
       ] };
       return page({ title: 'MAVI Journal — Made-to-Measure, Fabrics & Care Guides', description: 'Practical English guides from the MAVI workshop: made-to-measure tailoring in Egypt, measuring at home, dress fabrics, garment care, and how ordering works.', url, image: defaultOg, body, structured, langDir: 'en', hreflangs: EN_HF(null), extraHead: blogHead, langPill: `<a class="lang-pill" href="/store/blog" hreflang="ar-EG" lang="ar" dir="rtl">العربية</a>` });
     });
     res.set({ 'Cache-Control': 'no-cache', 'ETag': cached.etag });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.type('html').send(cached.value);
   } catch (err) { next(err); }
 });
 r.get('/en/store/blog/subscribe', (req, res, next) => {
    try {
      const cached = routerCache('blog_subscribe_en', 30000, () => {
        const url = origin + '/en/store/blog/subscribe';
        const feedUrl = origin + '/store/blog/rss.xml';
        const encFeed = encodeURIComponent(feedUrl);
        const latest = BLOG_POSTS.slice(-5).reverse().map((p) => `<li><a href="/en/store/blog/${encodeURIComponent(p.slug)}">${esc(p.enFull.title)}</a><time datetime="${esc(p.date)}">${esc(new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Africa/Cairo' }).format(new Date(p.date + 'T00:00:00+02:00')))}</time></li>`).join('');
        const copyOnclick = `var b=this,u='${feedUrl}',s=function(){b.textContent=b.dataset.done},f=function(){var t=document.createElement('textarea');t.value=u;t.style.cssText='position:fixed;opacity:0';document.body.appendChild(t);t.select();var ok=false;try{ok=document.execCommand('copy')}catch(e){}document.body.removeChild(t);b.textContent=ok?b.dataset.done:b.dataset.fail};navigator.clipboard?navigator.clipboard.writeText(u).then(s,f):f()`;
        const body = blogCss + enCrumb([{ t: 'Store', href: '/store/' }, { t: 'Journal', href: '/en/store/blog' }, { t: 'RSS subscribe', here: true }]) + `<section class="blog-hero"><span class="eyebrow">MAVI · RSS</span><h1>Subscribe to RSS and get every new MAVI guide first</h1><p class="intro">RSS is simple and free: one reader collects every new MAVI article and brings it to you first — no browsing, no noisy notifications, and you decide when to read.</p></section><article class="article subscribe-page"><div class="box"><h2>Feed URL</h2><code class="feed-url">${esc(feedUrl)}</code><button type="button" class="share-btn share-copy feed-copy" aria-label="Copy the feed URL" data-done="Copied ✓" data-fail="Copy the URL manually" onclick="${esc(copyOnclick)}">Copy the feed URL</button></div><div class="box"><h2>Open the feed in your favourite reader</h2><div class="reader-links"><a href="https://feedly.com/i/subscription/feed/${encFeed}" target="_blank" rel="noopener noreferrer">Feedly</a><a href="https://www.inoreader.com/feed/${encFeed}" target="_blank" rel="noopener noreferrer">Inoreader</a></div><p class="intro fine">No reader yet? Start with either one — free and works right in the browser.</p></div><div class="box"><h2>Latest guides</h2><ul class="feed-preview">${latest}</ul></div><div class="note-en" lang="ar" dir="rtl"><h2>باللغة العربية</h2><p>نفس صفحة الاشتراك بالعربي على <a href="/store/blog/subscribe">صفحة اشتراك RSS</a> — وفريقنا بيرد على الواتساب بالعربي والإنجليزي.</p></div></article>`;
        const structured = { '@context': 'https://schema.org', '@graph': [
          { '@type': 'WebPage', '@id': url + '#webpage', url, name: 'RSS subscribe — MAVI Journal', inLanguage: 'en', isPartOf: { '@id': origin + '/store/#website' } },
          { '@type': 'BreadcrumbList', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'Store', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'Journal', item: origin + '/en/store/blog' }, { '@type': 'ListItem', position: 3, name: 'RSS subscribe', item: url } ] },
        ] };
        return page({ title: 'RSS subscribe — MAVI Journal', description: 'Subscribe to the MAVI journal feed and get every new tailoring guide first — feed URL and ready-made readers.', url, image: defaultOg, body, structured, extraHead: blogHead, hreflangs: [ ['ar-EG', origin + '/store/blog/subscribe'], ['en', url], ['x-default', origin + '/store/blog/subscribe'] ], langPill: `<a class="lang-pill" href="/store/blog/subscribe" hreflang="ar" lang="ar">العربية</a>` });
      });
      res.set({ 'Cache-Control': 'no-cache', 'ETag': cached.etag });
      if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
      res.type('html').send(cached.value);
    } catch (err) { next(err); }
  });
  r.get('/en/store/blog/:slug', (req, res, next) => {
   try {
     const slug = String(req.params.slug || '');
     const post = /^[a-z0-9-]{1,60}$/.test(slug) ? BLOG_POSTS.find((p) => p.slug === slug) : null;
     if (!post) {
       const missUrl = origin + '/en/store/blog/' + encodeURIComponent(slug);
       const missBody = blogCss + enCrumb([{ t: 'Store', href: '/store/' }, { t: 'Journal', href: '/en/store/blog' }, { t: 'Not available', here: true }]) + `<div class="box blog-404"><span class="eyebrow">404 · NOT FOUND</span><h1>This guide is not available</h1><p class="intro">Browse <a href="/en/store/blog">the journal</a> — all the tailoring, fabric and care guides live there.</p></div>`;
       res.status(404);
       return res.send(page({ title: 'Guide not available | MAVI', description: 'This guide is not currently available in the MAVI journal.', url: missUrl, image: defaultOg, body: missBody, noindex: true, langDir: 'en', hreflangs: EN_HF(null), extraHead: blogHead }));
     }
     const cached = routerCache('blog_en:' + post.slug, 30000, () => {
       const url = origin + '/en/store/blog/' + post.slug;
       const en = post.enFull;
       const faqHtml = en.faq && en.faq.length ? `<div class="box"><h2>Quick questions</h2>${en.faq.map((f) => `<p><b>${esc(f.q)}</b><br><span class="faq-a">${esc(f.a)}</span></p>`).join('')}</div>` : '';
       const others = BLOG_POSTS.filter((p) => p.slug !== post.slug).slice(0, 3)
         .map((p) => `<a class="related-card" href="/en/store/blog/${encodeURIComponent(p.slug)}"><strong>${esc(p.enFull.title)}</strong></a>`).join('');
       const figureHtml = BLOG_FIGURES_EN[post.slug] ? BLOG_FIGURES_EN[post.slug]() : '';
       const body = blogCss + enCrumb([{ t: 'Store', href: '/store/' }, { t: 'Journal', href: '/en/store/blog' }, { t: en.title, here: true }]) + `<article class="article"><span class="eyebrow">MAVI · ENGLISH</span><h1>${esc(en.title)}</h1><p class="intro">${esc(en.description)}</p><div class="publine"><span class="blog-meta">Published ${esc(new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Africa/Cairo' }).format(new Date(post.date + 'T00:00:00+02:00')))}</span></div>${figureHtml}${en.sections.map((s) => `<h2>${esc(s.h)}</h2>${s.html}`).join('')}${faqHtml}<div class="box blog-cta"><h2>Ready to start?</h2><p>Browse the <a href="/store/">MAVI catalogue</a> and pick your style, or begin from the <a href="/store/custom-design">custom design page</a> with a picture you love.</p></div><div class="note-en" lang="ar" dir="rtl"><h2>النسخة العربية</h2><p>الدليل نفسه بالعربية: <a href="/store/blog/${encodeURIComponent(post.slug)}">${esc(post.title)}</a> — وفريقنا بيرد على الواتساب بالعربي والإنجليزي.</p></div>${shareBar('/en/store/blog/' + encodeURIComponent(post.slug), { group: 'Share this guide', title: 'Share this guide', text: en.title, btn: { whatsapp: 'WhatsApp', facebook: 'Facebook', x: 'X', telegram: 'Telegram', pinterest: 'Pinterest', email: 'Email', copy: 'Copy link' }, aria: { whatsapp: 'Share on WhatsApp', facebook: 'Share on Facebook', x: 'Share on X', telegram: 'Share on Telegram', pinterest: 'Save to Pinterest', email: 'Share by email', copy: 'Copy link to this guide' }, copyDone: 'Copied ✓', copyFail: 'Copy the link manually' })}</article>${blogProductCards(post.slug, 'en')}${others ? `<section class="related"><h2>Read next</h2><div class="related-grid">${others}</div></section>` : ''}`;
       const graph = [
         { '@type': 'BlogPosting', '@id': url + '#post', mainEntityOfPage: url, headline: en.title, description: en.description, datePublished: post.date, dateModified: post.date, inLanguage: 'en', articleSection: 'Guides', image: [defaultOg], author: { '@type': 'Organization', name: 'MAVI', url: origin + '/store/' }, publisher: { '@id': origin + '/store/#store' } },
         { '@type': 'WebPage', '@id': url + '#webpage', url, name: en.title, description: en.description, inLanguage: 'en', isPartOf: { '@id': origin + '/store/#website' }, breadcrumb: { '@id': url + '#breadcrumb' } },
         { '@type': 'BreadcrumbList', '@id': url + '#breadcrumb', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'Store', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'Journal', item: origin + '/en/store/blog' }, { '@type': 'ListItem', position: 3, name: en.title, item: url } ] },
       ];
       const postImages = [];
       if (post.slug === 'measurements-at-home') postImages.push(origin + '/brand/measurements-poster.webp');
       if (post.slug === 'winter-occasion-dresses') { for (const w of blogWinterPhotos()) postImages.push(origin + w.url); }
       if (post.slug === 'winter-two-piece-sets') { for (const st of blogSetStyles()) postImages.push(origin + st.url); }
       if (postImages.length) graph[0].image = [defaultOg, ...postImages];
       if (en.faq && en.faq.length) graph.push({ '@type': 'FAQPage', '@id': url + '#faq', mainEntity: en.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
       if (post.slug === 'measurements-at-home') graph.push({ '@type': 'VideoObject', '@id': url + '#video', name: 'دليل أخذ المقاسات الصحيحة لتفصيل الفساتين من MAVI', description: 'شرح مصور باللهجة المصرية لطريقة أخذ 7 مقاسات بالمازورة لتفصيل الفساتين في MAVI خلال دقيقتين.', thumbnailUrl: origin + '/brand/measurements-poster.webp', contentUrl: origin + '/brand/measurements-guide.mp4', uploadDate: '2026-11-02T00:00:00+02:00', duration: 'PT2M26S', inLanguage: 'ar' });
       return page({ title: en.title + ' | MAVI', description: en.description, url, image: defaultOg, ogType: 'article', article: { published: post.date + 'T00:00:00+02:00', modified: post.date + 'T00:00:00+02:00', section: 'Guides' }, body, structured: { '@context': 'https://schema.org', '@graph': graph }, langDir: 'en', hreflangs: EN_HF(post.slug), extraHead: blogHead, langPill: `<a class="lang-pill" href="/store/blog/${encodeURIComponent(post.slug)}" hreflang="ar-EG" lang="ar" dir="rtl">العربية</a>` });
     });
     res.set({ 'Cache-Control': 'no-cache', 'ETag': cached.etag });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.type('html').send(cached.value);
   } catch (err) { next(err); }
 });

 return r;
};
