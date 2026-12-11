'use strict';
/* فهمي بتاع التسويق — the owner's daily marketing/ops idea, one per Cairo day.
   Owner decision (26.11): «الذكاء الصناعي يبقى هو مسئول التسويق يدي أفكار يومية
   بمعدل فكرة كل يوم… مش شرط يبقى فكرة بوست، ممكن تكون فكرة تحسين حاجة في الموقع
   للوصول للعميل… كزرار خاص بالاشعارات وفيه كل التفاصيل».
   How it works (honest, zero fake content):
   - one idea per Africa/Cairo day, idempotent (INSERT OR IGNORE on the day key)
   - the idea is built ONLY from real system data (orders, measurements,
     custom requests, style pages) — numbers, codes and names come from the DB
   - plain, understandable Arabic — no provider jargon, no AI-speak
   - the daily topic rotates among the data-backed topics so she gets variety
   - ideas are stored so previous days stay readable in the same modal */

const { db, get, all, run } = require('./db');
const { cairoDate } = require('./business-date');
const D = require('./domain');
const { CREATIVE_PREFIX, creativeImageUrl } = require('./creative-image');

const FAHMY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS fahmy_ideas (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL DEFAULT '',
  title_ar TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  facts_json TEXT NOT NULL DEFAULT '[]',
  steps_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'real-data',
  ai_model TEXT NOT NULL DEFAULT '',
  plan_kind TEXT NOT NULL DEFAULT '',
  analysis_ar TEXT NOT NULL DEFAULT '',
  measure_ar TEXT NOT NULL DEFAULT '',
  post_ar TEXT NOT NULL DEFAULT '',
  ad_json TEXT NOT NULL DEFAULT '{}',
  image_spec_json TEXT NOT NULL DEFAULT '{}',
  kit_rev INTEGER NOT NULL DEFAULT 0,
  exec_state TEXT NOT NULL DEFAULT '',
  exec_steps_json TEXT NOT NULL DEFAULT '[]',
  exec_started_at REAL,
  exec_completed_at REAL,
  is_new INTEGER NOT NULL DEFAULT 1,
  created_at REAL NOT NULL,
  read_at REAL
);
CREATE INDEX IF NOT EXISTS idx_fahmy_ideas_day ON fahmy_ideas(day DESC);`;

function ensureFahmySchema() {
  const existing = get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'fahmy_ideas'");
  if (!existing) {
    db.exec(FAHMY_SCHEMA_SQL);
    return;
  }
  const cols = db.pragma('table_info(fahmy_ideas)').map(c => c.name);
  if (!cols.includes('ai_model')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN ai_model TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('plan_kind')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN plan_kind TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('analysis_ar')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN analysis_ar TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('measure_ar')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN measure_ar TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('post_ar')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN post_ar TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('ad_json')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN ad_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!cols.includes('image_spec_json')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN image_spec_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!cols.includes('kit_rev')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN kit_rev INTEGER NOT NULL DEFAULT 0");
  }
  if (!cols.includes('exec_state')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN exec_state TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('exec_steps_json')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN exec_steps_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!cols.includes('exec_started_at')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN exec_started_at REAL");
  }
  if (!cols.includes('exec_completed_at')) {
    db.exec("ALTER TABLE fahmy_ideas ADD COLUMN exec_completed_at REAL");
  }
}
ensureFahmySchema();

/* ---------- real-data brief (only counts and public-safe names) ---------- */
const MISSING_M_KEYS = ['bust', 'waist', 'hip', 'length'];
function hasCompleteMeasurements(m) {
  if (!m || typeof m !== 'object') return false;
  return MISSING_M_KEYS.every(k => {
    const v = Number(m[k]);
    return Number.isFinite(v) && v >= 20 && v <= 250;
  });
}

const STATUS_AR = {
  new: 'مسجّل', confirmed: 'مؤكد', cut: 'القص', sewing: 'الخياطة',
  ready: 'جاهزة للتسليم', delivering: 'في التوصيل', delivered: 'اتسلمت', cancelled: 'ملغي',
};
const CHANNEL_AR = { whatsapp: 'واتساب', facebook: 'فيسبوك', instagram: 'إنستجرام', online: 'الموقع', walkin: 'زيارة الفرع' };

function arDate(value) {
  const d = cairoDate(value);
  if (!d) return '';
  const [y, mo, da] = d.split('-');
  return `${da}/${mo}/${y}`;
}

function collectBrief() {
  const today = cairoDate(new Date().toISOString());
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const twoWeeksAgo = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const brief = { today };

  // 1) late delivery promises (active orders whose promise_date passed)
  brief.late = all(
    `SELECT o.code, o.promise_date, o.status, COALESCE(NULLIF(o.contact_name,''), c.name) AS cname
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status NOT IN ('delivered','cancelled') AND o.promise_date IS NOT NULL AND o.promise_date < ?
     ORDER BY o.promise_date ASC LIMIT 5`, today
  ).map(o => ({ code: o.code, name: o.cname, stage: STATUS_AR[o.status] || o.status, date: o.promise_date,
    days: Math.max(0, Math.round((new Date(today) - new Date(o.promise_date)) / 864e5)) }));
  brief.lateCount = get(
    `SELECT COUNT(*) n FROM orders WHERE status NOT IN ('delivered','cancelled') AND promise_date IS NOT NULL AND promise_date < ?`, today
  ).n;

  // marketing-manager data: real channel performance + top sellers + season
  brief.channels = all(
    `SELECT channel, COUNT(*) n, SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) done
     FROM orders GROUP BY channel ORDER BY n DESC`
  ).map(c => ({ channel: c.channel, orders: c.n, delivered: c.done || 0 }));
  brief.topStyles = all(
    `SELECT s.name, SUM(oi.qty) sold FROM order_items oi JOIN styles s ON s.id = oi.style_id
     GROUP BY oi.style_id ORDER BY sold DESC LIMIT 3`
  ).map(x => ({ name: x.name, sold: x.sold || 0 }));
  const m = Number(String(today).slice(5, 7));
  brief.seasonAr = (m <= 2 || m === 12)
    ? 'الشتاء — موسم جوازات وأعراس الشتاء'
    : (m <= 5 ? 'الربيع — مناسبات التخرج وأعراس الربيع'
      : (m <= 8 ? 'الصيف — أعراس الصيف والإجازات' : 'الخريف — تجهيز شتاء قادم ومناسبات الأعياد'));

  // 2) active made orders missing core measurements (cutting is blocked).
  // Orders with custom_pending items are skipped — their sizing follows the
  // custom-request flow, not the measurements table.
  const measCandidates = all(
    `SELECT o.id, o.code, o.status, COALESCE(NULLIF(o.contact_name,''), c.name) AS cname, o.measurements_snapshot, o.customer_id
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status IN ('confirmed','cut')
       AND NOT EXISTS (
         SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.status = 'custom_pending'
       )
     ORDER BY o.created_at ASC LIMIT 120`, []
  );
  const missingList = [];
  for (const o of measCandidates) {
    let m = null;
    if (o.measurements_snapshot !== null && o.measurements_snapshot !== undefined) {
      try { m = JSON.parse(o.measurements_snapshot); } catch (_) {}
    }
    if (!m || typeof m !== 'object') m = get('SELECT * FROM measurements WHERE customer_id = ?', o.customer_id);
    if (!hasCompleteMeasurements(m)) missingList.push(o);
  }
  brief.measureMissing = missingList.slice(0, 5).map(o => ({ code: o.code, name: o.cname, stage: STATUS_AR[o.status] || o.status }));
  brief.measureMissingCount = missingList.length;

  // 3) pieces ready but not delivered yet
  brief.ready = all(
    `SELECT o.code, COALESCE(NULLIF(o.contact_name,''), c.name) AS cname
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status IN ('ready','delivering') ORDER BY o.updated_at ASC LIMIT 5`, []
  ).map(o => ({ code: o.code, name: o.cname }));
  brief.readyCount = get(`SELECT COUNT(*) n FROM orders WHERE status IN ('ready','delivering')`, []).n;

  // 4) custom requests waiting for pricing
  brief.pendingQuotes = all(
    `SELECT id, created_at FROM custom_requests WHERE status = 'review' ORDER BY created_at ASC LIMIT 5`, []
  ).map(r => {
    const days = Math.max(0, Math.round((Date.now() - new Date(r.created_at.replace(' ', 'T') + 'Z').getTime()) / 864e5));
    return { id: r.id, days };
  });
  brief.pendingQuotesCount = get(`SELECT COUNT(*) n FROM custom_requests WHERE status = 'review'`, []).n;

  // 5) public made-style pages missing their description (bad for reach/SEO)
  brief.stylesNoNote = all(
    `SELECT id, name FROM styles WHERE type = 'made' AND active = 1 AND (note IS NULL OR TRIM(note) = '') ORDER BY created_at DESC LIMIT 5`, []
  ).map(s => ({ id: s.id, name: s.name }));
  brief.stylesNoNoteCount = get(
    `SELECT COUNT(*) n FROM styles WHERE type = 'made' AND active = 1 AND (note IS NULL OR TRIM(note) = '')`, []
  ).n;
  brief.stylesTotal = get(`SELECT COUNT(*) n FROM styles WHERE type = 'made' AND active = 1`, []).n;

  // 6) active orders with zero recorded payments
  brief.noDeposit = all(
    `SELECT o.code, COALESCE(NULLIF(o.contact_name,''), c.name) AS cname, o.status
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status NOT IN ('delivered','cancelled')
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id)
     ORDER BY o.created_at ASC LIMIT 5`, []
  ).map(o => ({ code: o.code, name: o.cname, stage: STATUS_AR[o.status] || o.status }));
  brief.noDepositCount = get(
    `SELECT COUNT(*) n FROM orders o
       WHERE o.status NOT IN ('delivered','cancelled')
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id)`, []
  ).n;

  // 7) delivered in the last two weeks (care + reviews + photos)
  brief.deliveredRecent = get(
    `SELECT COUNT(*) n FROM orders WHERE status = 'delivered' AND updated_at >= ?`, twoWeeksAgo
  ).n;

  // 8) this week's orders by channel (marketing anchor)
  brief.weekOrders = get(`SELECT COUNT(*) n FROM orders WHERE created_at >= ?`, weekAgo).n;
  brief.topChannel = get(
    `SELECT channel, COUNT(*) n FROM orders WHERE created_at >= ? GROUP BY channel ORDER BY n DESC LIMIT 1`, weekAgo
  ) || null;

  return brief;
}

/* ---------- topic builders: every sentence is written from the brief ---------- */
function topicsFromBrief(b) {
  const T = [];
  const list = (arr, fmt) => arr.slice(0, 3).map(fmt).join('، ');

  if (b.lateCount > 0) {
    T.push({
      topic: 'late_promises',
      title: `مواعيد التسليم المتأخرة — ${b.lateCount} طلب محتاج اتصال النهاردة`,
      body:
        `صباح/مساء الخير 🌸 أنا فهمي، قريت بيانات النظام كلها وطلعتلك أهم حاجة محتاجة لمك اليوم.\n\n` +
        `عندنا ${b.lateCount} طلب موعد تسليمه عدّى وهو لسه في التشغيل. دي أول حاجة بتضايق العميلة وبتقلل التقييمات، وترتيبها بسيط: اتصال واحد بيحل الموضوع.\n\n` +
        `الطلبات بالترتيب (الأقدم أولًا):\n` +
        b.late.map(o => `• طلب ${o.code} — ${o.name} — الميعاد كان ${arDate(o.date)} (${o.days} يوم تأخير) — القطعة في مرحلة ${o.stage}.`).join('\n') +
        `\n\nاتصلي على كل عميلة بالترتيب، اتفقي معاها على ميعاد جديد يناسبها، وسجّليه على الطلب من كارت الطلب نفسه. لو تحبي، افتحي تاب «المسودات» — رسالة متابعة جاهزة لكل طلب من دول تقدري تنسخيها وتبعتيها على واتساب بإيدك.` +
        (b.lateCount > b.late.length ? `\n\nودي أول ${b.late.length} طلبات بس — باقي ${b.lateCount - b.late.length} طلبات شوفهم من صفحة «شغل النهاردة».` : ''),
      facts: [
        { label: 'طلبات متأخرة', value: String(b.lateCount) },
        { label: 'أقدم تأخير', value: `${b.late[0] ? b.late[0].days : 0} يوم` },
        { label: 'أقدم طلب', value: b.late[0] ? b.late[0].code : '—' },
      ],
      steps: [
        'اتصلي على كل عميلة بالترتيب (الأقدم أولًا) واتmegaفي معاها ميعاد جديد واضح.',
        'سجّلي الميعاد الجديد على الطلب من كارت الطلب.',
        'انسخي رسالة المتابعة الجاهزة من تاب المسودات وابعتيها على واتساب بإيدك.',
      ],
    });
  }

  if (b.measureMissing.length > 0) {
    T.push({
      topic: 'missing_measurements',
      title: `مقاسات ناقصة بتوقف القص — ${b.measureMissing.length} طلب محتاج استكمال`,
      body:
        `أنا فهمي، بصيت على طلبات التشغيل النهاردة ودي أقرب حاجة تسرّع الشغل.\n\n` +
        `في ${b.measureMissing.length} طلب مؤكد/في القص، مقاساته الأساسية (الصدر أو الوسط أو الأرداف أو الطول) مش مكتملة. من غير المقاسات دي القص بيوقف، وكل يوم تأخير بيتحول لطلب متأخر بعدين.\n\n` +
        `الطلبات:\n` +
        b.measureMissing.map(o => `• طلب ${o.code} — ${o.name} — المرحلة: ${o.stage}.`).join('\n') +
        `\n\nالمطلوب بسيط: كلمي كل عميلة تستكمل مقاساتها، وسجّلي المقاسات من كارت الطلب. أول ما المقاسات تكتمل، القص يكمل على طول.` +
        `\n\nنصيحة مني: رسالة «استكمال المقاسات» الجاهزة موجودة في كارت كل طلب من دول داخل صفحة الطلب — اضغطي زر المسودة وانسخيها.`,
      facts: [
        { label: 'طلبات ناقصة المقاسات', value: String(b.measureMissing.length) },
        { label: 'أول طلب', value: b.measureMissing[0] ? b.measureMissing[0].code : '—' },
      ],
      steps: [
        'كلمي كل عميلة على القائمة واطلبي منها المقاسات الناقصة (الصدر/الوسط/الأرداف/الطول).',
        'سجّلي المقاسات فورًا في كارت الطلب.',
        'لو العميلة مش متجاوبة، حدّدي ميعاد تذكير تاني بكرة.',
      ],
    });
  }

  if (b.readyCount > 0) {
    T.push({
      topic: 'ready_to_deliver',
      title: `قطع جاهزة لسه متسلّمتش — ${b.readyCount} طلب جاهز للتسليم`,
      body:
        `أنا فهمي، ودي فكرة بتشيل حاجة من دماغك وتفرّح العميلات في نفس الوقت.\n\n` +
        `عندنا ${b.readyCount} قطعة جاهزة (أو في التوصيل) لسه وصلتش للعميلات. القطعة اللي جاهزة وواقفة هي أسرع فاتورة بتتحول لفلوس، وأحسن انطباع عند العميلة.\n\n` +
        `الطلبات الجاهزة:\n` +
        b.ready.map(o => `• طلب ${o.code} — ${o.name}.`).join('\n') +
        `\n\nاتفقيلي على ترتيب التسليم النهاردة أو بكره: اتصلي على كل عميلة تحديد ميعاد التسليم أو التوصيل، وسجّلي الاتفاق على الطلب. لو حابة تزودي الانطباع، ضيفي مع التسليم رسالة شكر قصيرة وطلب تقييم بعد الاستلام.`,
      facts: [
        { label: 'قطع جاهزة للتسليم', value: String(b.readyCount) },
        { label: 'أول طلب', value: b.ready[0] ? b.ready[0].code : '—' },
      ],
      steps: [
        'اتصلي على العميلات الجاهزين وثبّتي ميعاد التسليم/التوصيل.',
        'سجّلي الاتفاق على الطلب عشان التشغيل يعرف.',
        'بعد الاستلام، ابعتيلها رسالة شكر واطلبي تقييم للموديل.',
      ],
    });
  }

  if (b.pendingQuotesCount > 0) {
    T.push({
      topic: 'pending_quotes',
      title: `طلبات تصميم خاص محتاجة تسعير — ${b.pendingQuotesCount} طلب مستني ردك`,
      body:
        `أنا فهمي، ودي حاجة بتفوت فلوس لو سابت.\n\n` +
        `في ${b.pendingQuotesCount} طلب تصميم خاص دخول من العميلات ولسه في مرحلة «بانتظار التسعير». الطلب اللي بيستنى التسعير أكتر من يومين بيروح يشتري من مكان تاني — السرعة هنا بتكسب الطلب.\n\n` +
        `الطلبات:\n` +
        b.pendingQuotes.map(r => `• طلب تصميم CR-${r.id} — مستني ${r.days} ${r.days === 1 ? 'يوم' : 'أيام'}.`).join('\n') +
        `\n\nافتحي كل طلب من صفحة التصاميم الخاصة، شوفي الصور والمقاسات، حدّدي السعر والعربون، وابعتي التسعير للعميلة. مفيش حاجة تقنية — بس نظرتك وقرارك.`,
      facts: [
        { label: 'طلبات محتاجة تسعير', value: String(b.pendingQuotesCount) },
        { label: 'أقدم طلب مستني', value: b.pendingQuotes[0] ? `${b.pendingQuotes[0].days} يوم` : '—' },
      ],
      steps: [
        'افتحي صفحة التصاميم الخاصة وشوفي الطلبات المفتوحة.',
        'حدّدي السعر والعربون لكل طلب وابعتيه للعميلة.',
        'أول ما العميلة توافق، سجّلي الطلب كأوردر عادي.',
      ],
    });
  }

  if (b.stylesNoNoteCount > 0) {
    T.push({
      topic: 'styles_no_description',
      title: `فكرة للوصول للعميلات: أكمل أوصاف ${b.stylesNoNoteCount} موديل على الموقع`,
      body:
        `أنا فهمي بتاع التسويق، ودي فكرة بتزوّد ظهورك على جوجل وبتقلل أسئلة «ده إيه؟» في الرسايل.\n\n` +
        `الموقع فيه ${b.stylesTotal} موديل نشط، منهم ${b.stylesNoNoteCount} موديل صفحته من غير وصف. صفحة الموديل اللي فيها وصف كويس بتظهر في البحث وبتقنع العميلة تشتري من غير ما تسأل.\n\n` +
        `الموديلات الناقصة:\n` +
        b.stylesNoNote.map(s => `• ${s.name} (${s.id}).`).join('\n') +
        `\n\nمن صفحة كل موديل في الإدارة، افتحي «مسودات الفريق» واختاري «كابشن إنستجرام» أو «وصف صفحة الموديل» — المسودة بتنزل بتفاصيل الموديل الحقيقية، تراجعيها، واعتمديها فيتكتب الوصف على الصفحة فورًا (والاسترجاع متاح).`,
      facts: [
        { label: 'موديلات من غير وصف', value: String(b.stylesNoNoteCount) },
        { label: 'إجمالي الموديلات', value: String(b.stylesTotal) },
        { label: 'أول موديل', value: b.stylesNoNote[0] ? b.stylesNoNote[0].name : '—' },
      ],
      steps: [
        'افتحي صفحة كل موديل ناقص من القايمة فوق.',
        'اطلبي مسودة وصف من أزرار المسودات جوة صفحة الموديل.',
        'راجعي النص واعتمديه — الوصف يتكتب على الموقع فورًا.',
      ],
    });
  }

  if (b.noDepositCount > 0) {
    T.push({
      topic: 'no_deposit',
      title: `طلبات بدون عربون — ${b.noDepositCount} طلب تنفيذه واقف`,
      body:
        `أنا فهمي، ودي أهم حاجة في ترتيب النهاردة بعد المتأخرات.\n\n` +
        `في ${b.noDepositCount} طلب مسجّل من غير أي عربون أو دفعة. القاعدة عندنا إن التنفيذ يبدأ بالعربون — فالطلبات دي واقفة في مكانها ومحتاجة مكالمة واحدة بتحسمها.\n\n` +
        `الطلبات:\n` +
        b.noDeposit.map(o => `• طلب ${o.code} — ${o.name} — المرحلة: ${o.stage}.`).join('\n') +
        `\n\nكلمي كل عميلة بأسلوب لطيف: «الطلب اتسجل ومستنى العربون عشان نبدأ التنفيذ فورًا». أول ما الدفعة تتم، سجّليها من صفحة الطلب والشغل يبدأ على طول.`,
      facts: [
        { label: 'طلبات بدون عربون', value: String(b.noDepositCount) },
        { label: 'أول طلب', value: b.noDeposit[0] ? b.noDeposit[0].code : '—' },
      ],
      steps: [
        'اتصلي على كل عميلة وأكدي معاها الطلب.',
        'سجّلي العربون من صفحة الطلب أول ما يتحول.',
        'اللي مش حاسمة معاها، اعملي ليها تذكير بعد يومين.',
      ],
    });
  }

  if (b.deliveredRecent > 0) {
    T.push({
      topic: 'care_reviews',
      title: `فكرة تسويق مجانية: ${b.deliveredRecent} عميلة استلمت آخر أسبوعين — اطلبي منهم تقييم وصور`,
      body:
        `أنا فهمي بتاع التسويق، ودي أرخص وأقوى فكرة إعلانية عندك.\n\n` +
        `آخر أسبوعين ${b.deliveredRecent} عميلة استلموا طلباتهم. العميلة اللي لسه مبسوطة من التسليم بترد بسرعة، وتقييمها وصورتها على الموديل بتسوّق لك من غير ما تدفعي جنيه.\n\n` +
        `الفكرة بالخطوات: ابعتيلهم رسالة شكر قصيرة، اطلبي منهم تقييم للموديل على الموقع، ولو بعتت صورة للقطعة عليها اطلبي موافقتها تنزليها كصورة للعميلة على صفحة الموديل. بعد أسبوع هتلاقي صفحات الموديل أقوى والثقة أعلى.\n\n` +
        `ولو عايزة أثر أسرع: انزلي الصور والتقييمات دي كمحتوى ستوري/بوست بالاسم بتاع الموديل.`,
      facts: [
        { label: 'عميلات استلموا آخر أسبوعين', value: String(b.deliveredRecent) },
      ],
      steps: [
        'ابعتيلي كل عميلة استلمت رسالة شكر + طلب تقييم.',
        'خزّني صور العميلات الجديدة على صفحة الموديل.',
        'اعملي بوست/ستوري يجمع التقييمات والصور.',
      ],
    });
  }

  if (b.weekOrders > 0 && b.topChannel) {
    T.push({
      topic: 'weekly_channel',
      title: `فكرة أسبوعية: ${b.weekOrders} طلب جديد الأسبوع ده — الأغلبية جهنا من ${CHANNEL_AR[b.topChannel.channel] || b.topChannel.channel}`,
      body:
        `أنا فهمي، ودي قراءة سريعة لأرقام الأسبوع.\n\n` +
        `الأسبوع ده دخل ${b.weekOrders} طلب جديد، وأكتر قناة جابت طلبات هي ${CHANNEL_AR[b.topChannel.channel] || b.topChannel.channel} (${b.topChannel.n} طلب). لما قناة بتشتغل كده، المنطقي إنك تزودي حضورك فيها.\n\n` +
        `اقتراحي العملي: افتحي صفحات أحدث موديلاتك، اطلبي لكل واحد بوست/ريل جاهز من أزرار المسودات، وعدّلي النص بصوتك وانزليه على ${CHANNEL_AR[b.topChannel.channel] || b.topChannel.channel} المده ده. كرّريها كل أسبوع بنفس الموعد عشان الجمهور يتعود.`,
      facts: [
        { label: 'طلبات الأسبوع', value: String(b.weekOrders) },
        { label: 'أقوى قناة', value: CHANNEL_AR[b.topChannel.channel] || b.topChannel.channel },
        { label: 'طلبات القناة دي', value: String(b.topChannel.n) },
      ],
      steps: [
        'اطلبي مسودة بوست/ريل لكل موديل جديد من صفحته.',
        'راجعي النص وانزليه على القناة الأقوى.',
        'كرري الجدولة أسبوعيًا بنفس الموعد.',
      ],
    });
  }

  // seasonal angle — the REAL season from the date, never invented
  if (b.seasonAr && b.seasonAr.length > 8) {
    T.push({
      topic: 'season_push',
      title: `حملة الموسم: ${b.seasonAr} — انتخبي ٣ موديلات وابني عليهم الأسبوع ده`,
      body:
        `أنا فهمي، الموسم الحالي (${b.seasonAr}) بيحدّد نص المحتوى من غير ما نخترع حاجة.\n\n` +
        `العميلات دلوقتي بيدوّروا على فستان المناسبة بتاع الموسم، ولو محتواك بيغيّر كل يوم من غير رسالة ثابتة، الصفحة بتبقى مشوّشة في دماغهم.\n\n` +
        `الخطة: اختاري ٣ موديلات من عندك الأقرب للموسم (الألوان والقصات اللي بتتباع في الفترة دي)، وكرّري عليهم نفس الرسالة الأسبوع ده: بوست تشكيلة، ستوري مقاسات، وريل حركة القماش. نفس الرسالة ٣ مرات بتغلب رسالة جديدة كل يوم.\n\n` +
        `اختاري الموديلات من صفحتها في الإدارة واطلبي مسودة البوست منها، وانزلي بنفس توقيت الأسبوع اللي فات عشان الجمهور يتعود.`,
      facts: [
        { label: 'الموسم الحالي', value: b.seasonAr },
        { label: 'موديلات نشطة', value: String(b.stylesTotal) },
      ],
      steps: [
        'اختاري ٣ موديلات من الموديلات النشطة الأقرب لرسالة الموسم.',
        'اطلبي لكل موديل مسودة بوست وراجعيها وعدّليها بصوتك.',
        'انزليهم على نفس أيام وتوقيتات الأسبوع اللي فات (تكرار مقصود).',
      ],
    });
  }

  // channel-gap angle: the LEAST-used real channel this week — real aggregates only
  if (Array.isArray(b.channels) && b.channels.length >= 2) {
    const sorted = b.channels.slice().sort((x, y) => Number(x.n || x.orders || 0) - Number(y.n || y.orders || 0));
    const gap = sorted[0];
    const gapName = CHANNEL_AR[gap.channel] || gap.channel;
    const gapN = Number(gap.n || gap.orders || 0);
    T.push({
      topic: 'channel_gap',
      title: `قناة مهملة: ${gapName} — ${gapN} طلب الأسبوع ده فين فرصة`,
      body:
        `أنا فهمي، ودي قراءة لقناة لسه مش مستغلة زي ما هو.\n\n` +
        `آخر أسبوع: ${CHANNEL_AR[sorted[sorted.length - 1].channel] || sorted[sorted.length - 1].channel} جابت أكتر طلب، و${gapName} وقفت عند ${gapN} طلب بس. القناة الأقل نشاطًا مش فاشلة — هي الأرخص للتجربة: مفيش زحمة عليها ونفس المحتوى بيوصل لجمهور مختلف.\n\n` +
        `الخطة: خصّصي ${gapName} ٣ نشرات هذا الأسبوع بس (بوست + ستوري + ريل قصير)، بنفس موديلاتك المثبتة من غير محتوى جديد معقّد، واقفي بعد أسبوع وقارني النتيجة بالأرقام. لو مفيش أي حركة بعد ٣ نشرات، نوقّفها ونرجّع التركيز على القناة الأقوى.\n\n` +
        `المحتوى جاهز من أزرار المسودات في صفحة كل موديل — محتاجة بس المراجعة والنشر بإيدك.`,
      facts: [
        { label: 'الأقل نشاطًا', value: gapName },
        { label: 'طلباتها آخر أسبوع', value: String(gapN) },
        { label: 'الأقوى', value: CHANNEL_AR[sorted[sorted.length - 1].channel] || sorted[sorted.length - 1].channel },
      ],
      steps: [
        'جهّزي ٣ نشرات لـ ' + gapName + ' من مسودات الموديلات المثبتة.',
        'انزليهم على مدى أسبوع بتوقيت ثابت.',
        'بعد الأسبوع قارني الأرقام وقرري: نطوّرها ولا نركّز على الأقوى.',
      ],
    });
  }

  // evergreen fallback: still real data (latest active styles), never invented
  const newest = all(`SELECT id, name FROM styles WHERE type = 'made' AND active = 1 ORDER BY created_at DESC, id DESC LIMIT 3`, [])
    .map(s => ({ id: s.id, name: s.name }));
  T.push({
    topic: 'weekly_focus',
    title: `فكرة النهاردة: ركّزي التسويق على أحدث موديلاتك (${newest.map(s => s.name).join('، ')})`,
    body:
      `أنا فهمي بتاع التسويق. النهاردة البيانات هادية — مفيش متأخرات ولا نواقص عالقة — فأحسن استغلال لوقتك هو التسويق.\n\n` +
      `أحدث موديلات عندك دلوقتي: ${newest.map(s => `«${s.name}»`).join('، ')}. الموديل الجديد محتاج حضور: بوست يوضح تفاصيله وخامته ومقاساته، وريل قصير بيوريك حركة القماش.\n\n` +
      `من صفحة كل موديل اطلبي مسودة البوست أو خطة الريل، تراجعيها وعدّليها بصوتك، وانزليها. ولو صفحة الموديل نفسها ناقصها وصف، كمّلي الوصف الأول — هو اللي بيجيب الزيارات من جوجل.`,
    facts: [
      { label: 'أحدث موديلات', value: newest.map(s => s.name).join('، ') || '—' },
      { label: 'إجمالي الموديلات النشطة', value: String(b.stylesTotal) },
    ],
    steps: [
      'افتحي صفحة كل موديل من الأحدث.',
      'اطلبي مسودة بوست/ريل وراجعيها وانزليها.',
      'لو الوصف ناقص، اعتمدي مسودة الوصف الأول.',
    ],
  });
  return T;
}

/* The owner's vision (29.11): فهمي thinks like a FULL marketing team — a
   weekly plan rotating through six day-kinds (new dress design, single-channel
   campaign, post/reel content, market & competitor reading, operations,
   care & loyalty), each anchored to real system data + the AI's market
   knowledge, never invented numbers. */
const WEEK_PLAN = [
  { kind: 'design', label_ar: 'يوم تصميم فستان جديد',
    hint_ar: 'اقترح فستان جديد ينفذ النهاردة: القصة والهجرة اللونية والميزة التفريقية، مبني على أكثر الموديلات مبيعًا في top_styles والموسم الحالي في season.' },
  { kind: 'channel', label_ar: 'يوم حملة تسويق على قناة واحدة',
    hint_ar: 'اختار قناة واحدة من قنوات النظام الحقيقية في channels (الأعلى طلبات أو الأقل استغلالًا ووضّح ليه) وابنِ حملة كاملة لها: رسالة الحملة وتوقيتها وماذا نعرض فيها.' },
  { kind: 'content', label_ar: 'يوم بوست أو ريل جديد',
    hint_ar: 'اقترح بوست أو ريل جاهز للنشر اليوم: الفكرة، النص المقترح كاملًا، لقطة التصوير، وأفضل وقت نشر على القناة الأنسب.' },
  { kind: 'market', label_ar: 'يوم قراءة السوق والمنافسين',
    hint_ar: 'اقرأ السوق من خبرتك العامة في فساتين الطلب على المقاس في مصر: ما يقدمه المنافسون عمومًا، وكيف تتميز MAVI — من غير اختراع أرقام أو أسماء منافسين.' },
  { kind: 'ops', label_ar: 'يوم تشغيل وعمليات',
    hint_ar: 'ركّز على أرقام التشغيل الحقيقية (التأخير أو المقاسات الناقصة أو الجاهز للتسليم) وخطة تنفيذ عملية النهاردة.' },
  { kind: 'loyalty', label_ar: 'يوم عناية وولاء العميلات',
    hint_ar: 'فكرة عناية أو ولاء: دليل العناية بالفساتين بعد الاستلام، لمسة متابعة بعد التسليم، أو سبب يجعل العميلة تعود وتطلب مرة أخرى.' },
];
function dailySteer(day, recentTitles = [], recentTopics = [], recentPosts = []) {
  const dayNum = Math.floor(new Date(String(day) + 'T00:00:00Z').getTime() / 864e5);
  const slot = WEEK_PLAN[((dayNum % WEEK_PLAN.length) + WEEK_PLAN.length) % WEEK_PLAN.length];
  const avoid = (Array.isArray(recentTitles) ? recentTitles : [])
    .filter(t => typeof t === 'string' && t.trim().length > 0)
    .slice(0, 7);
  const topics = (Array.isArray(recentTopics) ? recentTopics : [])
    .filter(t => typeof t === 'string' && t.trim().length > 0)
    .slice(0, 7);
  /* the openers of the last 7 posts — the AI must never reuse them, so the
     feed stops reading like one template (owner complaint 09.12) */
  const avoidOpeners = (Array.isArray(recentPosts) ? recentPosts : [])
    .filter(p => typeof p === 'string' && p.trim().length > 0)
    .map(p => p.trim().split('\n')[0].slice(0, 70))
    .filter((v, i, a) => a.indexOf(v) === i)
    .slice(0, 7);
  return { kind: slot.kind, label: slot.label_ar, hint: slot.hint_ar, avoid, topics, avoidOpeners, style: postStyleForDay(day) };
}

/* Anti-repetition (owner complaint 09.12: «بيلف ويدور في نفس الحاجة»):
   the local rotation SKIPS every topic already used in the last 7 days, so a
   repeat can only happen when fewer than 7 topics qualify — and even then the
   title/counts differ. `recent` = topic keys of the previous 7 ideas. */
function buildIdeaForDay(day, recent = [], brief = null) {
  const b = brief || collectBrief();
  const topics = topicsFromBrief(b);
  const used = new Set((Array.isArray(recent) ? recent : []).filter(t => typeof t === 'string' && t));
  const fresh = topics.filter(t => !used.has(t.topic));
  const pool = fresh.length ? fresh : topics;
  // rotate deterministically so consecutive days differ when several topics qualify
  const dayNum = Math.floor(new Date(day + 'T00:00:00Z').getTime() / 864e5);
  return pool[dayNum % pool.length];
}

function todayKey() {
  return cairoDate(new Date().toISOString());
}

/* ---------- DAILY KIT (owner request 09.12): every idea ships with a
   ready-to-use IMAGE + POST + AD — «للاستخدام المباشر». Everything here is
   LOCAL, deterministic and PUBLIC-SAFE: no order codes, no customer names,
   no phones, no money from the system — only public style names, the real
   season, and the brand's own promises. The AI may override `ad` with its
   own (validated by normalizeAd); the image spec is always built here. ---------- */
const KIT_TAGS = '#MAVI #تفصيل_على_المقاس #فساتين_مصر';

function topicFamily(topic) {
  const t = String(topic || '');
  if (t === 'late_promises' || t === 'missing_measurements' || t === 'no_deposit') return 'ops';
  if (t === 'care_reviews') return 'care';
  if (t === 'ready_to_deliver') return 'delivery';
  if (t === 'pending_quotes') return 'custom';
  if (t === 'weekly_channel' || t === 'channel_gap') return 'channel';
  if (t === 'season_push') return 'season';
  return 'arrivals';
}

/* the family behind a stored row: real topic keys map directly; an AI idea
   (topic 'ai_research') has NO topic of its own — its subject lives in the
   copy it wrote (owner complaint 10.12: a CARE post shipped with a
   boutique-window photo and a bestsellers headline), so the idea's own TEXT
   decides the family first and the day's plan kind is only the fallback. */
const PLAN_FAMILY = { ops: 'ops', loyalty: 'care', channel: 'channel', design: 'arrivals', content: 'arrivals', market: 'arrivals' };
/* ordered signals: the most kit-specific subject wins — a campaign post
   ABOUT garment care must read as care even though every plan mentions
   فيسبوك/حملة (channel words appear in almost every AI plan) */
const TEXT_FAMILY_SIGNALS = [
  ['care', /عناية|بطاقة العناية|رش العطر|علقي الفستان|بعد الاستلام|غسيل|احفظيه|العناية بالفستان/],
  ['delivery', /موعد التسليم|تسليم|توصيل|شحن|استلمت/],
  ['custom', /تصميمك|تصميم خاص|ابعتيلنا تصميم|ابعتي التصميم|من رسمة|صورة تصميم/],
  ['season', /موسم|شتا|صيف|رمضان|أعياد|مناسبة كبيرة|جوازات/],
  ['arrivals', /وصل حديثًا|وصل جديد|أحدث|تشكيلة جديدة|قطع جديدة|جديد MAVI/],
  ['ops', /طلبات متأخرة|مخزون|فواتير|عمليات|متأخرة عن الموعد/],
  ['channel', /فيسبوك|إنستجرام|حملة|ترويج|قناة|محتوى|إعلان مدفوع/],
];
function familyFromText(row) {
  if (!row) return null;
  let steps = [];
  try { steps = JSON.parse(row.steps_json || '[]'); } catch (_) { steps = []; }
  const title = String(row.title_ar || '');
  const body = [row.post_ar, row.body_ar, row.analysis_ar, (Array.isArray(steps) ? steps : []).join(' ')]
    .filter(Boolean).join(' ');
  // the TITLE states the idea's subject and decides first — the body only
  // fills in when the title is neutral (a care paragraph inside a
  // winter-styling campaign must not drag the whole kit to care)
  for (const [fam, re] of TEXT_FAMILY_SIGNALS) if (re.test(title)) return fam;
  if (!body) return null;
  for (const [fam, re] of TEXT_FAMILY_SIGNALS) if (re.test(body)) return fam;
  return null;
}
function familyFor(row) {
  const t = row && row.topic;
  if (t && t !== 'ai_research') return topicFamily(t);
  return familyFromText(row) || PLAN_FAMILY[(row && row.plan_kind) || ''] || 'arrivals';
}

/* public-safe headline variants per angle — picked by day number so two days
   on the same angle still read differently (anti-repetition at creative level) */
const AD_HEADLINES = {
  ops: ['فصّلي على مقاسك — موعد واضح وتسليم في وقته', 'موعدك مكتوب ومقاسك بالسنتيمتر — توصيل لكل مصر'],
  care: ['صورتك أحسن إعلان — وشكِ على صفحة الموديل', 'جربي MAVI وشاركينا الصورة — العميلات بيثقوا في بعض'],
  delivery: ['قطعة جاهزة ومستنية صاحبتها — توصيل لكل مصر', 'اختاري فستانك والباقي علينا — تنفيذ سريع وتوصيل'],
  custom: ['تصميمك الخاص — من الصورة لفستان على مقاسك', 'ابعتيلنا تصميمك ونحوّله لفستان بالسنتيمتر'],
  channel: ['الأكثر طلبًا من MAVI — على مقاسك بالسنتيمتر', 'القطع اللي بتتخطى أكتر — اطلبيها على مقاسك'],
  season: ['فستان المناسبة على مقاسك — الموسم ده', 'الموسم بدأ — اختاري فستانك من تشكيلة MAVI'],
  arrivals: ['جديد MAVI — تفصيل على المقاس وتوصيل لكل مصر', 'وصل حديثًا — فساتين على مقاسك بالسنتيمتر'],
};
const AD_AUDIENCE = {
  ops: 'العميلات اللي طلبوا قبل كده — واتساب وصفحة فيسبوك، مصر كلها',
  care: 'العميلات اللي استلموا آخر ٦٠ يوم — إنستجرام وواتساب',
  delivery: 'مهتمي الفساتين الجاهزة والتسليم السريع — ٢٥–٤٥ سنة، مصر',
  custom: 'العميلات اللي بيبعتوا تصاميم وصور — إنستجرام وواتساب',
  channel: 'جمهور أعلى قناة طلباتًا الأسبوع ده + مشابهين ليها',
  season: 'الباحثات عن فساتين المناسبات والجوازات الموسم ده — مصر كلها',
  arrivals: 'الجمهور الحالي + مشابهين ليهم على إنستجرام — ٢١–٤٠ سنة',
};
const AD_OBJECTIVE = {
  ops: 'رسائل واتساب مباشرة وتأكيد مواعيد التسليم',
  care: 'تفاعل وصور عميلات وزيادة التقييمات',
  delivery: 'زيارات المتجر ورسائل واتساب',
  custom: 'رسائل واتساب بصور التصاميم',
  channel: 'زيارات المتجر من القناة الأقل نشاطًا',
  season: 'وعي بالتشكيلة الموسمية وزيارات المتجر',
  arrivals: 'زيارات المتجر ومشاهدات الموديلات الجديدة',
};

function kitStyleNames(limit = 3) {
  return all(`SELECT name FROM styles WHERE type = 'made' AND active = 1 ORDER BY created_at DESC, id DESC LIMIT ?`, [limit])
    .map(s => s.name);
}
function kitTopSoldNames(limit = 2) {
  return all(
    `SELECT s.name FROM order_items oi JOIN styles s ON s.id = oi.style_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.status != 'cancelled' AND s.active = 1 AND s.type = 'made'
     GROUP BY oi.style_id ORDER BY SUM(oi.qty) DESC, s.id LIMIT ?`, [limit]
  ).map(x => x.name);
}
/* the creative hero style: the top-selling made style, else the newest —
   both are REAL catalogue entries (never invented) */
let CREATIVE_STYLE;
function topStyleForCreative() {
  if (CREATIVE_STYLE !== undefined) return CREATIVE_STYLE;
  CREATIVE_STYLE = get(
    `SELECT s.id, s.name FROM order_items oi JOIN styles s ON s.id = oi.style_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.status != 'cancelled' AND s.active = 1 AND s.type = 'made'
     GROUP BY oi.style_id ORDER BY SUM(oi.qty) DESC, s.id LIMIT 1`
  ) || get(`SELECT id, name FROM styles WHERE active = 1 AND type = 'made' ORDER BY created_at DESC, id DESC LIMIT 1`)
    || null;
  return CREATIVE_STYLE;
}
/* The creative photo is GENERATED (src/creative-image.js): one real photo per
   day, same-origin, keyless. The catalogue photo stays where a REAL product
   picture is required (outreach/social cards below) — never invented there. */

/* ---------- VOICE VARIETY (owner complaint 09.12 «باين إنه بيفكر بنفس
   الطريقة»): every day rotates a different STYLE — its own openers, own
   closers, own emoji discipline, plus two body variants per family and two
   list variants. Eight styles with a stride of 3 never repeat on consecutive
   days; the same style object rides in dailySteer → steer.style so the AI
   writes in that voice too, and steer.avoidOpeners blocks reusing the openers
   of the last 7 posts. ---------- */
const POST_STYLES = [
  { key: 'question', label_ar: 'سؤال مباشر وردّ سريع',
    rules: 'افتتاحية سؤال قصير للعميلة يليه جواب مباشر في سطرين — بلا مقدمات وبلا فقرات، والإجابة نفسها هي القيمة. ممنوع سؤال ختامي تاني.',
    emo: 'none',
    openers: [
      'إيه الفرق الحقيقي بين فستان جاهز وفستان على مقاسك بالسنتيمتر؟',
      'لو قِستِ مرة واحدة صح، هتحبي كل حاجة تتفصّل كده — عارفة ليه؟',
    ],
    closers: [
      'جربي التفصيل بنفسك: [رابط المتجر]',
      'اختاري من التشكيلة: [رابط المتجر]',
    ] },
  { key: 'tip', label_ar: 'نصيحة من الورشة',
    rules: 'ابدأ بنصيحة عملية حقيقية (مقاس، خامة، عناية، موعد) كأنك بتشاركي خبرة — بلا سؤال افتتاحي وبلا كلام مكرر.',
    emo: 'opener',
    openers: [
      'نصيحة صغيرة بتفرّق كتير قبل موعد المناسبة:',
      'قبل ما تختاري فستان المناسبة، خدي بالك من حاجة واحدة:',
    ],
    closers: [
      'كل تفاصيل التشكيلة هنا: [رابط المتجر]',
      'التوصيلة دايماً معاكِ: [رابط المتجر]',
    ] },
  { key: 'list', label_ar: 'تلات نقط سريعة',
    rules: 'قائمة من تلات نقط قصيرة، كل نقطة سطر واحد بس، بلا فقرات وبلا سؤال ختامي وبلا مقدمات.',
    emo: 'closer',
    openers: ['تلات حاجات بتفصّل فرق الفستان:', 'ملخّص سريع قبل ما تقرري:'],
    closers: ['شوفي التفاصيل: [رابط المتجر]', 'التشكيلة كاملة هنا: [رابط المتجر]'] },
  { key: 'behind', label_ar: 'من داخل الورشة',
    rules: 'مشهد قصير من شغل الورشة (قص، تجربة، تسليم) بلغة بسيطة وواقع مش مخترع — ممنوع أسماء عميلات أو قصص مختلقة.',
    emo: 'both',
    openers: ['من ورشتنا النهاردة:', 'شغل الورشة النهاردة بدأ بكام قطعة:'],
    closers: ['اللي بينزل من الورشة كل يوم هنا: [رابط المتجر]', 'شوفي آخر الشغل: [رابط المتجر]'] },
  { key: 'honest', label_ar: 'كلام صريح عن المواعيد',
    rules: 'جملة افتتاحية قوية صريحة عن وعد المواعيد والتفصيل بلا زخرفة، وإغلاق هادئ بلا ضغط.',
    emo: 'none',
    openers: ['موعد التسليم عندنا مكتوب مش تقديري.', 'كل قطعة ليها ميعاد — والميعاد ده متفق عليه قبل ما نقص أول قطعة.'],
    closers: ['تفاصيل الطلب والمواعيد: [رابط المتجر]', 'اعرفي خطواتنا كاملة: [رابط المتجر]'] },
  { key: 'invite', label_ar: 'دعوة هادية للتجربة',
    rules: 'دعوة بسيطة لتجربة التفصيل بنبرة ودية بلا ضغط — سؤال ختامي واحد بس لو احتجت.',
    emo: 'closer',
    openers: ['لو عندك تصميم في دماغك، ابعتيلنا صورته.', 'فكرة بسيطة: جيبي أي صورة عجبتك، وإحنا نحولها لفستان على مقاسك.'],
    closers: ['ابعتيلنا تصميمك وابدي: [رابط المتجر]', 'ابدئي من هنا: [رابط المتجر]'] },
  { key: 'truth', label_ar: 'حقيقة عن المقاس',
    rules: 'حقيقة واحدة عن الفرق بين المقاس الجاهز والمقاس بالسنتيمتر بأسلوب كلام مباشر — بلا عروض وبلا أسعار.',
    emo: 'none',
    openers: ['المقاس اللي في الجدول مش زي المقاس اللي على جسمك.', 'كل ست بتشتري فستان بالمقاس بتفهم الفرق بعد أول تجربة.'],
    closers: ['سجّلي مقاسك مرة واحدة ويفضل معاكِ: [رابط المتجر]', 'دورة المقاسات هنا: [رابط المتجر]'] },
  { key: 'care', label_ar: 'عناية بعد الاستلام',
    rules: 'نصيحة عناية بالفستان بعد الاستلام مع لمسة اهتمام إنسانية — بلا عروض وبلا أسعار وبلا أسئلة كتير.',
    emo: 'opener',
    openers: ['بعد الاستلام، الفستان محتاج عناية بسيطة عشان يفضل زي ما هو.', 'أول حاجة بعد التسليم: اعلقي الفستان على شماعة واسعة.'],
    closers: ['كل اللي يخص فستانك هنا: [رابط المتجر]', 'وإذا حبيتي تشاركي تجربتك: [رابط المتجر]'] },
];
function postStyleForDay(day) {
  const dayNum = Math.floor(new Date(String(day) + 'T00:00:00Z').getTime() / 864e5);
  return POST_STYLES[(((dayNum * 3) % POST_STYLES.length) + POST_STYLES.length) % POST_STYLES.length];
}
const EMO_POOL = ['✨', '🧵', '🌿', '📌'];
const EMO_END = ['🤍', '💐', '🌿', '✨'];

/* the ready post — composed fresh each day: STYLE voice + family body + day
   variant. PUBLIC copy only (style names + brand promises), with the
   [رابط المتجر] placeholder officeCopyFahmyPost turns into the live link */
const LOCAL_BODY = {
  ops: [
    () => 'بنبدأ القص بعد المقاسات والعربون، وبنسلّمك في الميعاد اللي اتفقنا عليه — ولو ظرف غيّر الموعد بنكلّمك أول بأول وبنوصّل في أقرب وقت.',
    () => 'كل طلب عندنا ليها خطوات مكتوبة: مقاسات، تجربة، تنفيذ، تسليم — وبتوصلك تحديثات في كل خطوة لحد ما الفستان يوصلك.',
  ],
  care: [
    () => 'لو استلمتِ طلبك: صوّريه وابعتيلنا الصورة — أحلى صور العميلات بتتعرض باسمك على صفحة الموديل.',
    () => 'رأيك بعد الاستلام بيساعد عميلة تانية تختار بثقة — لو حبيتي تقيّمي التجربة، صفحتنا مستنياكِ.',
  ],
  delivery: [
    (d) => `قطع MAVI الجاهزة بتوصلك بأسرع وقت — اختاري فستانك وثبّتي مقاسك والباقي علينا.\n${d.L.slice(0, 2).join(' · ')} دلوقتي في المتجر.`,
    (d) => `فيه قطع جاهزة مستنية صاحبتها: ${d.L.slice(0, 2).join(' · ')} — تجربة سريعة وتوصيل لكل مصر.`,
  ],
  custom: [
    () => 'ابعتيلنا الصورة أو الرسمة — بنحوّله لفستان على مقاسك بالسنتيمتر، بالتفاصيل اللي اتفقنا عليها خطوة بخطوة.',
    () => 'من الفكرة للتنفيذ: بنتناقش معاكِ في كل تفصيلة — القصة، الخامة، الطول — قبل ما نقصّ أول قطعة.',
  ],
  channel: [
    (d) => `الأكثر طلبًا دلوقتي من MAVI: ${(d.sold.length ? d.sold : d.L).join(' و')}\nمتوفر للتفصيل على مقاسك من كتالوجنا.`,
    (d) => `القطع اللي بتتخطى أكتر: ${(d.sold.length ? d.sold : d.L).join(' و')} — كلها تتفصّل على مقاسك بالسنتيمتر وتوصيل لكل مصر.`,
  ],
  season: [
    (d) => `${d.season} — الموسم اللي بيبدأ فيه اختيار فستان المناسبة.\nجديد MAVI: ${d.L.join(' · ')}.`,
    (d) => `مع ${d.season}: تشكيلة فساتين المناسبات على المقاس — ${d.L.join(' · ')}.`,
  ],
  arrivals: [
    (d) => `جديد MAVI: ${d.L.join(' · ')}\nكل قطعة بتتفصّل على مقاسك بالسنتيمتر — من صورة تصميمك أو كتالوجنا — وتوصيل لكل مصر.`,
    (d) => `وصل حديثًا للمتجر: ${d.L.join(' · ')}\nتفاصيل كل موديل وخامته ومقاساته على صفحته.`,
  ],
};
const LIST_BODY = {
  ops: () => ['مقاسات مكتوبة قبل ما نقص', 'موعد تسليم متفق عليه مش تقديري', 'تحديثات في كل خطوة لحد التسليم'],
  care: () => ['صوّري طلبك وابعتيلينا الصورة', 'صورتك بتتعرض باسمك على صفحة الموديل', 'رأيك بيساعد عميلة تانية تختار'],
  delivery: (d) => [`${d.L.slice(0, 2).join(' و')} جاهزة دلوقتي`, 'تجربة سريعة وتوصيل لكل مصر', 'ثبّتي مقاسك والباقي علينا'],
  custom: () => ['ابعتيلنا الصورة أو الرسمة', 'نحوّلها لفستان على مقاسك خطوة بخطوة', 'تفصيل بعد المقاس والتجربة'],
  channel: (d) => [`الأكثر طلبًا: ${(d.sold.length ? d.sold : d.L).join(' و')}`, 'متوفر للتفصيل من كتالوجنا', 'توصيل لكل مصر'],
  season: (d) => [`${d.season} — موسم المناسبات بدأ`, `جديد MAVI: ${d.L.join(' · ')}`, 'فصّلي على مقاسك بالسنتيمتر'],
  arrivals: (d) => [`وصل حديثًا: ${d.L.join(' · ')}`, 'كل موديل بتفاصيله وخامته على صفحته', 'تفصيل على مقاسك بالسنتيمتر'],
};
function buildLocalPost(row) {
  const day = (row && row.day) || todayKey();
  const dayNum = Math.floor(new Date(day + 'T00:00:00Z').getTime() / 864e5);
  const fam = familyFor(row);
  const style = postStyleForDay(day);
  const names = kitStyleNames(3);
  const sold = kitTopSoldNames(2);
  const season = seasonArFor(cairoDate(new Date().toISOString()));
  const d = { L: names.length ? names : ['موديلات MAVI'], sold, season };
  const body = style.key === 'list'
    ? (LIST_BODY[fam] || LIST_BODY.arrivals)(d).map(t => '• ' + t).join('\n')
    : (LOCAL_BODY[fam] || LOCAL_BODY.arrivals)[dayNum % 2](d);
  const opener = style.openers[dayNum % style.openers.length];
  const closer = style.closers[dayNum % style.closers.length];
  let head = opener;
  let tail = closer;
  if (style.emo === 'opener' || style.emo === 'both') head = EMO_POOL[dayNum % EMO_POOL.length] + ' ' + opener;
  if (style.emo === 'closer' || style.emo === 'both') tail = closer + ' ' + EMO_END[dayNum % EMO_END.length];
  return `${head}\n${body}\n${tail}\n\n${KIT_TAGS}`;
}

/* the ready AD — full details for direct use: headline, primary text,
   audience, placement, objective, CTA, budget & duration (a RECOMMENDATION
   she approves — nothing is ever spent or published automatically) */
function buildLocalAd(row) {
  const fam = familyFor(row);
  const post = String((row && row.post_ar) || '');
  const text = post.replace(/\n*#MAVI[\s\S]*$/, '').trim();
  if (!text) return null;
  const dayNum = Math.floor(new Date(String((row && row.day) || todayKey()) + 'T00:00:00Z').getTime() / 864e5);
  const variants = AD_HEADLINES[fam] || AD_HEADLINES.arrivals;
  const headline = variants[((dayNum % variants.length) + variants.length) % variants.length];
  const budget = 50, days = 3;
  return {
    headline,
    primary_text: text.slice(0, 700),
    audience: AD_AUDIENCE[fam] || AD_AUDIENCE.arrivals,
    placement: 'فيسبوك وإنستجرام — فيد وستوري',
    objective: AD_OBJECTIVE[fam] || AD_OBJECTIVE.arrivals,
    cta: (fam === 'ops' || fam === 'custom') ? 'كلمينا على واتساب' : 'اطلبي الآن',
    budget_egp: budget,
    duration_days: days,
    total_egp: budget * days,
    tips: [
      'شغّلي الإعلان ٣ أيام بنفس المحتوى قبل ما تغيّريه — التغيير المبكر بيلخبط قراءة النتيجة.',
      'ابدئي بمصر كلها يومين، وبعدين ضيّقي الاستهداف على المناطق اللي بترد أكتر.',
      'أول ما توصل رسالة أو طلب، ردّي في نفس اليوم — الرد السبيط هو اللي بيحوّل الإعلان لطلب.',
    ],
  };
}

function normalizeAd(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');
  const headline = s(raw.headline, 120);
  const primary_text = s(raw.primary_text, 700);
  if (headline.length < 8 || primary_text.length < 40) return null;
  const n = (v, lo, hi, dflt) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? Math.round(x) : dflt; };
  const budget = n(raw.budget_egp, 10, 5000, 50);
  const duration = n(raw.duration_days, 1, 30, 3);
  const tips = Array.isArray(raw.tips)
    ? raw.tips.filter(x => typeof x === 'string' && x.trim().length > 5).slice(0, 4).map(x => x.trim().slice(0, 180))
    : [];
  return {
    headline,
    primary_text,
    audience: s(raw.audience, 180) || 'العميلات المهتمات بفساتين التفصيل على المقاس في مصر',
    placement: s(raw.placement, 90) || 'فيسبوك وإنستجرام — فيد وستوري',
    objective: s(raw.objective, 90) || 'زيارات المتجر ورسائل واتساب',
    cta: s(raw.cta, 60) || 'اطلبي الآن',
    budget_egp: budget,
    duration_days: duration,
    total_egp: budget * duration,
    tips,
  };
}

function normalizeImageSpec(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');
  const headline = s(raw.headline, 90);
  if (headline.length < 6) return null;
  const dayStr = s(raw.day, 10);
  const dayNum = /^\d{4}-\d{2}-\d{2}$/.test(dayStr)
    ? Math.floor(new Date(dayStr + 'T00:00:00Z').getTime() / 864e5) : 0;
  const ni = (v, n, dflt) => { const x = Number(v); return Number.isInteger(x) && x >= 0 && x < n ? x : dflt; };
  return {
    headline,
    subline: s(raw.subline, 120) || 'تفصيل على مقاسك — توصيل لكل مصر',
    product_name: s(raw.product_name, 60),
    image_url: (() => {
      const u = s(raw.image_url, 300);
      if (u) return u;
      return /^\d{4}-\d{2}-\d{2}$/.test(dayStr) ? creativeImageUrl(dayStr) : '/brand/og-cover.jpg';
    })(),
    link_url: s(raw.link_url, 300) || '/store/',
    day: dayStr,
    /* variety at CREATIVE level (owner complaint «الصورة نفسها كل يوم»):
       four layouts + three on-brand themes, both rotated by day so no two
       consecutive days share a composition; old stored specs get rebuilt */
    layout: ni(raw.layout, 4, ((dayNum * 3) % 4 + 4) % 4),
    theme: ni(raw.theme, 3, (((dayNum * 2 + 1) % 3) + 3) % 3),
    kicker: s(raw.kicker, 60) || IMAGE_KICKERS[((dayNum % IMAGE_KICKERS.length) + IMAGE_KICKERS.length) % IMAGE_KICKERS.length],
    footer: s(raw.footer, 100) || IMAGE_FOOTERS[((dayNum % IMAGE_FOOTERS.length) + IMAGE_FOOTERS.length) % IMAGE_FOOTERS.length],
  };
}

/* creative copy pools — deliberately DIFFERENT from AD_HEADLINES so the image
   never repeats the ad's headline word for word (they sit side by side) */
const IMAGE_HEADLINES = {
  ops: ['القص بيبدأ بعد المقاسات والموعد', 'خيط بخيط لحد ما يوصلك الفستان'],
  care: ['بعد الاستلام، العناية بسيطة وتكفي', 'صورتك تبقى جزء من صفحة الموديل'],
  delivery: ['جاهزة ومستنية صاحبتها دلوقتي', 'باقي التفاصيل علينا'],
  custom: ['من رسمة لفستان على مقاسك', 'ابعتي التصميم ونبدأ بالقص'],
  channel: ['الأكثر طلبًا هذا الأسبوع', 'القطع اللي بتجي أكتر'],
  season: ['موسم المناسبات بدأ', 'فصّلي فستان المناسبة'],
  arrivals: ['جديد MAVI على المقاس', 'وصل حديثًا للمتجر'],
};
const IMAGE_KICKERS = ['MAVI · تفصيل على المقاس', 'من ورشة MAVI', 'MAVI ATELIER', 'فصّلي مع MAVI'];
const IMAGE_FOOTERS = [
  'تفصيل على المقاس · توصيل لكل مصر 🇪🇬',
  'كل قطعة بتتخيّط على مقاسك · توصيل لكل مصر',
  'مقاسك بالسنتيمتر · موعدك مكتوب · توصيل لكل مصر',
];

/* the image spec the browser draws on canvas. The PHOTO is a real generated
   image (one per day, src/creative-image.js) served same-origin; the renderer
   overlays today's headline/kicker/footer on top of it. */
function buildImageSpecForIdea(row) {
  const fam = familyFor(row);
  const style = topStyleForCreative();
  const day = String((row && row.day) || todayKey());
  const dayNum = Math.floor(new Date(day + 'T00:00:00Z').getTime() / 864e5);
  const variants = IMAGE_HEADLINES[fam] || IMAGE_HEADLINES.arrivals;
  const headline = variants[((dayNum * 3) % variants.length + variants.length) % variants.length];
  return normalizeImageSpec({
    headline,
    subline: style ? `${style.name} — تفصيل على مقاسك وتوصيل لكل مصر` : 'تفصيل على مقاسك — توصيل لكل مصر',
    product_name: style ? style.name : '',
    image_url: creativeImageUrl(day),
    link_url: style ? `/store/product/${encodeURIComponent(style.id)}` : '/store/',
    day,
  });
}

/* HEAL (owner complaint 10.12 «الصور بردو بيطلع غلط… مفيش توليد صور»): any
   stored spec that still points at the static brand card (everything saved
   before real generation existed) is rebuilt here, once, without touching the
   idea, the post or the ad — the owner sees a generated photo the same day
   the code ships. */
function healCreativeSpec(row) {
  if (!row) return null;
  try {
    const raw = JSON.parse(row.image_spec_json || '{}');
    if (raw && typeof raw === 'object' && Number.isInteger(raw.layout) &&
        typeof raw.image_url === 'string' && raw.image_url.startsWith(CREATIVE_PREFIX) &&
        normalizeImageSpec(raw)) return row;
  } catch (_) { /* rebuild below */ }
  const img = buildImageSpecForIdea(row);
  if (!img) return row;
  run('UPDATE fahmy_ideas SET image_spec_json = ? WHERE day = ?', JSON.stringify(img), row.day);
  return get('SELECT * FROM fahmy_ideas WHERE day = ?', row.day) || row;
}

function rowToIdea(row) {
  if (!row) return null;
  let facts = [], steps = [];
  try { facts = JSON.parse(row.facts_json || '[]'); } catch (_) {}
  try { steps = JSON.parse(row.steps_json || '[]'); } catch (_) {}
  let execMarks = [];
  try { execMarks = JSON.parse(row.exec_steps_json || '[]'); } catch (_) {}
  if (!Array.isArray(execMarks)) execMarks = [];
  let ad = null;
  try { ad = normalizeAd(JSON.parse(row.ad_json || '{}')); } catch (_) { ad = null; }
  if (!ad) ad = buildLocalAd(row);
  let image_spec = null;
  try {
    const rawSpec = JSON.parse(row.image_spec_json || '{}');
    // a spec saved before the layout/theme era is rebuilt, so the owner's
    // creative gets the new compositions the same day the code ships
    if (rawSpec && typeof rawSpec === 'object' && Number.isInteger(rawSpec.layout)) image_spec = normalizeImageSpec(rawSpec);
  } catch (_) { image_spec = null; }
  if (!image_spec) image_spec = buildImageSpecForIdea(row);
  /* the photo URL is a pure function of the day's file on disk — always
     re-version it on read, so the CDN never keeps serving a stale
     (pre-Qwen-upgrade) photo under the old URL */
  if (image_spec && typeof image_spec.image_url === 'string' && image_spec.image_url.startsWith(CREATIVE_PREFIX)) {
    image_spec.image_url = creativeImageUrl(row.day);
  }
  return {
    id: row.id,
    day: row.day,
    topic: row.topic,
    title_ar: row.title_ar,
    body_ar: row.body_ar,
    facts,
    steps,
    exec_state: row.exec_state || '',
    exec_marks: execMarks,
    exec_done: execMarks.filter(Boolean).length,
    source: row.source,
    ai_model: row.ai_model || '',
    plan_kind: row.plan_kind || '',
    analysis_ar: row.analysis_ar || '',
    measure_ar: row.measure_ar || '',
    post_ar: row.post_ar || '',
    ad,
    image_spec,
    is_new: !!row.is_new,
    created_at: row.created_at,
    read_at: row.read_at || null,
  };
}

/* ---------- AI-first engine (owner decision 26.11: «المشغل الأساسي بتاع
   فهمي يكون الذكاء الاصطناعي ويطلع نتايج قوية بعد بحث») ----------
   - first visit of a Cairo day: research the real-data brief with the gated
     AI provider (one call, no retries, free models only)
   - any failure (disabled, no key, congested free model, bad reply) falls
     back to the honest local real-data idea — nothing is ever faked
   - a local (fallback) idea is silently upgraded to the researched one later
     the same day when the provider becomes reachable (throttled 10 minutes
     after each failure so steady-state requests stay instant)
   - the brief sent to the provider carries NO customer names / phones /
     measurements / money — aggregates, codes, dates, stages, style names */
const UPGRADE_THROTTLE_MS = 10 * 60 * 1000;
/* The daily idea is an EXECUTION plan: the owner ticks its steps off one by
   one in the notebook, so an AI reply without a usable `steps` array is an
   incomplete idea, not a usable one. Small/free models do omit the field (or
   return it truncated) — we refuse such a reply and let the chain continue
   honestly instead of storing a plan she cannot run. */
const MIN_IDEA_STEPS = 2;
/* Kit revision: bumping it regenerates the post/ad/image of ANY stored idea
   (including today's) with the current copy engine — the owner sees the new
   voice the same day the code ships, without touching the idea itself. */
const KIT_REV = 2;
let FAHMY_AI_LAST_FAIL = 0;
let fahmyAiInflight = null;
let LAST_AI_ERROR = '';

/* Honest AI-attempt bookkeeping: every attempt records WHAT happened so the
   owner can SEE the real reason instead of guessing («هي في مشكله فيه؟»). */
function recordAiStatus(ok, error, model) {
  try {
    run("INSERT INTO settings(key,value) VALUES('office_fahmy_ai_status',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      JSON.stringify({ at: Date.now(), ok: !!ok, error: String(error || '').slice(0, 120), model: String(model || '').slice(0, 120) }));
  } catch (_) { /* best-effort */ }
}

const AI_ERROR_AR = [
  [/timeout|abort/i, 'المحرك اتأخر جدًا عن الوقت المسموح'],
  [/429|rate|cap|quota/i, 'حد الاستخدام المجاني خلص مؤقتًا — بيرجع لوحده'],
  [/auth/i, 'مفتاح البحث مرفوض من الخدمة (لو مفعّل)'],
  [/incomplete_idea_steps/i, 'الرد جاي من غير خطوات تنفيذ — رجعنا لفكرة النظام'],
  [/invalid|parse|truncated|response/i, 'رد غير مفهوم أو ناقص من المحرك'],
  [/fetch|network|ECONN|ENOTFOUND|blocked|dns|TLS|cert/i, 'تعذر الوصول لخدمة البحث من السيرفر'],
  [/free_agent_disabled/i, 'الوكيل المجاني متقفل بالسويتش'],
  [/engine_not_ready/i, 'محرك المفتاح مش جاهز'],
];

function aiStatusSummary() {
  let st = null;
  try {
    const row = get("SELECT value FROM settings WHERE key='office_fahmy_ai_status'");
    st = JSON.parse((row && row.value) || 'null');
  } catch (_) { st = null; }
  if (!st || typeof st !== 'object') return null;
  let error_ar = '';
  if (!st.ok && st.error) {
    const hit = AI_ERROR_AR.find(([re]) => re.test(st.error));
    error_ar = hit ? hit[1] : 'سبب تقني: ' + String(st.error).slice(0, 80);
  }
  return { ok: !!st.ok, at: st.at || 0, error: st.error || '', error_ar, model: st.model || '' };
}

/* PRIVACY CONTRACT (locked by tests): NOTHING that leaves the ERP carries
   order/custom-request codes, customer names, phones, measurements, or money.
   Orders become ordinal labels; the specific codes are shown to the owner
   locally in the idea's facts grid (briefFacts below) and nowhere else. */
function sanitizeBriefForAi(b) {
  return {
    today: b.today,
    late_promises: {
      count: b.lateCount,
      oldest_days_late: b.late[0] ? b.late[0].days : 0,
      oldest_first: b.late.map((o, i) => ({ order: `متأخر #${i + 1}`, stage: o.stage, promised_date: o.date, days_late: o.days })),
    },
    missing_measurements: {
      count: b.measureMissingCount,
      orders: b.measureMissing.map((o, i) => ({ order: `ناقص مقاسات #${i + 1}`, stage: o.stage })),
    },
    ready_to_deliver: { count: b.readyCount },
    pending_custom_quotes: {
      count: b.pendingQuotesCount,
      oldest_waiting_days: b.pendingQuotes[0] ? b.pendingQuotes[0].days : 0,
    },
    catalogue: {
      styles_total: b.stylesTotal,
      styles_missing_description: { count: b.stylesNoNoteCount, names: b.stylesNoNote.map(st => st.name) },
    },
    orders_without_deposit: {
      count: b.noDepositCount,
      stages: b.noDeposit.map(o => o.stage),
    },
    delivered_last_two_weeks: b.deliveredRecent,
    week_orders: b.weekOrders,
    top_channel: b.topChannel ? { channel: CHANNEL_AR[b.topChannel.channel] || b.topChannel.channel, orders: b.topChannel.n } : null,
    channels: (b.channels || []).slice(0, 4).map(c => ({
      channel: CHANNEL_AR[c.channel] || c.channel, orders: c.orders, delivered: c.delivered,
    })),
    top_styles: (b.topStyles || []).map(x => ({ name: x.name, sold: x.sold })),
    season: b.seasonAr || '',
  };
}

