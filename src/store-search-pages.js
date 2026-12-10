'use strict';
// Public, read-only search pages. Only active made-to-measure catalogue records are exposed.
const express = require('express');
const fs = require('fs');
const path = require('path');
const publicCache = require('./public-cache');
const { POSTS: BLOG_POSTS } = require('./store-blog-content');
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
  if(p.startsWith('/store/')&&p.endsWith('/')&&p!=='/store/'){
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
 const defaultOg=origin+'/brand/og-cover.jpg';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const productPath=id=>'/store/product/'+encodeURIComponent(id);
 const style=`*{box-sizing:border-box}body{margin:0;background:#f7f3ed;color:#17294b;font-family:Tahoma,Arial,sans-serif;line-height:1.8}a{color:inherit}header{border-bottom:1px solid #e5d9ca;background:#fffdf9}header .wrap{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:18px 0}.brand{font:30px Georgia,serif;text-decoration:none;letter-spacing:.08em}.brand small{display:block;font:9px Georgia;color:#a88962;letter-spacing:.16em}.wrap{width:min(1100px,92%);margin:auto}.back{font-size:14px}main{padding:42px 0 70px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:42px;align-items:start}.photo{background:#fffdfa;border:1px solid #e8ded0;border-radius:8px;padding:16px;text-align:center}.photo img{width:100%;height:min(72vh,680px);object-fit:contain}.eyebrow{color:#a3815c;font-size:12px;letter-spacing:.12em}h1{font-size:clamp(30px,5vw,46px);line-height:1.3;margin:12px 0 20px}.intro{color:#59616a}.price{font-weight:bold;font-size:27px}.box{background:#fffdfa;border:1px solid #e8ded0;padding:22px;margin:18px 0;border-radius:6px}.box h2{font-size:18px;margin:0 0 8px}.video-box{margin-top:16px;border:1px solid #e5d9ca;border-radius:10px;overflow:hidden;background:#121E48}.video-box video{display:block;width:100%;aspect-ratio:16/9;background:#121E48}.video-cap{padding:10px 14px;background:#fffdfa;font-size:12.5px;color:#59616a;border-top:1px solid #e8ded0}.buttons{display:flex;gap:12px;flex-wrap:wrap;margin:26px 0}.button{background:#172c50;color:white;padding:12px 24px;border-radius:5px;text-decoration:none;font-weight:bold}.button.alt{background:transparent;color:#172c50;border:1px solid #172c50}footer{border-top:1px solid #e3d8ca;padding:25px 0;color:#6d6c6b;font-size:13px}@media(max-width:700px){.grid{grid-template-columns:1fr;gap:22px}.photo img{height:470px}main{padding-top:26px}}`;
 function page({title,description,url,image,ogType='website',structured,body,noindex=false,extraHead=''}){
  const img=image||defaultOg;
  const isDefaultOg=img===defaultOg;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${noindex?'<meta name="robots" content="noindex,nofollow">':`<link rel="canonical" href="${esc(url)}"><meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`}<link rel="icon" type="image/jpeg" href="/brand/logo.jpg"><link rel="alternate" type="text/plain" title="llms.txt — MAVI brand summary" href="/llms.txt"><link rel="alternate" type="text/plain" title="llms-full.txt — MAVI full catalogue" href="/llms-full.txt"><link rel="sitemap" href="/sitemap.xml" type="application/xml"><meta property="og:type" content="${esc(ogType)}"><meta property="og:locale" content="ar_EG"><meta property="og:site_name" content="MAVI"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}">${isDefaultOg?'<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">':''}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(img)}">${extraHead}<style>${style}.gallery-extra{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}.gallery-extra img{width:100%;height:300px;object-fit:contain;background:#fffdfa;border:1px solid #e8ded0;border-radius:5px}.related{border-top:1px solid #e3d8ca;margin-top:48px;padding-top:26px}.related h2{font-size:25px}.related-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.related-card{text-decoration:none;background:#fffdfa;border:1px solid #e8ded0;padding:12px;display:block}.related-card img{height:250px;width:100%;object-fit:contain}.related-card strong{display:block;margin:8px 0}.details-list{padding-inline-start:20px}.details-list li{margin:8px 0}@media(max-width:700px){.gallery-extra img{height:200px}.related-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.related-card img{height:180px}}</style>${structured?`<script type="application/ld+json">${JSON.stringify(structured).replace(/</g,"\\u003c")}</script>`:""}</head><body><header><div class="wrap"><a class="brand" href="/store/">MAVI<small>TAILOR YOUR DESIGN</small></a><a class="back" href="/store/">← العودة للمتجر</a></div></header><main class="wrap">${body}</main><footer><div class="wrap">MAVI · Tailor Your Design &nbsp; | &nbsp; <a href="/store/custom-design">التصميم الخاص</a> &nbsp; | &nbsp; <a href="/store/returns">الإصلاح والاسترجاع</a> &nbsp; | &nbsp; <a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">تواصلي معنا</a></div></footer><script src="/store/analytics-consent.js" defer></script></body></html>`;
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

   return html.replace(head[0], '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>');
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
    const initial=`<div id="view"><section aria-label="موديلات MAVI"><h2 class="sec">اكتشفي موديلات MAVI</h2><ul style="padding:0 22px 20px;line-height:2.2">${links}</ul></section></div>`;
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
    return enrichHomeHtml(withLd.replace(placeholder,initial));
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
   const staticUrls=[
    {loc:origin+'/store/',lastmod:homeLast,changefreq:'daily',priority:'1.0',img:defaultOg,title:'MAVI — فساتين وتصميم خاص على مقاسك'},
    {loc:origin+'/store/custom-design',lastmod:appLast,changefreq:'weekly',priority:'0.9',img:defaultOg,title:'تصميم خاص على مقاسك — MAVI'},
    {loc:origin+'/store/returns',lastmod:appLast,changefreq:'monthly',priority:'0.7',img:null,title:null},
    {loc:origin+'/store/blog',lastmod:appLast,changefreq:'weekly',priority:'0.8',img:defaultOg,title:'مدونة MAVI — التفصيل والقماش والمقاسات'},
   ];
   /* the journal: honest lastmod = the article's own publish date */
   const blogUrls=BLOG_POSTS.map(p=>({
    loc:blogUrl(p.slug),lastmod:p.date,changefreq:'monthly',priority:'0.7',
    img:defaultOg,title:p.title+' — MAVI'
   }));
   const productUrls=rows.map(s=>{const lastmodDate=String(s.created_at||'').slice(0,10)||null;
    const photoId=primaryPhoto.get(s.id);
    return {
     loc:origin+productPath(s.id),lastmod:lastmodDate,
     changefreq:'weekly',
     priority:'0.8',
     img:photoId?origin+'/api/catalogue/images/'+Number(photoId):null,
     title:s.name?String(s.name)+' — MAVI':null
    };
   });
   const xmlEntries=[...staticUrls,...blogUrls,...productUrls].map(u=>{
    const imgBlock=u.img?`\n    <image:image><image:loc>${esc(u.img)}</image:loc>${u.title?`<image:title>${esc(u.title)}</image:title>`:''}</image:image>`:'';
    return `  <url>\n    <loc>${esc(u.loc)}</loc>\n    <lastmod>${u.lastmod||today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>${imgBlock}\n  </url>`;
   }).join('\n');
   return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'+xmlEntries+'\n</urlset>';
  });
  res.set({'Cache-Control':'public, max-age=300','ETag':cached.etag});
  if(req.headers['if-none-match']===cached.etag)return res.sendStatus(304);
  res.type('application/xml').send(cached.value);
 });
 r.get('/store/product/:id',(req,res)=>{
  const id=req.params.id;if(!/^[A-Z0-9_-]{1,30}$/.test(id))return res.sendStatus(404);
  const p=get("SELECT id,name,note,price,sale_price,created_at FROM styles WHERE id=? AND active=1 AND type='made'",id);
  if(!p){
   const missUrl=origin+'/store/product/'+encodeURIComponent(id);
   const missBody=`<nav aria-label="مسار الصفحة"><a href="/store/">المتجر</a> / غير متاح</nav><div class="box" style="max-width:760px;margin:40px auto 70px"><span class="eyebrow">404 · NOT AVAILABLE</span><h1>الموديل ده غير متاح حاليًا</h1><p class="intro">ممكن يكون اتحذف أو توقف عرضه من الكتالوج. تصفحي الموديلات المتاحة، أو ابعتي تصميمك الخاص عشان نفصّله على مقاسك.</p><div class="buttons"><a class="button" href="/store/">تصفحي المجموعة</a><a class="button alt" href="/store/custom-design">تصميم خاص</a><a class="button alt" href="/store/returns">الإصلاح والاسترجاع</a></div></div>`;
   const missLd={'@context':'https://schema.org','@graph':[{'@type':'WebPage','@id':missUrl,url:missUrl,name:'الموديل غير متاح | MAVI',inLanguage:'ar'}]};
   res.status(404);
   return res.send(page({title:'الموديل غير متاح | MAVI',description:'هذا الموديل غير متاح حاليًا في متجر MAVI.',url:missUrl,image:defaultOg,body:missBody,structured:missLd,noindex:true}));
  }
  const cached=routerCache('product_page:'+id,30000,()=>{
   const images=all('SELECT id FROM style_images WHERE style_id=? ORDER BY is_primary DESC,id',id);
   const fabrics=all('SELECT name FROM style_fabrics WHERE style_id=? ORDER BY name',id).map(x=>x.name);
   const colours=all('SELECT name FROM style_colours WHERE style_id=? ORDER BY sort',id).map(x=>x.name);
   const name=esc(p.name),note=esc(p.note||'');const description=truncateWords('اكتشفي موديل '+p.name+' من MAVI، تفصيل على المقاس. '+(p.note||'')+' اطلبي الموديل وتابعي التفاصيل مع فريقنا.',155);
   const src=images.length?origin+'/api/catalogue/images/'+Number(images[0].id):defaultOg;const price=Number(p.sale_price??p.price);
   const related=all("SELECT id,name,price,sale_price FROM styles WHERE active=1 AND type='made' AND id<>? ORDER BY id LIMIT 3",id);
   const relPhotoMap=new Map();
   if(related.length){
    const ph=related.map(()=>'?').join(',');
    for(const rph of all(`SELECT style_id,id FROM style_images WHERE style_id IN (${ph}) ORDER BY is_primary DESC,id`,...related.map(x=>x.id))){
     if(!relPhotoMap.has(rph.style_id))relPhotoMap.set(rph.style_id,rph.id);
    }
   }
   const relatedCards=related.map(item=>{const photoId=relPhotoMap.get(item.id);return `<a class="related-card" href="${esc(productPath(item.id))}">${photoId?`<img loading="lazy" decoding="async" src="/api/catalogue/images/${Number(photoId)}" alt="${esc(item.name)} من MAVI">`:''}<strong>${esc(item.name)}</strong><span>${esc(Number(item.sale_price??item.price).toLocaleString('en-US'))} جنيه</span></a>`}).join('');
   const extraImages=images.slice(1).map((im,i)=>`<img loading="lazy" decoding="async" src="/api/catalogue/images/${Number(im.id)}" alt="${name} من MAVI — صورة ${i+2}">`).join('');
   const body=`<nav aria-label="مسار الصفحة"><a href="/store/">المتجر</a> / ${name}</nav><div class="grid"><div class="photo"><img src="${esc(src)}" alt="${name} من MAVI" fetchpriority="high">${extraImages?`<div class="gallery-extra" aria-label="صور إضافية للموديل">${extraImages}</div>`:''}</div><div><span class="eyebrow">MAVI · MADE FOR YOU</span><h1>${name}</h1>${note?`<p class="intro">${note}</p>`:''}<p class="price">${esc(price.toLocaleString('en-US'))} جنيه</p><p class="intro">السعر قبل التوصيل. بنراجع تكلفة التوصيل وتفاصيل الطلب معاكِ حسب المحافظة قبل تأكيد الحجز ودفع العربون.</p>${fabrics.length?`<div class="box"><h2>الخامات</h2><p>${fabrics.map(esc).join('، ')}</p></div>`:''}${colours.length?`<div class="box"><h2>الألوان المتاحة</h2><p>${colours.map(esc).join('، ')}</p></div>`:''}<p class="intro">الألوان للمعاينة وقد تختلف عن لون القماش الفعلي. اتواصلي معانا لتأكيد التفاصيل.</p><div class="buttons"><a class="button" href="/store/?product=${encodeURIComponent(p.id)}">اختاري التفاصيل واطلبي</a><a class="button alt" href="/store/">تصفحي المجموعة</a></div><div class="box"><h2>خطوات طلبك</h2><ol class="details-list"><li>اختاري تفاصيل الموديل وسجّلي مقاساتك.</li><li>ابعتي الطلب، ونراجع معاكِ التفاصيل وتكلفة التوصيل قبل تأكيد الحجز والعربون.</li><li>تابعي حالة التنفيذ من «طلباتي» بعد تأكيد الطلب.</li></ol><a href="/store/returns">اقرأي سياسة الإصلاح والاسترجاع</a></div></div></div>${relatedCards?`<section class="related" aria-labelledby="related-title"><h2 id="related-title">اكتشفي موديلات تانية</h2><div class="related-grid">${relatedCards}</div></section>`:''}`;
   const productUrl=origin+productPath(p.id);
   const priceValidUntil=new Date(Date.now()+365*864e5).toISOString().slice(0,10);
    const productLd={'@type':'Product',name:p.name,description,sku:p.id,url:productUrl,category:'ملابس نسائية — تفصيل على المقاس',brand:{'@type':'Brand',name:'MAVI'},hasMerchantReturnPolicy:{'@id':origin+'/store/returns#policy'},offers:{'@type':'Offer',url:productUrl,price:price,priceCurrency:'EGP',availability:'https://schema.org/MadeToOrder',itemCondition:'https://schema.org/NewCondition',priceValidUntil:priceValidUntil,seller:{'@id':origin+'/store/#store'}}};
    if(fabrics.length)productLd.material=fabrics.join(', ');
    if(colours.length)productLd.color=colours.join(', ');
   if(images.length)productLd.image=images.map(x=>origin+'/api/catalogue/images/'+Number(x.id));
   else productLd.image=[defaultOg];
   const pageTitle=p.name+(p.note?' — '+String(p.note).slice(0,45):'')+' | MAVI';
   const structured={'@context':'https://schema.org','@graph':[productLd,{'@type':'WebPage','@id':productUrl+'#webpage',url:productUrl,name:pageTitle,description,inLanguage:['ar','en'],isPartOf:{'@id':origin+'/store/#website'},breadcrumb:{'@id':productUrl+'#breadcrumb'}},{'@type':'BreadcrumbList','@id':productUrl+'#breadcrumb',itemListElement:[{'@type':'ListItem',position:1,name:'المتجر',item:origin+'/store/'},{'@type':'ListItem',position:2,name:p.name,item:productUrl}]}]};
    return page({title:pageTitle,description,url:productUrl,image:src,ogType:'product',body,structured});
  });
  res.set({'Cache-Control':'public, max-age=60','ETag':cached.etag});
  if(p.created_at){
    const lm=new Date(String(p.created_at).includes('T')?String(p.created_at):String(p.created_at).replace(' ','T')+'Z');
    if(!Number.isNaN(lm.getTime()))res.set('Last-Modified',lm.toUTCString());
  }
  if(req.headers['if-none-match']===cached.etag)return res.sendStatus(304);
  res.send(cached.value);
 });
 r.get('/store/returns',(req,res)=>{
  const title='سياسة التعديل والاسترجاع | MAVI - ضمان جودة التفصيل';
  const description='تعرفي على طريقة MAVI في التعامل مع مشكلات القطع المفصّلة، والإصلاح والاسترجاع والتواصل معنا.';
  const url=origin+'/store/returns';
  const body=`<nav aria-label="مسار الصفحة"><a href="/store/">المتجر</a> / سياسة الإصلاح والاسترجاع</nav><div class="grid"><div><span class="eyebrow">MAVI · HERE FOR YOU</span><h1>معاكِ حتى بعد الاستلام</h1><p class="intro">كل قطعة من MAVI بتتعمل مخصوص ليكِ. لو واجهتك أي مشكلة، يهمنا نسمع منك ونساعدك.</p><div class="buttons"><a class="button" href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">تواصلي معانا على واتساب</a></div></div><div><div class="box"><h2>إبلاغنا بالمشكلة</h2><p>لو في مشكلة في القطعة، تواصلي معانا مباشرة بعد الاستلام على واتساب ووضّحي المشكلة وتفاصيل طلبك، عشان نراجعها معاكِ.</p></div><div class="box"><h2>لو المشكلة بسبب MAVI</h2><p>لو المشكلة نتيجة خطأ من البراند ويمكن إصلاحها، بنتحمّل تكاليف شحن القطعة وإصلاحها وإعادتها ليكِ بالكامل. ولو المشكلة لا يمكن إصلاحها، بنسترجع المبلغ فورًا للعميلة.</p></div><div class="box"><h2>لو المشكلة نتيجة اختيارات العميلة</h2><p>لو المشكلة نتيجة قرارات أو اختيارات العميلة، بنساعدها في الإصلاح، وتتحمل هي التكاليف.</p></div><div class="box"><h2>الاستبدال وحقوقك</h2><p>لأن كل قطعة تفصيل خاص، لا نقدم استبدالًا. لا تؤثر هذه السياسة على حقوقك المقررة بموجب القوانين الواجبة التطبيق.</p></div><div class="box" lang="en" dir="ltr"><h2>Repairs and refunds</h2><p>Please contact us promptly after delivery if there is a problem. If MAVI is responsible and the item can be repaired, we cover shipping, repair and return delivery. If the problem cannot be repaired, we refund the customer immediately. If the issue results from the customer's choices, we help with repairs at the customer's expense. Custom-made items are not exchanged. Your rights under applicable law remain unaffected.</p><a href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">Contact us on WhatsApp</a></div></div></div>`;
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
  res.set('Cache-Control','public, max-age=300').send(page({title,description,url,body,structured}));
 });
 r.get('/store/custom-design',(req,res)=>{
  const title='تصميم وتفصيل فستان خاص على مقاسك | MAVI مصر';const description='عندك فكرة لفستان؟ شاركينا صورة تصميمك وتفاصيل اللون والخامة والمقاسات، وفريق MAVI يتواصل معك لتأكيد الطلب.';
  const url=origin+'/store/custom-design';
  const body=`<nav aria-label="مسار الصفحة"><a href="/store/">المتجر</a> / تصميم خاص</nav><div class="grid"><div><span class="eyebrow">YOUR IDEA · OUR CRAFT</span><h1>تصميمك يبدأ بفكرة</h1><p class="intro">عندك صورة لفستان أو فكرة بتعبّر عن ذوقك؟ شاركينا التصميم والتفاصيل اللي تحبيها، ونساعدك في اختيار اللون والخامة واللمسات المناسبة.</p><div class="buttons"><a class="button" href="/store/?design=1">ابدئي تصميمك</a><a class="button alt" href="https://wa.me/201013979358" target="_blank" rel="noopener noreferrer">اسألينا على واتساب</a></div><div class="video-box"><video controls playsinline preload="none" poster="/brand/measurements-poster.webp"><source src="/brand/measurements-guide.mp4" type="video/mp4">دليلك لأخذ المقاسات الصحيحة في دقيقتين مع MAVI.</video><div class="video-cap"><b>فيديو إرشادي (٢:٢٦):</b> الطريقة الصحيحة لأخذ مقاسات الصدر والوسط والهيب وعرض الكتف والطول قبل إرسال تصميمك.</div></div></div><div><div class="box"><h2>١. سجّلي مقاساتك</h2><p>من حسابك، أضيفي مقاسات الصدر والوسط والهيب وعرض الكتف والطول بالسنتيمتر (مع إمكانية إضافة طول الكم ودوران الذراع).</p></div><div class="box"><h2>٢. شاركينا فكرتك</h2><p>ارفعي صورة التصميم، واكتبي اللون والخامة والتعديلات اللي تحبيها، سواء من خامات MAVI أو قماشك الخاص.</p></div><div class="box"><h2>٣. نراجع التفاصيل معاكِ</h2><p>بعد إرسال الطلب نتواصل لتأكيد التفاصيل والتكلفة وتكلفة التوصيل حسب المحافظة، ونتفق على العربون وطريقة الاستلام.</p></div></div></div>`;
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
  res.set('Cache-Control','public, max-age=300').send(page({title,description,url,body,structured}));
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
 const blogHead = `<link rel="preload" href="/assets/fonts/noto-kufi-arabic-arabic.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/assets/fonts/noto-kufi-arabic.css?v=nka1">`;
 /* MAVI Journal design system — palette matches the storefront
    (#17294b navy / #a3815c gold / #fffdfa cream on #f7f3ed). This block is
    emitted inside <body> AFTER the shared <head> style, so equal-specificity
    rules here (header/footer/.box/.related) win the cascade for journal
    pages without touching the product pages. */
 const blogCss = `<style>
 body{font-family:'Noto Kufi Arabic','Segoe UI',Tahoma,Arial,sans-serif}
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
 .box{background:#fffdfa;border:1px solid #e8ded0;border-radius:16px;padding:clamp(20px,3vw,30px);margin:30px 0;box-shadow:0 1px 2px rgba(23,41,75,.05)}
 .box h2{font-size:20px}
 .box p{margin:12px 0}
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
 footer{background:#17294b;border-top:none;color:#c9d4e6;margin-top:64px;padding:30px 0;font-size:13px}
 footer a{color:#fffdfa;text-decoration:none;font-weight:600}
 footer a:hover{color:#d9b98c}
 .blog-404{max-width:760px;margin:40px auto 70px}
 @media (prefers-reduced-motion:reduce){.blog-card,.related-card,.back{transition:none}}
 @media(max-width:900px){.blog-list{grid-template-columns:repeat(2,1fr)}.related-grid{grid-template-columns:repeat(2,1fr)}}
 @media(max-width:640px){.blog-list{grid-template-columns:1fr}.related-grid{grid-template-columns:1fr}.blog-hero{padding:26px 22px;margin:12px 0 26px;border-radius:13px}.crumb{margin-top:14px}main{padding-top:20px}}
 </style>`;
 r.get('/store/blog', (req, res, next) => {
   try {
     const cached = routerCache('blog_index', 30000, () => {
       const url = origin + '/store/blog';
       const cards = BLOG_POSTS.map((p, i) => `<a class="blog-card${i === 0 ? ' featured' : ''}" href="/store/blog/${encodeURIComponent(p.slug)}"><span class="blog-meta">${esc(p.category)}</span><h2>${esc(p.title)}</h2><p>${esc(p.description)}</p><span class="blog-foot">${esc(fmtDate(p.date))}</span></a>`).join('');
       const body = blogCss + `<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><span class="here" aria-current="page">المدونة</span></nav><section class="blog-hero"><span class="eyebrow">MAVI JOURNAL</span><h1>دليل التفصيل والقماش والمقاسات</h1><p class="intro">مقالات عملية من ورشة MAVI: المقاسات، الخامات، خطوات الطلب، والعناية بالفستان — مكتوبة عشان تلاقي إجابتك وتفهمي كل خطوة قبل ما تطلبي.</p></section><div class="blog-list">${cards}</div>`;
       const structured = { '@context': 'https://schema.org', '@graph': [
         { '@type': 'Blog', '@id': url + '#blog', name: 'MAVI — دليل التفصيل والقماش والمقاسات', url, description: 'مقالات MAVI عن تفصيل الفساتين على المقاس، المقاسات، الخامات، والعناية بالفستان.', inLanguage: 'ar', publisher: { '@id': origin + '/store/#store' } },
         { '@type': 'ItemList', '@id': url + '#items', name: 'مقالات مدونة MAVI', itemListElement: BLOG_POSTS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: blogUrl(p.slug) })) },
         { '@type': 'WebPage', '@id': url + '#webpage', url, name: 'مدونة MAVI', inLanguage: 'ar', isPartOf: { '@id': origin + '/store/#website' } },
         { '@type': 'BreadcrumbList', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'المتجر', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'المدونة', item: url } ] },
       ] };
       return page({ title: 'مدونة MAVI — دليل التفصيل والقماش والمقاسات', description: 'مقالات عملية عن تفصيل الفساتين على المقاس، المقاسات، أنواع القماش، والعناية بالفستان — من ورشة MAVI.', url, image: defaultOg, body, structured, extraHead: blogHead });
     });
     res.set({ 'Cache-Control': 'public, max-age=300', 'ETag': cached.etag });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.type('html').send(cached.value);
   } catch (err) { next(err); }
 });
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
       const body = blogCss + `<nav class="crumb" aria-label="مسار الصفحة"><a href="/store/">المتجر</a><span class="sep">/</span><a href="/store/blog">المدونة</a><span class="sep">/</span><span class="here" aria-current="page">${esc(post.title)}</span></nav><article class="article"><span class="eyebrow">MAVI · ${esc(post.category)}</span><h1>${esc(post.title)}</h1><p class="intro">${esc(post.description)}</p><div class="publine"><span class="blog-meta">نُشر في ${esc(fmtDate(post.date))}</span></div>${post.sections.map((s) => `<h2>${esc(s.h)}</h2>${s.html}`).join('')}${faqHtml}<div class="box blog-cta"><h2>جاهزة تبدئي؟</h2><p>تصفحي <a href="/store/">كتالوج MAVI</a> واختاري موديلكِ، أو ابدئي من <a href="/store/custom-design">صفحة التصميم الخاص</a> بصورة في بالك.</p></div></article>${others ? `<section class="related"><h2>اقرئي كمان</h2><div class="related-grid">${others}</div></section>` : ''}`;
       const graph = [
         { '@type': 'BlogPosting', '@id': url + '#post', mainEntityOfPage: url, headline: post.title, description: post.description, datePublished: post.date, dateModified: post.date, inLanguage: 'ar', articleSection: post.category, image: [defaultOg], author: { '@type': 'Organization', name: 'MAVI', url: origin + '/store/' }, publisher: { '@id': origin + '/store/#store' } },
         { '@type': 'WebPage', '@id': url + '#webpage', url, name: post.title, description: post.description, inLanguage: 'ar', isPartOf: { '@id': origin + '/store/#website' }, breadcrumb: { '@id': url + '#breadcrumb' } },
         { '@type': 'BreadcrumbList', '@id': url + '#breadcrumb', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'المتجر', item: origin + '/store/' }, { '@type': 'ListItem', position: 2, name: 'المدونة', item: origin + '/store/blog' }, { '@type': 'ListItem', position: 3, name: post.title, item: url } ] },
       ];
       if (post.faq && post.faq.length) graph.push({ '@type': 'FAQPage', '@id': url + '#faq', mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
       return page({ title: post.title + ' | MAVI', description: post.description, url, image: defaultOg, ogType: 'article', body, structured: { '@context': 'https://schema.org', '@graph': graph }, extraHead: blogHead });
     });
     res.set({ 'Cache-Control': 'public, max-age=300', 'ETag': cached.etag });
     if (req.headers['if-none-match'] === cached.etag) return res.sendStatus(304);
     res.type('html').send(cached.value);
   } catch (err) { next(err); }
 });
 return r;
};
