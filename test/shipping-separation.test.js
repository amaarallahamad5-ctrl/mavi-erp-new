'use strict';
/* Shipping separation (owner 10.12: تكلفة الشحن منفصلة عن سعر البيع والتكلفة).
   Contracts:
   1. Per-governorate rates: owner-only writes, staff can read, public reads a
      minimal {governorate, fee} list with no cost/profit leakage.
   2. Checkout prefill: an order to a governorate WITH a rate is created with
      delivery_fee = rate and shipping_quoted = 1; a governorate WITHOUT a rate
      stays unquoted (0) for staff review — never guessed.
   3. The customer sees the breakdown: pieces total, shipping, grand total —
      locked at source in the storefront and product pages.
   4. Internal production cost stays out of every public surface. */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = process.env.TEST_PORT || 3394;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');
let failures = 0, passes = 0;

function check(name, cond, extra) {
  if (cond) { passes++; console.log(`  ✓ ${name}`); }
  else { failures++; console.log(`  ✗ ${name}${extra ? '  → ' + JSON.stringify(extra).slice(0, 300) : ''}`); }
}
async function api(method, p, body, token) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* non-JSON */ }
  return { status: res.status, json };
}
const containsKey = (obj, key) => JSON.stringify(obj).toLowerCase().includes(`"${key}"`);