function briefFacts(b) {
  const f = [];
  if (b.lateCount > 0) {
    f.push({ label: 'طلبات متأخرة عن موعد التسليم', value: String(b.lateCount) });
    if (b.late[0]) f.push({ label: 'أقدم طلب متأخر — ابدأي بيه', value: `${b.late[0].code} (${b.late[0].days} يوم)` });
  }
  if (b.measureMissingCount > 0 && b.measureMissing[0]) {
    f.push({ label: 'أول طلب ناقص المقاسات', value: b.measureMissing[0].code });
  }
  if (b.pendingQuotesCount > 0 && b.pendingQuotes[0]) {
    f.push({ label: 'أقدم تصميم خاص مستني تسعير', value: `CR-${b.pendingQuotes[0].id} (${b.pendingQuotes[0].days} يوم)` });
  }
  if (b.noDepositCount > 0 && b.noDeposit[0]) {
    f.push({ label: 'أول طلب بدون عربون', value: b.noDeposit[0].code });
  }
  if (b.measureMissingCount > 0) f.push({ label: 'طلبات ناقصة المقاسات', value: String(b.measureMissingCount) });
  if (b.readyCount > 0) f.push({ label: 'قطع جاهزة للتسليم', value: String(b.readyCount) });
  if (b.pendingQuotesCount > 0) f.push({ label: 'تصاميم خاصة محتاجة تسعير', value: String(b.pendingQuotesCount) });
  if (b.stylesNoNoteCount > 0) f.push({ label: 'موديلات بدون وصف', value: `${b.stylesNoNoteCount} من ${b.stylesTotal}` });
  if (b.deliveredRecent > 0) f.push({ label: 'تسليمات آخر أسبوعين', value: String(b.deliveredRecent) });
  if (b.weekOrders > 0) f.push({ label: 'طلبات الأسبوع', value: String(b.weekOrders) });
  if (b.topChannel) f.push({ label: 'أقوى قناة الأسبوع', value: CHANNEL_AR[b.topChannel.channel] || b.topChannel.channel });
  return f;
}

