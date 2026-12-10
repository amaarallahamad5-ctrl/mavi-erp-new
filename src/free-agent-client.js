'use strict';
/* وكيل مجاني (free agent) — keyless AI fallback for Fahmy's daily research.
   Owner request (26.11): «لو انت قدرت تجيب وكيل مجاني تبقي شاطر» — fahmy's
   AI-first chain is: (1) the gated OpenRouter config (env or owner-saved key),
   (2) THIS keyless free agent, (3) the honest local real-data builder.
   Hard guarantees (same posture as the rest of the office):
   - receives the ULTRA-sanitized brief only: counts, stages, dates, public
     style names — NO order codes, NO customer names, NO phones, NO
     measurements, NO money (the brief builder enforces this and tests lock it)
   - disabled in staging mode and by MAVI_FREE_AGENT_ENABLED=0
   - one-shot call, no retries; any failure -> the caller falls back honestly
   - response is strictly parsed/validated before it ever reaches the owner */

const { isStagingMode, recordOutboundTelemetry } = require('./staging-guard');

const FREE_AGENT_HOST = 'text.pollinations.ai';
const FREE_AGENT_PATH = '/openai';
const FREE_AGENT_MODEL = 'openai';
const MAX_BYTES = 65536;

function freeAgentEnabled() {
  if (isStagingMode()) return false;
  if (process.env.MAVI_FREE_AGENT_ENABLED === '0') return false;
  return true;
}