(async () => {
  const TEST_DB = path.join(os.tmpdir(), `mavi-ship-test-${process.pid}-${Date.now()}.db`);
  for (const s of ['', '-wal', '-shm']) fs.rmSync(TEST_DB + s, { force: true });
  await new Promise((resolve, reject) => {
    const s = spawn(process.execPath, [path.join(ROOT, 'src', 'seed.js')], {
      env: { ...process.env, DB_PATH: TEST_DB }, stdio: 'ignore',
    });
    s.on('exit', code => code === 0 ? resolve() : reject(new Error('seed failed')));
  });
  const server = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), SHOW_OTP: '1', DB_PATH: TEST_DB },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise(r => setTimeout(r, 1200));
  try {
    console.log('\n── 1. Rate management permissions ───────────────────');
    const owner = await api('POST', '/api/admin/auth/login', { email: 'owner@mavi.eg', password: 'mavi-owner' });
    const staff = await api('POST', '/api/admin/auth/login', { email: 'staff@mavi.eg', password: 'mavi-staff' });
    const ownerT = owner.json?.token, staffT = staff.json?.token;
    check('owner + staff logged in', !!ownerT && !!staffT);

    const empty = await api('GET', '/api/store/shipping-rates');
    check('public rates list starts empty and honest', empty.status === 200 && Array.isArray(empty.json?.rates) && empty.json.rates.length === 0, empty.json);

    const staffWrite = await api('PUT', '/api/admin/shipping-rates', { governorate: 'الجيزة', fee: 60 }, staffT);
    check('staff cannot set rates (403)', staffWrite.status === 403, staffWrite.status);
    const custLogin = await api('POST', '/api/store/auth/request-code', { phone: '010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') });
    const custToken = (await api('POST', '/api/store/auth/verify', { phone: custLogin.json.dev_code ? '010' + custLogin.json.phone?.slice(-8) : '', code: '' })).json?.token; // placeholder replaced below
    // proper customer login:
    const phone = '011' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const reqCode = await api('POST', '/api/store/auth/request-code', { phone });
    const ver = await api('POST', '/api/store/auth/verify', { phone, code: reqCode.json.dev_code });
    const custT = ver.json?.token;
    const custWrite = await api('PUT', '/api/admin/shipping-rates', { governorate: 'الجيزة', fee: 60 }, custT);
    check('customer cannot set rates (401/403)', custWrite.status === 401 || custWrite.status === 403, custWrite.status);

    console.log('\n── 2. Owner sets real rates ─────────────────────────');
    // A real style WITH fabrics: the cart route validates the fabric against
    // style_fabrics, so the seeded bare styles are not orderable there.
    const mk = await api('POST', '/api/admin/catalogue/styles', {
      id: 'SHIP-TEST-01', name: 'فستان اختبار الشحن', price: 800, lead_days: 7,
      note: 'اختبار فصل الشحن عن السعر', colours: ['أسود'], fabrics: ['كريب'], active: true,
    }, ownerT);
    check('owner creates the test style with a fabric', mk.status === 200, mk.json);
    const set1 = await api('PUT', '/api/admin/shipping-rates', { governorate: 'الجيزة', fee: 60 }, ownerT);
    const set2 = await api('PUT', '/api/admin/shipping-rates', { governorate: 'القاهرة', fee: 50 }, ownerT);
    check('owner sets Giza=60 and Cairo=50', set1.status === 200 && set2.status === 200, [set1.status, set2.status]);
    const bad1 = await api('PUT', '/api/admin/shipping-rates', { governorate: 'البحيرة', fee: -5 }, ownerT);
    const bad2 = await api('PUT', '/api/admin/shipping-rates', { governorate: 'البحيرة', fee: 'x' }, ownerT);
    const bad3 = await api('PUT', '/api/admin/shipping-rates', { governorate: '<script>', fee: 10 }, ownerT);
    check('invalid fees/governorates rejected (400)', bad1.status === 400 && bad2.status === 400 && bad3.status === 400, [bad1.status, bad2.status, bad3.status]);
    const staffRead = await api('GET', '/api/admin/shipping-rates', null, staffT);
    check('staff can read the rate table', staffRead.status === 200 && staffRead.json?.rates?.length === 2, staffRead.json);
    const pub = await api('GET', '/api/store/shipping-rates');
    check('public list carries both rates', pub.json?.rates?.some(r => r.governorate === 'الجيزة' && Number(r.fee) === 60), pub.json);
    check('public rates leak NO cost/profit fields', !containsKey(pub.json, 'cost') && !containsKey(pub.json, 'profit') && !containsKey(pub.json, 'margin'));
    check('public rate rows are minimal (governorate+fee)', pub.json.rates.every(r => Object.keys(r).length === 2), pub.json.rates[0]);

    console.log('\n── 3. Checkout: shipping separate & pre-quoted ──────');
    await api('PUT', '/api/store/me/measurements', { waist: 100, hip: 110, bust: 96, length: 140, sleeve: 58, arm: 30 }, custT);
    const o1 = await api('POST', '/api/store/orders', { style_id: 'SHIP-TEST-01', colour: 'أسود', qty: 1, delivery: true, governorate: 'الجيزة', fabric_choice: 'كريب' }, custT);
    check('order to a rated governorate created', o1.status === 201, o1.json);
    const d1 = await api('GET', `/api/store/orders/${o1.json?.order?.code}`, null, custT);
    const ord1 = d1.json?.order || {};
    check('delivery_fee = the Giza rate (60), quoted upfront', Number(ord1.delivery_fee) === 60 && ord1.shipping_quoted === true, ord1);
    const unit = Number(ord1.items?.[0]?.price) || 0;
    check('total = dress price + shipping, exactly', Number(ord1.total) === unit * 1 + 60, { unit, total: ord1.total });
    check('customer view exposes discount so the UI can split lines', 'discount' in ord1, Object.keys(ord1));

    const o2 = await api('POST', '/api/store/cart-checkout', {
      items: [{ style_id: 'SHIP-TEST-01', qty: 1, colour: 'أسود', fabric_choice: 'كريب' }],
      delivery: true, governorate: 'القاهرة', note: '', request_id: 'ship-test-' + Date.now(),
    }, custT);
    check('cart order to a rated governorate created', o2.status === 201, o2.json);
    const d2 = await api('GET', `/api/store/orders/${o2.json?.order_id || o2.json?.order?.code}`, null, custT);
    const ord2 = d2.json?.order || {};
    check('cart order shipping = Cairo rate (50), quoted', Number(ord2.delivery_fee) === 50 && ord2.shipping_quoted === true, ord2);

    const o3 = await api('POST', '/api/store/orders', { style_id: 'SHIP-TEST-01', colour: 'أسود', qty: 1, delivery: true, governorate: 'المنوفية', fabric_choice: 'كريب' }, custT);
    const d3 = await api('GET', `/api/store/orders/${o3.json?.order?.code}`, null, custT);
    const ord3 = d3.json?.order || {};
    check('unrated governorate stays honestly unquoted', Number(ord3.delivery_fee) === 0 && ord3.shipping_quoted === false, ord3);

    console.log('\n── 4. Removal keeps honesty ─────────────────────────');
    const del = await api('DELETE', '/api/admin/shipping-rates/' + encodeURIComponent('القاهرة'), null, ownerT);
    check('owner removes the Cairo rate', del.status === 200, del.status);
    const pub2 = await api('GET', '/api/store/shipping-rates');
    check('removed rate disappears from the public list', !pub2.json?.rates?.some(r => r.governorate === 'القاهرة'), pub2.json);

    console.log('\n── 5. Storefront + admin source contracts ───────────');
    const storeHtml = fs.readFileSync(path.join(ROOT, 'public', 'store', 'index.html'), 'utf8');
    check('storefront fetches the public rates', storeHtml.includes("api('/shipping-rates')"));
    check('storefront shows the grand total line', storeHtml.includes('الإجمالي المطلوب للدفع'));
    check('storefront shows the pieces line in order details', storeHtml.includes('سعر القطع'));
    check('governorate field suggests known rates (datalist)', storeHtml.includes('list="gov-list"'));
    check('live recompute wired', storeHtml.includes('updateShipLines()'));
    const prodSrc = fs.readFileSync(path.join(ROOT, 'src', 'store-search-pages.js'), 'utf8');
    check('product page: dress price alone, shipping separate', prodSrc.includes('السعر ده للفستان لوحده') && prodSrc.includes('الشحن بيتحسب منفصل في السلة'));
    const adminHtml = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'index.html'), 'utf8');
    check('admin ships the rates manager module', adminHtml.includes('/admin/shipping-rates.js?v=shipping1'));
    check('admin nav has the shipping view (owner-only)', adminHtml.includes("{k:'ship',label:btAdminText('تكلفة الشحن','Shipping rates')"));
    check('admin render dispatches the shipping view', adminHtml.includes("view==='ship'&&isOwner()"));
    const ratesJs = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'shipping-rates.js'), 'utf8');
    check('rates manager never guesses: unrated = quoted after review', ratesJs.includes('تحدد بعد المراجعة'));

    console.log(`\n${passes} passed, ${failures} failed`);
    if (failures) process.exitCode = 1;
  } finally {
    server.kill('SIGKILL');
    for (const s of ['', '-wal', '-shm']) fs.rmSync(TEST_DB + s, { force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