/* AI-first chain (owner decision 26.11): (1) the gated OpenRouter config —
   env or the key the owner saved from inside the فهمي modal; (2) the keyless
   free agent (وكيل مجاني) — no setup at all; (3) null -> the honest local
   real-data builder. Every hop is one-shot, no retries, never faked. */
async function tryAiIdea(brief, options = {}) {
  const sanitized = sanitizeBriefForAi(brief);
  LAST_AI_ERROR = '';
  /* Every AI hop passes the SAME acceptance gate below: a researched idea is
     only kept when it still carries the executable plan the owner ticks off.
     A reply without steps would land in the notebook as a dead card
     (`toggleExecStep` refuses `no_steps`), so it is refused honestly and the
     chain simply continues to the next hop / the local real-data builder. */
  const usableIdea = (out, model) => {
    if (!out || !out.title || !out.body) return null;
    const steps = Array.isArray(out.steps) ? out.steps : [];
    if (steps.length < MIN_IDEA_STEPS) {
      LAST_AI_ERROR = 'incomplete_idea_steps';
      return null;
    }
    return {
      topic: 'ai_research',
      title: String(out.title),
      body: String(out.body),
      steps,
      facts: briefFacts(brief),
      model: String(model || ''),
      analysis_ar: typeof out.analysis_ar === 'string' ? out.analysis_ar : '',
      measure_ar: typeof out.measure_ar === 'string' ? out.measure_ar : '',
      post_ar: typeof out.post_ar === 'string' ? out.post_ar : '',
      ad: normalizeAd(out.ad),
      plan_kind: options.steer && options.steer.kind ? options.steer.kind : '',
    };
  };
  const keyEngineHop = async () => {
    try {
      const or = require('./openrouter-client');
      const cfg = or.createConfig();
      let ready = false;
      try { cfg.validate(); ready = true; } catch (_) { ready = false; }
      if (!ready) { LAST_AI_ERROR = 'engine_not_ready'; return null; }
      const transport = options.transport || or.createLiveTransport({ timeoutMs: 18000 });
      const out = await or.generateFahmyIdea(cfg, { brief: sanitized, transport, steer: options.steer });
      return usableIdea(out, out && out.model_reported);
    } catch (err) {
      LAST_AI_ERROR = err && (err.code || err.message) ? String(err.code || err.message).slice(0, 120) : 'key_engine_unknown';
      return null;
    }
  };
  const freeAgentHop = async () => {
    try {
      const fa = require('./free-agent-client');
      if (!fa.freeAgentEnabled()) { LAST_AI_ERROR = 'free_agent_disabled'; return null; }
      const out = await fa.generateFahmyIdeaFree(sanitized, { transport: options.freeTransport, timeoutMs: 35000, steer: options.steer });
      return usableIdea(out, out && out.model_reported);
    } catch (err) {
      LAST_AI_ERROR = err && (err.code || err.message) ? String(err.code || err.message).slice(0, 120) : 'free_agent_unknown';
      return null;
    }
  };
  // Owner decision (27.11): the keyless free agent stays the PRIMARY daily
  // researcher («اللي موجود دلوقتي وشغال»), and the saved-key provider is its
  // ASSISTANT — it picks up the day automatically when the free agent fails,
  // and it LEADS the explicit owner-triggered upgrade (preferKeyEngine).
  const first = options.preferKeyEngine === true ? keyEngineHop : freeAgentHop;
  const second = options.preferKeyEngine === true ? freeAgentHop : keyEngineHop;
  return (await first()) || (await second()) || null;
}