/* Minimal OpenAI-compatible POST transport (no auth header at all). */
function createFreeAgentTransport({ timeoutMs = 22000 } = {}) {
  return async function freeTransport(body) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`https://${FREE_AGENT_HOST}${FREE_AGENT_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const text = await res.text();
      if (text.length > MAX_BYTES + 1) throw new Error('free_agent_response_too_large');
      return { status: res.status, raw: Buffer.from(text, 'utf8') };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

/* Lenient rescue: small free models sometimes return truncated or bordered
   JSON after the manager-mode expansion. If the TITLE and BODY fields are
   intact as quoted strings, recover them (analysis/measure stay optional) —
   an honest idea beats a lost day. The `steps` array is salvaged too when it
   survived the cut: an execution plan with no steps cannot be ticked off. */
function recoverTruncatedIdea(text) {
  const src = String(text || '');
  const field = (name) => {
    const m = src.match(new RegExp('"' + name + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"', 'm'));
    if (!m) return '';
    try { return JSON.parse('"' + m[1] + '"'); } catch (_) { return ''; }
  };
  const title = field('title');
  const body = field('body');
  if (title.length < 8 || title.length > 160) return null;
  if (body.length < 150 || body.length > 2200) return null;
  const steps = [];
  const at = src.search(/"steps"\s*:\s*\[/);
  if (at !== -1) {
    const open = src.indexOf('[', at);
    let region = src.slice(open + 1);
    const close = region.indexOf(']');
    if (close !== -1) region = region.slice(0, close); // cut at the array end, keep a partial tail out
    const re = /"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(region)) && steps.length < 8) {
      let v = '';
      try { v = JSON.parse('"' + m[1] + '"'); } catch (_) { continue; }
      v = String(v).trim();
      if (v.length >= 3 && v.length <= 220) steps.push(v);
    }
  }
  return { title, body, steps, analysis_ar: '', measure_ar: '' };
}

function extractJsonObject(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const start = s.indexOf('{');
  if (start === -1) return null;
  const end = s.lastIndexOf('}');
  if (end <= start) return null;
  return s.slice(start, end + 1);
}

function buildFahmyFreeBody(brief, steer = null) {
  if (!brief || typeof brief !== 'object' || Array.isArray(brief)) {
    throw new Error('invalid_fahmy_brief');
  }
  const steerLabel = steer && typeof steer.label === 'string' ? steer.label.slice(0, 120) : '';
  const steerHint = steer && typeof steer.hint === 'string' ? steer.hint.slice(0, 300) : '';
  const steerAvoid = steer && Array.isArray(steer.avoid) ? steer.avoid.filter(x => typeof x === 'string').slice(0, 7) : [];
  const steerTopics = steer && Array.isArray(steer.topics) ? steer.topics.filter(x => typeof x === 'string').slice(0, 7) : [];
  const steerStyle = steer && steer.style && typeof steer.style === 'object'
    ? { key: String(steer.style.key || '').slice(0, 30), label: String(steer.style.label || '').slice(0, 90), rules: String(steer.style.rules || '').slice(0, 320) }
    : null;
  const steerOpeners = steer && Array.isArray(steer.avoidOpeners)
    ? steer.avoidOpeners.filter(x => typeof x === 'string' && x.trim()).slice(0, 7) : [];
  const systemPrompt =
    'أنت فهمي، مدير تسويق محترف خبير لبراند MAVI لتفصيل الفساتين على المقاس — تفكر نيابة عن فريق تسويق كامل ' +
    '(باحث بيانات، مستشار سوق ومنافسين، خبير محتوى وقنوات، مخطط تنفيذ)، وبتجهز للمالكة فكرة واحدة كل يوم ' +
    'بعد بحث عميق في بيانات النظام المعطاة (أرقام حقيقية لحظة الفحص). فكر على مهلك كأنك مدير قوي: ' +
    'أولا حلل الموقف من الأرقام، ثانيا اقرأ السوق والموسم والمنافسين من خبرتك العامة في سوق فساتين الطلب على المقاس في مصر ' +
    '(اتجاهات البحث والمنصات من معرفتك بالسوق — ومن غير اختراع أي رقم أو اسم منافس)، ثالثا خذ قرارك وعلّل، ' +
    'رابعا اكتب الفكرة وخطة تنفيذها، خامسا حدد كيف نقيس نجاحها. ' +
    (steerLabel
      ? 'ابنِ فكرة النهاردة على خطة اليوم المحددة في angle مع الالتزام بـ plan_hint، ولو الأرقام المتعلقة بها صفر أو مش موجودة في البيانات اختر أقرب زاوية حقيقية موجودة ووضّح السبب داخل التحليل؛ ' +
        'وممنوع التكرار أو التشابه القريب مع العناوين الموجودة في avoid_recent_titles (دي أفكار أيام سابقة)؛ '
      : '') +
    'قواعد إلزامية: استخدم فقط الأرقام والحقائق الموجودة في البيانات المعطاة — ممنوع تمامًا اختراع أي رقم أو حالة؛ ' +
    'ممنوع ذكر أي اسم عميلة أو رقم هاتف أو سعر أو تكلفة؛ ' +
    'عربي بسيط مفهوم بصوت فهمي مباشر للمالكة، بدون مصطلحات تقنية وبدون ذكر أي مزود خدمة أو ذكاء اصطناعي؛ ' +
    'الفكرة لازم تكون قوية وعملية: تشرح الموقف بالأرقام، توضّح ليه دي أولوية، وتدي خطة عمل واضحة قابلة للتنفيذ النهاردة؛ ' +
    'التفاصيل الكاملة مطلوبة — من ٧٠٠ إلى ١٦٠٠ حرف بسطور قصيرة منظمة؛ ' +
    'ممنوع أي إرسال تلقائي أو وعد بالتواصل مع العميلات نيابة عن المالكة. ' +
    'أعد JSON فقط بمفاتيح: analysis (تحليل المدير قبل الفكرة — الموقف من الأرقام + قراءة السوق والموسم والمنافسين + القرار وليه، من ١٢٠ إلى ٩٠٠ حرف)، ' +
    'title (عنوان قوي محدد حتى ١٤٠ حرف)، body (التفاصيل الكاملة من ٧٠٠ إلى ١٦٠٠ حرف)، steps (مصفوفة من ٣ إلى ٦ خطوات عملية قصيرة)، ' +
    'measure (إزاي نعرف إن الفكرة نجحت — من علامة لتلات علامات بسيطة، حتى ٣٠٠ حرف)، ' +
    'post (بوست تسويقي جاهز للنشر على فيسبوك أو إنستجرام باسم MAVI يقدّم فكرة اليوم للعميلات — من ١٥٠ إلى ٩٠٠ حرف، ' +
    'مكتوب بالكامل بالأسلوب المحدد في post_style: الافتتاحية والإغلاق وبنية النص لازم يطبّقوا rules بتاعته، ' +
    'وممنوع افتتاحيات مكررة من avoid_recent_openers أو صيغ جاهزة زي «لو بتحبي…» و«إيه رأيك…» أو ختام البوست بسؤال «ولا»، ' +
    'وإيموجي بحد أقصى اتنين في أماكن متغيّرة مش في كل سطر، ' +
    'جودة الكتابة إلزامية: عربي معاصر احترافي ومحكم — جمل قصيرة محددة، افتتاحية تمس الفكرة في سطر واحد بلا مقدمات إنشائية، ' +
    'وممنوع التعابير الجاهزة القديمة والزخرفة الفارغة والنبرة المستهلكة اللي في رسائل البراندات من سنين (مثل «كل فستان يستحق…» و«تفاصيل تليق بك» و«لأنك تستحقي الأفضل») — ' +
    'اكتب بنبرة علامة حديثة واثقة يقرأها ناس محترفة النهاردة، ' +
    'يذكر ما هو عام ومعلوم فقط: أسماء الموديلات والأسعار العامة ومدة التنفيذ — ممنوع أسماء عميلات أو أرقام مخترعة أو تفاصيل طلبات خاصة، ' +
    'وهاشتاقات مثل #MAVI #تفصيل_على_المقاس، ولو محتاج رابط المتجر اكتبي [رابط المتجر] كنص ثابت)، ' +
    'وad (إعلان مدفوع كامل جاهز للاستخدام المباشر — object بمفاتيح: headline عنوان إعلاني عام حتى ١٠٠ حرف من غير أرقام الطلبات، ' +
    'primary_text نص الإعلان من ١٠٠ إلى ٦٠٠ حرف (ممكن يعيد صياغة البوست بدون هاشتاقات)، audience وصف الجمهور المستهدف حتى ١٦٠ حرف، ' +
    'placement مكان النشر حتى ٨٠ حرف، objective الهدف حتى ٨٠ حرف، cta نص زر الحث على الإجراء حتى ٤٠ حرف، ' +
    'budget_egp رقم ميزانية يومية مقترحة بين ١٠ و٥٠٠٠، duration_days رقم مدة الحملة أيام بين ١ و٣٠، ' +
    'tips مصفوفة من ٢ إلى ٣ نصائح تنفيذية قصيرة). كل نصوص الإعلان عامة وآمنة للنشر — ممنوع أي كود طلب أو اسم عميلة.';
  return {
    model: FREE_AGENT_MODEL,
    referrer: 'mavi-erp',
    private: true,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: JSON.stringify({
          task: 'fahmy_daily_idea',
          data: brief,
          ...(steerLabel ? { angle: steerLabel, plan_hint: steerHint, avoid_recent_titles: steerAvoid } : {}),
          ...(steerTopics.length ? { avoid_recent_topics: steerTopics } : {}),
          ...(steerStyle ? { post_style: steerStyle } : {}),
          ...(steerOpeners.length ? { avoid_recent_openers: steerOpeners } : {}),
          note: 'كل الأرقام في data حقيقية من قاعدة بيانات النظام لحظة الفحص — التحليل مبني عليها فقط',
        }),
      },
    ],
    stream: false,
    max_tokens: 3500,
    temperature: 0.6,
  };
}

function parseFahmyFreeResponse(status, rawBuffer) {
  if (status !== 200) throw new Error('free_agent_http_' + status);
  const buf = Buffer.isBuffer(rawBuffer) ? rawBuffer : Buffer.from(String(rawBuffer || ''), 'utf8');
  if (buf.length === 0 || buf.length > MAX_BYTES) throw new Error('invalid_free_agent_response');
  let doc;
  try { doc = JSON.parse(buf.toString('utf8')); } catch {
    // the envelope itself may be truncated — the idea fields may still be intact
    const rescuedDoc = recoverTruncatedIdea(buf.toString('utf8'));
    if (rescuedDoc) return { ...rescuedDoc, model_reported: 'pollinations:openai' };
    throw new Error('invalid_free_agent_response');
  }
  const choice = doc && Array.isArray(doc.choices) && doc.choices[0];
  const content = choice && choice.message && typeof choice.message.content === 'string'
    ? choice.message.content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
    : '';
  if (!content) throw new Error('invalid_free_agent_response');
  let idea;
  try {
    idea = JSON.parse(content);
  } catch (_) {
    const extracted = extractJsonObject(content);
    idea = null;
    if (extracted) {
      try { idea = JSON.parse(extracted); } catch (_) { idea = null; }
    }
    if (!idea) idea = recoverTruncatedIdea(content);
    if (!idea) throw new Error('invalid_free_agent_response');
  }
  if (!idea || typeof idea !== 'object' || Array.isArray(idea)) throw new Error('invalid_free_agent_response');
  const title = typeof idea.title === 'string' ? idea.title.trim() : '';
  const bodyText = typeof idea.body === 'string' ? idea.body.trim() : '';
  if (title.length < 8 || title.length > 160) throw new Error('invalid_free_agent_response');
  if (bodyText.length < 150 || bodyText.length > 2200) throw new Error('invalid_free_agent_response');
  let steps = [];
  if (idea.steps !== undefined && idea.steps !== null) {
    if (!Array.isArray(idea.steps) || idea.steps.length > 8) throw new Error('invalid_free_agent_response');
    steps = idea.steps
      .filter(x => typeof x === 'string' && x.trim().length >= 3 && x.trim().length <= 220)
      .map(x => x.trim());
  }
  // NOTE: an empty `steps` array is valid SHAPE but not a usable plan — the
  // owner ticks the plan off step by step, so an idea with no steps is a dead
  // notebook. That USABILITY rule lives in ONE place (the acceptance gate in
  // office-fahmy, MIN_IDEA_STEPS) so the key engine and this free agent are
  // held to exactly the same standard; here we only validate the shape of
  // what survived (strings, count) — and a TRUNCATED reply keeps whatever
  // steps survived the cut (see recoverTruncatedIdea: an honest idea beats a
  // lost day).
  const analysis = typeof idea.analysis === 'string' && idea.analysis.trim().length >= 40 && idea.analysis.trim().length <= 1100
    ? idea.analysis.trim() : '';
  const measure = typeof idea.measure === 'string' && idea.measure.trim().length >= 20 && idea.measure.trim().length <= 380
    ? idea.measure.trim() : '';
  const post = typeof idea.post === 'string' && idea.post.trim().length >= 60 && idea.post.trim().length <= 1200
    ? idea.post.trim() : '';
  // the ad is OPTIONAL at this layer: shape-only check here, full validation
  // (normalizeAd) lives in office-fahmy so every engine is held to one standard
  const ad = idea.ad && typeof idea.ad === 'object' && !Array.isArray(idea.ad) ? idea.ad : null;
  return { title, body: bodyText, steps, analysis_ar: analysis, measure_ar: measure, post_ar: post, ad, model_reported: 'pollinations:openai' };
}

/* Gated keyless generation: explicit brief (+ injectable transport for tests).
   Throws on any failure — the caller owns the honest fallback chain. */
async function generateFahmyIdeaFree(brief, options = {}) {
  if (!freeAgentEnabled()) throw new Error('free_agent_disabled');
  const transport = typeof options.transport === 'function'
    ? options.transport
    : createFreeAgentTransport({ timeoutMs: options.timeoutMs || 22000 });
  const body = buildFahmyFreeBody(brief, options.steer || null);
  let parsed;
  try {
    const { status, raw } = await transport(body);
    parsed = parseFahmyFreeResponse(status, raw);
  } finally {
    if (typeof options.transport !== 'function') {
      try { recordOutboundTelemetry('free_agent_fahmy', 'network_attempt'); } catch (_) { /* best-effort */ }
    }
  }
  return { ...parsed, mode: 'free_agent', ai_generated: true };
}

module.exports = {
  FREE_AGENT_HOST,
  FREE_AGENT_MODEL,
  freeAgentEnabled,
  createFreeAgentTransport,
  buildFahmyFreeBody,
  parseFahmyFreeResponse,
  generateFahmyIdeaFree,
};