function localIdeaForDay(day) {
  const brief = collectBrief();
  // anti-repetition: skip every topic already used in the last 7 days
  const recentRows = all('SELECT topic, post_ar FROM fahmy_ideas WHERE day < ? ORDER BY day DESC LIMIT 7', day);
  const recentTopics = recentRows.map(r => r.topic);
  const pick = buildIdeaForDay(day, recentTopics, brief);
  const steer = dailySteer(day, [], recentTopics, recentRows.map(r => r.post_ar));
  const post = buildLocalPost(pick);
  const ad = buildLocalAd({ ...pick, day, post_ar: post });
  const img = buildImageSpecForIdea({ ...pick, day });
  run(
    `INSERT OR IGNORE INTO fahmy_ideas(id, day, topic, title_ar, body_ar, facts_json, steps_json, source, is_new, created_at, plan_kind, post_ar, ad_json, image_spec_json, kit_rev)
     VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)`,
    `fahmy-${day}`, day, pick.topic, pick.title, pick.body,
    JSON.stringify(pick.facts || []), JSON.stringify(pick.steps || []), 'real-data', Date.now(), steer.kind || '',
    post, JSON.stringify(ad || {}), JSON.stringify(img || {}), KIT_REV
  );
  return get('SELECT * FROM fahmy_ideas WHERE day = ?', day);
}

/* the owner's «إعادة البحث» must actually produce a NEW idea: today's card
   (post, ad, creative) and the day's photo are dropped, then the AI chain
   runs from scratch — before this, a source='ai' row made retry-ai a no-op
   and she kept seeing the same kit all day (complaint 10.12). */
function dropTodayIdea() {
  const day = todayKey();
  try { run('DELETE FROM fahmy_ideas WHERE day = ?', day); } catch (_) { /* rebuilt below anyway */ }
  try { require('./creative-image').clearCreativeImage(day); } catch (_) { /* photo regenerates on next fetch */ }
  return day;
}

async function ensureTodayIdea(options = {}) {
  const day = todayKey();
  let existing = get('SELECT * FROM fahmy_ideas WHERE day = ?', day);
  // HEAL (the no-steps bug): a stored idea with no executable steps is a dead
  // card in the notebook — the owner ticks steps one by one, and
  // toggleExecStep refuses `fahmy_no_steps`. If such a card was already
  // written (old reply without a steps array), drop it here: otherwise
  // source==='ai' would skip the AI chain for the rest of the day and
  // INSERT OR IGNORE could never replace it. The chain below then rebuilds
  // the day honestly (researched plan with steps, or the local real-data
  // plan which always carries steps).
  if (existing) {
    let healSteps = [];
    try { healSteps = JSON.parse(existing.steps_json || '[]'); } catch (_) {}
    if (!Array.isArray(healSteps) || healSteps.length === 0) {
      run('DELETE FROM fahmy_ideas WHERE day = ?', day);
      existing = null;
    }
  }
  // HEAL THE KIT (09.12): an idea stored before the kit columns existed ships
  // without post/ad/image — fill them locally once (public-safe copy), so the
  // owner ALWAYS gets the full «للاستخدام المباشر» bundle for today.
  // A KIT_REV bump (voice/composition upgrades) regenerates the WHOLE kit —
  // post, ad and image — so today's card reads in the new style immediately.
  if (existing) {
    try {
      const rev = Number(existing.kit_rev || 0);
      let post = existing.post_ar || '';
      if (rev < KIT_REV) {
        post = buildLocalPost(existing);
        const ad = buildLocalAd({ ...existing, post_ar: post });
        const img = buildImageSpecForIdea(existing);
        run('UPDATE fahmy_ideas SET post_ar = ?, ad_json = ?, image_spec_json = ?, kit_rev = ? WHERE day = ?',
          post, JSON.stringify(ad || {}), JSON.stringify(img || {}), KIT_REV, day);
      } else {
        if (!post) {
          post = buildLocalPost(existing);
          if (post) run("UPDATE fahmy_ideas SET post_ar = ? WHERE day = ? AND post_ar = ''", post, day);
        }
        let adOk = false;
        try { adOk = !!normalizeAd(JSON.parse(existing.ad_json || '{}')); } catch (_) { adOk = false; }
        if (!adOk) {
          const ad = buildLocalAd({ ...existing, post_ar: post || existing.post_ar });
          if (ad) run("UPDATE fahmy_ideas SET ad_json = ? WHERE day = ? AND (ad_json = '' OR ad_json = '{}')", JSON.stringify(ad), day);
        }
        let imgOk = false;
        try {
          const raw = JSON.parse(existing.image_spec_json || '{}');
          imgOk = !!(raw && Number.isInteger(raw.layout) && normalizeImageSpec(raw));
        } catch (_) { imgOk = false; }
        if (!imgOk) {
          const img = buildImageSpecForIdea(existing);
          if (img) run("UPDATE fahmy_ideas SET image_spec_json = ? WHERE day = ? AND (image_spec_json = '' OR image_spec_json = '{}')", JSON.stringify(img), day);
        }
      }
      existing = get('SELECT * FROM fahmy_ideas WHERE day = ?', day) || existing;
    } catch (_) { /* best-effort: the kit builders never break the idea */ }
  }
  const aiWanted = !existing || (existing.source !== 'ai' && Date.now() - FAHMY_AI_LAST_FAIL > UPGRADE_THROTTLE_MS);
  if (aiWanted) {
    if (!fahmyAiInflight) {
      fahmyAiInflight = (async () => {
        try {
          const brief = collectBrief();
          const recentRows = listRecent(8).filter(i => i.day !== day);
          const recentTitles = recentRows.map(i => i.title_ar);
          const recentTopics = recentRows.map(i => i.topic);
          const recentPosts = recentRows.map(i => i.post_ar);
          const steer = dailySteer(day, recentTitles, recentTopics, recentPosts);
          const ai = await tryAiIdea(brief, { ...options, steer });
          if (ai) {
            run(
              `INSERT INTO fahmy_ideas(id, day, topic, title_ar, body_ar, facts_json, steps_json, source, is_new, created_at, ai_model, plan_kind, analysis_ar, measure_ar, post_ar, ad_json, kit_rev)
               VALUES(?,?,?,?,?,?,?,'ai',1,?,?,?,?,?,?,?,?)
               ON CONFLICT(day) DO UPDATE SET
                 topic = excluded.topic,
                 title_ar = excluded.title_ar,
                 body_ar = excluded.body_ar,
                 facts_json = excluded.facts_json,
                 steps_json = excluded.steps_json,
                 source = 'ai',
                 ai_model = excluded.ai_model,
                 plan_kind = excluded.plan_kind,
                 analysis_ar = excluded.analysis_ar,
                 measure_ar = excluded.measure_ar,
                 post_ar = excluded.post_ar,
                 ad_json = excluded.ad_json,
                 kit_rev = excluded.kit_rev,
                 is_new = 1`,
              `fahmy-${day}`, day, ai.topic, ai.title, ai.body,
              JSON.stringify(ai.facts || []), JSON.stringify(ai.steps || []),
              Date.now(), ai.model || '', steer.kind || '', ai.analysis_ar || '', ai.measure_ar || '', ai.post_ar || '',
              JSON.stringify(ai.ad || {}), KIT_REV
            );
            // the AI may omit the post — complete the kit locally, never empty
            const stored = get('SELECT * FROM fahmy_ideas WHERE day = ?', day);
            if (stored) {
              if (!stored.post_ar) {
                const post = buildLocalPost(stored);
                if (post) run("UPDATE fahmy_ideas SET post_ar = ? WHERE day = ? AND post_ar = ''", post, day);
              }
              if (!stored.image_spec_json || stored.image_spec_json === '{}') {
                const img = buildImageSpecForIdea(stored);
                if (img) run('UPDATE fahmy_ideas SET image_spec_json = ? WHERE day = ?', JSON.stringify(img), day);
              }
            }
            recordAiStatus(true, '', ai.model || '');
          } else {
            FAHMY_AI_LAST_FAIL = Date.now();
            recordAiStatus(false, LAST_AI_ERROR || 'no_result', '');
          }
        } catch (_) {
          FAHMY_AI_LAST_FAIL = Date.now();
          recordAiStatus(false, LAST_AI_ERROR || 'unknown', '');
        } finally {
          fahmyAiInflight = null;
        }
      })();
    }
    await fahmyAiInflight.catch(() => {});
  }
  let row = healCreativeSpec(get('SELECT * FROM fahmy_ideas WHERE day = ?', day)) || localIdeaForDay(day);
  return rowToIdea(row);
}

/* Owner-driven execution: she ticks the steps off one by one. First tick
   starts, all ticks done → completed, un-ticking everything resets. Never
   sends anything anywhere — this is her own execution notebook. */
function toggleExecStep(day, step) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? String(day) : todayKey();
  const row = get('SELECT * FROM fahmy_ideas WHERE day = ?', d);
  if (!row) {
    const e = new Error('idea_not_found'); e.code = 'fahmy_idea_not_found'; throw e;
  }
  let steps = [];
  try { steps = JSON.parse(row.steps_json || '[]'); } catch (_) {}
  if (!Array.isArray(steps) || steps.length === 0) {
    const e = new Error('no_steps'); e.code = 'fahmy_no_steps'; throw e;
  }
  const idx = Number(step);
  if (!Number.isInteger(idx) || idx < 0 || idx >= steps.length) {
    const e = new Error('bad_step'); e.code = 'fahmy_step_out_of_range'; throw e;
  }
  let marks = [];
  try { marks = JSON.parse(row.exec_steps_json || '[]'); } catch (_) {}
  if (!Array.isArray(marks) || marks.length !== steps.length) marks = steps.map(() => 0);
  marks[idx] = marks[idx] ? 0 : 1;
  const done = marks.filter(Boolean).length;
  let state = 'started';
  let startedAt = row.exec_started_at || Date.now();
  let completedAt = row.exec_completed_at || null;
  if (done === 0) { state = ''; startedAt = null; completedAt = null; }
  else if (done === steps.length) { state = 'done'; completedAt = Date.now(); }
  else { completedAt = null; }
  run('UPDATE fahmy_ideas SET exec_state=?, exec_steps_json=?, exec_started_at=?, exec_completed_at=? WHERE day=?',
    state, JSON.stringify(marks), startedAt, completedAt, d);
  return rowToIdea(get('SELECT * FROM fahmy_ideas WHERE day = ?', d));
}

function resetExec(day) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? String(day) : todayKey();
  const row = get('SELECT * FROM fahmy_ideas WHERE day = ?', d);
  if (!row) {
    const e = new Error('idea_not_found'); e.code = 'fahmy_idea_not_found'; throw e;
  }
  run('UPDATE fahmy_ideas SET exec_state=?, exec_steps_json=?, exec_started_at=?, exec_completed_at=? WHERE day=?',
    '', '[]', null, null, d);
  return rowToIdea(get('SELECT * FROM fahmy_ideas WHERE day = ?', d));
}

/* ---------- FIN SKILL: مهارة الأرقام المالية (computed 100% locally) ----------
   Adapted from the open "FinSkills" methodology (screening → deep analysis →
   portfolio health → documentation) to the dress business. Money and costs
   NEVER leave the system: this skill is a local deterministic engine — no
   provider call at all. */

function collectFinanceBrief() {
  const today = cairoDate(new Date().toISOString());
  const rows = all(
    `SELECT o.id, o.code, o.status, o.channel, o.created_at, o.delivery_fee,
       COALESCE((SELECT SUM(oi.unit_price * oi.qty) FROM order_items oi WHERE oi.order_id = o.id), 0) AS goods,
       COALESCE((SELECT SUM(oi.unit_cost * oi.qty) FROM order_items oi WHERE oi.order_id = o.id), 0) AS cost,
       COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
     FROM orders o`
  );
  const active = rows.filter(r => r.status !== 'cancelled');
  const invoicedTotal = active.reduce((a, r) => a + (r.goods || 0) + (r.delivery_fee || 0), 0);
  const paidTotal = active.reduce((a, r) => a + (r.paid || 0), 0);
  const cogsTotal = active.reduce((a, r) => a + (r.cost || 0), 0);
  const gross = invoicedTotal - cogsTotal;
  const marginPct = invoicedTotal > 0 ? Math.round((gross / invoicedTotal) * 100) : 0;

  const outstandingRows = active.map(r => {
    const total = (r.goods || 0) + (r.delivery_fee || 0);
    const due = Math.max(0, total - (r.paid || 0));
    const days = r.created_at ? Math.max(0, Math.round((new Date(today) - new Date(String(r.created_at).slice(0, 10))) / 864e5)) : 0;
    return { code: r.code, status: STATUS_AR[r.status] || r.status, total, due, days };
  }).filter(r => r.due > 0).sort((a, b) => b.days - a.days);
  const outstandingTotal = outstandingRows.reduce((a, r) => a + r.due, 0);

  const channelMap = new Map();
  for (const r of active) {
    const key = CHANNEL_AR[r.channel] || r.channel || '—';
    channelMap.set(key, (channelMap.get(key) || 0) + (r.goods || 0) + (r.delivery_fee || 0));
  }
  const channels = [...channelMap.entries()].map(([channel, revenue]) => ({ channel, revenue })).sort((a, b) => b.revenue - a.revenue);

  const topStyles = all(
    `SELECT s.name, SUM(oi.unit_price * oi.qty - oi.unit_cost * oi.qty) AS profit, SUM(oi.qty) AS sold
     FROM order_items oi JOIN styles s ON s.id = oi.style_id
     JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled'
     GROUP BY oi.style_id ORDER BY profit DESC LIMIT 3`
  ).map(x => ({ name: x.name, profit: Math.round(x.profit || 0), sold: x.sold || 0 }));

  const weakMargins = active.filter(r => {
    const total = (r.goods || 0) + (r.delivery_fee || 0);
    return total > 0 && ((total - (r.cost || 0)) / total) * 100 < 25;
  }).length;

  return {
    today,
    orders_count: active.length,
    invoiced_total: Math.round(invoicedTotal),
    paid_total: Math.round(paidTotal),
    cogs_total: Math.round(cogsTotal),
    gross_profit: Math.round(gross),
    margin_pct: marginPct,
    outstanding_total: Math.round(outstandingTotal),
    outstanding_count: outstandingRows.length,
    outstanding_oldest_days: outstandingRows[0] ? outstandingRows[0].days : 0,
    outstanding_top: outstandingRows.slice(0, 3),
    channels,
    top_styles: topStyles,
    weak_margin_orders: weakMargins,
  };
}

function financeBrief() {
  const b = collectFinanceBrief();
  const eg = (n) => `${Number(n || 0).toLocaleString('ar-EG')} جنيه`;
  const alerts = [];
  const recs = [];
  if (b.outstanding_total > 0) {
    alerts.push({ level: 'warn', text_ar: `في تحصيلات متأخرة: ${eg(b.outstanding_total)} على ${b.outstanding_count} طلب — أقدمها مستني من ${b.outstanding_oldest_days} يوم.` });
    recs.push(`ابدأي النهاردة بالتحصيل بالترتيب: ${b.outstanding_top.map(o => `${o.code} (${eg(o.due)})`).join('، ')} — إجمالي المتاح تحصيله ${eg(b.outstanding_total)}.`);
  } else {
    alerts.push({ level: 'info', text_ar: 'مفيش أي فلوس متأخرة على العميلات — التحصيل سليم ١٠٠٪.' });
  }
  if (b.margin_pct < 30 && b.invoiced_total > 0) {
    alerts.push({ level: 'warn', text_ar: `الهامش الإجمالي واطي (${b.margin_pct}٪) — راجعي التسعير أو تكلفة الأقمشة.` });
    recs.push(`الهامش ${b.margin_pct}٪ أقل من المعتاد: راجعي تسعير الموديلات اللي بكرها عالي التكلفة قبل ما تستمري بنفس الأسعار.`);
  } else if (b.invoiced_total > 0) {
    alerts.push({ level: 'info', text_ar: `الهامش الإجمالي صحي (${b.margin_pct}٪) — التسعير ماشي في الاتجاه الصح.` });
  }
  if (b.weak_margin_orders > 0) {
    recs.push(`عندك ${b.weak_margin_orders} طلب هامشه أقل من ٢٥٪ — ودي إشارة لتعديل أسعار القص القادم.`);
  }
  if (b.channels[0]) recs.push(`أعلى قناة إيرادًا: ${b.channels[0].channel} بـ ${eg(b.channels[0].revenue)} — ركّزي محتوى الأسبوع عليها.`);
  if (b.top_styles[0]) recs.push(`أعلى موديل ربحية: ${b.top_styles[0].name} — اعتبريه نجم الموسم في البوستات والعروض.`);
  const summary_ar = `المحصّل فعليًا ${eg(b.paid_total)} من ${b.orders_count} طلب — المستحق كله ${eg(b.invoiced_total)} — ربح إجمالي ${eg(b.gross_profit)} (هامش ${b.margin_pct}٪) — متأخر التحصيل ${eg(b.outstanding_total)}.`;
  return { ...b, alerts, recommendations: recs, summary_ar, computed_at: Date.now() };
}

/* ---------- MARKETING SKILL #2: مهارة الظهور (GEO/SEO audit) ----------
   Same methodology as the open seo-audit skills, computed LOCALLY by fetching
   our own public pages over loopback: sitemap live, robots promises, llms.txt,
   Open Graph, structured data (JSON-LD), and per-style content quality.
   Score 0–100 + honest Arabic fixes. No provider, no customer data. */
async function geoAudit() {
  const port = Number(process.env.PORT || 3000);
  const base = `http://127.0.0.1:${port}`;
  const checks = [];
  // NOTE: named selfGet — `get` is the DB getter in this module's scope
  const selfGet = async (p) => {
    const res = await fetch(base + p, { redirect: 'manual' });
    return { status: res.status, text: await res.text() };
  };
  try {
    const robots = await selfGet('/robots.txt');
    const ok = robots.status === 200 && /Sitemap:\s*\S*sitemap\.xml/i.test(robots.text);
    checks.push({ id: 'robots', ok, weight: 15, label_ar: 'robots.txt واضح وبيشاور على الـSitemap', fix_ar: ok ? '' : 'حدّثي robots.txt عشان يشاور على sitemap.xml' });
  } catch { checks.push({ id: 'robots', ok: false, weight: 15, label_ar: 'robots.txt واضح وبيشاور على الـSitemap', fix_ar: 'ملف robots.txt مش متاح' }); }
  try {
    const llms = await selfGet('/llms.txt');
    checks.push({ id: 'llms', ok: llms.status === 200 && llms.text.length > 200, weight: 10, label_ar: 'ملف llms.txt بيفهم محركات الذكاء الاصطناعي براندك', fix_ar: llms.status === 200 ? 'وسّعي محتوى llms.txt' : 'ضيفي ملف llms.txt بشرح البراند بالإنجليزي' });
  } catch { checks.push({ id: 'llms', ok: false, weight: 10, label_ar: 'ملف llms.txt بيفهم محركات الذكاء الاصطناعي براندك', fix_ar: 'ضيفي ملف llms.txt بشرح البراند بالإنجليزي' }); }
  let sitemapCount = 0;
  try {
    const sm = await selfGet('/sitemap.xml');
    sitemapCount = (sm.text.match(/<url>/g) || []).length;
    checks.push({ id: 'sitemap', ok: sm.status === 200 && sitemapCount >= 5, weight: 20, label_ar: `خريطة الموقع حية وفيها ${sitemapCount} رابط`, fix_ar: sitemapCount >= 5 ? '' : 'الخريطة فاضية — تأكدي إن فيه موديلات نشطة' });
  } catch { checks.push({ id: 'sitemap', ok: false, weight: 20, label_ar: 'خريطة الموقع (sitemap.xml)', fix_ar: 'خريطة الموقع مش متاحة' }); }
  let storeLd = false, storeOg = false;
  try {
    const store = await selfGet('/store/');
    storeLd = /application\/ld\+json/.test(store.text) && /ClothingStore/.test(store.text);
    storeOg = /property="og:image"/.test(store.text);
    checks.push({ id: 'store_ld', ok: storeLd && storeOg, weight: 20, label_ar: 'بيانات منظمة (JSON-LD) وصور مشاركة (OG) على واجهة المتجر', fix_ar: 'ضيفي Schema وOG tags لصفحة المتجر' });
    /* GBP (owner request 11.12): the "Mavi Brand" Google Business Profile must
       be linked from the storefront entities — that entity merge is what makes
       the Maps listing and this site one business for Google + AI engines. */
    const gbpOk = /google\.com\/maps\?cid=\d+/.test(store.text) && /"alternateName"\s*:\s*"Mavi Brand"/.test(store.text);
    checks.push({ id: 'gbp', ok: gbpOk, weight: 10, label_ar: 'الملف التجاري Mavi Brand على خرائط جوجل مربوط بالموقع في البيانات المنظمة', fix_ar: gbpOk ? '' : 'اربطي رابط الملف التجاري (maps cid) في sameAs بتاع Organization داخل JSON-LD' });
  } catch {
    checks.push({ id: 'store_ld', ok: false, weight: 20, label_ar: 'بيانات منظمة وصور مشاركة على واجهة المتجر', fix_ar: 'صفحة المتجر مش متاحة' });
    checks.push({ id: 'gbp', ok: false, weight: 10, label_ar: 'الملف التجاري Mavi Brand على خرائط جوجل مربوط بالموقع', fix_ar: 'صفحة المتجر مش متاحة' });
  }
  try {
    const styles = all(`SELECT id FROM styles WHERE active = 1 AND type = 'made' ORDER BY id LIMIT 1`);
    if (!styles.length) {
      checks.push({ id: 'product', ok: false, weight: 20, label_ar: 'صفحات منتجات مفهرسة لكل موديل', fix_ar: 'ضيفي موديلات للكتالوج الأول' });
    } else {
      const prod = await selfGet(`/store/product/${encodeURIComponent(styles[0].id)}`);
      let ldOk = false, priceOk = false;
      for (const m of prod.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        try {
          const doc = JSON.parse(m[1]);
          const nodes = Array.isArray(doc['@graph']) ? doc['@graph'] : [doc];
          const productNode = nodes.find(x => x && x['@type'] === 'Product');
          if (productNode) { ldOk = true; priceOk = !!productNode.offers && Number(productNode.offers.price) > 0; break; }
        } catch (_) {}
      }
      checks.push({ id: 'product', ok: prod.status === 200 && ldOk, weight: 20, label_ar: 'صفحة منتج مفهرسة بـSchema وسعر واضح لمحركات البحث والـAI', fix_ar: 'صفحة المنتج ناقصة البيانات المنظمة' });
      if (prod.status === 200 && ldOk && !priceOk) checks[checks.length - 1].fix_ar = 'السعر مش ظاهر في بيانات المنتج';
    }
  } catch { checks.push({ id: 'product', ok: false, weight: 20, label_ar: 'صفحات منتجات مفهرسة', fix_ar: 'صفحات المنتجات مش متاحة' }); }
  let stylesNoNote = 0;
  let stylesTotal = 0;
  try {
    stylesNoNote = get(`SELECT COUNT(*) n FROM styles WHERE active = 1 AND type = 'made' AND (note IS NULL OR note = '')`).n;
    stylesTotal = get(`SELECT COUNT(*) n FROM styles WHERE active = 1 AND type = 'made'`).n;
    const noNote = stylesNoNote;
    const total = stylesTotal;
    checks.push({
      id: 'descriptions',
      ok: total > 0 && noNote === 0,
      weight: 15,
      label_ar: total === 0 ? 'مفيش موديلات نشطة في الكتالوج أصلًا' : (noNote === 0 ? 'كل الموديلات ليها وصف عربي غني يفهمه البحث والـAI' : `${noNote} موديل من ${total} من غير وصف — الـAI ومحركات البحث مش هتفهمهم`),
      fix_ar: total === 0 ? 'ضيفي موديلات للكتالوج وفعّليها — من غير موديلات مفيش حاجة تظهر في البحث' : (noNote > 0 ? 'اكتبي وصف قصير لكل موديل من غير وصف (القماش والقصة والمناسبة) — ده أهم حاجة للظهور' : ''),
    });
  } catch {
    checks.push({ id: 'descriptions', ok: false, weight: 15, label_ar: 'جودة وصف الموديلات', fix_ar: 'تعذر فحص الأوصاف محليًا — راجعي الكتالوج' });
  }
  const totalW = checks.reduce((a, c) => a + c.weight, 0);
  const gotW = checks.filter(c => c.ok).reduce((a, c) => a + c.weight, 0);
  const score = totalW > 0 ? Math.round((gotW / totalW) * 100) : 0;
  const fixes = checks.filter(c => !c.ok && c.fix_ar).map(c => c.fix_ar);
  const verdict_ar = score >= 85 ? 'ظهورك قوي — كمّلي على البركة 🎉' : (score >= 60 ? 'الأساس موجودة وفي فرص تحسين واضحة' : 'محتاجين نشتغل على الظهور بجدية — في حاجات أساسية ناقصة');
  return { score, verdict_ar, checks, fixes, sitemap_count: sitemapCount, styles_total: stylesTotal, styles_missing_note: stylesNoNote, computed_at: Date.now() };
}

/* ---------- MARKETING SKILL #3: مهارة أفضل وقت للنشر ----------
   Real weekday + channel rhythm from her own orders: when do customers
   actually order? Post BEFORE the busy days. 100% local SQL. */
function bestPosting() {
  const rows = all(
    `SELECT CAST(strftime('%w', created_at) AS INTEGER) AS wd, COUNT(*) AS n
     FROM orders WHERE created_at IS NOT NULL GROUP BY wd`
  );
  const WD = ['الأحد', 'الإتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
  const days = WD.map((name, i) => ({ name, orders: (rows.find(r => r.wd === i) || {}).n || 0 })).sort((a, b) => b.orders - a.orders);
  const top = days.filter(d => d.orders > 0).slice(0, 2).map(d => d.name);
  const slow = [...days].reverse().filter(d => d.orders > 0).slice(0, 1).map(d => d.name);
  const ch = all(
    `SELECT channel, COUNT(*) AS n FROM orders WHERE created_at IS NOT NULL GROUP BY channel ORDER BY n DESC`
  ).map(c => ({ name: CHANNEL_AR[c.channel] || c.channel || '—', orders: c.n }));
  const advice = [];
  if (top.length) advice.push(`أعلى أيام الطلب عندك: ${top.join(' و')} — انشري المحتوى والعروض **قبلهم بيوم** عشان تظهري قدام العميلة في اللحظة اللي هي بتفكر.`);
  else advice.push('لسه مفيش rhythm واضح للطلبات — كمّلي شغل وطلبات أكتر وهنحدد لك أفضل أيام النشر من بياناتك.');
  if (slow.length && top.length && slow[0] !== top[0]) advice.push(`أهدى يوم: ${slow[0]} — وقت مثالي لمحتوى العناية وخلف الكواليس من غير ما تنافسي عروض تانية.`);
  if (ch[0]) advice.push(`أنشط قناة طلبات: ${ch[0].name} (${ch[0].orders} طلب) — ثبّتي النشر الأساسي عليها، وكل قناة تانية محتوى أخف.`);
  if (ch[1]) advice.push(`تاني قناة: ${ch[1].name} (${ch[1].orders} طلب) — انقلي منها أقوى العروض مع تكرار أقل.`);
  advice.push('الملف التجاري على خرائط جوجل (Mavi Brand): انشري فيه بوست أسبوعي بموديل جديد أو عرض ورابط المجلة — ده بيرفع ظهورك في البحث المحلي وخرائط جوجل، ومجاني 100%.');
  return { days, channels: ch, advice, computed_at: Date.now() };
}

/* ---------- GEO WATCHER: فهمي يراقب الظهور تلقائيًا ٢٤/٧ ----------
   The owner asked (1.12): فهمي must ALWAYS make sure the pages exist and are
   published, watch for problems, and push them to her IMMEDIATELY with the
   fix plan — not wait for her to press buttons. The watcher runs inside the
   server (loopback self-audit only), persists every scan, and flips is_new
   on ANY transition (new problem / changed problem set / resolved) so the
   office UI can badge it like the daily idea. */
const GEO_WATCH_KEY = 'office_geo_watch';
function geoWatchStatus() {
  let st = null;
  try {
    const row = get(`SELECT value FROM settings WHERE key='${GEO_WATCH_KEY}'`);
    st = JSON.parse((row && row.value) || 'null');
  } catch (_) { st = null; }
  return st && typeof st === 'object' ? st : null;
}
function _persistGeoWatch(st) {
  run(`INSERT INTO settings(key,value) VALUES('${GEO_WATCH_KEY}',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    JSON.stringify(st));
}
function runGeoWatchOnce() {
  return Promise.resolve()
    .then(() => geoAudit())
    .then((audit) => {
      const problems = audit.checks.filter(c => !c.ok).map(c => ({ id: c.id, label_ar: c.label_ar, fix_ar: c.fix_ar || '' }));
      const prev = geoWatchStatus();
      const changed = !prev
        || prev.all_ok !== (problems.length === 0)
        || JSON.stringify((prev.problems || []).map(p => p.id)) !== JSON.stringify(problems.map(p => p.id));
      // Push only when there is something to TELL her: a new/changed problem,
      // or a resolution (problems existed, now gone). A healthy first scan is
      // silent — no false alarms.
      const worthPushing = changed && (problems.length > 0 || (!!prev && !prev.all_ok));
      const st = {
        at: Date.now(),
        score: audit.score,
        all_ok: problems.length === 0,
        problems,
        is_new: worthPushing ? 1 : 0,
      };
      _persistGeoWatch(st);
      return st;
    })
    .catch((err) => {
      const st = { at: Date.now(), score: null, all_ok: false, is_new: 1,
        problems: [{ id: 'watch_error', label_ar: 'فحص الظهور نفسه فشل', fix_ar: 'الموقع مش بيرد على نفسه — راجعي تشغيل السيرفر' }],
        error: String((err && err.message) || err).slice(0, 100) };
      _persistGeoWatch(st);
      return st;
    });
}
function markGeoWatchSeen() {
  const st = geoWatchStatus();
  if (st && st.is_new) { st.is_new = 0; _persistGeoWatch(st); }
  return st;
}
let geoWatchTimer = null;
function startGeoWatcher() {
  if (process.env.MAVI_GEO_WATCH === '0' || geoWatchTimer) return;
  const firstMs = Math.max(1000, Number(process.env.MAVI_GEO_WATCH_FIRST_MS) || 20000);
  const everyMs = Math.max(1, Number(process.env.MAVI_GEO_WATCH_MINUTES) || 30) * 60000;
  const tick = () => { runGeoWatchOnce().catch(() => {}); };
  try {
    const t = setTimeout(tick, firstMs);
    if (t.unref) t.unref();
    geoWatchTimer = setInterval(tick, everyMs);
    if (geoWatchTimer.unref) geoWatchTimer.unref();
  } catch (_) { /* timers are best-effort */ }
}

/* ---------- MARKETING SKILL #4: مهارة النشر الجاهز ----------
   Ready-to-publish posts grounded ONLY in public store data (style names,
   public prices, public images, real lead times). She posts them herself.
   100% local — no provider, nothing auto-published. */
function seasonArFor(today) {
  const m = Number(String(today).slice(5, 7));
  return (m <= 2 || m === 12)
    ? 'الشتاء — موسم جوازات وأعراس الشتاء'
    : (m <= 5 ? 'الربيع — مناسبات التخرج وأعراس الربيع'
      : (m <= 8 ? 'الصيف — أعراس الصيف والإجازات' : 'الخريف — تجهيز شتاء قادم ومناسبات الأعياد'));
}

function egp(n) {
  return `${Number(n || 0).toLocaleString('en-US')} جنيه`;
}

function readyPosts(base) {
  const today = cairoDate(new Date().toISOString());
  const cleanBase = String(base || '').replace(/\/+$/, '');
  const tags = '#MAVI #تفصيل_على_المقاس #فساتين_مصر #مودست_فاشن';
  const top = all(
    `SELECT s.id, s.name, s.price, s.sale_price, s.lead_days, s.note, SUM(oi.qty) AS sold
     FROM order_items oi JOIN styles s ON s.id = oi.style_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.status != 'cancelled' AND s.active = 1 AND s.type = 'made'
     GROUP BY oi.style_id ORDER BY sold DESC LIMIT 3`
  );
  const photoOf = (id) => {
    const r = get('SELECT id FROM style_images WHERE style_id = ? ORDER BY is_primary DESC, id LIMIT 1', id);
    return r ? `${cleanBase}/api/catalogue/images/${Number(r.id)}` : `${cleanBase}/brand/og-cover.jpg`;
  };
  const rhythm = bestPosting();
  const bestTimeAr = rhythm.days[0] && rhythm.days[0].orders > 0
    ? `أفضل توقيت من بياناتك: انشري قبل ذروة يوم ${rhythm.days[0].name}`
    : '';
  const posts = [];
  if (top.length) {
    const lines = top.map((st) => `• ${st.name} — ${egp(st.sale_price ?? st.price)}`).join('\n');
    posts.push({
      id: 'collection',
      title_ar: 'بوست التشكيلة الأكثر طلبًا',
      caption_ar: `✨ تشكيلة MAVI — القطع اللي بتتطلب أكتر 🌷\n${lines}\n\nتفصيل على مقاسك من صورة تصميمك أو كتالوجنا، وتوصيل لكل مصر 🇪🇬\nالمتجر: ${cleanBase}/store/\n\n${tags}`,
      hashtags: tags,
      image_url: photoOf(top[0].id),
      link_url: `${cleanBase}/store/`,
      best_time_ar: bestTimeAr,
    });
    const hero = top[0];
    posts.push({
      id: 'hero',
      title_ar: `بوست نجم المبيعات — ${hero.name}`,
      caption_ar: `⭐ النجم عند MAVI: ${hero.name}\n${hero.note ? hero.note + '\n' : ''}تفصيل على المقاس بمقاساتك بالسنتيمتر — تنفيذ حوالي ${hero.lead_days || 7} يوم عمل.\nالسعر ${egp(hero.sale_price ?? hero.price)}\nالتفاصيل والصور: ${cleanBase}/store/product/${encodeURIComponent(hero.id)}\n\n${tags}`,
      hashtags: tags,
      image_url: photoOf(hero.id),
      link_url: `${cleanBase}/store/product/${encodeURIComponent(hero.id)}`,
      best_time_ar: bestTimeAr,
    });
  } else {
    posts.push({
      id: 'catalogue',
      title_ar: 'بوست تعريفي بالمتجر',
      caption_ar: `✨ MAVI — تفصيل فساتين وعبايات على المقاس 🌷 من صورة تصميمك أو كتالوجنا، بمقاساتك، وتوصيل لكل مصر 🇪🇬\nالمتجر: ${cleanBase}/store/\n\n${tags}`,
      hashtags: tags,
      image_url: `${cleanBase}/brand/og-cover.jpg`,
      link_url: `${cleanBase}/store/`,
      best_time_ar: bestTimeAr,
    });
  }
  posts.push({
    id: 'care',
    title_ar: 'بوست عناية وضمان (ولاء العميلات)',
    caption_ar: `🌷 نصيحة عناية من MAVI: بعد المناسبة، فستانك يتعلق على شمعة عريضة بعيدًا عن الشمس والرطوبة، ومفيش كي مباشر على التطريز — بخار خفيف على البعد كفاية.\n\nوسلاحة MAVI معاكِ: أي غلطة صناعة عندنا تتصلح على حسابنا ولو معجبتكش بنهاية مطمئنة اقرأي الضمان: ${cleanBase}/store/returns\n\n${tags}`,
    hashtags: tags,
    image_url: `${cleanBase}/brand/og-cover.jpg`,
    link_url: `${cleanBase}/store/returns`,
    best_time_ar: '',
  });
  return { posts, season_ar: seasonArFor(today), best_time_ar: bestTimeAr, computed_at: Date.now() };
}

/* ---------- MARKETING SKILL #5: مهارة الوصول للعميلات ----------
   WhatsApp outreach DRAFTS for the real situations in her system (ready to
   deliver, late promises, missing measurements, pending custom quotes,
   outstanding balance). فهمي PREPARES — SHE sends by tapping WhatsApp.
   100% local: customer names/phones never leave the system, nothing is
   sent automatically, and no dates or amounts are ever invented. */
function waDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '20' + d.slice(1);
  if (!d.startsWith('20')) d = '20' + d;
  return d.length >= 12 && d.length <= 14 ? d : null;
}
const OUTREACH_SITUATIONS = {
  ready: 'القطعة جاهزة للتسليم',
  late: 'تأخير عن موعد التسليم',
  measure: 'مقاسات ناقصة توقف القص',
  quote: 'تصميم خاص مستني التسعير',
  balance: 'باقي من إجمالي الطلب',
};
function outreachDrafts() {
  const today = cairoDate(new Date().toISOString());
  const nameExpr = `COALESCE(NULLIF(o.contact_name,''), c.name)`;
  const phoneExpr = `COALESCE(NULLIF(o.contact_phone,''), c.phone)`;
  const drafts = [];
  const push = (kind, ref, name, phone, message, ageDays) => {
    const digits = waDigits(phone);
    if (!digits || !name) return;
    drafts.push({
      kind,
      situation_ar: OUTREACH_SITUATIONS[kind],
      ref: String(ref || ''),
      customer_name: String(name),
      message_ar: String(message),
      wa_link: `https://wa.me/${digits}?text=${encodeURIComponent(message)}`,
      age_days: Number(ageDays) || 0,
    });
  };

  // 1) ready to deliver — longest waiting first
  all(
    `SELECT o.code, ${nameExpr} AS name, ${phoneExpr} AS phone, o.updated_at
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status IN ('ready','delivering') ORDER BY o.updated_at ASC LIMIT 5`
  ).forEach((r) => push('ready', r.code, r.name, r.phone,
    `أهلاً ${r.name} 🌷 معاكِ MAVI — خبر حلو: فستانك (${r.code}) خلص تفصيل وجاهز! نتفق على ميعاد التسليم اليناسبك إمتى؟ بانتظار ردك 🌷`,
    Math.max(0, Math.round((Date.now() - new Date(String(r.updated_at).replace(' ', 'T') + 'Z').getTime()) / 864e5))));

  // 2) late promises — oldest lateness first
  all(
    `SELECT o.code, ${nameExpr} AS name, ${phoneExpr} AS phone, o.promise_date
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status NOT IN ('delivered','cancelled') AND o.promise_date IS NOT NULL AND o.promise_date < ?
     ORDER BY o.promise_date ASC LIMIT 5`, today
  ).forEach((r) => push('late', r.code, r.name, r.phone,
    `أهلاً ${r.name} 🌷 معاكِ MAVI — بنتابع طلبك (${r.code}) ونعتذر لو حصل أي تأخير عن الموعد المتفق عليه. فريقنا شغّال عليه دلوقتي، وحابين نضمنلك تجربة تستاهليها: تحبي نثبت معاكِ ميعاد تسليم جديد يناسبك ويثبت فورًا؟ 🌷`,
    Math.max(0, Math.round((new Date(today) - new Date(r.promise_date)) / 864e5))));

  // 3) missing measurements (same rule as the research brief)
  const candidates = all(
    `SELECT o.id, o.code, ${nameExpr} AS name, ${phoneExpr} AS phone, o.measurements_snapshot, o.customer_id
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status IN ('confirmed','cut')
       AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.status = 'custom_pending')
     ORDER BY o.created_at ASC LIMIT 60`
  );
  for (const o of candidates) {
    let m = null;
    if (o.measurements_snapshot) { try { m = JSON.parse(o.measurements_snapshot); } catch (_) {} }
    if (!m || typeof m !== 'object') m = get('SELECT * FROM measurements WHERE customer_id = ?', o.customer_id);
    if (hasCompleteMeasurements(m)) continue;
    push('measure', o.code, o.name, o.phone,
      `أهلاً ${o.name} 🌷 معاكِ MAVI — عشان نبدأ قص طلبك (${o.code}) على مقاسك بالظبط، محتاجين منك مقاسات الصدر والوسط والهيب والطول المطلوب. فيديو القياس بتاعنا سهل وياخد دقيقتين — ابعتيلي الأرقام وأي وقت يناسبك يبدأ الشغل فورًا 🌷`,
      0);
    if (drafts.filter(d => d.kind === 'measure').length >= 5) break;
  }

  // 4) pending custom quotes — oldest first
  all(
    `SELECT cr.id, ${nameExpr} AS name, ${phoneExpr} AS phone, cr.created_at
     FROM custom_requests cr JOIN customers c ON c.id = cr.customer_id
     JOIN orders o ON o.id = cr.customer_id
     WHERE cr.status = 'review' ORDER BY cr.created_at ASC LIMIT 5`
  ).forEach((r) => push('quote', `CR-${r.id}`, r.name, r.phone,
    `أهلاً ${r.name} 🌷 معاكِ MAVI — تصميمك الخاص وصلنا وبانراجعه بعناية دلوقتي، وهنرد عليك بالتفاصيل والتسعير وأقرب ميعاد تنفيذ في أسرع وقت. بنحضّره بعناية عشان يطلع في مستوى تصميمك 🌷`,
    Math.max(0, Math.round((Date.now() - new Date(String(r.created_at).replace(' ', 'T') + 'Z').getTime()) / 864e5))));

  // 5) outstanding balance — oldest first (amount is HER real number)
  const actives = all(
    `SELECT o.id, o.code, ${nameExpr} AS name, ${phoneExpr} AS phone, o.delivery_fee, o.created_at,
       COALESCE((SELECT SUM(oi.unit_price * oi.qty) FROM order_items oi WHERE oi.order_id = o.id), 0) AS goods,
       COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status NOT IN ('cancelled') ORDER BY o.created_at ASC`
  );
  const outstanding = actives
    .map((r) => ({ ...r, due: Math.max(0, (r.goods || 0) + (r.delivery_fee || 0) - (r.paid || 0)) }))
    .filter((r) => r.due > 0)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .slice(0, 5);
  outstanding.forEach((r) => push('balance', r.code, r.name, r.phone,
    `أهلاً ${r.name} 🌷 معاكِ MAVI — لفتة ودودة بسيطة: باقي من إجمالي طلبك (${r.code}) ${egp(r.due)}. لو الدفع تم يبقى سلمت ومتنساش تأكيدلي، ولو لسه نقدر نسهّلك الدفع بإنستا باي أو فودافون كاش فورًا 🌷`,
    Math.max(0, Math.round((new Date(today) - new Date(String(r.created_at).slice(0, 10))) / 864e5))));

  return { drafts, situations: OUTREACH_SITUATIONS, computed_at: Date.now() };
}

function listRecent(limit = 8) {
  const rows = all('SELECT * FROM fahmy_ideas ORDER BY day DESC LIMIT ?', Math.max(1, Math.min(30, Number(limit) || 8)));
  return rows.map(rowToIdea);
}

function markRead(day) {
  const d = day && /^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? String(day) : todayKey();
  run('UPDATE fahmy_ideas SET is_new = 0, read_at = ? WHERE day = ? AND is_new = 1', Date.now(), d);
  return rowToIdea(get('SELECT * FROM fahmy_ideas WHERE day = ?', d));
}

module.exports = { ensureTodayIdea, listRecent, markRead, todayKey, collectBrief, buildIdeaForDay, topicsFromBrief, sanitizeBriefForAi, briefFacts, tryAiIdea, dailySteer, buildLocalPost, buildLocalAd, buildImageSpecForIdea, normalizeImageSpec, postStyleForDay, aiStatusSummary, toggleExecStep, resetExec, financeBrief, collectFinanceBrief, geoAudit, bestPosting, geoWatchStatus, runGeoWatchOnce, markGeoWatchSeen, startGeoWatcher, readyPosts, outreachDrafts, dropTodayIdea, familyFor,
  /* reset the upgrade throttle: called right after the owner saves a research
     key so today's local idea upgrades immediately; also used by tests */
  resetAiThrottle() { FAHMY_AI_LAST_FAIL = 0; fahmyAiInflight = null; },
  _testResetAiThrottle() { FAHMY_AI_LAST_FAIL = 0; fahmyAiInflight = null; } };
