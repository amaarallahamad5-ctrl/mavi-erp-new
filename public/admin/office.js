/* MAVI Admin Office UI — «ملخص يومك», Owner Draft Approvals, and 17 Responsibility Templates.
   All RBAC, financial isolation, and stale-facts checks remain enforced on the server. */
(function () {
  'use strict';

  function defaultComposeState() {
    return {
      kind: 'order_followup_draft',
      order_code: '',
      request_id: '',
      focus: 'schedule',
      product_id: 'DEMO-PUBLIC-01',
      channel: 'instagram',
      daily_budget_egp: '100',
      holiday_budget_egp: '100',
      error: '',
    };
  }

  function defaultContextState() {
    return {
      mode: '', // 'order' | 'order_modal' | 'style' | 'custom' | 'ops' | 'desk'
      ref: '',
      title: '',
      phone: '',
      cases: [],
      jobs: [],
      allowedKinds: [],
      roleObj: null,
      targets: { orders: [], styles: [], custom_requests: [] },
      deskKind: '',
      deskOrderCode: '',
      deskFocus: 'schedule',
      deskStyleId: '',
      deskCustomId: '',
      deskChannel: 'instagram',
    };
  }

  const OFFICE_STATE = {
    tab: 'summary', // 'summary' | 'drafts'
    roleFilter: '',
    deptFilter: 'all',
    jobStatusFilter: 'all',
    loading: false,
    error: '',
    loadedOnce: false,
    freshData: false,
    cases: [],
    jobs: [],
    roles: [],
    allowedKinds: [],
    teamNote: '',
    statusInfo: null,
    scheduler: null, // التشغيل التلقائي للمكتب (المالكة فقط)
    staleAlerts: {}, // jobId -> { code, message }
    editingJobId: '',
    editingText: '',
    compose: defaultComposeState(),
    ctx: defaultContextState(),
    fahmy: { unread: 0, loadedOnce: false }, // فهمي بتاع التسويق — daily idea badge
  };

  function findJobAny(jobId) {
    return OFFICE_STATE.jobs.find(j => j.id === jobId)
      || (OFFICE_STATE.ctx && Array.isArray(OFFICE_STATE.ctx.jobs) ? OFFICE_STATE.ctx.jobs.find(j => j.id === jobId) : null)
      || null;
  }

  const OFFICE_INFLIGHT = new Set();
  let OFFICE_SESSION_GEN = 0;

  function currentUserId() {
    return typeof USER !== 'undefined' && USER ? USER.id : null;
  }

  function isCurrentSession(gen, uid) {
    return gen === OFFICE_SESSION_GEN && currentUserId() !== null && currentUserId() === uid;
  }

  function resetOfficeState() {
    OFFICE_SESSION_GEN += 1;
    OFFICE_INFLIGHT.clear();
    OFFICE_STATE.tab = 'summary';
    OFFICE_STATE.roleFilter = '';
    OFFICE_STATE.deptFilter = 'all';
    OFFICE_STATE.jobStatusFilter = 'all';
    OFFICE_STATE.loading = false;
    OFFICE_STATE.error = '';
    OFFICE_STATE.loadedOnce = false;
    OFFICE_STATE.freshData = false;
    OFFICE_STATE.cases = [];
    OFFICE_STATE.jobs = [];
    OFFICE_STATE.roles = [];
    OFFICE_STATE.allowedKinds = [];
    OFFICE_STATE.teamNote = '';
    OFFICE_STATE.statusInfo = null;
    OFFICE_STATE.scheduler = null;
    OFFICE_STATE.staleAlerts = {};
    OFFICE_STATE.editingJobId = '';
    OFFICE_STATE.editingText = '';
    OFFICE_STATE.compose = defaultComposeState();
    OFFICE_STATE.ctx = defaultContextState();
    OFFICE_STATE.fahmy = { unread: 0, loadedOnce: false };
  }
  window.maviResetOfficeState = resetOfficeState;

  function esc(x) {
    return typeof safeCustom === 'function'
      ? safeCustom(x)
      : String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function handleSessionExpired() {
    resetOfficeState();
    try {
      const modal = document.getElementById('modal');
      if (modal) modal.classList.remove('of-wide');
      const ovl = document.getElementById('ovl');
      if (ovl) ovl.classList.remove('on');
    } catch (_) {}
    if (typeof logoutLocal === 'function') logoutLocal();
    if (typeof loginScreen === 'function') loginScreen();
    const errEl = document.getElementById('lerr');
    if (errEl) {
      errEl.textContent = 'انتهت الجلسة — سجّلي الدخول مرة أخرى للمتابعة.';
    }
  }
  window.maviHandleAdminSessionExpired = handleSessionExpired;

  async function officeApi(subPath, opts = {}, callerGen = OFFICE_SESSION_GEN, callerUid = currentUserId()) {
    const headers = { 'Content-Type': 'application/json' };
    if (typeof TOKEN !== 'undefined' && TOKEN) {
      headers.Authorization = 'Bearer ' + TOKEN;
      headers['X-Mavi-Token'] = TOKEN;
    }
    const res = await fetch('/api/admin/office' + subPath, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (_) {}

    if (!isCurrentSession(callerGen, callerUid)) {
      const staleErr = new Error('stale_session');
      staleErr.staleSession = true;
      throw staleErr;
    }

    if (res.status === 401) {
      handleSessionExpired();
      const authErr = new Error('session_expired');
      authErr.status = 401;
      throw authErr;
    }
    if (!res.ok) {
      const err = new Error((data && data.message) || 'تعذر تنفيذ العملية؛ حاولي مرة أخرى');
      err.status = res.status;
      err.code = data && data.error ? data.error : 'office_error';
      err.data = data;
      throw err;
    }
    return data;
  }

  function makeIdempotencyKey(prefix) {
    const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    return `${prefix}-${rand}`;
  }

  const JOB_STATUS_LABELS = {
    queued: { label: 'في الطابور (لم تُولَّد بعد)', cls: 'test' },
    running: { label: 'قيد التحضير المحلي', cls: 'warn' },
    review: { label: 'بانتظار مراجعة المالكة', cls: 'warn' },
    approved: { label: 'مسودة معتمدة (محفوظة فقط)', cls: 'ok' },
    rejected: { label: 'مسودة مرفوضة', cls: 'urgent' },
    failed: { label: 'توقفت بعد حد المحاولات', cls: 'urgent' },
  };

  /* بطاقة الطلب الموحدة: تشتغل مع المسودات الجديدة والقديمة.
     تفكك النص لأجزاء (التفاصيل / القرار المهني / الإذن المطلوب)
     ولو المسودة قديمة بدون علامات، بتبني قرار واضح حسب النوع. */
  const KIND_OWNER_AR = {
    order_followup_draft: ['نور', 'منسقة الطلبات والمقاسات'],
    workshop_followup_draft: ['هنا', 'منسقة الورش والإنتاج'],
    quality_delivery_checklist: ['دينا', 'مسؤولة الجودة والتسليم'],
    customer_reply_draft: ['بسمة', 'مسؤولة خدمة العميلات'],
    deposit_followup_draft: ['عمر', 'المحاسب'],
    custom_design_followup_draft: ['نور', 'منسقة الطلبات والمقاسات'],
    style_page_copy_draft: ['ليلى', 'كاتبة المحتوى'],
    collection_copy_draft: ['ليلى', 'كاتبة المحتوى'],
    delivery_promise_draft: ['نور', 'منسقة الطلبات والمقاسات'],
    content_draft: ['ليلى', 'كاتبة المحتوى'],
    visual_reel_brief: ['مايا', 'مصممة المحتوى المرئي'],
    landing_page_check: ['كريم', 'مدير التسويق والنمو'],
    community_followup_draft: ['بسمة', 'مسؤولة خدمة العميلات'],
    seo_readiness_check: ['نادين', 'مسؤولة تحسين الظهور'],
    campaign_brief: ['كريم', 'مدير التسويق والنمو'],
    paid_ad_setup_draft: ['زياد', 'مسؤول الإعلانات المدفوعة'],
    daily_ops_triage: ['سلمى', 'مديرة التشغيل'],
    executive_weekly_plan: ['رامي', 'المدير العام'],
    security_privacy_audit: ['طارق', 'مسؤول الأمان والجودة'],
    erp_data_health_report: ['يوسف', 'مسؤول بيانات وربط ERP'],
    funnel_report: ['كريم', 'مدير التسويق والنمو'],
  };
  const KIND_DECISION_AR = {
    order_followup_draft: 'أوافقي على إرسال هذه المتابعة للعميلة يدويًا (واتساب/اتصال منك أنتِ).',
    workshop_followup_draft: 'أوافقي على استخدام هذا الكشف في متابعة الورش اليوم.',
    quality_delivery_checklist: 'أوافقي على اعتماد هذه القائمة لفحص القطع قبل التسليم.',
    customer_reply_draft: 'أوافقي على إرسال هذا الرد للعميلة يدويًا بعد تأكيد بياناتها.',
    deposit_followup_draft: 'أوافقي على متابعة العميلة بخصوص العربون المطلوب.',
    custom_design_followup_draft: 'أوافقي على مراجعة وتسعير طلب التصميم بالشروط المقترحة.',
    style_page_copy_draft: 'أوافقي على كتابة هذا الوصف على صفحة الموديل فورًا — التنفيذ حقيقي ويحدّث النص الظاهر والوصف التعريفي لمحركات البحث (SEO)، والاسترجاع متاح بعدها.',
    collection_copy_draft: 'أوافقي على كتابة هذا الوصف تحت المجموعة في المتجر فورًا (تنفيذ حقيقي — والاسترجاع متاح بعدها).',
    delivery_promise_draft: 'أوافقي على تسجيل موعد التسليم المقترح على الطلب فورًا (تنفيذ حقيقي — لا يمس السعر أو المقاسات).',
    content_draft: 'أوافقي على نشر هذا البوست على الحساب الرسمي (يدويًا منك).',
    visual_reel_brief: 'أوافقي على بدء تصوير الريل حسب هذه الخطة.',
    landing_page_check: 'أوافقي على تنفيذ التحسينات المقترحة على صفحة الموديل.',
    community_followup_draft: 'أوافقي على إرسال هذا الرد للعميلة المهتمة.',
    seo_readiness_check: 'أوافقي على استكمال النواقص قبل الترويج.',
    campaign_brief: 'أوافقي على خطة الحملة بهذا السقف (الإطلاق الفعلي يدوي منك).',
    paid_ad_setup_draft: 'أوافقي على إعداد الحملة بهذه المواصفات (التفعيل يدوي منك).',
    daily_ops_triage: 'أوافقي على هذه الأولويات وتوجيه فريق التشغيل بها.',
    executive_weekly_plan: 'أوافقي على خطة الأسبوع والأولويات المقترحة.',
    security_privacy_audit: 'اطلعتِ على التقرير — أي إجراء أمان يبقى بقرارك.',
    erp_data_health_report: 'اطلعتِ على التقرير — أي تنظيف بيانات يبقى بقرارك.',
    funnel_report: 'اطلعتِ على التحليل — أي خطوة تسويقية تالية بقرارك.',
  };
  function officeRequestParts(j, res) {
    const kindLabel = JOB_KIND_LABELS[j.kind] || j.kind;
    const owner = KIND_OWNER_AR[j.kind] || ['فريق MAVI', 'الشركة الافتراضية'];
    const text = res && typeof res.text === 'string' ? res.text : '';
    const PERMISSION_MARK = '🙋 الإذن المطلوب منك';
    const DECISION_MARK = '🎯 قراري';
    let details = text;
    let rationale = '';
    let decision = '';
    if (text.includes(PERMISSION_MARK)) {
      const pIdx = text.indexOf(PERMISSION_MARK);
      decision = text.slice(pIdx + PERMISSION_MARK.length).replace(/^[:：\s]+/, '').split('\n')[0].trim();
      details = text.slice(0, pIdx).trim();
      if (details.includes(DECISION_MARK)) {
        const dIdx = details.indexOf(DECISION_MARK);
        rationale = details.slice(dIdx + DECISION_MARK.length).replace(/^[:：\s]+/, '').trim();
        details = details.slice(0, dIdx).trim();
      }
    }
    if (!decision) decision = KIND_DECISION_AR[j.kind] || 'المطلوب قرارك: الموافقة ليتحول هذا العمل لخطوة تنفيذ — أو الرفض لإعادة الصياغة.';
    const asksFirst = (details.split('\n').map(s => s.trim()).find(s => s.length > 15) || details.slice(0, 140) || kindLabel).replace(/[«»]/g, '').slice(0, 160);
    return { ownerName: owner[0], ownerRole: owner[1], kindLabel, details, rationale, decision, asksFirst };
  }
  function officeRequestCard(j, res, inflight) {
    const p = officeRequestParts(j, res);
    return `
      <div class="of-request-card" data-request-card="${esc(j.id)}" style="border:1px solid #bfdfc2;border-inline-start:4px solid #1a7f37;border-radius:12px;padding:12px 14px;margin-bottom:12px;background:#f7fbf7">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
          <strong style="color:#14532d;font-size:14px">⬅ القرار المطلوب منك:</strong>
          <span class="of-pill test">${esc(p.kindLabel)}</span>
        </div>
        ${p.decision ? `<div style="margin-top:6px">${esc(p.decision)}</div>` : ''}
        ${(() => {
          const sugs = Array.isArray(j.suggestions) ? j.suggestions : [];
          if (!sugs.length) return '';
          return `
            <div style="margin-top:10px;border-top:1px dashed #cfe3d1;padding-top:10px">
              <div style="font-size:12.5px;font-weight:700;color:#14532d">⚡ اقتراحات جاهزة تتعمل من الكارت — اختاري واحد ودوسي «تطبيق»:</div>
              <div style="display:grid;gap:6px;margin-top:8px">
                ${sugs.map(sg => `
                  <label style="display:flex;gap:8px;align-items:flex-start;border:1px solid #d8e8da;border-radius:10px;padding:8px 10px;background:#ffffff;cursor:pointer;font-size:12.5px;color:#243b53">
                    <input type="radio" name="of-sug-${esc(j.id)}" value="${esc(sg.id)}" style="margin-top:3px">
                    <span><strong>${esc(sg.label_ar)}</strong><br><small style="color:#5a6b82;line-height:1.7">${esc(sg.detail_ar)}</small></span>
                  </label>`).join('')}
              </div>
              <div class="of-actions" style="margin-top:8px">
                <button type="button" class="btn sm" data-apply-sug-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeApplySuggestion(this.dataset.applySugJob)" title="تنفيذ حقيقي فوري على النظام — من غير إرسال أي حاجة للعميلة">
                  ⚡ تطبيق الاختيار على النظام
                </button>
                <small style="color:#5a6b82">التطبيق تعديل مباشر في بيانات النظام — الرسايل للعميلات زي ما هي بإيدك.</small>
              </div>
            </div>`;
        })()}
        <div class="of-actions" style="margin-top:10px">
          <button type="button" class="btn primary" data-approve-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeDecideJob(this.dataset.approveJob, 'approve')">
            ${inflight ? 'جاري تسجيل القرار...' : (ACTION_KINDS.has(j.kind) ? '✅ اعتماد — يتنفذ على الموقع فورًا ويتحقق تلقائيًا' : '✅ اعتماد — المسودة تبقى جاهزة للاستخدام')}
          </button>
          <button type="button" class="btn danger" data-reject-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeDecideJob(this.dataset.rejectJob, 'reject')">
            ✗ مرفوض — تتحضر من جديد بصياغة تانية
          </button>
        </div>
        ${ACTION_KINDS.has(j.kind)
          ? `<small style="color:#8a5a00;display:block;margin-top:6px">الاعتماد هنا تنفيذ حقيقي على الموقع مع تحقق تلقائي — القيمة السابقة محفوظة وتقدري ترجعيها بضغطة.</small>`
          : `<small style="color:var(--muted);display:block;margin-top:6px">الاعتماد بيخلي النص جاهز للنسخ — النشر أو الإرسال للعميلات دايمًا منكِ يدويًا.</small>`}
      </div>`;
  }

  const JOB_KIND_LABELS = {
    order_followup_draft: 'مسودة متابعة طلب عميلة',
    workshop_followup_draft: 'كشف متابعة ورشة وتنفيذ',
    quality_delivery_checklist: 'قائمة فحص الجودة قبل التسليم',
    care_campaign_draft: 'حملة عناية للعميلات (أسبوعية)',
    customer_reply_draft: 'مسودة رد للعميلة',
    deposit_followup_draft: 'متابعة عربون ومستحقات',
    custom_design_followup_draft: 'مراجعة وتسعير تصميم خاص',
    style_page_copy_draft: 'وصف صفحة الموديل',
    collection_copy_draft: 'وصف مجموعة المتجر',
    delivery_promise_draft: 'موعد تسليم مقترح',
    content_draft: '🤖 مسودة بوست تسويقي (تتولد بالـ AI)',
    visual_reel_brief: 'خطة ريل للموديل',
    landing_page_check: 'فحص صفحة الموبايل قبل الترويج',
    community_followup_draft: 'رد جاهز على استفسار',
    seo_readiness_check: 'فحص جاهزية صفحة الموديل',
    campaign_brief: '🤖 موجز حملة (تتولد بالـ AI)',
    paid_ad_setup_draft: 'إعداد حملة إعلانية (تخطيط مالي)',
    daily_ops_triage: 'قائمة أولويات التشغيل اليومية',
    executive_weekly_plan: 'خطة أولويات الأسبوع',
    security_privacy_audit: 'فحص الخصوصية والصلاحيات',
    erp_data_health_report: 'تقرير سلامة البيانات',
    funnel_attribution_report: 'تقرير قمع التحويل',
  };

  async function fetchOfficeBundle({ sync = true, expectedGen = OFFICE_SESSION_GEN, expectedUid = currentUserId() } = {}) {
    if (!isCurrentSession(expectedGen, expectedUid)) return false;
    OFFICE_STATE.loading = true;
    OFFICE_STATE.error = '';
    try {
      const [casesRes, jobsRes, teamRes, statusRes, schedRes] = await Promise.all([
        officeApi('/cases' + (sync ? '?sync=1' : ''), {}, expectedGen, expectedUid),
        officeApi('/jobs', {}, expectedGen, expectedUid),
        officeApi('/team', {}, expectedGen, expectedUid),
        officeApi('/status', {}, expectedGen, expectedUid),
        isOwner()
          ? officeApi('/scheduler', {}, expectedGen, expectedUid).catch((err) => {
              // Session expiry must still propagate; anything else just hides the box.
              if (err && (err.status === 401 || err.staleSession)) throw err;
              return null;
            })
          : Promise.resolve(null),
      ]);
      if (!isCurrentSession(expectedGen, expectedUid)) return false;

      OFFICE_STATE.cases = Array.isArray(casesRes.cases) ? casesRes.cases : [];
      OFFICE_STATE.jobs = Array.isArray(jobsRes.jobs) ? jobsRes.jobs : [];
      OFFICE_STATE.roles = Array.isArray(teamRes.roles) ? teamRes.roles : [];
      OFFICE_STATE.allowedKinds = Array.isArray(teamRes.allowed_job_kinds) ? teamRes.allowed_job_kinds : [];
      OFFICE_STATE.teamNote = teamRes.note || '';
      OFFICE_STATE.statusInfo = statusRes || null;
      OFFICE_STATE.scheduler = schedRes || null;
      OFFICE_STATE.lastAutoPrepare = jobsRes.auto_prepare || null;
      OFFICE_STATE.loadedOnce = true;

      if (OFFICE_STATE.allowedKinds.length && !OFFICE_STATE.allowedKinds.some(k => k.kind === OFFICE_STATE.compose.kind)) {
        OFFICE_STATE.compose.kind = OFFICE_STATE.allowedKinds[0].kind;
      }
      if (!OFFICE_STATE.compose.order_code) {
        const firstOrderCase = OFFICE_STATE.cases.find(c => c.subject_type === 'order' && c.subject_code);
        if (firstOrderCase) {
          OFFICE_STATE.compose.order_code = firstOrderCase.subject_code;
        } else if (typeof CACHE !== 'undefined' && Array.isArray(CACHE.orders) && CACHE.orders[0]) {
          OFFICE_STATE.compose.order_code = CACHE.orders[0].code;
        }
      }
      if (!OFFICE_STATE.compose.request_id) {
        const firstCustomCase = OFFICE_STATE.cases.find(c => c.subject_type === 'custom_request' && c.subject_id);
        if (firstCustomCase) {
          OFFICE_STATE.compose.request_id = String(firstCustomCase.subject_id);
        }
      }
      return true;
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) throw err;
      if (isCurrentSession(expectedGen, expectedUid)) {
        OFFICE_STATE.error = err.message || 'تعذر تحميل بيانات الملخص والمسودات.';
      }
      return false;
    } finally {
      if (expectedGen === OFFICE_SESSION_GEN) {
        OFFICE_STATE.loading = false;
      }
    }
  }

  async function rerenderAfterLockRelease(gen, uid, hasFreshBundle) {
    if (!isCurrentSession(gen, uid)) return;
    if (hasFreshBundle) {
      OFFICE_STATE.freshData = true;
    } else {
      OFFICE_STATE.freshData = false;
    }
    const ovl = document.getElementById('ovl');
    const ctxModalRoot = document.getElementById('of-ctx-modal-root');
    if (ovl && ovl.classList.contains('on') && ctxModalRoot && typeof refreshActiveContextModal === 'function') {
      await refreshActiveContextModal(gen, uid);
      return;
    }
    if (typeof render === 'function') {
      await render();
    }
  }

  function casePriorityClass(rank) {
    if (rank <= 1) return 'urgent';
    if (rank <= 4) return 'warn';
    return 'test';
  }

  function renderOwnerCaseFinance(c) {
    if (!isOwner() || !c || !c.summary) return '';
    const parts = [];
    if (typeof c.summary.expected_deposit_egp === 'number') {
      parts.push(`العربون المطلوب: <b>${EGP(c.summary.expected_deposit_egp)} ج.م</b>`);
    }
    if (typeof c.summary.total_egp === 'number') {
      parts.push(`الإجمالي: <b>${EGP(c.summary.total_egp)} ج.م</b>`);
    }
    if (typeof c.summary.paid_egp === 'number') {
      parts.push(`المدفوع: <b>${EGP(c.summary.paid_egp)} ج.م</b>`);
    }
    if (!parts.length) return '';
    return `<div class="of-meta-row" data-owner-finance="1">${parts.join(' · ')}</div>`;
  }

  function renderCaseCard(c, compact = false) {
    const pCls = casePriorityClass(c.priority_rank);
    const isOrder = c.subject_type === 'order';
    const openLabel = isOrder ? 'فتح الطلب' : 'فتح التصميم الخاص';
    const episodeBadge = c.episode > 1
      ? `<span class="of-pill warn">أُعيد فتحها · الحلقة ${Number(c.episode)}</span>`
      : '';
    const promiseInfo = c.summary && c.summary.promise_date
      ? `<span>الموعد المسجل: <b class="mono">${esc(c.summary.promise_date)}</b></span>`
      : '';
    const stageInfo = c.summary && c.summary.order_status
      ? `<span>مرحلة الطلب: <b>${esc(typeof adminStatusLabel === 'function' ? adminStatusLabel(c.summary.order_status) : c.summary.order_status)}</b></span>`
      : '';

    const canDraftOrder = isOrder && OFFICE_STATE.allowedKinds.some(k => k.subject_type === 'order');
    const canDraftCustom = !isOrder && c.subject_type === 'custom_request' && OFFICE_STATE.allowedKinds.some(k => k.subject_type === 'custom_request');
    const canDraftSubject = canDraftOrder || canDraftCustom;
    const financeHtml = renderOwnerCaseFinance(c);
    const hasMore = !!(c.next_step_ar || promiseInfo || stageInfo || financeHtml || (!compact && canDraftSubject));

    /* CALM ROW (ops complaint 09.12 «كروت غير مفيدة وعاملين زحمة في الموقع»):
       the case is now ONE identity line + ONE why line + ONE open button.
       Everything secondary (stage dates, money, draft/history actions) lives
       behind a native <details> the reader opens on demand — and the NEXT
       STEP rides in the summary so the row stays actionable at a glance. */
    return `
      <article class="of-case-card prio-${Number(c.priority_rank || 9)}" data-case-id="${Number(c.id)}" data-case-kind="${esc(c.case_kind)}">
        <div class="of-case-top">
          <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
            <span class="of-pill ${pCls}">${esc(c.priority_label_ar || 'متابعة')}</span>
            <span class="of-code">${esc(c.subject_code)}</span>
            ${episodeBadge}
          </div>
          <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
            <span class="of-pill" title="قالب مسؤولية لتنظيم العمل البشري وليس موظفًا آليًا">
              المسؤول: ${esc(c.assignee_name_ar)}${c.assignee_title_ar ? ' · ' + esc(c.assignee_title_ar) : ''}
            </span>
            <button type="button" class="btn primary sm" data-open-subject-type="${esc(c.subject_type)}" data-open-subject-id="${Number(c.subject_id)}" data-open-subject-code="${esc(c.subject_code)}" onclick="officeOpenSubject(this.dataset.openSubjectType, Number(this.dataset.openSubjectId), this.dataset.openSubjectCode)">
              ${openLabel} ›
            </button>
          </div>
        </div>
        <div class="of-case-reason" title="${esc(c.reason_ar)}">${esc(c.reason_ar)}</div>
        ${hasMore ? `
        <details class="of-case-more">
          <summary>${c.next_step_ar ? 'الخطوة التالية: ' + esc(c.next_step_ar) : 'التفاصيل'}</summary>
          ${(promiseInfo || stageInfo) ? `<div class="of-meta-row">${stageInfo}${promiseInfo}</div>` : ''}
          ${financeHtml}
          <div class="of-actions">
            ${!compact && canDraftSubject ? `<button type="button" class="btn sm" data-prefill-type="${esc(c.subject_type)}" data-prefill-id="${Number(c.subject_id)}" data-prefill-code="${esc(c.subject_code)}" data-prefill-kind="${esc(c.case_kind)}" onclick="officePrefillDraftFromCase(this.dataset.prefillCode, this.dataset.prefillKind, this.dataset.prefillType, Number(this.dataset.prefillId))">تحضير مسودة متابعة</button>` : ''}
            ${!compact ? `<button type="button" class="btn ghost sm" data-hist-type="${esc(c.subject_type)}" data-hist-id="${Number(c.subject_id)}" data-hist-code="${esc(c.subject_code)}" onclick="officeShowCaseHistory(this.dataset.histType, Number(this.dataset.histId), this.dataset.histCode)">سجل الحلقات</button>` : ''}
          </div>
        </details>` : ''}
      </article>
    `;
  }

  /* Compact «ملخص يومك» band embedded directly inside the main dashboard (`dashView`) */
  async function officeDashWidgetHtml() {
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      await fetchOfficeBundle({ sync: true, expectedGen: gen, expectedUid: uid });
    } catch (err) {
      if (err && err.staleSession) return '';
      throw err;
    }
    if (!isCurrentSession(gen, uid)) return '';
    if (OFFICE_STATE.error) {
      return `
        <section class="of-dash-band" aria-labelledby="of-dash-heading">
          <div class="of-sec-head">
            <div><h2 id="of-dash-heading">ملخص يومك</h2></div>
          </div>
          <div class="of-error-box" role="alert">
            <strong>تعذر تحميل ملخص يومك</strong>
            ${esc(OFFICE_STATE.error)}
            <div style="margin-top:8px"><button type="button" class="btn sm" onclick="render()">إعادة المحاولة</button></div>
          </div>
        </section>
      `;
    }

    const topCases = OFFICE_STATE.cases.slice(0, 5);
    const reviewCount = isOwner() ? OFFICE_STATE.jobs.filter(j => j.status === 'review').length : 0;

    return `
      <section class="of-dash-band" aria-labelledby="of-dash-heading">
        <div class="of-sec-head">
          <div>
            <h2 id="of-dash-heading">ملخص يومك <span class="cnt" style="font-size:12px;color:var(--muted);font-weight:600">(${OFFICE_STATE.cases.length} حالة مفتوحة مرتبة بالأولوية)</span></h2>
            <p>${isOwner()
              ? 'أهم الحالات المفتوحة اليوم حسب الأولوية التشغيلية والمالية، مع المسؤول وفتح الطلب مباشرة.'
              : 'الحالات التشغيلية المفتوحة اليوم مرتبة بالأولوية مع المسؤول وفتح الطلب مباشرة.'}</p>
          </div>
          <div class="of-toolbar">
            ${isOwner() && reviewCount > 0 ? `<button type="button" class="btn sm" onclick="officeGoTab('drafts')">مسودات تنتظر قرارك (${reviewCount})</button>` : ''}
            <button type="button" class="btn sm" onclick="officeGoTab('summary')">عرض كل الحالات والفريق ›</button>
          </div>
        </div>
        ${topCases.length
          ? `<div class="of-cases-grid">${topCases.map(c => renderCaseCard(c, true)).join('')}</div>`
          : `<div class="of-empty">لا توجد حالات متابعة مفتوحة حاليًا — جميع الطلبات النشطة مستوفاة.</div>`}
      </section>
    `;
  }

  /* صندوق «التشغيل تلقائي» — المالكة فقط: مفتاح واحد لتشغيل الشركة التسويقية
     تلقائيًا (يومي + أسبوعي) وسطر صريح عن آخر تشغيل وعدد المسودات. التحضير
     بس — الاعتماد والنشر يفضلوا عليها هي. */
  function renderAutoBox() {
    const s = OFFICE_STATE.scheduler;
    if (!s) return '';
    const on = !!s.enabled;
    const busyT = OFFICE_INFLIGHT.has('auto_toggle');
    const busyR = OFFICE_INFLIGHT.has('auto_run');
    let info = 'لم يشغّل تلقائيًا بعد — أول تشغيل هيجهز مسودات اليوم والأسبوع للمراجعة.';
    const r = s.last_run;
    if (r && r.day_key) {
      const scopeAr = r.scope === 'daily' ? 'يومي'
        : r.scope === 'weekly' ? 'أسبوعي'
        : r.scope === 'daily+weekly' ? 'يومي + أسبوعي'
        : 'تشغيل';
      info = `آخر تشغيل تلقائي: ${r.day_key} (${scopeAr}) — ${Number(r.enqueued || 0)} مسودة جديدة · ${Number(r.review || 0)} جاهزة للمراجعة${Number(r.requeued || 0) > 0 ? ` · ${Number(r.requeued)} أُعيدت جدولةها بعد تعذّر المزوّد` : ''}${Number(r.failed || 0) > 0 ? ` · ${Number(r.failed)} متوقفة بسبب المزوّد` : ''}`;
    }
    return `
      <div class="of-auto-box" role="group" aria-label="التشغيل التلقائي للمكتب">
        <button type="button" class="btn sm ${on ? 'primary' : ''}" id="of-auto-btn" ${busyT ? 'disabled aria-busy="true"' : ''} onclick="officeToggleAuto()" title="تحضير مسودات التسويق تلقائيًا كل يوم والأسبوع — للمراجعة والنشر يدويًا منكِ">
          ${busyT ? 'جاري التحديث...' : (on ? 'التشغيل التلقائي: مفعّل' : 'التشغيل التلقائي: متوقف')}
        </button>
        <button type="button" class="btn ghost sm" id="of-auto-run-btn" ${busyR ? 'disabled aria-busy="true"' : ''} onclick="officeRunAutoNow()" title="شغل الدورة المستحقة دلوقتي من غير ما تستني الموعد">
          ${busyR ? 'جاري التشغيل...' : '▶ تشغيل الآن'}
        </button>
        <span class="of-auto-info">${esc(info)}</span>
      </div>
    `;
  }

  function renderSummaryTab() {
    const filtered = OFFICE_STATE.roleFilter
      ? OFFICE_STATE.cases.filter(c => c.assignee_role_id === OFFICE_STATE.roleFilter)
      : OFFICE_STATE.cases;
    const activeRole = OFFICE_STATE.roleFilter
      ? OFFICE_STATE.roles.find(r => r.id === OFFICE_STATE.roleFilter)
      : null;
    const syncing = OFFICE_INFLIGHT.has('sync');

    return `
      <section aria-labelledby="of-summary-title" class="of-wrap">
        <div class="of-sec-head">
          <div>
            <h2 id="of-summary-title">ملخص يومك — حالات المتابعة النشطة (${filtered.length})</h2>
            <p>مرتبة تلقائيًا بالأولوية (المتأخر ثم الإيصالات والمقاسات الناقصة ثم التسعير ومواعيد التسليم القريبة).</p>
          </div>
          <div class="of-toolbar">
            ${activeRole ? `<button type="button" class="btn sm" onclick="officeClearRoleFilter()">إلغاء تصفية الدور: ${esc(activeRole.name)} ✕</button>` : ''}
            <button type="button" class="btn sm" id="of-sync-btn" ${syncing ? 'disabled aria-busy="true"' : ''} onclick="officeRunSync()">
              ${syncing ? 'جاري تحديث الحالات...' : '↻ تحديث الحالات الآن'}
            </button>
          </div>
        </div>
        ${filtered.length
          ? `<div class="of-cases-grid">${filtered.map(c => renderCaseCard(c, false)).join('')}</div>`
          : `<div class="of-empty">${activeRole
              ? `لا توجد حالات مفتوحة حاليًا ضمن قالب مسؤولية «${esc(activeRole.name)}».`
              : 'لا توجد حالات متابعة مفتوحة حاليًا — كل الطلبات النشطة مستوفاة.'}</div>`}
      </section>
    `;
  }

  function renderComposePanel() {
    const kinds = OFFICE_STATE.allowedKinds;
    if (!kinds.length) return '';
    const selected = kinds.find(k => k.kind === OFFICE_STATE.compose.kind) || kinds[0];
    const isOrderKind = selected.subject_type === 'order';
    const isCustomKind = selected.subject_type === 'custom_request';
    const isOpsSummaryKind = selected.subject_type === 'ops_summary';
    const isBrief = selected.kind === 'campaign_brief' || selected.kind === 'paid_ad_setup_draft';
    const isProductOnly = ['seo_readiness_check', 'visual_reel_brief', 'landing_page_check'].includes(selected.kind);
    const creating = OFFICE_INFLIGHT.has('create_job');

    const catalogueStyles = (typeof CACHE !== 'undefined' && Array.isArray(CACHE.styles)) ? CACHE.styles : [];
    const customCases = OFFICE_STATE.cases.filter(c => c.subject_type === 'custom_request');

    return `
      <section class="of-compose" aria-labelledby="of-compose-title">
        <div class="of-sec-head">
          <div>
            <h3 id="of-compose-title" style="font-size:15px;color:#172b4b;margin:0">مسودة جديدة</h3>
            <p style="font-size:12px;color:#637386;margin-top:3px">اختاري النوع والمنتج — المسودة تتحفظ عندك وتتحضر للمراجعة. مفيش أي إرسال تلقائي.</p>
          </div>
          <span class="of-pill test">بدون إرسال تلقائي</span>
        </div>
        <div class="of-form-grid">
          <label class="of-field" for="of-kind-select">نوع المسودة
            <select id="of-kind-select" onchange="officeUpdateComposeKind(this.value)">
              ${kinds.map(k => `<option value="${esc(k.kind)}" ${k.kind === selected.kind ? 'selected' : ''}>${esc(k.label || JOB_KIND_LABELS[k.kind] || k.kind)}</option>`).join('')}
            </select>
          </label>
          ${isOrderKind ? `
            <label class="of-field" for="of-order-code">رقم الطلب (الأوردر)
              <input id="of-order-code" type="text" dir="ltr" placeholder="مثال: MV-..." value="${esc(OFFICE_STATE.compose.order_code)}" oninput="officeSetComposeField('order_code', this.value)">
            </label>
            ${selected.kind === 'order_followup_draft' ? `
              <label class="of-field" for="of-order-focus">محور المتابعة
                <select id="of-order-focus" onchange="officeSetComposeField('focus', this.value)">
                  <option value="schedule" ${OFFICE_STATE.compose.focus === 'schedule' ? 'selected' : ''}>موعد التسليم</option>
                  <option value="measurements" ${OFFICE_STATE.compose.focus === 'measurements' ? 'selected' : ''}>استكمال المقاسات</option>
                  <option value="status_update" ${OFFICE_STATE.compose.focus === 'status_update' ? 'selected' : ''}>تحديث مرحلة التنفيذ</option>
                </select>
              </label>
            ` : ''}
          ` : isCustomKind ? `
            <label class="of-field" for="of-custom-req-id">رقم طلب التصميم الخاص
              <input id="of-custom-req-id" type="number" min="1" step="1" dir="ltr" placeholder="مثال: 1" value="${esc(OFFICE_STATE.compose.request_id)}" oninput="officeSetComposeField('request_id', this.value)">
            </label>
            ${customCases.length ? `
              <label class="of-field" for="of-custom-case-pick">اختيار سريع من التصاميم المفتوحة
                <select id="of-custom-case-pick" onchange="officeSetComposeField('request_id', this.value); const inp=document.getElementById('of-custom-req-id'); if(inp) inp.value=this.value;">
                  ${customCases.map(c => `<option value="${Number(c.subject_id)}" ${String(OFFICE_STATE.compose.request_id) === String(c.subject_id) ? 'selected' : ''}>${esc(c.subject_code)} — ${esc(c.reason_ar)}</option>`).join('')}
                </select>
              </label>
            ` : ''}
          ` : isOpsSummaryKind ? (
            selected.kind === 'executive_weekly_plan' ? `
              <label class="of-field" for="of-holiday-budget">سقف تخطيطي ليوم الإجازة الأسبوعية (ج.م — حد ١٠٠ بدون صرف فعلي)
                <input id="of-holiday-budget" type="number" min="1" max="100" step="1" value="${esc(OFFICE_STATE.compose.holiday_budget_egp)}" oninput="officeSetComposeField('holiday_budget_egp', this.value)">
              </label>
            ` : `
              <div class="of-field" style="justify-content:flex-end">
                <span style="font-size:12px;color:#516479">تقرأ هذه المهمة مؤشرات النظام الحية تلقائيًا عند التحضير دون الحاجة لإدخال كود يدوي.</span>
              </div>
            `
          ) : `
            <label class="of-field" for="of-product-id">الموديل / عنصر الاختبار
              <select id="of-product-id" onchange="officeSetComposeField('product_id', this.value)">
                <option value="DEMO-PUBLIC-01" ${OFFICE_STATE.compose.product_id === 'DEMO-PUBLIC-01' ? 'selected' : ''}>DEMO-PUBLIC-01 (عنصر اختبار تجريبي)</option>
                ${catalogueStyles.map(s => `<option value="${esc(s.id)}" ${OFFICE_STATE.compose.product_id === s.id ? 'selected' : ''}>${esc(s.id)} — ${esc(s.name)}</option>`).join('')}
              </select>
            </label>
            ${!isProductOnly ? `
              <label class="of-field" for="of-channel">القناة
                <select id="of-channel" onchange="officeSetComposeField('channel', this.value)">
                  <option value="instagram" ${OFFICE_STATE.compose.channel === 'instagram' ? 'selected' : ''}>Instagram</option>
                  <option value="facebook" ${OFFICE_STATE.compose.channel === 'facebook' ? 'selected' : ''}>Facebook</option>
                </select>
              </label>
            ` : ''}
            ${isOwner() && isBrief ? `
              <label class="of-field" for="of-budget">سقف تخطيطي ليوم واحد (ج.م — حد ١٠٠ بدون صرف فعلي)
                <input id="of-budget" type="number" min="1" max="100" step="1" value="${esc(OFFICE_STATE.compose.daily_budget_egp)}" oninput="officeSetComposeField('daily_budget_egp', this.value)">
              </label>
            ` : ''}
          `}
        </div>
        ${OFFICE_STATE.compose.error ? `<div class="of-error-box" role="alert">${esc(OFFICE_STATE.compose.error)}</div>` : ''}
        <div class="of-actions">
          <button type="button" class="btn primary" id="of-create-job-btn" ${creating ? 'disabled aria-busy="true"' : ''} onclick="officeSubmitCompose()">
            ${creating ? 'جاري حفظ الطلب في الطابور...' : '＋ إضافة المسودة للطابور'}
          </button>
        </div>
      </section>
    `;
  }

  function resolveJobOrderCode(j) {
    if (!j || j.subject_type !== 'order') return '';
    return String(j.subject_code || (j.payload && j.payload.order_code) || '').trim();
  }

  function resolveJobCustomId(j) {
    if (!j || j.subject_type !== 'custom_request') return 0;
    const raw = Number((j.payload && j.payload.request_id) || j.subject_ref || 0);
    return Number.isInteger(raw) && raw > 0 ? raw : 0;
  }

  const CUSTOMER_FACING_KINDS = new Set([
    'order_followup_draft',
    'customer_reply_draft',
    'deposit_followup_draft',
    'custom_design_followup_draft',
  ]);

  function approvedWhatsappHref(j, phoneRaw) {
    if (!j || j.status !== 'approved' || !j.result || !j.result.text) return '';
    if (!CUSTOMER_FACING_KINDS.has(j.kind)) return '';
    const digits = String(phoneRaw || '').replace(/[^0-9]/g, '');
    if (!/^01[0-9]{9}$/.test(digits)) return '';
    return 'https://wa.me/2' + digits + '?text=' + encodeURIComponent(String(j.result.text));
  }

  const EXEC_CHANNEL_LABELS = {
    whatsapp: 'واتساب يدوي',
    instagram: 'إنستجرام يدوي',
    facebook: 'فيسبوك يدوي',
    phone: 'اتصال هاتفي',
    internal: 'استخدام داخلي بالـ ERP',
  };

  function defaultExecChannelForKind(kind) {
    if (CUSTOMER_FACING_KINDS.has(kind)) return 'whatsapp';
    if (['content_draft', 'visual_reel_brief', 'community_followup_draft', 'campaign_brief', 'paid_ad_setup_draft'].includes(kind)) return 'instagram';
    return 'internal';
  }

  /* حالات المسودات التنفيذية (شغل حقيقي على مافي): التمييز الإلزامي بين
     «معتمدة محفوظة فقط» و«تم التنفيذ والتحقق» و«فشل — يحتاج تدخل». */
  const EXEC_STATE_AR = {
    verified: { label: 'تم التنفيذ والتحقق ✓ — النتيجة على الصفحة/السجل', cls: 'ok' },
    failed: { label: 'فشل التنفيذ — يحتاج تدخل', cls: 'urgent' },
    restored: { label: 'تم الاسترجاع للقيمة السابقة', cls: 'warn' },
  };
  const ACTION_KINDS = new Set(['style_page_copy_draft', 'delivery_promise_draft', 'collection_copy_draft']);
  const EXEC_TOOL_AR = { style_note_update: 'كتابة وصف الموديل على الصفحة', promise_date_update: 'تسجيل موعد التسليم على الطلب', collection_note_update: 'كتابة وصف المجموعة على المتجر' };

  function officeExecutionBanner(j) {
    const er = j.execution_result || {};
    const tool = EXEC_TOOL_AR[er.tool] || 'تنفيذ على مافي';
    const val = (a, b) => `<div style="margin-top:6px"><b>قبل:</b> ${esc(String(a ?? '—').slice(0, 220))}<br><b>بعد:</b> ${esc(String(b ?? '—').slice(0, 220))}</div>`;
    if (j.execution === 'verified') {
      return `<div class="of-erp-ok" data-exec-banner="${esc(j.id)}" role="status">
          <strong>✓ ${esc(tool)} — تم التنفيذ والتحقق</strong>
          ${val(er.old_note ?? er.old_date, er.new_note ?? er.new_date)}
          ${er.link ? `<div style="margin-top:7px"><a class="btn sm" href="${esc(er.link)}" target="_blank" rel="noopener noreferrer">افتح الصفحة المنشورة وشوف النتيجة ›</a></div>` : ''}
          <small style="color:var(--muted);display:block;margin-top:6px">تمت إعادة قراءة السجل نفسه بعد الكتابة للتأكد — وده سجل التحقق المحفوظ على المسودة.</small>
        </div>`;
    }
    if (j.execution === 'failed') {
      return `<div class="of-stale-alert" data-exec-banner="${esc(j.id)}" role="alert">
          <strong>✗ فشل التنفيذ — محتاج تدخلك (${esc(String(er.error_code || ''))})</strong>
          ${esc(String(er.message || ''))}
          <div style="margin-top:7px">جرّبي «إعادة محاولة التنفيذ» — لو فضل فاشل، السبب مكتوب هنا بصدق ومفيش أي ادعاء إن حاجة اتنفّذت.</div>
        </div>`;
    }
    return `<div class="of-erp-ok" data-exec-banner="${esc(j.id)}" role="status">
        <strong>↩ ${esc(tool)} — تم الاسترجاع للقيمة السابقة</strong>
        ${val(er.old_note ?? er.old_date, er.new_note ?? er.new_date)}
        ${er.link ? `<div style="margin-top:7px"><a class="btn sm" href="${esc(er.link)}" target="_blank" rel="noopener noreferrer">افتح الصفحة للتأكد ›</a></div>` : ''}
      </div>`;
  }

  function renderJobCard(j, opts) {
    const cardOpts = opts && typeof opts === 'object' ? opts : {};
    const st = (j.execution && EXEC_STATE_AR[j.execution]) || JOB_STATUS_LABELS[j.status] || { label: j.status, cls: 'test' };
    const staleAlert = OFFICE_STATE.staleAlerts[j.id];
    const inflight = OFFICE_INFLIGHT.has(`job:${j.id}`);
    const res = j.result || null;
    const facts = res && Array.isArray(res.facts_used) ? res.facts_used : [];
    const checklist = res && Array.isArray(res.review_checklist) ? res.review_checklist : [];
    /* CALM DRAFT CARD (ops complaint 09.12): the draft text and the decision
       card stay fully visible; the data walls (context facts, used facts,
       applied values, review checklist) fold into one <details> row. */
    const ctxFacts = Array.isArray(j.context_facts) ? j.context_facts : [];
    const appliesList = (isOwner() && Array.isArray(j.applies)) ? j.applies : [];
    const dataCount = ctxFacts.length + facts.length + appliesList.length + checklist.length;
    const orderCode = cardOpts.hideOpenSubject ? '' : resolveJobOrderCode(j);
    const customId = cardOpts.hideOpenSubject ? 0 : resolveJobCustomId(j);
    const displaySubjectRef = resolveJobOrderCode(j) || (resolveJobCustomId(j) ? `CUSTOM-${resolveJobCustomId(j)}` : j.subject_ref);
    const waHref = approvedWhatsappHref(j, cardOpts.customerPhone || (OFFICE_STATE.ctx && OFFICE_STATE.ctx.phone) || '');
    const isEditing = isOwner() && OFFICE_STATE.editingJobId === j.id && res && ['review', 'approved'].includes(j.status);
    const defChannel = defaultExecChannelForKind(j.kind);

    return `
      <article class="of-job-card" data-job-id="${esc(j.id)}" data-job-status="${esc(j.status)}">
        <div class="of-job-top">
          <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
            <span class="of-pill ${st.cls}">${esc(st.label)}</span>
            <strong style="font-size:14.5px;color:#172b4b">${esc((res && res.title) || JOB_KIND_LABELS[j.kind] || j.kind)}</strong>
            ${res && res.human_edited ? `<span class="of-pill ok">✎ معدّلة يدويًا</span>` : ''}
            <span class="of-pill test" title="اتحضرت محليًا من بيانات النظام الحقيقية">محلية — من بيانات النظام</span>
          </div>
        </div>

        <div class="of-meta-row" style="font-size:11px;color:var(--muted)">
          <span>النسخة #${Number(j.revision)}</span>
          ${j.result_hash ? `<span title="بصمة المسودة الكاملة: ${esc(j.result_hash)}">بصمة النص: <span class="mono">${esc(j.result_hash.slice(0, 12))}…</span></span>` : ''}
          <span>المرجع: <b class="mono">${esc(displaySubjectRef)}</b></span>
          ${cardOpts.showDate ? `<span>آخر تحديث: <b>${esc(officeArDate(j.updated_at))}</b></span>` : ''}
          ${j.reviewed_by ? `<span>راجعتها: <b>${esc(j.reviewed_by)}</b></span>` : ''}
        </div>

        ${isOwner() && j.status === 'review' && res ? officeRequestCard(j, res, inflight) : ''}

        ${j.manual_execution ? `
          <div class="of-erp-ok" data-manual-exec="${esc(j.id)}">
            ✓ تم تسجيل الاستخدام اليدوي (${esc(EXEC_CHANNEL_LABELS[j.manual_execution.channel] || j.manual_execution.channel)}) بواسطة <span class="mono">${esc(j.manual_execution.used_by || '')}</span> — لعدم تكرار الإرسال
          </div>
        ` : ''}

        ${j.execution && j.execution_result ? officeExecutionBanner(j) : ''}

        ${staleAlert ? `
          <div class="of-stale-alert" role="alert" data-stale-error="${esc(staleAlert.code)}">
            <strong>تعذر اعتماد المسودة لأن البيانات تغيّرت (${esc(staleAlert.code)})</strong>
            ${esc(staleAlert.message)}
            <br>لم يتم إعادة الاعتماد تلقائيًا. اضغطي «تحديث المسودة للمراجعة من جديد» لإعادة تحضيرها على البيانات الحالية ثم راجعيها قبل القرار.
            <div class="of-actions" style="margin-top:9px">
              <button type="button" class="btn sm primary" data-refresh-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeRefreshStaleJob(this.dataset.refreshJob)">
                ${inflight ? 'جاري تحديث المسودة...' : '↻ تحديث المسودة للمراجعة من جديد'}
              </button>
              ${orderCode ? `<button type="button" class="btn sm" data-open-order-code="${esc(orderCode)}" onclick="officeOpenOrderFromJob(this.dataset.openOrderCode)">فتح الطلب لمراجعة التعديلات ›</button>` : ''}
              ${customId ? `<button type="button" class="btn sm" data-open-custom-id="${customId}" onclick="officeOpenSubject('custom_request', Number(this.dataset.openCustomId), 'CUSTOM-' + this.dataset.openCustomId)">فتح التصميم الخاص ›</button>` : ''}
            </div>
          </div>
        ` : (j.subject_stale && j.status === 'review' ? `
          <div class="of-stale-alert" role="status">
            <strong>تنبيه: بيانات الطلب أو الموديل تغيّرت بعد تحضير هذه المسودة</strong>
            الحقائق أدناه قد لا تطابق آخر تعديل محفوظ على السيرفر. حدّثي المسودة وراجعيها قبل الاعتماد.
            <div class="of-actions" style="margin-top:9px">
              <button type="button" class="btn sm primary" data-refresh-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeRefreshStaleJob(this.dataset.refreshJob)">
                ${inflight ? 'جاري تحديث المسودة...' : '↻ تحديث المسودة للمراجعة من جديد'}
              </button>
              ${orderCode ? `<button type="button" class="btn sm" data-open-order-code="${esc(orderCode)}" onclick="officeOpenOrderFromJob(this.dataset.openOrderCode)">فتح الطلب لمراجعة التعديلات ›</button>` : ''}
              ${customId ? `<button type="button" class="btn sm" data-open-custom-id="${customId}" onclick="officeOpenSubject('custom_request', Number(this.dataset.openCustomId), 'CUSTOM-' + this.dataset.openCustomId)">فتح التصميم الخاص ›</button>` : ''}
            </div>
          </div>
        ` : '')}

        ${res ? `
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
              <div style="font-size:12px;font-weight:700;color:#41566e">النص الجاهز — انسخيه أو عدّليه قبل القرار:</div>
              ${!isEditing ? `<button type="button" class="btn primary sm" data-copy-draft-job="${esc(j.id)}" onclick="officeCopyDraftText(this.dataset.copyDraftJob)" title="نسخ النص للحافظة — الاستخدام يفضل يدوي منك دايمًا">📋 نسخ النص</button>` : ''}
            </div>
            ${isEditing ? `
              <textarea id="of-edit-ta-${esc(j.id)}" class="of-edit-ta" dir="rtl" oninput="officeUpdateEditDraftText(this.value)">${esc(OFFICE_STATE.editingText)}</textarea>
              <div class="of-actions" style="margin-top:8px">
                <button type="button" class="btn primary sm" data-save-edit-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeSaveEditJob(this.dataset.saveEditJob)">
                  ${inflight ? 'جاري الحفظ...' : '💾 حفظ النص المعدّل للمراجعة'}
                </button>
                <button type="button" class="btn sm" onclick="officeCancelEditJob()">إلغاء التعديل</button>
              </div>
            ` : `
              <div class="of-draft-box">${esc(res.text)}</div>
            `}
          </div>

          ${dataCount ? `
          <details class="of-job-more">
            <summary>📊 البيانات الحقيقية والضوابط (${dataCount})</summary>
            ${ctxFacts.length ? `
              <div>
                <div style="font-size:12px;font-weight:700;color:#41566e;margin-bottom:6px">بيانات الكارت الحقيقية من النظام:</div>
                <div class="of-facts-grid">
                  ${ctxFacts.map(f => `<div class="of-fact-item"><span>${esc(f.label)}</span><strong>${esc(f.value)}</strong></div>`).join('')}
                </div>
              </div>` : ''}
            ${facts.length ? `
              <div>
                <div style="font-size:12px;font-weight:700;color:#41566e;margin-bottom:6px">الحقائق المستخدمة وقت توليد المسودة:</div>
                <div class="of-facts-grid">
                  ${facts.map(f => `<div class="of-fact-item"><span>${esc(f.label)}</span><strong>${esc(f.value)}</strong></div>`).join('')}
                </div>
              </div>
            ` : ''}
            ${appliesList.length ? `
              <div>
                <div style="font-size:12px;font-weight:700;color:#1a7f37;margin-bottom:6px">✓ اللي اتنفذ فعليًا من هذا الكارت:</div>
                ${appliesList.map(a => `
                  <div style="border:1px solid #bfdfc2;border-inline-start:4px solid #1a7f37;border-radius:10px;padding:8px 12px;margin-bottom:6px;background:#f7fbf7;font-size:12.5px;color:#14532d">
                    ${esc(a.summary_ar)} — <span style="color:#5a6b82">${esc(officeArDate(new Date(a.created_at).toISOString()))}${a.restored_at ? ' (رجعت بعدها القيمة السابقة)' : ''}</span>
                    ${a.restorable ? `<button type="button" class="btn ghost sm" data-restore-aply="${esc(a.id)}" data-restore-aply-job="${esc(j.id)}" ${inflight ? 'disabled' : ''} onclick="officeRestoreSuggestion(this.dataset.restoreAplyJob, this.dataset.restoreAply)">↩ رجّعي القيمة السابقة</button>` : ''}
                  </div>`).join('')}
              </div>` : ''}
            ${checklist.length ? `
              <div>
                <div style="font-size:12px;font-weight:700;color:#41566e;margin-bottom:4px">ضوابط المراجعة قبل الاستخدام اليدوي:</div>
                <ul class="of-checklist">${checklist.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
              </div>
            ` : ''}
          </details>
          ` : ''}
        ` : `
          <div class="of-empty" style="padding:14px">
            المسودة محفوظة ولم تُحضَّر بعد — افتحي المكتب وبتتحضر لوحدها، أو دوسي «تحضير المسودات المعلّقة» من الأدوات المتقدمة فوق.
          </div>
        `}

        ${isOwner() && j.status === 'review' ? `
          <div class="of-actions" style="margin-top:4px">
            ${res && !isEditing ? `<button type="button" class="btn sm" data-edit-job="${esc(j.id)}" ${inflight ? 'disabled' : ''} onclick="officeStartEditJob(this.dataset.editJob)">✎ تعديل</button>` : ''}
            ${(() => {
              return '';
            })()}
            <button type="button" class="btn ghost sm" data-recheck-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeRecheckJob(this.dataset.recheckJob)" title="فحص أن بيانات الطلب ما تغيرتش بعد التحضير">
              فحص تحديث البيانات
            </button>
            ${orderCode ? `<button type="button" class="btn sm" data-open-order-code="${esc(orderCode)}" onclick="officeOpenOrderFromJob(this.dataset.openOrderCode)">فتح الطلب ›</button>` : ''}
            ${customId ? `<button type="button" class="btn sm" data-open-custom-id="${esc(customId)}" onclick="officeOpenSubject('custom_request', Number(this.dataset.openCustomId), 'CUSTOM-' + this.dataset.openCustomId)">فتح التصميم الخاص ›</button>` : ''}
          </div>
        ` : `
          <div class="of-actions">
            ${j.status === 'approved' && res && res.text && !ACTION_KINDS.has(j.kind) ? `<button type="button" class="btn sm" data-copy-job="${esc(j.id)}" onclick="officeCopyApprovedText(this.dataset.copyJob)">نسخ النص المعتمد للاستخدام اليدوي</button>` : ''}
            ${waHref && !ACTION_KINDS.has(j.kind) ? `<a class="btn wa sm" target="_blank" rel="noopener noreferrer" data-wa-approved-job="${esc(j.id)}" href="${esc(waHref)}">📲 فتح واتساب العميلة بالنص المعتمد (يدويًا)</a>` : ''}
            ${j.status === 'approved' && !j.manual_execution && !ACTION_KINDS.has(j.kind) ? `<button type="button" class="btn sm primary" data-mark-used-job="${esc(j.id)}" data-mark-used-ch="${esc(defChannel)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeMarkJobUsed(this.dataset.markUsedJob, this.dataset.markUsedCh)">✓ تسجيل أنه تم الإرسال / الاستخدام يدويًا</button>` : ''}
            ${isOwner() && ACTION_KINDS.has(j.kind) && j.execution === 'failed' ? `<button type="button" class="btn sm primary" data-exec-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeExecuteJob(this.dataset.execJob)">↻ إعادة محاولة التنفيذ الآن</button>` : ''}
            ${isOwner() && j.kind === 'style_page_copy_draft' && j.execution === 'verified' ? `<button type="button" class="btn sm" data-restore-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeRestoreExecution(this.dataset.restoreJob)">↩ استرجاع الوصف السابق</button>` : ''}
            ${isOwner() && j.status === 'approved' && res && !isEditing ? `<button type="button" class="btn ghost sm" data-edit-job="${esc(j.id)}" onclick="officeStartEditJob(this.dataset.editJob)">✎ تعديل النص</button>` : ''}
            ${orderCode ? `<button type="button" class="btn sm" data-open-order-code="${esc(orderCode)}" onclick="officeOpenOrderFromJob(this.dataset.openOrderCode)">فتح الطلب ›</button>` : ''}
            ${customId ? `<button type="button" class="btn sm" data-open-custom-id="${customId}" onclick="officeOpenSubject('custom_request', Number(this.dataset.openCustomId), 'CUSTOM-' + this.dataset.openCustomId)">فتح التصميم الخاص ›</button>` : ''}
            ${!isOwner() && j.status === 'review' ? `<span class="of-pill warn">بانتظار مراجعة واعتماد المالكة</span>` : ''}
            ${isOwner() && j.status === 'failed' ? `<button type="button" class="btn sm primary" data-requeue-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeRequeueJob(this.dataset.requeueJob)" title="إرجاع المهمة المتوقفة إلى الطابور بميزانية محاولات جديدة — بدون أي اعتماد أو نشر">↻ أعد التحضير</button>` : ''}
            ${isOwner() && ['approved', 'rejected', 'failed'].includes(j.status) ? `<button type="button" class="btn ghost sm" data-delete-job="${esc(j.id)}" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeDeleteDecidedJob(this.dataset.deleteJob)" title="حذف هذه المسودة نهائيًا — سجل القرار بيفضل محفوظ في سجل التدقيق">🗑 حذف</button>` : ''}
          </div>
        `}
      </article>
    `;
  }

  /* The owner's RESULTS view: every approved draft lands here with its final
     text ready to copy — she can come back any time and see what she produced.
     Executable kinds show their verified on-site result banner on the card. */
  /* Renders a date for the owner. Callers hand this EITHER an epoch value
     (updated_at/created_at style numbers, stored in seconds) or an ISO string
     (idea.day + 'T09:00:00Z'). Multiplying an ISO string by 1000 yields NaN
     and the old single-path code rendered the literal words "Invalid Date"
     into the idea card, and toLocaleDateString never throws so the try/catch
     could not catch it. Numeric input is treated as seconds, anything else is
     parsed, and a value that still is not a date renders as empty text. */
  function officeArDate(epochSecOrIso) {
    try {
      const raw = typeof epochSecOrIso === 'number' || /^\d+(\.\d+)?$/.test(String(epochSecOrIso ?? '').trim())
        ? Number(epochSecOrIso) * 1000
        : Date.parse(String(epochSecOrIso ?? ''));
      const d = new Date(raw);
      if (!Number.isFinite(d.getTime())) return '';
      return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (_) { return ''; }
  }

  function renderApprovedTab() {
    const approved = OFFICE_STATE.jobs
      .filter(j => j.status === 'approved')
      .sort((a, b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
    const executed = approved.filter(j => j.execution === 'verified');
    const execFailed = approved.filter(j => j.execution === 'failed');
    const readyToSend = approved.filter(j => !j.manual_execution && ['customer_reply_draft', 'order_followup_draft'].includes(j.kind));
    const followRows = executed.map(j => {
      const er = j.execution_result || {};
      const val = String(er.new_note ?? er.new_date ?? '').slice(0, 90);
      const when = officeArDate(Number(j.updated_at || 0));
      return `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;padding:8px 0;border-bottom:1px dashed var(--line)">
        <div style="font-size:12.5px"><strong>${esc(JOB_KIND_LABELS[j.kind] || j.kind)}</strong>${val ? ` — «${esc(val)}${val.length >= 90 ? '…' : ''}»` : ''} <span style="color:var(--muted)">(${esc(when)})</span></div>
        <div style="display:flex;gap:8px;align-items:center">
          ${er.link ? `<a class="btn sm" href="${esc(er.link)}" target="_blank" rel="noopener noreferrer">افتح الصفحة المعدلة ›</a>` : ''}
          ${j.kind === 'delivery_promise_draft' ? `<button type="button" class="btn sm" onclick="officeOpenOrderFromJob('${esc(j.subject_ref)}')">فتح الطلب ›</button>` : ''}
        </div>
      </div>`;
    }).join('');
    return `
      <div class="of-sec-head">
        <div>
          <h2 id="of-approved-title">النتائج المعتمدة (${approved.length})</h2>
          <p>كل مسودة اعتمدتيها محفوظة هنا بنصها النهائي — انسخيها أو استخدميها وقت ما تحبي، ومفيش حاجة بتضيع.</p>
        </div>
      </div>
      ${executed.length || readyToSend.length || execFailed.length ? `
      <div class="of-manager-card" style="margin-bottom:14px">
        <div>
          <strong>المتابعة الفعلية — ما تم على أرض الواقع</strong>
          <div style="font-size:12px;color:var(--muted);margin-top:2px">${executed.length} تعديل اتنفذ على الموقع واتحقق · ${readyToSend.length} رسالة معتمدة مستنية إرسالك من صفحة العملاء${execFailed.length ? ` · ${execFailed.length} فشل تنفيذ محتاج تدخلك` : ''}</div>
        </div>
        <div class="of-banner-badges">
          ${readyToSend.length ? `<button type="button" class="btn primary sm" onclick="go('customers')">📨 رسايل جاهزة للإرسال (${readyToSend.length})</button>` : ''}
        </div>
      </div>
      ${executed.length ? `<div style="background:#fff;border:1px solid #e7e6ec;border-radius:14px;padding:6px 16px 8px;margin-bottom:14px">${followRows}</div>` : ''}
      ` : ''}
      ${approved.length
        ? `<div class="of-jobs-grid">${approved.map(j => renderJobCard(j, { showDate: true })).join('')}</div>`
        : `<div class="of-empty">لسه مفيش نتائج معتمدة. اعتمدي أي مسودة من تاب «المسودات» وهتلاقيها هنا دايمًا بنصها النهائي الجاهز للنسخ.</div>`}
    `;
  }

  function renderDraftsTab() {
    const queuedCount = OFFICE_STATE.jobs.filter(j => j.status === 'queued').length;
    const reviewCnt = OFFICE_STATE.jobs.filter(j => j.status === 'review').length;
    const activeCnt = OFFICE_STATE.jobs.filter(j => ['queued', 'review'].includes(j.status)).length;
    const archiveCnt = OFFICE_STATE.jobs.filter(j => ['approved', 'rejected', 'failed'].includes(j.status)).length;
    const sf = OFFICE_STATE.jobStatusFilter || 'all';
    const statusRank = { review: 0, queued: 1 };
    const filteredJobs = (sf === 'all'
      ? OFFICE_STATE.jobs.filter(j => ['queued', 'review'].includes(j.status))
      : sf === 'archive'
        ? OFFICE_STATE.jobs.filter(j => ['approved', 'rejected', 'failed'].includes(j.status))
        : OFFICE_STATE.jobs.filter(j => j.status === sf)
    ).slice().sort((a, b) =>
      ((statusRank[a.status] ?? 2) - (statusRank[b.status] ?? 2))
      || (Number(b.updated_at || 0) - Number(a.updated_at || 0))
    );
    const stepping = OFFICE_INFLIGHT.has('worker_step');
    const st = OFFICE_STATE.statusInfo;

    return `
      <section aria-labelledby="of-drafts-title" class="of-wrap">
        ${isOwner() ? `
          <div class="of-sec-head">
            <div>
              <h2 id="of-drafts-title">مسودات جاهزة لقرارك (${OFFICE_STATE.jobs.length})</h2>
              <p>انسخي النص أو عدّليه أو اعتمديه — ولا حاجة بتتبعت لأي حد لوحدها. لو تغيّرت بيانات الطلب السيرفر يوقف الاعتماد القديم (409) وتحدّثيها أولًا.</p>
            </div>
            <div class="of-toolbar">
              <details style="width:100%;margin-top:2px">
                <summary style="cursor:pointer;font-size:12px;color:var(--muted);user-select:none">أدوات متقدمة (${queuedCount} في الطابور · ${archiveCnt} في الأرشيف)</summary>
                <div class="of-actions" style="margin-top:8px">
                  <button type="button" class="btn sm" id="of-fixture-step-btn" ${(stepping || queuedCount === 0) ? 'disabled' : ''} ${stepping ? 'aria-busy="true"' : ''} onclick="officeRunFixtureStep()">
                    ${stepping ? 'جاري تحضير المسودة...' : `تحضير المسودات المعلّقة (${queuedCount})`}
                  </button>
                  ${queuedCount > 1 ? `
                    <button type="button" class="btn sm" id="of-fixture-drain-btn" ${stepping ? 'disabled aria-busy="true"' : ''} onclick="officeRunFixtureDrain()">
                      ${stepping ? 'جاري التحضير...' : `⚡ تحضير كل الطابور للمراجعة (${queuedCount})`}
                    </button>
                  ` : ''}
                  <button type="button" class="btn ghost sm" id="of-legacy-refresh-btn" ${OFFICE_INFLIGHT.has('legacy_refresh') ? 'disabled aria-busy="true"' : ''} onclick="officeRefreshLegacyJobs()" title="إعادة تحضير المسودات القديمة بالنظام الجديد من غير تغيير قراراتها">
                    ↻ إعادة صياغة المسودات القديمة
                  </button>
                  ${archiveCnt > 0 ? `
                  <button type="button" class="btn ghost sm" id="of-purge-decided-btn" ${OFFICE_INFLIGHT.has('purge_decided') ? 'disabled aria-busy="true"' : ''} onclick="officePurgeDecidedJobs()" title="حذف المسودات المحسومة من القايمة — سجل القرارات والتدقيق بيفضل محفوظ">
                    🗑 تفريغ الأرشيف (${archiveCnt})
                  </button>
                  ` : ''}
                </div>
              </details>
            </div>
          </div>
        ` : `
          <div class="of-sec-head">
            <div>
              <h2 id="of-drafts-title">مسودات المتابعة والتشغيل (${OFFICE_STATE.jobs.length})</h2>
              <p>يمكنكِ تحضير ومتابعة المسودات التشغيلية المسموحة فقط؛ الاعتماد النهائي والمسودات المالية خاصان بالمالكة.</p>
            </div>
          </div>
        `}

        <details class="of-compose-wrap">
          <summary>＋ تحضير مسودة جديدة</summary>
          ${renderComposePanel()}
        </details>

        ${isOwner() ? renderManagerCard() : ''}

        ${OFFICE_STATE.jobs.length ? `
          <div class="filters" role="group" aria-label="تصفية المسودات حسب الحالة">
            <button type="button" class="chip ${sf === 'all' ? 'on' : ''}" aria-pressed="${sf === 'all'}" onclick="officeSetJobStatusFilter('all')">النشطة (${activeCnt})</button>
            <button type="button" class="chip ${sf === 'review' ? 'on' : ''}" aria-pressed="${sf === 'review'}" onclick="officeSetJobStatusFilter('review')">بانتظار المراجعة (${reviewCnt})</button>
            <button type="button" class="chip ${sf === 'queued' ? 'on' : ''}" aria-pressed="${sf === 'queued'}" onclick="officeSetJobStatusFilter('queued')">في الطابور (${queuedCount})</button>
            <button type="button" class="chip ${sf === 'archive' ? 'on' : ''}" aria-pressed="${sf === 'archive'}" onclick="officeSetJobStatusFilter('archive')" title="المسودات اللي اتخذ القرار فيها — بتتنضف تلقائيًا بعد ٧ أيام ويمكن تفريغها فورًا">الأرشيف — محسومة (${archiveCnt})</button>
          </div>
        ` : ''}

        ${filteredJobs.length
          ? `<div class="of-jobs-grid">${filteredJobs.map(renderJobCard).join('')}</div>`
          : `<div class="of-empty">${OFFICE_STATE.jobs.length ? 'لا توجد مسودات مطابقة لتصفية الحالة المختارة.' : 'لا توجد مسودات مسجلة بعد. يمكنكِ إضافة مسودة جديدة في الطابور من النموذج أعلاه.'}</div>`}
      </section>
    `;
  }

  /* The marketing department is retired by the owner's decision: AI's only
     role is the 💡 ideas button, and she executes marketing herself outside.
     Operations roles (follow-ups, deposits, quality, delivery) stay. */
  const MARKETING_DEPT = 'التسويق';
  const MARKETING_KINDS = new Set(['content_draft', 'campaign_brief', 'visual_reel_brief', 'seo_readiness_check', 'landing_page_check', 'style_page_copy_draft', 'collection_copy_draft', 'paid_ad_setup_draft', 'funnel_attribution_report', 'funnel_report']);
  /* TODAY BOARD («شغل النهاردة»): one page of everything the owner owes
     today — late delivery promises, orders missing their deposit, and ready
     customer replies — each row an editable draft + one-click WhatsApp.
     Real system data only; no AI involved. */
  const TB_STATUS_DONE_TTL_DAYS = 1;
  function tbDoneKey() { return 'of_tb_done_' + new Date().toISOString().slice(0, 10); }
  function tbDoneList() { try { return JSON.parse(localStorage.getItem(tbDoneKey()) || '[]'); } catch (_) { return []; } }
  window.officeTbSend = function (itemId, phone) {
    const el = document.getElementById('of-tb-text-' + itemId);
    const txt = el ? el.value : '';
    window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(txt), '_blank', 'noopener');
  };
  window.officeTbDone = function (itemId) {
    try {
      const arr = tbDoneList();
      if (!arr.includes(itemId)) arr.push(itemId);
      localStorage.setItem(tbDoneKey(), JSON.stringify(arr));
    } catch (_) { /* storage may be unavailable — the row just stays */ }
    const card = document.getElementById('of-tb-card-' + itemId);
    if (card) card.remove();
  };
  const TB_CAT_AR = {
    late_order: { label: '📦 متأخر عن موعد التسليم', cls: 'urgent' },
    no_deposit: { label: '💰 محتاج متابعة عربون/دفعة', cls: 'warn' },
    ready_reply: { label: '💬 رد جاهز للإرسال', cls: 'ok' },
  };
  async function officeTodayBoardHtml() {
    const gen = OFFICE_SESSION_GEN, uid = currentUserId();
    let data = null;
    try {
      data = await officeApi('/today-board', {}, gen, uid);
    } catch (_) { return ''; } // the board is best-effort — never blocks the office view
    if (!isCurrentSession(gen, uid) || !data || !Array.isArray(data.items)) return '';
    const done = tbDoneList();
    const items = data.items.filter((it) => !done.includes(it.id));
    if (!items.length) {
      return `<section class="of-tb" id="of-today-board">
        <div class="of-tb-head"><b>📌 شغل النهاردة</b><span class="of-pill ok">كل حاجة تحت بريك ✅</span></div>
        <div class="of-tb-empty">مفيش طلبات متأخرة ولا عربون مستحق ولا ردود مستنية — كل الشغل الحقيقي المستحق عليكي النهاردة خلص. ارجعي للوحة دي على طول في أي وقت.</div>
      </section>`;
    }
    const card = (it) => {
      const cat = TB_CAT_AR[it.category] || { label: it.category, cls: 'test' };
      const lateTag = it.category === 'late_order' && Number(it.days_late) > 0
        ? ` · <span style="color:var(--bad);font-weight:700">متأخر ${Number(it.days_late)} ${Number(it.days_late) === 1 ? 'يوم' : 'أيام'}</span> (الموعد ${esc(String(it.promise_date || ''))})`
        : '';
      return `<div class="of-tb-card" id="of-tb-card-${esc(it.id)}">
        <div class="of-tb-card-head"><span class="of-pill ${cat.cls}">${cat.label}</span><b>${esc(it.title)}</b>${lateTag}</div>
        <textarea id="of-tb-text-${esc(it.id)}" rows="2" dir="rtl">${esc(it.text)}</textarea>
        <div class="of-tb-actions">
          ${it.wa_phone ? `<button type="button" class="btn primary sm" onclick="officeTbSend('${esc(it.id)}', '${esc(it.wa_phone)}')">💬 ابعت واتساب</button>` : `<span class="of-muted">مفيش رقم تليفون مسجل للعميلة</span>`}
          <button type="button" class="btn sm" onclick="officeTbDone('${esc(it.id)}')">✅ خلصت</button>
        </div>
      </div>`;
    };
    const groups = ['late_order', 'no_deposit', 'ready_reply'];
    const sections = groups
      .map((g) => items.filter((it) => it.category === g))
      .filter((list) => list.length)
      .map((list) => `<div class="of-tb-group"><div class="of-tb-group-title">${TB_CAT_AR[list[0].category].label} (${list.length})</div>${list.map(card).join('')}</div>`)
      .join('');
    return `<section class="of-tb" id="of-today-board">
      <div class="of-tb-head"><b>📌 شغل النهاردة</b><span class="of-pill info">${items.length} ${items.length === 1 ? 'حاجة مستحقة عليكي' : 'حاجات مستحقة عليكي'}</span></div>
      <div class="of-tb-sub">بيانات حقيقية ١٠٠٪ من النظام — عدّلي النص كما تحبي واضغطي «ابعت واتساب»، و«خلصت» بتخفي السطر لحد بكرة.</div>
      ${sections}
    </section>`;
  }

  async function officeView() {
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    if (OFFICE_STATE.freshData) {
      OFFICE_STATE.freshData = false;
    } else {
      try {
        await fetchOfficeBundle({ sync: !OFFICE_STATE.loadedOnce, expectedGen: gen, expectedUid: uid });
      } catch (err) {
        if (err && err.staleSession) return '';
        throw err;
      }
    }
    if (!isCurrentSession(gen, uid)) return '';

    if (isOwner()) { try { officeRefreshFahmyBadge(); } catch (_) { /* best-effort badge */ } }

    const reviewCount = isOwner() ? OFFICE_STATE.jobs.filter(j => j.status === 'review').length : OFFICE_STATE.jobs.length;

    let bodyHtml = '';
    if (OFFICE_STATE.loading && !OFFICE_STATE.loadedOnce) {
      bodyHtml = `<div class="of-loading" role="status">جاري تحميل ملخص يومك والمسودات...</div>`;
    } else if (OFFICE_STATE.error) {
      bodyHtml = `
        <div class="of-error-box" role="alert">
          <strong>تعذر تحميل البيانات</strong>
          ${esc(OFFICE_STATE.error)}
          <div style="margin-top:10px">
            <button type="button" class="btn sm primary" onclick="officeRetryLoad()">إعادة المحاولة</button>
          </div>
        </div>
      `;
    } else if (OFFICE_STATE.tab === 'drafts') {
      bodyHtml = renderDraftsTab();
    } else if (OFFICE_STATE.tab === 'approved') {
      bodyHtml = renderApprovedTab();
    } else {
      bodyHtml = renderSummaryTab();
    }

    const cycling = OFFICE_INFLIGHT.has('daily_cycle');
    return `
      <div class="topbar" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
        <div>
          <h1>${isOwner() ? 'ملخص يومك والموافقات' : 'ملخص يومك والمتابعة التشغيلية'}</h1>
          <div class="sub">${isOwner()
            ? 'شغل النهاردة من بيانات حقيقية، ومراجعة مسودات المتابعة قبل الاعتماد — بدون موظفين وهميين. وفكرة فهمي التسويقية اليومية بتتحضر ببحث على بيانات النظام.'
            : 'متابعة الحالات التشغيلية اليومية ومسودات التنفيذ المسموحة بدون أي بيانات مالية.'}</div>
        </div>
        ${isOwner() ? `
          <div class="of-toolbar">
            <button type="button" class="btn sm" id="of-fahmy-btn" onclick="officeOpenFahmyModal()" title="فهمي بتاع التسويق — فكرة واحدة كل يوم من بيانات النظام الحقيقية" style="position:relative">
              🔔 فهمي — بتاع التسويق
              <span id="of-fahmy-dot" style="display:${OFFICE_STATE.fahmy.unread > 0 ? 'inline-block' : 'none'};position:absolute;top:-4px;inset-inline-end:-4px;width:11px;height:11px;border-radius:50%;background:#e11d48;border:2px solid #fff"></span>
            </button>
            <button type="button" class="btn primary sm" id="of-daily-cycle-btn" ${cycling ? 'disabled aria-busy="true"' : ''} onclick="officeRunDailyCycle()">
              ${cycling ? 'جاري تشغيل دورة اليوم...' : '⚡ فحص اليوم وتحضير مسودات المتابعة'}
            </button>
            <details class="of-owner-tools">
              <summary>أدوات المالكة</summary>
              <div class="of-actions" style="margin-top:8px">
                <button type="button" class="btn sm" id="of-readiness-btn" onclick="officeShowReadinessModal()">
                  🚀 جاهزية التشغيل الفعلي
                </button>
                <button type="button" class="btn ghost sm" id="of-audit-log-btn" onclick="officeShowAuditLog()">
                  سجل القرارات والمراجعات
                </button>
                <button type="button" class="btn ghost sm" id="of-security-check-btn" onclick="officeSecurityCheckModal()">
                  🛡 فحص الأمان الذكي (٧ خطوات)
                </button>
              </div>
            </details>
          </div>
        ` : ''}
      </div>

      ${isOwner() ? renderAutoBox() : ''}

      ${isOwner() ? await officeTodayBoardHtml() : ''}

      <div class="of-tabs" role="tablist" aria-label="أقسام المكتب والمتابعة" onkeydown="officeTabsKeydown(event)">
        <button type="button" role="tab" id="of-tab-summary" class="of-tab" aria-selected="${OFFICE_STATE.tab === 'summary'}" tabindex="${OFFICE_STATE.tab === 'summary' ? '0' : '-1'}" onclick="officeSwitchTab('summary')">
          <span>اليوم</span>
          <span class="of-tab-cnt">${OFFICE_STATE.cases.length}</span>
        </button>
        <span class="of-tabs-divider" aria-hidden="true"></span>
        <button type="button" role="tab" id="of-tab-drafts" class="of-tab" aria-selected="${OFFICE_STATE.tab === 'drafts'}" tabindex="${OFFICE_STATE.tab === 'drafts' ? '0' : '-1'}" onclick="officeSwitchTab('drafts')">
          <span>${isOwner() ? 'المسودات' : 'مسودات المتابعة'}</span>
          <span class="of-tab-cnt">${reviewCount}</span>
        </button>
        <button type="button" role="tab" id="of-tab-approved" class="of-tab" aria-selected="${OFFICE_STATE.tab === 'approved'}" tabindex="${OFFICE_STATE.tab === 'approved' ? '0' : '-1'}" onclick="officeSwitchTab('approved')">
          <span>النتائج المعتمدة</span>
          <span class="of-tab-cnt">${OFFICE_STATE.jobs.filter(j => j.status === 'approved').length || ''}</span>
        </button>
        <span class="of-tabs-divider" aria-hidden="true"></span>
      </div>

      <div id="of-tabpanel" role="tabpanel" aria-labelledby="of-tab-${esc(OFFICE_STATE.tab)}" style="margin-top:14px">
        ${bodyHtml}
      </div>
    `;
  }

  /* ---------- Interactive handlers ---------- */
  window.officeView = officeView;
  window.officeDashWidgetHtml = officeDashWidgetHtml;
  window.officeOpenCaseCount = () => OFFICE_STATE.cases.length;

  window.officeGoTab = function (tab) {
    OFFICE_STATE.tab = tab || 'summary';
    if (typeof VIEW !== 'undefined') VIEW = 'office';
    if (typeof render === 'function') return render();
  };

  window.officeSwitchTab = function (tab) {
    OFFICE_STATE.tab = tab;
    if (typeof render === 'function') return render();
  };

  window.officeTabsKeydown = function (event) {
    const order = ['summary', 'drafts'];
    const idx = order.indexOf(OFFICE_STATE.tab);
    if (idx === -1) return;
    const rtl = document.documentElement.dir !== 'ltr';
    let nextIdx = -1;
    if (event.key === 'ArrowLeft') nextIdx = rtl ? (idx + 1) % order.length : (idx - 1 + order.length) % order.length;
    else if (event.key === 'ArrowRight') nextIdx = rtl ? (idx - 1 + order.length) % order.length : (idx + 1) % order.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = order.length - 1;
    if (nextIdx !== -1) {
      event.preventDefault();
      OFFICE_STATE.tab = order[nextIdx];
      if (typeof render === 'function') {
        Promise.resolve(render()).then(() => {
          const btn = document.getElementById('of-tab-' + OFFICE_STATE.tab);
          if (btn) btn.focus();
        });
      }
    }
  };

  window.officeRetryLoad = function () {
    OFFICE_STATE.loadedOnce = false;
    OFFICE_STATE.freshData = false;
    if (typeof render === 'function') return render();
  };

  window.officeOpenSubject = function (subjectType, subjectId, subjectCode) {
    if (subjectType === 'order' && subjectCode) {
      if (typeof openOrder === 'function') openOrder(String(subjectCode));
      return;
    }
    if (subjectType === 'custom_request' && isOwner() && typeof window.maviOpenCustomAdmin === 'function') {
      window.maviOpenCustomAdmin(Number(subjectId));
    }
  };

  window.officeOpenOrderFromJob = function (orderCode) {
    if (orderCode && typeof openOrder === 'function') {
      openOrder(String(orderCode));
    }
  };

  window.officeFilterCasesByRole = function (roleId) {
    OFFICE_STATE.roleFilter = roleId;
    OFFICE_STATE.tab = 'summary';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officeClearRoleFilter = function () {
    OFFICE_STATE.roleFilter = '';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officeSetDeptFilter = function (dept) {
    OFFICE_STATE.deptFilter = dept || 'all';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officePrefillDraftFromCase = function (subjectCode, caseKind, subjectType, subjectId) {
    OFFICE_STATE.compose.error = '';
    if (subjectType === 'custom_request' && isOwner() && OFFICE_STATE.allowedKinds.some(k => k.kind === 'custom_design_followup_draft')) {
      OFFICE_STATE.compose.kind = 'custom_design_followup_draft';
      OFFICE_STATE.compose.request_id = String(subjectId || '');
    } else {
      OFFICE_STATE.compose.order_code = subjectCode;
      if (caseKind === 'workshop_unassigned' && OFFICE_STATE.allowedKinds.some(k => k.kind === 'workshop_followup_draft')) {
        OFFICE_STATE.compose.kind = 'workshop_followup_draft';
      } else if (['needs_quote', 'receipt_pending_review', 'deposit_unpaid'].includes(caseKind) && isOwner() && OFFICE_STATE.allowedKinds.some(k => k.kind === 'deposit_followup_draft')) {
        OFFICE_STATE.compose.kind = 'deposit_followup_draft';
      } else {
        OFFICE_STATE.compose.kind = 'order_followup_draft';
        OFFICE_STATE.compose.focus = caseKind === 'missing_measurements' ? 'measurements' : 'schedule';
      }
    }
    OFFICE_STATE.tab = 'drafts';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officeStartRoleDraft = function (kind) {
    if (OFFICE_STATE.allowedKinds.some(k => k.kind === kind)) {
      OFFICE_STATE.compose.kind = kind;
      OFFICE_STATE.compose.error = '';
    }
    OFFICE_STATE.tab = 'drafts';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officeUpdateComposeKind = function (kind) {
    OFFICE_STATE.compose.kind = kind;
    OFFICE_STATE.compose.error = '';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officeSetComposeField = function (field, value) {
    OFFICE_STATE.compose[field] = value;
  };

  window.officeRunSync = async function () {
    if (OFFICE_INFLIGHT.has('sync')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('sync');
    const btn = document.getElementById('of-sync-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    let hasFresh = false;
    let authEnded = false;
    try {
      await officeApi('/cases/sync', { method: 'POST', body: {} }, gen, uid);
      hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      if (isCurrentSession(gen, uid)) {
        toast('تم تحديث حالات المتابعة');
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحديث الحالات');
    } finally {
      OFFICE_INFLIGHT.delete('sync');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeSubmitCompose = async function () {
    if (OFFICE_INFLIGHT.has('create_job')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('create_job');
    OFFICE_STATE.compose.error = '';
    const btn = document.getElementById('of-create-job-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    let hasFresh = false;
    let authEnded = false;
    try {
      const kind = OFFICE_STATE.compose.kind;
      let payload;
      if (kind === 'order_followup_draft') {
        payload = {
          order_code: String(OFFICE_STATE.compose.order_code || '').trim().toUpperCase(),
          focus: OFFICE_STATE.compose.focus || 'schedule',
        };
      } else if (
        kind === 'workshop_followup_draft' ||
        kind === 'deposit_followup_draft' ||
        kind === 'quality_delivery_checklist' ||
        kind === 'customer_reply_draft'
      ) {
        payload = {
          order_code: String(OFFICE_STATE.compose.order_code || '').trim().toUpperCase(),
        };
      } else if (kind === 'custom_design_followup_draft') {
        payload = {
          request_id: Number(OFFICE_STATE.compose.request_id || 0),
        };
      } else if (kind === 'executive_weekly_plan') {
        payload = {
          holiday_budget_egp: Number(OFFICE_STATE.compose.holiday_budget_egp || 100),
        };
      } else if (
        kind === 'daily_ops_triage' ||
        kind === 'security_privacy_audit' ||
        kind === 'erp_data_health_report' ||
        kind === 'funnel_attribution_report'
      ) {
        payload = {};
      } else if (
        kind === 'seo_readiness_check' ||
        kind === 'visual_reel_brief' ||
        kind === 'landing_page_check'
      ) {
        payload = {
          product_id: String(OFFICE_STATE.compose.product_id || 'DEMO-PUBLIC-01').trim(),
        };
      } else if (kind === 'campaign_brief' || kind === 'paid_ad_setup_draft') {
        payload = {
          product_id: String(OFFICE_STATE.compose.product_id || 'DEMO-PUBLIC-01').trim(),
          channel: OFFICE_STATE.compose.channel || 'instagram',
          daily_budget_egp: Number(OFFICE_STATE.compose.daily_budget_egp || 100),
        };
      } else {
        payload = {
          product_id: String(OFFICE_STATE.compose.product_id || 'DEMO-PUBLIC-01').trim(),
          channel: OFFICE_STATE.compose.channel || 'instagram',
        };
      }
      await officeApi('/jobs', {
        method: 'POST',
        body: {
          kind,
          payload,
          idempotency_key: makeIdempotencyKey('ui-job'),
        },
      }, gen, uid);
      hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      if (isCurrentSession(gen, uid)) {
        toast('تمت إضافة المسودة في الطابور بدون إرسال');
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) {
        OFFICE_STATE.compose.error = err.message || 'راجعي بيانات المسودة وحاولي مرة أخرى';
      }
    } finally {
      OFFICE_INFLIGHT.delete('create_job');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeRunFixtureStep = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('worker_step')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('worker_step');
    const btn = document.getElementById('of-fixture-step-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    let hasFresh = false;
    let authEnded = false;
    try {
      const res = await officeApi('/worker/step', {
        method: 'POST',
        body: { provider: 'fixture' },
      }, gen, uid);
      hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      if (isCurrentSession(gen, uid)) {
        if (res.step && res.step.status === 'idle') {
          toast('لا توجد مسودات في الطابور حاليًا');
        } else {
          toast('تم تحضير المسودة — بانتظار مراجعة واعتماد المالكة');
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحضير المسودة');
    } finally {
      OFFICE_INFLIGHT.delete('worker_step');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeRefreshLegacyJobs = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('legacy_refresh')) return;    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('legacy_refresh');
    const btn = document.getElementById('of-legacy-refresh-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    let authEnded = false;
    try {
      const res = await officeApi('/jobs/refresh-legacy', { method: 'POST', body: {} }, gen, uid);
      const n = Number(res && res.refreshed) || 0;
      if (isCurrentSession(gen, uid)) {
        toast(n > 0 ? `تمت إعادة صياغة ${n} مسودة قديمة بالنظام الجديد — القرارات لم تتغير` : 'كل المسودات محدثة بالنظام الجديد بالفعل ✅');
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر إعادة صياغة المسودات القديمة');
    } finally {
      OFFICE_INFLIGHT.delete('legacy_refresh');
      if (!authEnded) await rerenderAfterLockRelease(gen, uid, false);
    }
  };

  function renderManagerCard() {
    const reviewJobs = OFFICE_STATE.jobs.filter(j => j.status === 'review' && j.result_hash);
    const queuedJobs = OFFICE_STATE.jobs.filter(j => j.status === 'queued');
    const archiveJobs = OFFICE_STATE.jobs.filter(j => ['approved', 'rejected', 'failed'].includes(j.status));
    const byKind = {};
    for (const j of reviewJobs) byKind[j.kind] = (byKind[j.kind] || 0) + 1;
    const breakdown = Object.entries(byKind).map(([k, n]) => `${JOB_KIND_LABELS[k] || k} (${n})`).join(' · ');
    const inflight = OFFICE_INFLIGHT.has('bulk_review');
    return `
      <div class="of-manager-card" aria-labelledby="of-manager-title">
        <div>
          <strong id="of-manager-title">مسودات جاهزة لقرارك (${reviewJobs.length})</strong>
          ${reviewJobs.length ? `<div style="margin-top:2px;color:#8a93a3;font-size:12px">بانتظار قرارك: ${esc(breakdown)}</div>` : ''}
          ${(queuedJobs.length || archiveJobs.length) ? `<div style="margin-top:2px;color:var(--muted);font-size:12px">في الطابور: ${queuedJobs.length} · بالنتائج المعتمدة: ${archiveJobs.length}</div>` : ''}
        </div>
        <div class="of-banner-badges">
          ${reviewJobs.length ? `
          <button type="button" class="btn primary sm" id="of-bulk-approve-btn" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeBulkReview('approve')" title="اعتماد كل المسودات الجاهزة (${reviewJobs.length}) — كلها بتتنقل ل«النتائج المعتمدة»">
            ✅ اعتماد الكل (${reviewJobs.length})
          </button>
          <button type="button" class="btn danger sm" id="of-bulk-reject-btn" ${inflight ? 'disabled aria-busy="true"' : ''} onclick="officeBulkReview('reject')" title="رفض كل المسودات الجاهزة (${reviewJobs.length}) — تتحضر من جديد بصياغة تانية">
            ✗ رفض الكل (${reviewJobs.length})
          </button>` : '<span class="of-pill ok">مفيش مسودات مستنية قرار ✅</span>'}
        </div>
      </div>`;
  }

  window.officeBulkReview = async function (decision) {
    if (!isOwner() || OFFICE_INFLIGHT.has('bulk_review')) return;
    const targets = OFFICE_STATE.jobs
      .filter(j => j.status === 'review' && j.result_hash)
      .map(j => ({ id: j.id, expected_revision: j.revision, expected_result_hash: j.result_hash }));
    if (!targets.length) { toast('مفيش مسودات بانتظار القرار'); return; }
    if (!window.confirm(decision === 'approve'
      ? `هتعتمدي ${targets.length} مسودة مرة واحدة؟ كل معتمدة هتنقل شغلها لفريقها والخطوات التالية هتتحضر فورًا للمراجعة.`
      : `هترفضي ${targets.length} مسودة مرة واحدة؟ هترجع لموظفيها لإعادة الصياغة.`)) return;
    const gen = OFFICE_SESSION_GEN, uid = currentUserId();
    OFFICE_INFLIGHT.add('bulk_review');
    document.querySelectorAll('#of-bulk-approve-btn, #of-bulk-reject-btn').forEach(b => {
      b.disabled = true; b.setAttribute('aria-busy', 'true');
    });
    try {
      const res = await officeApi('/jobs/bulk-review', { method: 'POST', body: { decision, targets } }, gen, uid);
      if (isCurrentSession(gen, uid)) {
        const failedNote = res.failed ? ` (${res.failed} محتاجة تحديث بيانات — شوف التنبيه في كروتها)` : '';
        toast(decision === 'approve'
          ? `المدير نفّذ قرارك ✅ — اعتماد ${res.approved} مسودة${failedNote}. الخطوات التالية اتحضرت في الطابور تلقائيًا`
          : `المدير نفّذ قرارك — رفض ${res.rejected} مسودة${failedNote} ورجعت لموظفيها`);
        if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
          const hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
          await rerenderAfterLockRelease(gen, uid, hasFresh);
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تنفيذ القرار الجماعي');
    } finally {
      OFFICE_INFLIGHT.delete('bulk_review');
      document.querySelectorAll('#of-bulk-approve-btn, #of-bulk-reject-btn').forEach(b => {
        b.disabled = false; b.removeAttribute('aria-busy');
      });
    }
  };


  window.officeDeleteDecidedJob = async function (jobId) {
    if (!isOwner() || !jobId) return;
    if (!window.confirm('تحذفي هذه المسودة المحسومة نهائيًا؟ القرار نفسه بيفضل مسجّل في سجل التدقيق.')) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN, uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-delete-job="${jobId}"]`).forEach(b => {
      b.disabled = true; b.setAttribute('aria-busy', 'true');
    });
    try {
      await officeApi('/jobs/' + encodeURIComponent(jobId), { method: 'DELETE' }, gen, uid);
      if (isCurrentSession(gen, uid)) {
        toast('اتحذفت المسودة ✅ — سجل القرار محفوظ في التدقيق');
        if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
          await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
          await rerenderAfterLockRelease(gen, uid, true);
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر الحذف');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
    }
  };

  /* «أعد التحضير»: a draft that stopped after its attempt budget ran out goes
     back to the queue with a FRESH budget — explicit owner action only, nothing
     approved, nothing published, everything audited. */
  window.officeRequeueJob = async function (jobId) {
    if (!isOwner() || !jobId) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN, uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-requeue-job="${jobId}"]`).forEach(b => {
      b.disabled = true; b.setAttribute('aria-busy', 'true');
    });
    try {
      await officeApi('/jobs/' + encodeURIComponent(jobId) + '/requeue', { method: 'POST', body: {} }, gen, uid);
      if (isCurrentSession(gen, uid)) {
        toast('رجعت المهمة للطابور بميزانية محاولات جديدة 🔄 — الجولة القادمة هتجهزها');
        if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
          await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
          await rerenderAfterLockRelease(gen, uid, true);
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر إعادة التحضير');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
    }
  };

  window.officePurgeDecidedJobs = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('purge_decided')) return;
    if (!window.confirm('هتحذفي كل المسودات اللي اتخذ القرار فيها (المعتمدة والمرفوضة)؟ سجل القرارات بيفضل محفوظ في سجل التدقيق، والمسودات النشطة مش هتتأثر.')) return;
    const gen = OFFICE_SESSION_GEN, uid = currentUserId();
    OFFICE_INFLIGHT.add('purge_decided');
    const btn = document.getElementById('of-purge-decided-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try {
      const res = await officeApi('/jobs/purge-decided', { method: 'POST', body: {} }, gen, uid);
      if (isCurrentSession(gen, uid)) {
        toast(`اتفرّغ الأرشيف ✅ — اتحذفت ${Number((res && res.purged) || 0)} مسودة محسومة`);
        if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
          await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
          await rerenderAfterLockRelease(gen, uid, true);
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تفريغ الأرشيف');
    } finally {
      OFFICE_INFLIGHT.delete('purge_decided');
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  };

  window.officeRunFixtureDrain = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('worker_step')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('worker_step');
    ['of-fixture-step-btn', 'of-fixture-drain-btn'].forEach(id => {
      const b = document.getElementById(id);
      if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); }
    });
    let hasFresh = false;
    let authEnded = false;
    try {
      const res = await officeApi('/worker/drain', {
        method: 'POST',
        body: { provider: 'fixture', max_steps: 20 },
      }, gen, uid);
      hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      if (isCurrentSession(gen, uid)) {
        const n = Number(res && res.drain && res.drain.processed_count) || 0;
        if (n === 0) {
          toast('لا توجد مسودات في الطابور حاليًا');
        } else {
          toast(`تم تحضير ${n} مسودة للمراجعة البشرية — بدون اعتماد أو إرسال تلقائي`);
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحضير الطابور');
    } finally {
      OFFICE_INFLIGHT.delete('worker_step');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeCopyApprovedText = async function (jobId) {
    const job = findJobAny(jobId);
    if (!job || job.status !== 'approved' || !job.result || !job.result.text) return;
    const txt = String(job.result.text);
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(txt);
      }
      toast('تم نسخ النص المعتمد للاستخدام اليدوي — لم يُرسل أي شيء تلقائيًا');
    } catch (_) {
      toast('تعذر النسخ التلقائي للحافظة؛ يمكنكِ تحديد النص ونسخه يدويًا');
    }
  };

  /* Owner review decision — strictly locked against double-clicks and NEVER auto-retries on 409! */
  window.officeDecideJob = async function (jobId, decision) {
    if (!isOwner()) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;

    const job = findJobAny(jobId);
    if (!job || job.status !== 'review' || !job.result_hash) return;

    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-approve-job="${jobId}"], [data-reject-job="${jobId}"]`).forEach(b => {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
    });

    let hasFresh = false;
    let authEnded = false;
    let lastDecideRes = null;
    try {
      lastDecideRes = await officeApi('/jobs/' + encodeURIComponent(jobId) + '/review', {
        method: 'POST',
        body: {
          expected_revision: job.revision,
          expected_result_hash: job.result_hash,
          decision,
        },
      }, gen, uid);
      delete OFFICE_STATE.staleAlerts[jobId];
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      }
      if (isCurrentSession(gen, uid)) {
        const handoff = decision === 'approve' ? (lastDecideRes && lastDecideRes.handoff) : null;
        const exec = decision === 'approve' ? (lastDecideRes && lastDecideRes.execution) : null;
        if (decision === 'approve' && exec) {
          toast(exec.ok
            ? 'تم الاعتماد والتنفيذ والتحقق ✓ — النتيجة اتكتبت فعلًا على مافي واتسجلت على المسودة، وبرضه تقدري تسترجعي القيمة السابقة'
            : `تم الاعتماد لكن فشل التنفيذ (${exec.message || exec.error_code || 'سبب غير معروف'}) — الكارت بيظهر حالة الفشل وزر إعادة المحاولة، ومفيش أي ادعاء إن حاجة اتنفّذت`);
        } else {
          toast(decision === 'approve'
            ? (handoff && handoff.next_prepared > 0
              ? `تم الاعتماد ✅ — اتحضّرت ${handoff.next_prepared} مسودة للخطوة الجاية وبانتظار مراجعتك. المسودة المعتمدة في الأرشيف`
              : 'تم الاعتماد ✅ — القرار مسجّل والمسودة بقت في تاب «النتائج المعتمدة»، ولو رسالة لعميلة هتظهر في صفحة العملاء للإرسال اليدوي')
            : 'تم الرفض — الطلب رجع للموظف لإعادة الصياغة');
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (!isCurrentSession(gen, uid)) return;
      if (err && err.status === 409) {
        // NEVER auto-reapprove! Surface explicit stale notice and require manual refresh + human re-review.
        OFFICE_STATE.staleAlerts[jobId] = {
          code: err.code || 'stale_conflict',
          message: err.message || 'تغيّرت بيانات الطلب أو نسخة المسودة بعد فتحها؛ حدّثي المسودة وراجعيها من جديد قبل اتخاذ القرار.',
        };
      } else {
        toast(err.message || 'تعذر حفظ القرار');
      }
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  /* Manual execution / restore for ACTION drafts — honest buttons wired to the
     real tools; toasts state exactly what happened (or failed). */
  window.officeExecuteJob = async function (jobId) {
    if (!isOwner()) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-exec-job="${jobId}"]`).forEach(b => { b.disabled = true; b.setAttribute('aria-busy', 'true'); });
    let hasFresh = false;
    let authEnded = false;
    try {
      const r = await officeApi('/jobs/' + encodeURIComponent(jobId) + '/execute', { method: 'POST', body: {} }, gen, uid);
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      }
      if (isCurrentSession(gen, uid)) {
        const er = r && r.job && r.job.execution_result;
        toast(r && r.job && r.job.execution === 'verified'
          ? 'تم التنفيذ والتحقق ✓ — النتيجة مسجّلة على المسودة وصفحة الموديل/الطلب محدّثة'
          : `فشل التنفيذ (${(er && er.message) || 'سبب غير معروف'}) — مفيش أي تغيير اتكتب، والسبب ظاهر على الكارت بصدق`);
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تنفيذ المسودة');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) await rerenderAfterLockRelease(gen, uid, hasFresh);
    }
  };

  window.officeRestoreExecution = async function (jobId) {
    if (!isOwner()) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-restore-job="${jobId}"]`).forEach(b => { b.disabled = true; b.setAttribute('aria-busy', 'true'); });
    let hasFresh = false;
    let authEnded = false;
    try {
      const r = await officeApi('/jobs/' + encodeURIComponent(jobId) + '/restore', { method: 'POST', body: {} }, gen, uid);
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      }
      if (isCurrentSession(gen, uid)) {
        toast('تم الاسترجاع ✓ — الوصف السابق رجع للصفحة واتأكد من الحفظ');
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر الاسترجاع');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) await rerenderAfterLockRelease(gen, uid, hasFresh);
    }
  };

  /* Explicit manual refresh when a draft's underlying order/product changed — targets exact `jobId` & NEVER auto-approves */
  window.officeRefreshStaleJob = async function (jobId) {
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-refresh-job="${jobId}"], [data-approve-job="${jobId}"], [data-reject-job="${jobId}"]`).forEach(b => {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
    });

    let hasFresh = false;
    let authEnded = false;
    try {
      const latestRes = await officeApi('/jobs/' + encodeURIComponent(jobId), {}, gen, uid);
      const latest = latestRes.job;
      await officeApi('/jobs/' + encodeURIComponent(jobId), {
        method: 'PATCH',
        body: {
          payload: latest.payload,
          expected_revision: latest.revision,
        },
      }, gen, uid);

      let stepRes = null;
      if (isOwner()) {
        stepRes = await officeApi('/worker/step', {
          method: 'POST',
          body: { provider: 'fixture', job_id: jobId },
        }, gen, uid);
      }

      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      }
      const afterJobRes = !hasFresh ? await officeApi('/jobs/' + encodeURIComponent(jobId), {}, gen, uid) : null;
      if (isCurrentSession(gen, uid)) {
        delete OFFICE_STATE.staleAlerts[jobId];
        const updatedJob = (afterJobRes && afterJobRes.job) || findJobAny(jobId);
        const preparedExactJob = updatedJob
          && updatedJob.status === 'review'
          && (!stepRes || !stepRes.step || stepRes.step.job_id === jobId);
        if (preparedExactJob) {
          toast('تم تحديث المسودة على البيانات الحالية — راجعي النص والحقائق الجديدة قبل اتخاذ القرار');
        } else if (updatedJob && updatedJob.status === 'queued') {
          toast('أُعيدت المسودة إلى الطابور على البيانات الحالية وبانتظار التحضير والمراجعة البشرية');
        } else {
          toast('تعذر إتمام تحضير المسودة المحدثة — راجعي حالتها في الطابور');
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحديث المسودة');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeRecheckJob = async function (jobId) {
    if (!isOwner()) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    document.querySelectorAll(`[data-recheck-job="${jobId}"], [data-approve-job="${jobId}"], [data-reject-job="${jobId}"]`).forEach(b => {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
    });

    let hasFresh = false;
    let authEnded = false;
    try {
      const res = await officeApi('/jobs/' + encodeURIComponent(jobId) + '/recheck', {
        method: 'POST',
        body: {},
      }, gen, uid);
      const idx = OFFICE_STATE.jobs.findIndex(j => j.id === jobId);
      if (idx >= 0 && res && res.job) {
        OFFICE_STATE.jobs[idx] = res.job;
        hasFresh = true;
      }
      const cIdx = OFFICE_STATE.ctx && Array.isArray(OFFICE_STATE.ctx.jobs)
        ? OFFICE_STATE.ctx.jobs.findIndex(j => j.id === jobId)
        : -1;
      if (cIdx >= 0 && res && res.job) {
        OFFICE_STATE.ctx.jobs[cIdx] = res.job;
      }
      if (isCurrentSession(gen, uid)) {
        if (res && res.subject_stale) {
          OFFICE_STATE.staleAlerts[jobId] = {
            code: 'stale_subject_facts',
            message: 'كشف الفحص الكامل للبصمة (شامل الصور والإيصالات) عن تعديل بعد تحضير المسودة — حدّثي المسودة وراجعيها قبل الاعتماد.',
          };
          toast('تغيّرت البيانات أو المرفقات — يلزم تحديث المسودة قبل الاعتماد');
        } else {
          delete OFFICE_STATE.staleAlerts[jobId];
          toast('البصمة الكاملة مطابقة لآخر بيانات ومرفقات محفوظة');
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فحص البصمة');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeShowCaseHistory = async function (subjectType, subjectId, subjectCode) {
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const h = await officeApi(`/cases/${encodeURIComponent(subjectType)}/${Number(subjectId)}/history`, {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      const episodes = Array.isArray(h.episodes) ? h.episodes : [];
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.innerHTML = `
        <div class="inv-modal-head">
          <div>
            <h3>سجل حلقات المتابعة — <span class="mono">${esc(subjectCode)}</span></h3>
            <p>يعرض جميع الحلقات المفتوحة والمغلقة وإعادة الفتح لهذا الطلب دون حذف التاريخ السابق.</p>
          </div>
          <button type="button" class="inv-close" aria-label="إغلاق" onclick="closeModal()">×</button>
        </div>
        ${episodes.length ? `
          <ul class="of-history-list">
            ${episodes.map(ep => `
              <li>
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <strong>${esc(ep.reason_ar)} (الحلقة #${Number(ep.episode)})</strong>
                  <span class="of-pill ${ep.state === 'open' ? 'warn' : 'ok'}">${ep.state === 'open' ? 'مفتوحة' : 'مغلقة'}</span>
                </div>
                <div style="color:#5c6f84;margin-top:4px">
                  فُتحت: <span class="mono">${esc(ep.opened_at)}</span>
                  ${ep.resolved_at ? ` · أُغلقت: <span class="mono">${esc(ep.resolved_at)}</span> (${esc(ep.resolution_reason || '')})` : ''}
                </div>
              </li>
            `).join('')}
          </ul>
        ` : `<div class="of-empty" style="margin-top:12px">لا يوجد سجل حلقات محفوظ لهذا الطلب بعد.</div>`}
        <div class="row"><button type="button" class="btn" onclick="closeModal()">إغلاق</button></div>
      `;
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر عرض السجل');
    }
  };

  window.officeSetJobStatusFilter = function (filterKey) {
    OFFICE_STATE.jobStatusFilter = filterKey || 'all';
    OFFICE_STATE.freshData = OFFICE_STATE.loadedOnce;
    if (typeof render === 'function') return render();
  };

  window.officeRunDailyCycle = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('daily_cycle')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('daily_cycle');
    const btn = document.getElementById('of-daily-cycle-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    let hasFresh = false;
    let authEnded = false;
    try {
      const res = await officeApi('/cycle/run', {
        method: 'POST',
        body: { provider: 'fixture', holiday_budget_egp: 100 },
      }, gen, uid);
      OFFICE_STATE.tab = 'drafts';
      OFFICE_STATE.jobStatusFilter = 'review';
      hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      if (isCurrentSession(gen, uid)) {
        const c = (res && res.cycle) || {};
        const prep = Number(c.prepared_count || 0);
        const enq = Number(c.enqueued_count || 0);
        if (enq === 0 && prep === 0) {
          toast('جميع تقارير اليوم ومسودات الحالات المفتوحة جاهزة بالفعل للمراجعة');
        } else {
          toast(`تم تجهيز ${prep || enq} مسودة وتقرير للمراجعة البشرية — بدون اعتماد أو إرسال تلقائي`);
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تشغيل دورة اليوم');
    } finally {
      OFFICE_INFLIGHT.delete('daily_cycle');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeToggleAuto = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('auto_toggle')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('auto_toggle');
    let hasFresh = false;
    let authEnded = false;
    try {
      const next = !(OFFICE_STATE.scheduler && OFFICE_STATE.scheduler.enabled);
      const res = await officeApi('/scheduler', { method: 'POST', body: { enabled: next } }, gen, uid);
      if (isCurrentSession(gen, uid)) OFFICE_STATE.scheduler = res;
      toast(next
        ? 'اتفعّل التحضير التلقائي — مسودات اليوم والأسبوع هتستناكِ للمراجعة، والاعتماد والنشر يفضلوا عليكِ'
        : 'اتوقف التحضير التلقائي — اللي اتحضّر بالفعل فاضل مستني قرارك في تبويب المسودات');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تغيير حالة التشغيل التلقائي');
    } finally {
      OFFICE_INFLIGHT.delete('auto_toggle');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeRunAutoNow = async function () {
    if (!isOwner() || OFFICE_INFLIGHT.has('auto_run')) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('auto_run');
    let hasFresh = false;
    let authEnded = false;
    try {
      const res = await officeApi('/scheduler/run', { method: 'POST', body: {} }, gen, uid);
      if (isCurrentSession(gen, uid)) OFFICE_STATE.scheduler = res;
      hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      const enq = Number((res && res.daily && res.daily.enqueued) || 0) + Number((res && res.weekly && res.weekly.enqueued) || 0);
      const rev = Number((res && res.review) || 0);
      if (enq === 0 && rev === 0) {
        toast('كل مسودات اليوم والأسبوع محضّرة بالفعل — مستنية قرارك في تبويب المسودات');
      } else {
        toast(`تم تحضير ${enq || rev} مسودة للمراجعة — بدون أي اعتماد أو نشر أو إرسال تلقائي`);
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تشغيل الدورة التلقائية');
    } finally {
      OFFICE_INFLIGHT.delete('auto_run');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  const AUDIT_EVENT_LABELS = {
    queued: 'إضافة المسودة في الطابور',
    claimed: 'بدء التحضير المحلي',
    fixture_ready_for_review: 'جاهزة لمراجعة المالكة (قالب محلي)',
    draft_approved_no_execution: 'اعتماد المسودة من المالكة (بدون إرسال أو صرف)',
    draft_rejected_no_execution: 'رفض المسودة من المالكة',
    owner_edited_draft_text: 'تعديل نص المسودة يدويًا من المالكة',
    manual_execution_logged: 'تسجيل الاستخدام / الإرسال اليدوي بعد الاعتماد',
    revised_prior_output_and_approval_invalidated: 'تحديث بيانات المسودة وإلغاء النسخة السابقة',
    recheck_detected_stale_subject: 'رصد تغيّر في البيانات/المرفقات عند فحص البصمة',
    recheck_verified_fresh: 'فحص البصمة الكاملة: مطابقة للبيانات الحالية',
    expired_queued: 'إعادة جدولة بعد انتهاء مهلة التحضير',
    expired_failed: 'توقف بعد تجاوز حد المحاولات',
    failed: 'توقف التحضير',
  };

  window.officeShowAuditLog = async function () {
    if (!isOwner()) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const res = await officeApi('/audit?limit=50', {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      const events = Array.isArray(res.events) ? res.events : [];
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.innerHTML = `
        <div class="inv-modal-head">
          <div>
            <h3>سجل القرارات والمراجعات — المكتب الموحد</h3>
            <p>سجل تدقيقي غير قابل للتعديل لكل إضافة وتحضير ومراجعة واعتماد داخل الشركة الافتراضية.</p>
          </div>
          <button type="button" class="inv-close" aria-label="إغلاق" onclick="closeModal()">×</button>
        </div>
        ${events.length ? `
          <ul class="of-history-list">
            ${events.map(ev => {
              const dt = ev.created_at ? new Date(Number(ev.created_at) * 1000).toISOString().replace('T', ' ').slice(0, 19) + 'Z' : '';
              const pillCls = ev.event === 'draft_approved_no_execution'
                ? 'ok'
                : (ev.event === 'draft_rejected_no_execution' || ev.event === 'recheck_detected_stale_subject')
                  ? 'urgent'
                  : 'test';
              return `
                <li>
                  <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
                    <strong>${esc(AUDIT_EVENT_LABELS[ev.event] || ev.event)} · ${esc(ev.kind_label_ar || ev.kind)}</strong>
                    <span class="of-pill ${pillCls}">${esc(ev.subject_ref || '')}</span>
                  </div>
                  <div style="color:#5c6f84;margin-top:4px;font-size:12px">
                    المسؤول: <b>${esc(ev.assignee_name_ar || 'النظام')}</b> · المنفّذ: <span class="mono">${esc(ev.actor_id)}</span> · التوقيت: <span class="mono">${esc(dt)}</span>
                    ${ev.result_hash ? ` · البصمة: <span class="mono">${esc(String(ev.result_hash).slice(0, 12))}</span>` : ''}
                  </div>
                </li>
              `;
            }).join('')}
          </ul>
        ` : `<div class="of-empty" style="margin-top:12px">لا توجد أحداث مسجلة بعد.</div>`}
        <div class="row"><button type="button" class="btn" onclick="closeModal()">إغلاق</button></div>
      `;
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحميل سجل المراجعات');
    }
  };

  /* ---------- Contextual In-ERP Virtual Company Integration (Order / Style / Custom Request) ---------- */
  function buildQuickBtnHtml(btnSpec, busy) {
    const encoded = encodeURIComponent(JSON.stringify(btnSpec.payload));
    return `
      <button type="button" class="of-quick-btn"
        data-quick-kind="${esc(btnSpec.kind)}"
        data-quick-payload="${esc(encoded)}"
        ${busy ? 'disabled aria-busy="true"' : ''}
        onclick="officeQuickDraft(this.dataset.quickKind, this.dataset.quickPayload)">
        <strong>${esc(btnSpec.title)}</strong>
        <small>${esc(btnSpec.subtitle)}</small>
      </button>
    `;
  }

  function orderQuickSpecs(orderCode, allowedKinds) {
    const allowed = new Set((allowedKinds || []).map(k => k.kind));
    const specs = [
      {
        kind: 'order_followup_draft',
        payload: { order_code: orderCode, focus: 'schedule' },
        title: '💬 متابعة موعد وجدول التسليم — نور',
        subtitle: 'رسالة عميلة منظمة بموعد التسليم وحالة التشغيل الحالية',
      },
      {
        kind: 'order_followup_draft',
        payload: { order_code: orderCode, focus: 'measurements' },
        title: '📏 استكمال المقاسات الناقصة — نور',
        subtitle: 'تذكير لطيف للعميلة بالمقاسات المطلوبة لبدء القص',
      },
      {
        kind: 'customer_reply_draft',
        payload: { order_code: orderCode },
        title: '🙋‍♀️ رد استفسار عميلة محكوم — بسمة',
        subtitle: 'رد رسمي بالحقائق الفعلية للطلب بدون وعود غير موثقة',
      },
      {
        kind: 'workshop_followup_draft',
        payload: { order_code: orderCode },
        title: '🪡 متابعة الورشة والتشغيل — هنا',
        subtitle: 'مذكرة متابعة للورشة والقطع والخامات المسجلة على الطلب',
      },
      {
        kind: 'quality_delivery_checklist',
        payload: { order_code: orderCode },
        title: '✅ قائمة فحص الجودة قبل التسليم — دينا',
        subtitle: 'مراجعة التشطيب والمقاسات والتغليف قبل خروج الأوردر',
      },
      {
        kind: 'deposit_followup_draft',
        payload: { order_code: orderCode },
        title: '💰 متابعة العربون والتحصيل — عمر',
        subtitle: 'مسودة مالية للمالكة فقط بالمطلوب والمدفوع وحالة الإيصال',
      },
    ];
    return specs.filter(s => allowed.size === 0 ? (s.kind !== 'deposit_followup_draft' || isOwner()) : allowed.has(s.kind));
  }

  function styleQuickSpecs(styleId, allowedKinds) {
    const allowed = new Set((allowedKinds || []).map(k => k.kind));
    const specs = [
      {
        kind: 'content_draft',
        payload: { product_id: styleId, channel: 'instagram' },
        title: '✍️ كابشن إنستجرام للموديل — ليلى',
        subtitle: 'وصف جذاب بالألوان والخامات الفعلية بدون مبالغة',
      },
      {
        kind: 'visual_reel_brief',
        payload: { product_id: styleId },
        title: '🎬 خطة ريل للموديل — مايا',
        subtitle: 'لقطات مقترحة لحركة القماش وتفاصيل الفينيش والتفصيل',
      },
      {
        kind: 'seo_readiness_check',
        payload: { product_id: styleId },
        title: '🔍 فحص جاهزية SEO والظهور — نادين',
        subtitle: 'مراجعة العنوان والوصف والصور لصفحة الموديل على المتجر',
      },
      {
        kind: 'landing_page_check',
        payload: { product_id: styleId },
        title: '📱 فحص صفحة الوصول ومسار الموبايل — آدم',
        subtitle: 'مراجعة وضوح المقاسات وخطوات الطلب من الموبايل',
      },
      {
        kind: 'community_followup_draft',
        payload: { product_id: styleId, channel: 'instagram' },
        title: '🤝 تحويل استفسار السوشيال لطلب — جنى',
        subtitle: 'رد محكوم لتحويل تعليقات ورسائل الموديل إلى طلب فعلي',
      },
      {
        kind: 'campaign_brief',
        payload: { product_id: styleId, channel: 'instagram', daily_budget_egp: 100 },
        title: '📊 موجز حملة تخطيطي (سقف ١٠٠ ج) — كريم',
        subtitle: 'للمالكة فقط — خطة ترويج بدون ربط بحسابات إعلانية',
      },
      {
        kind: 'paid_ad_setup_draft',
        payload: { product_id: styleId, channel: 'instagram', daily_budget_egp: 100 },
        title: '📣 مسودة إعداد إعلان ممول لمصر — زياد',
        subtitle: 'للمالكة فقط — مسودة استهداف وميزانية للمراجعة اليدوية',
      },
    ];
    const ownerOnly = new Set(['campaign_brief', 'paid_ad_setup_draft']);
    return specs.filter(s => allowed.size === 0 ? (!ownerOnly.has(s.kind) || isOwner()) : allowed.has(s.kind));
  }

  function renderErpCasesCompact(cases) {
    if (!Array.isArray(cases) || !cases.length) {
      return `<div class="of-erp-ok">✓ لا توجد حالات تأخير أو نواقص مفتوحة على هذا العنصر حاليًا</div>`;
    }
    return `
      <div class="of-erp-cases">
        ${cases.map(c => `
          <div class="of-erp-case-row" data-erp-case-kind="${esc(c.case_kind)}">
            <div>
              <strong>⚠️ ${esc(c.reason_ar)}</strong>
              <span style="margin-inline-start:8px;color:#7a5a1e">المسؤول: <b>${esc(c.assignee_name_ar || c.assignee_role_id)}</b></span>
            </div>
            <span class="of-pill ${casePriorityClass(c.priority_rank)}">${esc(c.priority_label_ar || 'متابعة')}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  window.officeFetchOrderPanelHtml = async function (order) {
    if (!order || !order.code) return '';
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    const orderCode = String(order.code).trim().toUpperCase();
    const customerPhone = (order.customer && order.customer.phone) ? String(order.customer.phone) : '';
    const busy = OFFICE_INFLIGHT.has('quick_draft');
    try {
      const data = await officeApi('/context/order/' + encodeURIComponent(orderCode), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return '';
      OFFICE_STATE.ctx = {
        mode: 'order',
        ref: orderCode,
        title: orderCode,
        phone: customerPhone,
        cases: Array.isArray(data.cases) ? data.cases : [],
        jobs: Array.isArray(data.jobs) ? data.jobs : [],
        allowedKinds: Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [],
      };
      const quickBtns = orderQuickSpecs(orderCode, OFFICE_STATE.ctx.allowedKinds)
        .map(spec => buildQuickBtnHtml(spec, busy))
        .join('');
      const jobsHtml = OFFICE_STATE.ctx.jobs.length
        ? `<div class="of-jobs-grid">${OFFICE_STATE.ctx.jobs.map(j => renderJobCard(j, { hideOpenSubject: true, customerPhone })).join('')}</div>`
        : `<div class="of-empty" style="padding:16px">لا توجد مسودات محفوظة لهذا الطلب بعد — اضغطي أحد أزرار الفريق أعلاه لتحضير مسودة فورية مبنية على بيانات الطلب الحقيقية.</div>`;

      return `
        <section id="of-order-ctx-section" class="of-erp-panel" aria-label="فريق المتابعة والمسودات للطلب">
          <div class="of-erp-head">
            <div>
              <h2>✨ فريق المتابعة والمسودات لهذا الطلب (<span class="mono">${esc(orderCode)}</span>)</h2>
              <p>${isOwner()
                ? 'حضّري مسودة فورية من بيانات الطلب الفعلية، وراجعي البصمة واعتمديها هنا مباشرة — بدون إرسال تلقائي للعميلة.'
                : 'اطلبي مسودة متابعة تشغيلية لهذا الطلب بدون بيانات مالية؛ الاعتماد النهائي خاص بالمالكة.'}</p>
            </div>
            <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
              <span class="of-pill">اعتماد بشري فقط · 0 إرسال تلقائي</span>
              <button type="button" class="btn ghost sm" onclick="officeGoTab('drafts')">فتح طابور المكتب الموحد ›</button>
            </div>
          </div>

          ${renderErpCasesCompact(OFFICE_STATE.ctx.cases)}

          <div>
            <div style="font-size:12.5px;font-weight:800;color:#223856;margin-bottom:7px">
              ${isOwner() ? 'تحضير مسودة فورية للمراجعة بضغطة واحدة:' : 'إضافة مسودة تشغيلية في طابور مراجعة المالكة:'}
            </div>
            <div class="of-quick-grid">${quickBtns}</div>
          </div>

          <div>
            <div style="font-size:12.5px;font-weight:800;color:#223856;margin-bottom:7px">
              مسودات هذا الطلب (${OFFICE_STATE.ctx.jobs.length}):
            </div>
            ${jobsHtml}
          </div>
        </section>
      `;
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return '';
      return `
        <section id="of-order-ctx-section" class="of-erp-panel">
          <div class="of-error-box">
            <strong>تعذر تحميل مسودات الفريق لهذا الطلب</strong>
            ${esc((err && err.message) || 'حدث خطأ غير متوقع أثناء قراءة مسودات الطلب.')}
          </div>
        </section>
      `;
    }
  };

  function renderContextModalInner() {
    const ctx = OFFICE_STATE.ctx || defaultContextState();
    const busy = OFFICE_INFLIGHT.has('quick_draft');
    let quickSpecs = [];
    let heading = '';
    let sub = '';
    if (ctx.mode === 'order_modal') {
      heading = `✨ مسودات المتابعة السريعة للطلب — ${ctx.ref}`;
      sub = isOwner()
        ? 'تحضير ومراجعة واعتماد مسودات الطلب مباشرة بدون مغادرة جدول الطلبات.'
        : 'طلب مسودة تشغيلية لهذا الأوردر — الاعتماد النهائي للمالكة.';
      quickSpecs = orderQuickSpecs(ctx.ref, ctx.allowedKinds);
    } else if (ctx.mode === 'style') {
      heading = `✨ فريق المحتوى والتسويق والـ SEO — ${ctx.title || ctx.ref} (${ctx.ref})`;
      sub = isOwner()
        ? 'توليد ومراجعة مسودات الكابشن والريل وفحص SEO والحملات التخطيطية مباشرة من بيانات الموديل المسجلة.'
        : 'توليد مسودات المحتوى والـ SEO وفحص الصفحة للموديل — الاعتماد النهائي والمسودات الإعلانية للمالكة فقط.';
      quickSpecs = styleQuickSpecs(ctx.ref, ctx.allowedKinds);
    } else if (ctx.mode === 'custom') {
      heading = `✨ مسودة مراجعة وتسعير التصميم الخاص #${ctx.ref}`;
      sub = 'تحضير ومراجعة مسودة عمر لطلب التصميم الخاص مع فحص البصمة قبل الاعتماد اليدوي.';
      quickSpecs = [
        {
          kind: 'custom_design_followup_draft',
          payload: { request_id: Number(ctx.ref) },
          title: '💰 تحضير مسودة مراجعة وتسعير العميلة — عمر',
          subtitle: 'تلخيص الخامة والمقاسات والسعر والعربون المسجلين في الطلب',
        },
      ];
    } else if (ctx.mode === 'ops') {
      if (ctx.ref === 'board') {
        heading = '✨ أولويات التشغيل والورش اليومية — سلمى';
        sub = isOwner()
          ? 'فرز الطلبات المتأخرة ومراحل القص والخياطة والجاهز للتسليم مباشرة من لوحة التشغيل.'
          : 'تجهيز قائمة أولويات الورش والتشغيل اليومية لمراجعة المالكة — بدون أي بيانات مالية.';
        quickSpecs = [
          {
            kind: 'daily_ops_triage',
            payload: {},
            title: '📋 تحضير قائمة أولويات التشغيل اليومية — سلمى',
            subtitle: 'تجميع المتأخرات وتوزيع مراحل الورشة حسب المواعيد الفعلية',
          },
        ];
      } else if (ctx.ref === 'finance') {
        heading = '✨ خطة الأسبوع وتقارير التحويل — رامي وفرح';
        sub = 'للمالكة فقط — تقارير الأولويات الأسبوعية وقمع التحويل وفجوات القياس من بيانات الـ ERP.';
        quickSpecs = [
          {
            kind: 'executive_weekly_plan',
            payload: { holiday_budget_egp: 100 },
            title: '🧭 خطة أولويات الأسبوع المشتركة — رامي',
            subtitle: 'ملخص تنفيذي للأرباح والتحصيل وأولويات الأسبوع (سقف تخطيطي ١٠٠ ج)',
          },
          {
            kind: 'funnel_attribution_report',
            payload: {},
            title: '📈 تقرير قمع التحويل وفجوات القياس — فرح',
            subtitle: 'تحليل القنوات المسجلة للطلبات وتحويل الاستفسارات إلى طلبات مؤكدة',
          },
        ];
      } else if (ctx.ref === 'system') {
        heading = '✨ فحص سلامة بيانات الـ ERP والخصوصية — يوسف وطارق';
        sub = 'للمالكة فقط — مراجعة اتساق سجلات الطلبات والمدفوعات وفحص الصلاحيات والنسخ الاحتياطي.';
        quickSpecs = [
          {
            kind: 'erp_data_health_report',
            payload: {},
            title: '🗄️ تقرير سلامة بيانات الطلبات والربط — يوسف',
            subtitle: 'رصد النواقص التشغيلية والطلبات بدون مواعيد أو مقاسات أو تسعير',
          },
          {
            kind: 'security_privacy_audit',
            payload: {},
            title: '🛡️ فحص الخصوصية والصلاحيات والامتثال — طارق',
            subtitle: 'التحقق من عزل صلاحيات الموظفين وحماية الإيصالات والنسخ الاحتياطي',
          },
        ];
      }
    }

    const jobsHtml = ctx.jobs.length
      ? `<div class="of-jobs-grid">${ctx.jobs.map(j => renderJobCard(j, { hideOpenSubject: true, customerPhone: ctx.phone })).join('')}</div>`
      : `<div class="of-empty" style="padding:16px">لا توجد مسودات محفوظة لهذا العنصر بعد — اضغطي أحد الأزرار أعلاه لتحضير أول مسودة.</div>`;

    return `
      <div id="of-ctx-modal-root" class="of-wrap">
        <div class="inv-modal-head">
          <div>
            <h3>${esc(heading)}</h3>
            <p>${esc(sub)}</p>
          </div>
          <button type="button" class="inv-close" aria-label="إغلاق" onclick="closeModal()">×</button>
        </div>

        ${(ctx.mode === 'custom' || ctx.mode === 'order_modal') ? renderErpCasesCompact(ctx.cases) : ''}

        <div>
          <div style="font-size:12.5px;font-weight:800;color:#223856;margin-bottom:7px">
            ${isOwner() ? 'تحضير مسودة فورية للمراجعة:' : 'إضافة مسودة لطابور مراجعة المالكة:'}
          </div>
          <div class="of-quick-grid">${quickSpecs.map(s => buildQuickBtnHtml(s, busy)).join('')}</div>
        </div>

        <div>
          <div style="font-size:12.5px;font-weight:800;color:#223856;margin-bottom:7px">
            المسودات المحفوظة (${ctx.jobs.length}):
          </div>
          ${jobsHtml}
        </div>

        <div class="row"><button type="button" class="btn" onclick="closeModal()">إغلاق</button></div>
      </div>
    `;
  }

  const DESK_CHANNEL_KINDS = new Set(['content_draft', 'community_followup_draft', 'campaign_brief', 'paid_ad_setup_draft']);
  const DESK_BUDGET_KINDS = new Set(['campaign_brief', 'paid_ad_setup_draft', 'executive_weekly_plan']);

  function deskSelectedKind() {
    const ctx = OFFICE_STATE.ctx;
    if (!ctx || ctx.mode !== 'desk') return null;
    const kinds = Array.isArray(ctx.allowedKinds) ? ctx.allowedKinds : [];
    return kinds.find(x => x.kind === ctx.deskKind) || kinds[0] || null;
  }

  function deskChannelField() {
    const ctx = OFFICE_STATE.ctx;
    return `
            <label class="of-field" for="of-desk-channel">قناة العرض اليدوي اللاحقة
              <select id="of-desk-channel" onchange="officeSetDeskField('deskChannel', this.value)">
                <option value="instagram" ${ctx.deskChannel === 'instagram' ? 'selected' : ''}>انستجرام</option>
                <option value="facebook" ${ctx.deskChannel === 'facebook' ? 'selected' : ''}>فيسبوك</option>
              </select>
            </label>`;
  }

  function deskBudgetField() {
    const ctx = OFFICE_STATE.ctx;
    const val = Number.isInteger(Number(ctx.deskBudget)) && Number(ctx.deskBudget) >= 1 && Number(ctx.deskBudget) <= 100
      ? Number(ctx.deskBudget)
      : 100;
    return `
            <label class="of-field" for="of-desk-budget">السقف التخطيطي اليومي (رقم من ١ إلى ١٠٠ — تخطيطي فقط بلا أي إنفاق)
              <input id="of-desk-budget" type="number" min="1" max="100" step="1" dir="ltr" value="${val}" oninput="officeSetDeskField('deskBudget', this.value)">
            </label>`;
  }

  function renderDeskFormFields() {
    const ctx = OFFICE_STATE.ctx;
    const k = deskSelectedKind();
    if (!k) return '<p style="font-size:12.5px;color:#5b6e84;margin:0">لا توجد قوالب مسودات متاحة لهذا المكتب ضمن صلاحياتك.</p>';
    const t = ctx.targets || { orders: [], styles: [], custom_requests: [] };
    if (k.subject_type === 'order') {
      const opts = (t.orders || []).map(o => `<option value="${esc(o.code)}" ${ctx.deskOrderCode === o.code ? 'selected' : ''}>${esc(o.code)} — ${esc(o.customer_name || 'عميلة')} (${esc(o.status || '')})</option>`).join('');
      const focusSel = k.kind === 'order_followup_draft' ? `
            <label class="of-field" for="of-desk-focus">محور المتابعة
              <select id="of-desk-focus" onchange="officeSetDeskField('deskFocus', this.value)">
                <option value="schedule" ${ctx.deskFocus === 'schedule' ? 'selected' : ''}>موعد التسليم</option>
                <option value="measurements" ${ctx.deskFocus === 'measurements' ? 'selected' : ''}>استكمال المقاسات</option>
                <option value="status_update" ${ctx.deskFocus === 'status_update' ? 'selected' : ''}>تحديث مرحلة التنفيذ</option>
              </select>
            </label>` : '';
      return `
            <label class="of-field" for="of-desk-order">اختيار الطلب من بيانات الـ ERP الحية
              <select id="of-desk-order" onchange="officeSetDeskField('deskOrderCode', this.value)">
                <option value="">— اختاري الطلب —</option>
                ${opts}
              </select>
            </label>
            ${focusSel}
          `;
    }
    if (k.subject_type === 'catalogue') {
      const opts = (t.styles || []).map(s => `<option value="${esc(s.id)}" ${ctx.deskStyleId === s.id ? 'selected' : ''}>${esc(s.id)} — ${esc(s.name)}</option>`).join('');
      return `
            <label class="of-field" for="of-desk-style">اختيار الموديل من الكتالوج
              <select id="of-desk-style" onchange="officeSetDeskField('deskStyleId', this.value)">
                <option value="">— اختاري الموديل —</option>
                ${opts}
              </select>
            </label>
            ${DESK_CHANNEL_KINDS.has(k.kind) ? deskChannelField() : ''}
            ${DESK_BUDGET_KINDS.has(k.kind) ? deskBudgetField() : ''}
          `;
    }
    if (k.subject_type === 'custom_request') {
      const opts = (t.custom_requests || []).map(c => `<option value="${Number(c.id)}" ${String(ctx.deskCustomId) === String(c.id) ? 'selected' : ''}>تصميم خاص #${Number(c.id)} — ${esc(c.customer_name || '')} (${esc(c.status || '')})</option>`).join('');
      return `
            <label class="of-field" for="of-desk-custom">اختيار طلب التصميم الخاص
              <select id="of-desk-custom" onchange="officeSetDeskField('deskCustomId', this.value)">
                <option value="">— اختاري الطلب —</option>
                ${opts}
              </select>
            </label>
          `;
    }
    if (k.subject_type === 'ops_summary') {
      return `
            ${k.kind === 'executive_weekly_plan' ? deskBudgetField() : ''}
            <p style="font-size:12.5px;color:#5b6e84;margin:4px 0 0">تُحضَّر هذه المسودة مباشرة من ملخصات التشغيل الحية في الـ ERP — بدون اختيار عنصر.</p>
          `;
    }
    return '';
  }

  function renderDeskModalInner() {
    const ctx = OFFICE_STATE.ctx;
    const role = ctx.roleObj || {};
    const kinds = Array.isArray(ctx.allowedKinds) ? ctx.allowedKinds : [];
    const selKind = deskSelectedKind();
    const busy = OFFICE_INFLIGHT.has('quick_draft');
    const jobsHtml = ctx.jobs.length
      ? `<div class="of-jobs-grid">${ctx.jobs.map(j => renderJobCard(j, { hideOpenSubject: true, customerPhone: ctx.phone })).join('')}</div>`
      : `<div class="of-empty" style="padding:16px">لا توجد مسودات محفوظة لهذا المكتب بعد — حضّري أول مسودة من النموذج أعلاه.</div>`;

    const mgrNote = role.manager_id
      ? `التنسيق والتصعيد: ${(OFFICE_STATE.roles.find(r => r.id === role.manager_id) || {}).name || role.manager_id} — القرار النهائي للمالكة.`
      : 'يرفع التوصيات مباشرة للمالكة — القرار النهائي بشري دائمًا.';

    return `
      <div id="of-ctx-modal-root" class="of-wrap">
        <div class="inv-modal-head">
          <div>
            <h3>${esc(role.initial || '•')} غرفة عمل ${esc(role.name)} — ${esc(role.role)}</h3>
            <p>${esc(role.description || '')}</p>
          </div>
          <button type="button" class="inv-close" aria-label="إغلاق" onclick="closeModal()">×</button>
        </div>

        <div class="of-facts-grid" style="margin-top:10px">
          <div class="of-fact-item"><span>الجناح</span><strong>${esc(role.department || '')}</strong></div>
          <div class="of-fact-item"><span>المخرج الثابت</span><strong style="font-size:12px">${esc(role.deliverable || '')}</strong></div>
          <div class="of-fact-item"><span>مؤشر الأداء</span><strong style="font-size:12px">${esc(role.kpi || '')}</strong></div>
          <div class="of-fact-item"><span>حدود الدور</span><strong style="font-size:12px">${esc(role.limits || '')}</strong></div>
        </div>
        <p style="font-size:12.5px;color:#5b6e84;margin:10px 0 0">${esc(mgrNote)}</p>

        ${renderErpCasesCompact(ctx.cases)}

        ${!kinds.length ? `
        <div class="of-empty" style="margin-top:12px;padding:12px" data-desk-no-kinds="1">
          لا توجد قوالب مسودات متاحة لهذا المكتب ضمن صلاحياتك — هذا الدور تخطيطي/مالكي وتُدار مسوداته من المالكة مباشرة.
        </div>
        ` : `
        <div class="of-desk-assign-box" style="margin-top:12px">
          <div style="font-size:12.5px;font-weight:800;color:#223856">
            ${isOwner() ? 'تكليف فوري: تحضير مسودة من بيانات الـ ERP الحقيقية ومراجعتها واعتمادها هنا' : 'طلب مسودة تشغيلية لهذا المكتب — تُحفظ في طابور مراجعة المالكة بدون إرسال تلقائي'}
          </div>
          <label class="of-field" for="of-desk-kind">نوع المسودة
            <select id="of-desk-kind" onchange="officeSetDeskField('deskKind', this.value); rerenderDeskModal()">
              ${kinds.filter(k => !MARKETING_KINDS.has(k.kind)).map(k => `<option value="${esc(k.kind)}" ${selKind && selKind.kind === k.kind ? 'selected' : ''}>${esc(k.label || JOB_KIND_LABELS[k.kind] || k.kind)}</option>`).join('')}
            </select>
          </label>
          ${renderDeskFormFields()}
          <div class="row" style="margin:0">
            <button type="button" class="btn primary" ${busy ? 'disabled aria-busy="true"' : ''} onclick="officeDeskQuickRun()">
              ${busy ? 'جاري التحضير...' : (isOwner() ? '⚡ تحضير المسودة للمراجعة الآن' : '➕ إضافة مسودة لطابور المالكة')}
            </button>
            <span class="of-pill test">اعتماد بشري فقط · 0 إرسال آلي · 0 إنفاق</span>
          </div>
        </div>
        `}

        <div style="margin-top:12px">
          <div style="font-size:12.5px;font-weight:800;color:#223856;margin-bottom:7px">
            مسودات ومخرجات ${esc(role.name)} (${ctx.jobs.length}):
          </div>
          ${jobsHtml}
        </div>

        <div class="row"><button type="button" class="btn" onclick="closeModal()">إغلاق</button></div>
      </div>
    `;
  }

  function rerenderDeskModal() {
    const modal = document.getElementById('modal');
    if (modal && document.getElementById('of-ctx-modal-root')) {
      modal.innerHTML = renderDeskModalInner();
    }
  }
  window.rerenderDeskModal = rerenderDeskModal;

  window.officeSetDeskField = function (field, value) {
    const ctx = OFFICE_STATE.ctx;
    if (!ctx || ctx.mode !== 'desk') return;
    ctx[field] = value;
  };

  window.officeOpenRoleDesk = async function (roleId) {
    const rid = String(roleId || '').trim().toLowerCase();
    if (!rid) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const data = await officeApi('/context/desk/' + encodeURIComponent(rid), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx = {
        ...defaultContextState(),
        mode: 'desk',
        ref: rid,
        roleObj: data.role || {},
        cases: Array.isArray(data.cases) ? data.cases : [],
        jobs: Array.isArray(data.jobs) ? data.jobs : [],
        allowedKinds: Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [],
        targets: data.targets || { orders: [], styles: [], custom_requests: [] },
        deskKind: (Array.isArray(data.allowed_kinds) ? data.allowed_kinds.map(k => k.kind).find(k => !MARKETING_KINDS.has(k.kind)) : '') || '',
        deskOrderCode: (data.targets && data.targets.orders && data.targets.orders[0]) ? data.targets.orders[0].code : '',
        deskStyleId: (data.targets && data.targets.styles && data.targets.styles[0]) ? data.targets.styles[0].id : '',
        deskCustomId: (data.targets && data.targets.custom_requests && data.targets.custom_requests[0]) ? String(data.targets.custom_requests[0].id) : '',
        deskFocus: 'schedule',
        deskChannel: 'instagram',
        deskBudget: 100,
      };
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.classList.add('of-wide');
      modal.innerHTML = renderDeskModalInner();
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فتح غرفة العمل');
    }
  };

  window.officeDeskQuickRun = async function () {
    const ctx = OFFICE_STATE.ctx;
    if (!ctx || ctx.mode !== 'desk' || OFFICE_INFLIGHT.has('quick_draft')) return;
    const k = deskSelectedKind();
    if (!k) { toast('لا توجد قوالب مسودات متاحة لهذا المكتب'); return; }
    const payload = {};
    if (k.subject_type === 'order') {
      if (!ctx.deskOrderCode) { toast('اختاري الطلب من القائمة أولًا'); return; }
      payload.order_code = ctx.deskOrderCode;
      if (k.kind === 'order_followup_draft') payload.focus = ctx.deskFocus || 'schedule';
    } else if (k.subject_type === 'catalogue') {
      if (!ctx.deskStyleId) { toast('اختاري الموديل من الكتالوج أولًا'); return; }
      payload.product_id = ctx.deskStyleId;
      if (DESK_CHANNEL_KINDS.has(k.kind)) payload.channel = ctx.deskChannel || 'instagram';
      if (DESK_BUDGET_KINDS.has(k.kind)) {
        const b = Number(ctx.deskBudget);
        if (!Number.isInteger(b) || b < 1 || b > 100) { toast('السقف التخطيطي يجب أن يكون رقمًا من ١ إلى ١٠٠'); return; }
        payload.daily_budget_egp = b;
      }
    } else if (k.subject_type === 'custom_request') {
      if (!ctx.deskCustomId) { toast('اختاري طلب التصميم الخاص أولًا'); return; }
      payload.request_id = Number(ctx.deskCustomId);
    } else if (k.subject_type === 'ops_summary') {
      if (k.kind === 'executive_weekly_plan') {
        const b = Number(ctx.deskBudget);
        if (!Number.isInteger(b) || b < 1 || b > 100) { toast('السقف التخطيطي يجب أن يكون رقمًا من ١ إلى ١٠٠'); return; }
        payload.holiday_budget_egp = b;
      }
    }

    if (k.employee_id && k.employee_id !== ctx.ref) { toast('هذا القالب يخص مكتبًا آخر'); return; }
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('quick_draft');
    rerenderDeskModal();
    let authEnded = false;
    try {
      const res = await officeApi('/quick-draft', {
        method: 'POST',
        body: {
          kind: k.kind,
          payload,
          idempotency_key: makeIdempotencyKey('desk'),
        },
      }, gen, uid);
      if (isCurrentSession(gen, uid)) {
        if (res && (res.prepared_for_review || (res.job && res.job.status === 'review'))) {
          toast('تم تحضير المسودة للمراجعة البشرية — راجعي الحقائق واعتمديها بدون إرسال تلقائي');
        } else {
          toast('تمت إضافة المسودة في طابور مراجعة المالكة — بدون إرسال تلقائي');
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحضير المسودة');
    } finally {
      OFFICE_INFLIGHT.delete('quick_draft');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, false);
      }
    }
  };

  async function refreshActiveContextModal(gen, uid) {
    const ctx = OFFICE_STATE.ctx;
    if (!ctx || !ctx.mode || !ctx.ref) return;
    if (ctx.mode === 'order_modal') {
      const data = await officeApi('/context/order/' + encodeURIComponent(ctx.ref), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx.cases = Array.isArray(data.cases) ? data.cases : [];
      OFFICE_STATE.ctx.jobs = Array.isArray(data.jobs) ? data.jobs : [];
      OFFICE_STATE.ctx.allowedKinds = Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [];
    } else if (ctx.mode === 'style') {
      const data = await officeApi('/context/style/' + encodeURIComponent(ctx.ref), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx.jobs = Array.isArray(data.jobs) ? data.jobs : [];
      OFFICE_STATE.ctx.allowedKinds = Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [];
    } else if (ctx.mode === 'custom') {
      const data = await officeApi('/context/custom/' + encodeURIComponent(ctx.ref), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx.cases = Array.isArray(data.cases) ? data.cases : [];
      OFFICE_STATE.ctx.jobs = Array.isArray(data.jobs) ? data.jobs : [];
      OFFICE_STATE.ctx.allowedKinds = Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [];
    } else if (ctx.mode === 'ops') {
      const data = await officeApi('/context/ops/' + encodeURIComponent(ctx.ref), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx.jobs = Array.isArray(data.jobs) ? data.jobs : [];
      OFFICE_STATE.ctx.allowedKinds = Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [];
    } else if (ctx.mode === 'desk') {
      const data = await officeApi('/context/desk/' + encodeURIComponent(ctx.ref), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx.roleObj = data.role || OFFICE_STATE.ctx.roleObj;
      OFFICE_STATE.ctx.cases = Array.isArray(data.cases) ? data.cases : [];
      OFFICE_STATE.ctx.jobs = Array.isArray(data.jobs) ? data.jobs : [];
      OFFICE_STATE.ctx.allowedKinds = Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [];
      OFFICE_STATE.ctx.targets = data.targets || OFFICE_STATE.ctx.targets;
    }
    const modal = document.getElementById('modal');
    if (modal && document.getElementById('of-ctx-modal-root')) {
      modal.classList.add('of-wide');
      modal.innerHTML = ctx.mode === 'desk' ? renderDeskModalInner() : renderContextModalInner();
    }
  }

  window.officeOpenStyleAssistant = async function (styleId, styleName) {
    const sid = String(styleId || '').trim().toUpperCase();
    if (!sid) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const data = await officeApi('/context/style/' + encodeURIComponent(sid), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx = {
        mode: 'style',
        ref: sid,
        title: String(styleName || data.style_name || sid),
        phone: '',
        cases: [],
        jobs: Array.isArray(data.jobs) ? data.jobs : [],
        allowedKinds: Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [],
      };
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.classList.add('of-wide');
      modal.innerHTML = renderContextModalInner();
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فتح مساعد مسودات الموديل');
    }
  };

  window.officeOpenCustomAssistant = async function (requestId, customerPhone) {
    if (!isOwner()) return;
    const reqId = Number(requestId);
    if (!Number.isSafeInteger(reqId) || reqId < 1) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const data = await officeApi('/context/custom/' + encodeURIComponent(String(reqId)), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx = {
        mode: 'custom',
        ref: String(reqId),
        title: `CUSTOM-${reqId}`,
        phone: String(customerPhone || ''),
        cases: Array.isArray(data.cases) ? data.cases : [],
        jobs: Array.isArray(data.jobs) ? data.jobs : [],
        allowedKinds: Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [],
      };
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.classList.add('of-wide');
      modal.innerHTML = renderContextModalInner();
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فتح مسودات التصميم الخاص');
    }
  };

  window.officeOpenOpsAssistant = async function (scope) {
    const cleanScope = String(scope || '').trim();
    if (!['board', 'finance', 'system'].includes(cleanScope)) return;
    if (cleanScope !== 'board' && !isOwner()) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const data = await officeApi('/context/ops/' + encodeURIComponent(cleanScope), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx = {
        mode: 'ops',
        ref: cleanScope,
        title: cleanScope,
        phone: '',
        cases: [],
        jobs: Array.isArray(data.jobs) ? data.jobs : [],
        allowedKinds: Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [],
      };
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.classList.add('of-wide');
      modal.innerHTML = renderContextModalInner();
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فتح تقارير الفريق');
    }
  };

  window.officeQuickDraft = async function (kind, encodedPayload) {
    if (OFFICE_INFLIGHT.has('quick_draft')) return;
    let payload = null;
    try {
      payload = JSON.parse(decodeURIComponent(String(encodedPayload || '')));
    } catch (_) {
      toast('بيانات المسودة غير صالحة');
      return;
    }
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add('quick_draft');
    document.querySelectorAll('.of-quick-btn').forEach(b => {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
    });

    let authEnded = false;
    try {
      const res = await officeApi('/quick-draft', {
        method: 'POST',
        body: {
          kind,
          payload,
          idempotency_key: makeIdempotencyKey('erp-quick'),
        },
      }, gen, uid);
      if (isCurrentSession(gen, uid)) {
        if (res && res.prepared_for_review) {
          toast('تم تحضير المسودة للمراجعة البشرية — راجعي الحقائق واعتمديها بدون إرسال تلقائي');
        } else {
          toast('تمت إضافة المسودة في طابور مراجعة المالكة — بدون إرسال تلقائي');
        }
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تحضير المسودة');
    } finally {
      OFFICE_INFLIGHT.delete('quick_draft');
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, false);
      }
    }
  };

  window.officeOpenOrderAssistant = async function (orderCode, customerPhone) {
    const code = String(orderCode || '').trim().toUpperCase();
    if (!code) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const data = await officeApi('/context/order/' + encodeURIComponent(code), {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      OFFICE_STATE.ctx = {
        mode: 'order_modal',
        ref: code,
        title: code,
        phone: String(customerPhone || ''),
        cases: Array.isArray(data.cases) ? data.cases : [],
        jobs: Array.isArray(data.jobs) ? data.jobs : [],
        allowedKinds: Array.isArray(data.allowed_kinds) ? data.allowed_kinds : [],
      };
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.classList.add('of-wide');
      modal.innerHTML = renderContextModalInner();
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فتح مسودات الطلب');
    }
  };

  window.officeStartEditJob = async function (jobId) {
    if (!isOwner()) return;
    const job = findJobAny(jobId);
    if (!job || !job.result) return;
    OFFICE_STATE.editingJobId = job.id;
    OFFICE_STATE.editingText = String(job.result.text || '');
    await rerenderAfterLockRelease(OFFICE_SESSION_GEN, currentUserId(), OFFICE_STATE.loadedOnce);
  };

  window.officeUpdateEditDraftText = function (val) {
    OFFICE_STATE.editingText = String(val ?? '');
  };

  window.officeCancelEditJob = async function () {
    OFFICE_STATE.editingJobId = '';
    OFFICE_STATE.editingText = '';
    await rerenderAfterLockRelease(OFFICE_SESSION_GEN, currentUserId(), OFFICE_STATE.loadedOnce);
  };

  window.officeSaveEditJob = async function (jobId) {
    if (!isOwner()) return;
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const job = findJobAny(jobId);
    if (!job || !job.result_hash) return;
    const ta = document.getElementById('of-edit-ta-' + jobId);
    const nextText = (ta && 'selectionStart' in ta) ? String(ta.value ?? '') : OFFICE_STATE.editingText;

    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    let hasFresh = false;
    let authEnded = false;
    try {
      await officeApi('/jobs/' + encodeURIComponent(jobId) + '/edit-text', {
        method: 'PATCH',
        body: {
          text: nextText,
          expected_revision: job.revision,
          expected_result_hash: job.result_hash,
        },
      }, gen, uid);
      OFFICE_STATE.editingJobId = '';
      OFFICE_STATE.editingText = '';
      delete OFFICE_STATE.staleAlerts[jobId];
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      }
      if (isCurrentSession(gen, uid)) {
        toast('تم حفظ النص المعدّل وإعادة حساب البصمة — راجعيه واضغطي اعتماد للتثبيت');
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) {
        if (err && err.status === 409) {
          OFFICE_STATE.editingJobId = '';
          OFFICE_STATE.staleAlerts[jobId] = {
            code: err.code || 'stale_conflict',
            message: err.message || 'تغيّرت بيانات الطلب أو نسخة المسودة قبل الحفظ؛ حدّثي المسودة أولًا.',
          };
        } else {
          toast(err.message || 'تعذر حفظ تعديل النص');
        }
      }
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  window.officeMarkJobUsed = async function (jobId, channel) {
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    OFFICE_INFLIGHT.add(lockKey);
    let hasFresh = false;
    let authEnded = false;
    try {
      await officeApi('/jobs/' + encodeURIComponent(jobId) + '/mark-used', {
        method: 'POST',
        body: { channel: channel || 'internal' },
      }, gen, uid);
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: gen, expectedUid: uid });
      }
      if (isCurrentSession(gen, uid)) {
        toast('✓ تم تسجيل الاستخدام اليدوي للمسودة لمنع تكرار الإرسال');
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر تسجيل الاستخدام اليدوي');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) {
        await rerenderAfterLockRelease(gen, uid, hasFresh);
      }
    }
  };

  /* ---------- فهمي بتاع التسويق — daily idea modal (owner) ---------- */
  window.officeRefreshFahmyBadge = async function () {
    if (!isOwner()) return;
    try {
      const data = await officeApi('/fahmy/today');
      OFFICE_STATE.fahmy = { unread: data && data.unread ? 1 : 0, loadedOnce: true };
      const dot = document.getElementById('of-fahmy-dot');
      if (dot) dot.style.display = OFFICE_STATE.fahmy.unread > 0 ? 'inline-block' : 'none';
    } catch (_) { /* badge is best-effort — never break the office view */ }
  };

  const FAHMY_PLAN_AR = { design: 'يوم تصميم فستان جديد', channel: 'يوم حملة تسويق على قناة واحدة', content: 'يوم بوست أو ريل جديد', market: 'يوم قراءة السوق والمنافسين', ops: 'يوم تشغيل وعمليات', loyalty: 'يوم عناية وولاء العميلات' };
  function officeFahmyIdeaHtml(idea, compact) {
    const facts = idea && Array.isArray(idea.facts) ? idea.facts : [];
    const steps = idea && Array.isArray(idea.steps) ? idea.steps : [];
    const marks = idea && Array.isArray(idea.exec_marks) ? idea.exec_marks : [];
    const execState = idea && idea.exec_state ? idea.exec_state : '';
    const execDone = idea && Number.isInteger(idea.exec_done) ? idea.exec_done : marks.filter(Boolean).length;
    const analysis = idea && typeof idea.analysis_ar === 'string' ? idea.analysis_ar.trim() : '';
    const measure = idea && typeof idea.measure_ar === 'string' ? idea.measure_ar.trim() : '';
    const planAr = idea && idea.plan_kind && FAHMY_PLAN_AR[idea.plan_kind] ? FAHMY_PLAN_AR[idea.plan_kind] : '';
    const dayAr = officeArDate(idea.day ? idea.day + 'T09:00:00Z' : new Date().toISOString());
    return `
      <div class="of-idea${compact ? ' of-idea-compact' : ''}">
        <div class="of-idea-head">
          <strong class="of-idea-title">${esc(idea.title_ar)}</strong>
          ${compact
            ? `<span class="of-pill test">${esc(dayAr)}</span>`
            : (idea.source === 'ai'
              ? `<span class="of-pill ok" title="اتحضرت ببحث الذكاء الاصطناعي على بيانات النظام الحقيقية">🔎 بحث بالذكاء الاصطناعي — من بيانات النظام</span>`
              : `<span class="of-pill test" title="اتحضرت محليًا من بيانات النظام الحقيقية">محلية — من بيانات النظام</span>`)}
        </div>
        ${compact ? '' : `<div class="of-idea-sub">${esc(dayAr)} — من بيانات النظام الحقيقية${planAr ? ' · خطة الفريق: ' + esc(planAr) : ''}</div>`}
        ${!compact && analysis ? `
        <details class="of-note" open>
          <summary class="of-note-sum">🧠 تفكير المدير قبل الفكرة</summary>
          <div class="of-note-body think">${esc(analysis)}</div>
        </details>` : ''}
        <div class="of-idea-body">${esc(idea.body_ar)}</div>
        ${facts.length ? `
          <div class="of-idea-block">
            <div class="of-idea-label">الأرقام من النظام:</div>
            <div class="of-facts-grid">
              ${facts.map(f => `<div class="of-fact-item"><span>${esc(f.label)}</span><strong>${esc(f.value)}</strong></div>`).join('')}
            </div>
          </div>` : ''}
        ${steps.length ? `
          <div class="of-idea-block">
            <div class="of-idea-row">
              <div class="of-idea-label">${compact ? 'الخطوات بالترتيب:' : 'خطوات التنفيذ — علمي على كل خطوة تخلصيها:'}</div>
              ${!compact ? `<span class="of-pill ${execState === 'done' ? 'ok' : 'test'}">${execDone} / ${steps.length} اتنفذت</span>` : ''}
            </div>
            <ol class="of-steps">
              ${steps.map((st, i) => (!compact && idea.day
                ? `<li data-exec-step="${i}" onclick="officeFahmyToggleStep('${esc(idea.day)}', ${i})" class="of-step${marks[i] ? ' done' : ''}"><span class="of-step-box">${marks[i] ? '☑' : '☐'}</span> ${esc(st)}</li>`
                : `<li>${esc(st)}</li>`)).join('')}
            </ol>
            ${!compact && execState === 'done' ? `
              <div class="of-done-banner">✅ الفكرة دي اتنفذت بالكامل — مبروك! 🎉</div>` : ''}
            ${!compact && execState === 'started' ? `
              <div class="of-idea-actions"><button type="button" class="btn ghost sm" onclick="officeFahmyResetExec('${esc(idea.day)}')">↺ صفّري علامات التنفيذ</button></div>` : ''}
            ${!compact && !execState ? `<div class="of-idea-hint">أول ما تأشري على أول خطوة، التنفيذ يبدأ يتحفظ تلقائيًا.</div>` : ''}
          </div>` : ''}
        ${!compact && measure ? `
        <details class="of-note">
          <summary class="of-note-sum ok">📏 إزاي نعرف إن الفكرة نجحت</summary>
          <div class="of-note-body ok">${esc(measure)}</div>
        </details>` : ''}
      </div>`;
  }

  /* ---------- حزمة اليوم الجاهزة: صورة + بوست + إعلان (للاستخدام المباشر) ---------- */
  function officeFahmyKitHtml(idea) {
    const post = idea && typeof idea.post_ar === 'string' ? idea.post_ar.trim() : '';
    const ad = idea && idea.ad && typeof idea.ad === 'object' ? idea.ad : null;
    const spec = idea && idea.image_spec && typeof idea.image_spec === 'object' ? idea.image_spec : null;

    const imageCard = `
      <div class="of-kit-card">
        <h5>🖼️ صورة جاهزة للنشر</h5>
        <img id="of-fahmy-img" class="of-kit-img" alt="صورة حزمة اليوم — بترسم الآن">
        <div class="of-kit-actions">
          <button type="button" class="btn primary sm" id="of-fahmy-img-dl" onclick="officeDownloadFahmyImage()">⬇️ تنزيل الصورة (1080×1080)</button>
        </div>
        <div class="of-kit-note">صورة بتتولّد خصيصًا لحزمة اليوم (توليد حقيقي — مرة واحدة ومحفوظة على السيرفر) + ألوان MAVI والنصوص متراكبة من فوق.</div>
      </div>`;

    const postCard = post ? `
      <div class="of-kit-card">
        <h5>✍️ بوست جاهز للنشر</h5>
        <div class="of-kit-text" dir="auto">${esc(post)}</div>
        <div class="of-kit-actions">
          <button type="button" class="btn primary sm" id="of-fahmy-post-copy" onclick='officeCopyFahmyPost(${jsAttr(post)})'>📋 انسخي البوست (الرابط بيتحط لوحده)</button>
        </div>
      </div>` : '';

    let adCard = '';
    if (ad) {
      const adText = [
        ad.headline,
        '',
        ad.primary_text,
        '',
        `الجمهور: ${ad.audience}`,
        `مكان النشر: ${ad.placement}`,
        `الهدف: ${ad.objective}`,
        `الميزانية: ${ad.budget_egp} جنيه/يوم × ${ad.duration_days} يوم = ${ad.total_egp} جنيه`,
        `زر الإجراء: ${ad.cta}`,
        ...(Array.isArray(ad.tips) && ad.tips.length ? ['', 'نصائح فهمي:', ...ad.tips.map((t, i) => `${i + 1}. ${t}`)] : []),
      ].join('\n');
      adCard = `
      <div class="of-kit-card">
        <h5>📣 إعلان بتفاصيله — جاهز للنسخ</h5>
        <div class="of-kit-ad-head">${esc(ad.headline)}</div>
        <div class="of-kit-text" dir="auto">${esc(ad.primary_text)}</div>
        <div class="of-kit-ad-grid">
          <div class="of-kit-ad-item"><span>الجمهور</span>${esc(ad.audience)}</div>
          <div class="of-kit-ad-item"><span>مكان النشر</span>${esc(ad.placement)}</div>
          <div class="of-kit-ad-item"><span>الهدف</span>${esc(ad.objective)}</div>
          <div class="of-kit-ad-item"><span>الميزانية</span>${esc(String(ad.budget_egp))} جنيه/يوم × ${esc(String(ad.duration_days))} يوم = <b>${esc(String(ad.total_egp))} جنيه</b></div>
          <div class="of-kit-ad-item"><span>زر الإجراء</span>${esc(ad.cta)}</div>
          <div class="of-kit-ad-item"><span>المدة</span>${esc(String(ad.duration_days))} يوم</div>
        </div>
        ${Array.isArray(ad.tips) && ad.tips.length ? `<ul class="of-kit-tips">${ad.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        <div class="of-kit-actions">
          <button type="button" class="btn primary sm" id="of-fahmy-ad-copy" onclick='officeCopyFahmyAd(${jsAttr(adText)})'>📋 انسخي الإعلان كله</button>
        </div>
        <div class="of-kit-note">الميزانية اقتراح تنفيذي — الإعلان بيتنشر بإيدك بعد ما تراجعه، مفيش إنفاق تلقائي.</div>
      </div>`;
    }

    return `
      <div class="of-kit-grid">
        ${imageCard}
        ${postCard}
        ${adCard}
      </div>
      ${!post && !ad ? `<div class="of-kit-note">حزمة اليوم هتكتمل أول ما فهمي يخلص بحثه — اضغطي «حاول البحث الذكي تاني» لو مشتغل.</div>` : ''}`;
  }

  window.officeOpenFahmyModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيدوّر في بيانات النظام وبيجهز فكرة النهاردة... ممكن ياخد ثواني</div>`;
    ovl.classList.add('on');
    try {
      const data = await officeApi('/fahmy/today');
      const idea = data.idea;
      const previous = Array.isArray(data.previous) ? data.previous : [];
      const engineLine = idea.source === 'ai'
        ? `<div id="of-fahmy-engine" class="of-status ok">✅ فكرة النهاردة اتحضرت ببحث ذكي على بيانات النظام الحقيقية${idea.ai_model ? ` <small>(محرك البحث: ${esc(idea.ai_model)})</small>` : ''}
           <div class="of-status-actions" style="margin-top:6px"><button type="button" class="btn sm" onclick="officeFahmyNewIdea()">🔁 فكّر في فكرة جديدة لليوم</button></div></div>`
        : (() => {
            const st = data.ai_status;
            const reason = st && !st.ok && st.error_ar ? `<br><small>آخر محاولة بحث ذكي فشلت — السبب: ${esc(st.error_ar)}</small>` : '';
            return `<div id="of-fahmy-engine" class="of-status warn">فهمي شغال دلوقتي بالتحليل المحلي لبيانات النظام — البحث الذكي مش متصل${reason}. مش هتأخر على فكرة، ولو اتصّل هيرقّي الفكرة لوحده.
              <div class="of-status-actions"><button type="button" class="btn sm" id="of-fahmy-retry-btn" onclick="officeFahmyRetryAi()">🔁 حاول البحث الذكي تاني دلوقتي</button></div>
            </div>`;
          })();
      const gw = data.geo_watch;
      const geoBtnLabel = gw && gw.problems && gw.problems.length
        ? `📈 مهارة الظهور — فيه ${gw.problems.length} مشكلة محتاجة حل`
        : '📈 مهارة الظهور في جوجل والـAI';
      const geoLine = gw ? (gw.all_ok
        ? `<div class="of-status ok">📈 الظهور ${gw.score}/100 — كل الصفحات موجودة ومنشورة ✅ فهمي بيراقب تلقائيًا كل شوية.</div>`
        : (gw.is_new
          ? `<div class="of-status bad"><b>🚨 فهمي بيراقب الظهور لوحده — لقى ${gw.problems.length} مشكلة وابعتلك خطة الحل جوة «مهارة الظهور» تحت.</b></div>`
          : `<div class="of-status warn">📈 الظهور ${gw.score == null ? '—' : gw.score + '/100'} — فيه ${gw.problems.length} مشكلة معروفة بيتابعها فهمي (فتحتيها قبل كده).</div>`)) : '';
      modal.innerHTML = `
        <div class="of-kit">
          <div class="of-kit-head">
            <div>
              <div class="of-kit-title">🔔 فهمي — حزمة اليوم التسويقية</div>
              <div class="of-kit-sub">فكرة واحدة كل يوم من أرقام نظامك الحقيقية — ومعاها الصورة والبوست والإعلان جاهزين للاستخدام المباشر</div>
            </div>
            <div class="of-kit-chips">
              <span class="of-pill test">${esc(officeArDate(idea.day ? idea.day + 'T09:00:00Z' : new Date().toISOString()))}</span>
              ${idea.plan_kind && FAHMY_PLAN_AR[idea.plan_kind] ? `<span class="of-pill">${esc(FAHMY_PLAN_AR[idea.plan_kind])}</span>` : ''}
            </div>
          </div>
          ${engineLine}
          ${geoLine}
          <div id="of-fahmy-check-result" class="of-kit-check"></div>

          <section class="of-kit-sec">
            <h4>💡 الفكرة وتفكير فهمي</h4>
            ${officeFahmyIdeaHtml(idea, false)}
          </section>

          <section class="of-kit-sec">
            <h4>🎁 جاهز للاستخدام المباشر — الصورة · البوست · الإعلان</h4>
            ${officeFahmyKitHtml(idea)}
          </section>

          <section class="of-kit-sec">
            <h4>🛠️ مهارات فهمي</h4>
            <div class="of-skill-grid">
              <button type="button" class="btn sm" id="of-fahmy-finance-btn" onclick="officeFahmyFinanceModal()">💰 مهارة فهمي المالية</button>
              <button type="button" class="btn sm" id="of-fahmy-geo-btn" onclick="officeFahmyGeoModal()">${geoBtnLabel}</button>
              <button type="button" class="btn sm" id="of-fahmy-posting-btn" onclick="officeFahmyPostingModal()">📣 مهارة أفضل وقت للنشر</button>
              <button type="button" class="btn sm" id="of-fahmy-posts-btn" onclick="officeFahmyPostsModal()">📝 منشورات جاهزة للنشر</button>
              <button type="button" class="btn sm" id="of-fahmy-outreach-btn" onclick="officeFahmyOutreachModal()">💬 رسايل وصول للعميلات</button>
              <button type="button" class="btn sm" id="of-fahmy-check-btn" onclick="officeFahmyCheckConnection()">🔎 فحص اتصال البحث الذكي</button>
            </div>
          </section>

          <details class="of-kit-sec">
            <summary class="of-kit-details">⚙️ الاتصال والمفاتيح (اختياري)</summary>
            <div class="of-kit-details-body">
              <details style="margin-top:8px">
                <summary style="cursor:pointer;font-size:13px;font-weight:700;color:#23538d">تفعيل البحث الذكي بمفتاح (لو بعتلك المفتاح قبل كده) ‹</summary>
                <div style="margin-top:8px;font-size:12.5px;color:#5a6b82;line-height:1.8">مفتاح OpenRouter الصحيح بيبدأ بـ <b dir="ltr">sk-or-v1-</b> وبعده ٦٤ حرف صغير وأرقام (٧٣ حرف في الكل)، وبيتلاقي في صفحة المفاتيح في حسابك على موقع openrouter.ai — انسخيه كامل في سطر واحد من غير مسافات ولا علامات. ودي حاجة اختيارية تمامًا: المفتاح بيكون <b>مساعد</b> للوكيل المجاني اللي شغال — لو الوكيل وقع أو خلص حدّه اليومي المفتاح يكمّل مكانه. ولو عايزة تشيليه خالص دوسي «شيل المفتاح المحفوظ».</div>
                <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center">
                  <input id="of-fahmy-key-input" type="password" dir="ltr" placeholder="الصقي المفتاح هنا" autocomplete="off" style="flex:1;min-width:220px;padding:9px 10px;border:1px solid #d5dde7;border-radius:9px;font:inherit;font-size:13px">
                  <button type="button" class="btn primary sm" id="of-fahmy-key-save-btn" onclick="officeSaveFahmyKey()">حفظ وتفعيل</button>
                  <button type="button" class="btn ghost sm" id="of-fahmy-key-unset-btn" onclick="officeFahmyRemoveKey()">شيل المفتاح المحفوظ</button>
                </div>
              </details>
              <details style="margin-top:10px">
                <summary style="cursor:pointer;font-size:13px;font-weight:700;color:#23538d">مزوّد احتياطي تاني: Alibaba DashScope (Qwen) ‹</summary>
                <div style="margin-top:8px;font-size:12.5px;color:#5a6b82;line-height:1.8">لو عايزة مزوّد تاني لمسودات المحتوى يشتغل ورا المزوّد الأساسي: المفتاح بيتحفظ في السيرفر بس ومش بيخرج، والعداد المحلي بيوقّف الطلبات قبل ما حدّ التجربة يخلص — وده يعني إن مفيش كارت على الحساب أصلًا فمفيش أي مفاجأة فلوس. الحالة دي مصمّمة كطبقة احتياطية بس: لو الأساسي شغال ما هيتستخدمش.</div>
                <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center">
                  <input id="of-ds-key-input" type="password" dir="ltr" placeholder="الصقي مفتاح sk-... هنا" autocomplete="off" style="flex:1;min-width:220px;padding:9px 10px;border:1px solid #d5dde7;border-radius:9px;font:inherit;font-size:13px">
                  <select id="of-ds-model" style="padding:9px 10px;border:1px solid #d5dde7;border-radius:9px;font:inherit;font-size:13px;background:#fff">
                    <option value="qwen-flash">qwen-flash — أسرع وأخف</option>
                    <option value="qwen-max">qwen-max — أقوى صياغة</option>
                    <option value="qwen-plus">qwen-plus — متوازن</option>
                  </select>
                  <input id="of-ds-host-input" type="text" dir="ltr" placeholder="host الورشة (اختياري) زي ws-….aliyuncs.com" autocomplete="off" style="flex:1;min-width:230px;padding:9px 10px;border:1px solid #d5dde7;border-radius:9px;font:inherit;font-size:13px">
                  <button type="button" class="btn primary sm" id="of-ds-key-save-btn" onclick="officeSaveDsKey()">حفظ وتفعيل</button>
                  <button type="button" class="btn sm" id="of-ds-test-btn" onclick="officeTestDs()">اختبر الاتصال</button>
                  <button type="button" class="btn ghost sm" id="of-ds-key-unset-btn" onclick="officeDsRemoveKey()">شيل المفتاح</button>
                </div>
                <div id="of-ds-result" style="margin-top:8px;font-size:12.5px;line-height:1.7"></div>
              </details>
            </div>
          </details>

          ${previous.length ? `
          <details class="of-kit-sec">
            <summary class="of-kit-details">🗂️ أفكار الأيام اللي فاتت (${previous.length})</summary>
            <div class="of-kit-details-body">
              <div class="of-kit-prev">
                ${previous.map(p => officeFahmyIdeaHtml(p, true)).join('')}
              </div>
            </div>
          </details>` : ''}

          <div class="of-kit-foot">
            <button type="button" class="btn primary sm" id="of-fahmy-read-btn" onclick="officeMarkFahmyRead()">تمام، شفت الفكرة (${esc(idea.day)})</button>
            <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
          </div>
        </div>`;
      OFFICE_STATE.fahmy = { unread: data.unread ? 1 : 0, loadedOnce: true };
      OFFICE_STATE.fahmyKit = { day: idea.day || '', spec: idea.image_spec || null };
      OFFICE_STATE.fahmyImage = null; // never leave yesterday's creative downloadable
      officePrefillDsConfig();
      // draw the ready-to-publish creative on canvas (real catalogue photo)
      if (idea.image_spec) { try { officeRenderFahmyImage(idea.image_spec); } catch (_) { /* preview is best-effort */ } }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">🔔 فهمي بتاع التسويق</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر تحميل فكرة النهاردة</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
    }
  };

  window.officeFahmyFinanceModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيحلل أرقامك المالية... ثواني ويكون جاهز</div>`;
    ovl.classList.add('on');
    let b;
    try {
      const r = await officeApi('/fahmy/finance');
      b = r.brief;
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">💰 مهارة فهمي المالية</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر التحليل</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
      return;
    }
    const eg = (n) => `${Number(n || 0).toLocaleString('ar-EG')} جنيه`;
    const alertPill = (a) => a.level === 'warn'
      ? '<span class="of-pill urgent">محتاج انتباه</span>'
      : '<span class="of-pill ok">سليم</span>';
    modal.innerHTML = `
      <h3 style="margin:0;color:#172b4b">💰 مهارة فهمي المالية — تحليل أرقامك الحقيقية</h3>
      <div class="sub" style="margin-top:4px">نفس منهجية مهارات التحليل المالي العالمية (فحص ← تحليل عميق ← صحة المحفظة) — متطبقة على بيت الفساتين بتاعك.</div>
      <div style="margin-top:10px;font-size:12px;color:#1a7f37;background:#f7fbf7;border:1px solid #bfdfc2;border-radius:10px;padding:8px 12px">🔒 تحليل محلي ١٠٠٪ من أرقام النظام — الفلوس والتكاليف مش بتخرج من نظامك أبدًا لمزود خارجي.</div>
      <div style="margin-top:12px;background:#f8fafc;border:1px solid #dbe4ef;border-radius:14px;padding:14px 16px">
        <div style="font-size:14px;font-weight:800;color:#172b4b">${esc(b.summary_ar)}</div>
        <div class="of-facts-grid" style="margin-top:10px">
          <div class="of-fact-item"><span>المحصّل فعليًا</span><strong>${esc(eg(b.paid_total))}</strong></div>
          <div class="of-fact-item"><span>إجمالي المستحق</span><strong>${esc(eg(b.invoiced_total))}</strong></div>
          <div class="of-fact-item"><span>تكلفة الشغل</span><strong>${esc(eg(b.cogs_total))}</strong></div>
          <div class="of-fact-item"><span>الربح الإجمالي</span><strong>${esc(eg(b.gross_profit))} (${esc(String(b.margin_pct))}٪)</strong></div>
          <div class="of-fact-item"><span>متأخر التحصيل</span><strong>${esc(eg(b.outstanding_total))} على ${esc(String(b.outstanding_count))} طلب</strong></div>
          ${b.channels[0] ? `<div class="of-fact-item"><span>أعلى قناة إيرادًا</span><strong>${esc(b.channels[0].channel)}</strong></div>` : ''}
          ${b.top_styles[0] ? `<div class="of-fact-item"><span>أعلى موديل ربحية</span><strong>${esc(b.top_styles[0].name)}</strong></div>` : ''}
        </div>
      </div>
      <div style="display:grid;gap:8px;margin-top:12px">
        ${(b.alerts || []).map(a => `
          <div style="border:1px solid #e2e8f0;border-inline-start:4px solid ${a.level === 'warn' ? '#b4444f' : '#1a7f37'};border-radius:12px;padding:10px 12px;background:#fbfcfe;display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
            <span style="font-size:13px;color:#243b53">${esc(a.text_ar)}</span>${alertPill(a)}
          </div>`).join('')}
      </div>
      ${(b.recommendations || []).length ? `
        <div style="margin-top:12px;background:#eef3fb;border:1px solid #d5e0f0;border-radius:11px;padding:10px 12px">
          <div style="font-size:12px;font-weight:800;color:#2b4a77;margin-bottom:4px">🧠 توصيات المدير المالي — خطوة بخطوة</div>
          <ol style="margin:0;padding-inline-start:20px;line-height:1.9;font-size:13px;color:#31517d">
            ${b.recommendations.map(x => `<li>${esc(x)}</li>`).join('')}
          </ol>
        </div>` : ''}
      ${(b.outstanding_top || []).length ? `
        <details style="margin-top:12px">
          <summary style="cursor:pointer;font-size:13px;font-weight:700;color:#23538d">الطلبات اللي مستنية فلوسها ‹</summary>
          <div style="display:grid;gap:8px;margin-top:10px">
            ${b.outstanding_top.map(o => `
              <div style="border:1px solid #e2e8f0;border-radius:11px;padding:9px 12px;background:#fbfcfe;font-size:12.5px;color:#243b53;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
                <span><b>${esc(o.code)}</b> — ${esc(o.status)} — مستني ${esc(eg(o.due))}</span>
                <span class="of-pill test">منذ ${esc(String(o.days))} يوم</span>
              </div>`).join('')}
          </div>
        </details>` : ''}
      <div class="of-actions" style="margin-top:14px">
        <button type="button" class="btn sm" onclick="officeFahmyFinanceModal()">↻ حلّل تاني</button>
        <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
      </div>`;
  };

  window.officeFahmyGeoModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيفحص ظهور موقعك في جوجل ومحركات الذكاء الاصطناعي... ثواني</div>`;
    ovl.classList.add('on');
    let a;
    try {
      const r = await officeApi('/fahmy/skill/geo');
      a = r.audit;
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">📈 مهارة الظهور</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر الفحص</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
      return;
    }
    const color = a.score >= 85 ? '#1a7f37' : (a.score >= 60 ? '#8a5a00' : '#b4444f');
    // opening the modal = she saw the watcher report; clear the alert flag
    officeApi('/fahmy/geo/read', { method: 'POST', body: {} }).catch(() => {});
    const watchLine = `<div style="margin-top:8px;font-size:11.5px;color:#5a6b82;background:#f4f7fb;border:1px solid #dbe4ef;border-radius:10px;padding:7px 12px">👁️ فهمي بيراقب الظهور أوتوماتيك (أول تشغيل + كل ٣٠ دقيقة) وبيبعتلك أي مشكلة فورًا${a.score != null ? ` — آخر فحص: درجة ${a.score}/100` : ''}.</div>`;
    const problemsBox = (a.checks || []).some(c => !c.ok)
      ? `<div style="margin-top:12px;border:2px solid #b4444f;border-radius:14px;background:#fdf4f4;padding:12px 14px">
           <div style="font-size:13.5px;font-weight:800;color:#8c3038;margin-bottom:6px">🚨 مشاكل فهمي طلب حلها فورًا:</div>
           <ol style="margin:0;padding-inline-start:20px;line-height:1.9;font-size:13px;color:#7a3a40">
             ${a.checks.filter(c => !c.ok).map(c => `<li>${esc(c.fix_ar || c.label_ar)}</li>`).join('')}
           </ol>
         </div>`
      : '';
    modal.innerHTML = `
      <h3 style="margin:0;color:#172b4b">📈 مهارة الظهور — جوجل ومحركات الذكاء الاصطناعي</h3>
      <div class="sub" style="margin-top:4px">فحص حقيقي لصفحات موقعك العامة: الخريطة والبيانات المنظمة والوصف — عشان موقعك يظهر في أماكن كتير أكتر.</div>
      ${watchLine}
      ${problemsBox}
      <div style="margin-top:14px;text-align:center;padding:16px;border:2px solid ${color};border-radius:14px;background:#fbfcfe">
        <div style="font-size:34px;font-weight:900;color:${color}">${a.score} / 100</div>
        <div style="font-size:13.5px;color:#243b53;margin-top:4px">${esc(a.verdict_ar)}</div>
      </div>
      <div style="display:grid;gap:8px;margin-top:12px">
        ${a.checks.map(c => `
          <div style="border:1px solid #e2e8f0;border-inline-start:4px solid ${c.ok ? '#1a7f37' : '#b4444f'};border-radius:12px;padding:10px 12px;background:#fbfcfe;display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
            <span style="font-size:13px;color:#243b53">${c.ok ? '✅' : '❌'} ${esc(c.label_ar)}</span>
            <span class="of-pill ${c.ok ? 'ok' : 'urgent'}">${c.ok ? 'جاهز' : 'ناقص'}</span>
          </div>`).join('')}
      </div>
      ${(a.fixes || []).length ? `
        <div style="margin-top:12px;background:#eef3fb;border:1px solid #d5e0f0;border-radius:11px;padding:10px 12px">
          <div style="font-size:12px;font-weight:800;color:#2b4a77;margin-bottom:4px">🧠 خطة فهمي لرفع الظهور — بالترتيب</div>
          <ol style="margin:0;padding-inline-start:20px;line-height:1.9;font-size:13px;color:#31517d">
            ${a.fixes.map(x => `<li>${esc(x)}</li>`).join('')}
          </ol>
        </div>` : ''}
      <div class="of-actions" style="margin-top:14px">
        <button type="button" class="btn sm" onclick="officeFahmyGeoScan()">↻ افحص دلوقتي حالًا</button>
        <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
      </div>`;
  };

  const jsAttr = (v) => JSON.stringify(String(v)).replace(/&/g, '&amp;').replace(/'/g, '&#39;');
  window.officeCopyFahmyPost = async function (txt) {
    const final = String(txt || '').split('[رابط المتجر]').join(window.location.origin + '/store/');
    await window.officeCopyText(final);
  };
  // the AD copy goes through the same store-link replacement as the post
  window.officeCopyFahmyAd = function (txt) {
    return window.officeCopyFahmyPost(txt);
  };

  /* ---------- حزمة اليوم: رسم الصورة الجاهزة (canvas) ----------
     The PHOTO behind the creative is REAL image generation (one photo per
     day, server-side, cached — src/creative-image.js, served same-origin so
     the CSP and the canvas download both work). The renderer then overlays
     today's Arabic headline/kicker/footer/tags in the MAVI palette —
     1080×1080 JPEG, ready to publish. */
  function ofRoundRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function ofWrapText(ctx, text, maxWidth, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const t = cur ? cur + ' ' + words[i] : words[i];
      if (ctx.measureText(t).width <= maxWidth || !cur) { cur = t; continue; }
      lines.push(cur);
      cur = words[i];
      if (lines.length >= maxLines) break;
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length > maxLines) lines.length = maxLines;
    if (lines.length === maxLines) {
      const all = words.join(' ');
      if (all.length > lines.join(' ').length) {
        let last = lines[maxLines - 1];
        while (last.length > 4 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
        lines[maxLines - 1] = last + '…';
      }
    }
    return lines;
  }
  /* four compositions × three on-brand themes — the server rotates them by
     day (spec.layout / spec.theme) so no two consecutive days share a look */
  const OF_PALETTES = [
    { // 0 — navy & gold (the classic)
      bg: ['#1d3560', '#14264a', '#0c1c3a'], ink: '#ffffff', sub: '#ece5d6', accent: '#b08d57',
      kicker: '#d8c39a', chipBg: 'rgba(176,141,87,0.22)', chipInk: '#e6d3b0',
      foot: '#d8c39a', tags: 'rgba(236,229,214,0.75)', frame: '#b08d57', photoFallback: '#243a66',
      overlay: ['rgba(12,28,58,0)', 'rgba(12,28,58,0.93)'], pillBg: 'rgba(12,28,58,0.62)', pillInk: '#e6d3b0',
    },
    { // 1 — cream & navy (light, calm)
      bg: ['#faf7f0', '#f4eee2', '#ece3d2'], ink: '#14264a', sub: '#33507a', accent: '#b08d57',
      kicker: '#8a6d3f', chipBg: 'rgba(29,53,96,0.10)', chipInk: '#1d3560',
      foot: '#8a6d3f', tags: 'rgba(51,80,122,0.8)', frame: 'rgba(29,53,96,0.55)', photoFallback: '#e6ddcd',
      overlay: ['rgba(250,247,240,0)', 'rgba(250,247,240,0.96)'], pillBg: 'rgba(255,255,255,0.85)', pillInk: '#1d3560',
    },
    { // 2 — gold & navy (bold)
      bg: ['#c9a468', '#b08d57', '#96713f'], ink: '#14264a', sub: '#1d3560', accent: '#14264a',
      kicker: '#1d3560', chipBg: 'rgba(20,38,74,0.14)', chipInk: '#14264a',
      foot: '#1d3560', tags: 'rgba(20,38,74,0.78)', frame: 'rgba(20,38,74,0.6)', photoFallback: '#8a6d3f',
      overlay: ['rgba(150,113,63,0)', 'rgba(150,113,63,0.95)'], pillBg: 'rgba(255,255,255,0.75)', pillInk: '#14264a',
    },
  ];
  window.officeRenderFahmyImage = async function (spec) {
    const imgEl = document.getElementById('of-fahmy-img');
    if (!imgEl || !spec) return;
    try {
      if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (_) { /* fonts are best-effort */ } }
      const W = 1080, H = 1080;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const ctx = cv.getContext && cv.getContext('2d');
      if (!ctx) return;
      const KUFI = '"Noto Kufi Arabic", "Segoe UI", sans-serif';
      const layout = Number.isInteger(spec.layout) && spec.layout >= 0 && spec.layout < 4 ? spec.layout : 0;
      const theme = Number.isInteger(spec.theme) && spec.theme >= 0 && spec.theme < 3 ? spec.theme : 0;
      const P = OF_PALETTES[theme];
      const kicker = String(spec.kicker || 'MAVI · تفصيل على المقاس');
      const footer = String(spec.footer || 'تفصيل على المقاس · توصيل لكل مصر 🇪🇬');
      const TAGS = '#MAVI  #تفصيل_على_المقاس  #فساتين_مصر';
      const headline = String(spec.headline || '');
      const subline = String(spec.subline || '');

      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, P.bg[0]);
      g.addColorStop(0.55, P.bg[1]);
      g.addColorStop(1, P.bg[2]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.direction = 'rtl';

      /* the PHOTO is the real generated creative (server-generated once per
         day, same-origin). Three honest guards:
         1) the server marks WHICH generator produced the photo
            (X-Creative-Provider): only the free endpoint stamps a small
            logo strip at the bottom — that photo is trimmed at draw time,
            the clean Qwen photo is drawn untouched (never crop a good photo);
         2) if the first response is still the brand-card fallback (the day's
            generation is in flight / rate-limited), re-probe a couple of
            times a few seconds apart so the modal swaps to the real photo
            without the owner reopening anything. */
      const PHOTO_TRIM = 0.08;
      const loadPhoto = async (url) => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
            const finalUrl = String((res && res.url) || url);
            const isFallback = /\/brand\/og-cover\.jpg$/.test(finalUrl);
            const provider = String((res && res.headers && res.headers.get('x-creative-provider')) || 'pollinations');
            if (res && res.ok) {
              const blob = await res.blob();
              if (blob && blob.size > 4000 && String(blob.type || '').startsWith('image/')) {
                const objUrl = URL.createObjectURL(blob);
                const im = await new Promise((resolve) => {
                  const i = new Image();
                  i.onload = () => resolve(i);
                  i.onerror = () => resolve(null);
                  i.src = objUrl;
                });
                if (im && im.width) {
                  if (isFallback && attempt < 2) { URL.revokeObjectURL(objUrl); /* the real photo is still generating — retry */ }
                  else return { im, objUrl, provider };
                } else URL.revokeObjectURL(objUrl);
              }
            }
          } catch (_) { /* probe is best-effort */ }
          if (attempt < 2) await new Promise((r) => setTimeout(r, 4000));
        }
        // last resort: the plain brand card (never a broken box)
        return new Promise((resolve) => {
          const i = new Image();
          i.onload = () => resolve({ im: i, objUrl: '', provider: 'none' });
          i.onerror = () => resolve(null);
          i.src = '/brand/og-cover.jpg';
        });
      };
      let photoEntry = null;
      try { photoEntry = await loadPhoto(String(spec.image_url || '/brand/og-cover.jpg')); } catch (_) { photoEntry = null; }
      const photo = photoEntry ? photoEntry.im : null;
      // trim ONLY the free endpoint's bottom logo strip; a clean Qwen photo
      // is drawn exactly as generated (anything else keeps the old trim)
      const photoTrim = photoEntry && photoEntry.provider === 'qwen' ? 0 : PHOTO_TRIM;

      const drawCover = (x, y, w, h, r) => {
        ctx.save();
        if (r > 0) { ofRoundRect(ctx, x, y, w, h, r); ctx.clip(); } else { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); }
        if (photo && photo.width) {
          // trim the upstream's bottom logo strip BEFORE scaling, so the
          // published creative never carries it
          const sw = photo.width;
          const sh = Math.max(1, Math.round(photo.height * (1 - photoTrim)));
          const scale = Math.max(w / sw, h / sh);
          const dw = sw * scale, dh = sh * scale;
          try { ctx.drawImage(photo, 0, 0, sw, sh, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); } catch (_) { /* draw is best-effort */ }
        } else {
          ctx.fillStyle = P.photoFallback; ctx.fillRect(x, y, w, h);
        }
        ctx.restore();
        if (r > 0) { ctx.strokeStyle = P.frame; ctx.lineWidth = 3; ofRoundRect(ctx, x, y, w, h, r); ctx.stroke(); }
      };
      const pill = (text, x, y, align) => {
        ctx.font = '700 26px ' + KUFI;
        const w = Math.min(ctx.measureText(text).width + 44, W - 80);
        const px = align === 'center' ? x - w / 2 : x - w;
        ctx.fillStyle = P.pillBg;
        ofRoundRect(ctx, px, y - 34, w, 52, 26);
        ctx.fill();
        ctx.fillStyle = P.pillInk;
        ctx.textAlign = align;
        ctx.fillText(text, align === 'center' ? x : x - 22, y + 2);
      };
      const drawChip = (tx, cy) => {
        if (!spec.product_name) return;
        ctx.fillStyle = P.chipBg;
        ofRoundRect(ctx, tx - 360, cy - 34, 360, 62, 31);
        ctx.fill();
        ctx.fillStyle = P.chipInk;
        ctx.font = '700 30px ' + KUFI;
        ctx.textAlign = 'right';
        const chip = ofWrapText(ctx, '⭐ ' + String(spec.product_name), 330, 1)[0] || '';
        ctx.fillText(chip, tx - 24, cy + 4);
      };
      const drawBottom = (x, align) => {
        ctx.textAlign = align;
        ctx.fillStyle = P.foot;
        ctx.font = '700 28px ' + KUFI;
        ctx.fillText(footer, x, H - 132);
        ctx.fillStyle = P.tags;
        ctx.font = '600 24px ' + KUFI;
        ctx.fillText(TAGS, x, H - 84);
      };

      if (layout === 1) {
        // editorial full-bleed: photo edge-to-edge + bottom scrim + big type
        drawCover(0, 0, W, H, 0);
        const scrim = ctx.createLinearGradient(0, H * 0.32, 0, H);
        scrim.addColorStop(0, P.overlay[0]);
        scrim.addColorStop(1, P.overlay[1]);
        ctx.fillStyle = scrim;
        ctx.fillRect(0, H * 0.32, W, H * 0.68);
        pill(kicker, W - 56, 96, 'right');
        const tx = W - 72;
        ctx.textAlign = 'right';
        ctx.fillStyle = P.ink;
        ctx.font = '800 56px ' + KUFI;
        let y = 640;
        ofWrapText(ctx, headline, W - 144, 3).forEach((ln) => { ctx.fillText(ln, tx, y); y += 74; });
        y += 8;
        ctx.fillStyle = P.accent;
        ctx.fillRect(tx - 300, y, 300, 4);
        y += 52;
        ctx.fillStyle = P.sub;
        ctx.font = '600 32px ' + KUFI;
        ofWrapText(ctx, subline, W - 144, 2).forEach((ln) => { ctx.fillText(ln, tx, y); y += 44; });
        drawBottom(tx, 'right');
      } else if (layout === 2) {
        // poster: photo band on top, type block below the gold rule
        drawCover(0, 0, W, 560, 0);
        ctx.fillStyle = P.accent;
        ctx.fillRect(0, 560, W, 6);
        pill(kicker, W - 56, 96, 'right');
        const tx = W - 72;
        ctx.textAlign = 'right';
        ctx.fillStyle = P.ink;
        ctx.font = '800 46px ' + KUFI;
        let y = 664;
        ofWrapText(ctx, headline, W - 144, 3).forEach((ln) => { ctx.fillText(ln, tx, y); y += 62; });
        y += 6;
        ctx.fillStyle = P.accent;
        ctx.fillRect(tx - 260, y, 260, 4);
        y += 54;
        ctx.fillStyle = P.sub;
        ctx.font = '600 30px ' + KUFI;
        ofWrapText(ctx, subline, W - 144, 2).forEach((ln) => { ctx.fillText(ln, tx, y); y += 46; });
        drawBottom(tx, 'right');
      } else if (layout === 3) {
        // centered composition: kicker, framed photo, centered headline
        ctx.textAlign = 'center';
        ctx.fillStyle = P.kicker;
        ctx.font = '800 30px ' + KUFI;
        ctx.fillText(kicker, W / 2, 96);
        drawCover(230, 132, 620, 468, 28);
        ctx.fillStyle = P.ink;
        ctx.font = '800 44px ' + KUFI;
        let y = 690;
        ofWrapText(ctx, headline, W - 170, 3).forEach((ln) => { ctx.fillText(ln, W / 2, y); y += 58; });
        y += 8;
        ctx.fillStyle = P.accent;
        ctx.fillRect(W / 2 - 140, y, 280, 4);
        y += 56;
        ctx.fillStyle = P.sub;
        ctx.font = '600 30px ' + KUFI;
        ofWrapText(ctx, subline, W - 220, 2).forEach((ln) => { ctx.fillText(ln, W / 2, y); y += 44; });
        drawBottom(W / 2, 'center');
      } else {
        // layout 0 — classic side panel (photo left, RTL type right)
        ctx.strokeStyle = P.frame;
        ctx.lineWidth = 6;
        ctx.strokeRect(30, 30, W - 60, H - 60);
        drawCover(66, 214, 420, 636, 26);
        const tx = W - 72;
        const textW = W - 66 - 420 - 72 - 72;
        ctx.textAlign = 'right';
        ctx.fillStyle = P.kicker;
        ctx.font = '800 40px ' + KUFI;
        ctx.fillText(kicker, tx, 138);
        ctx.fillStyle = P.ink;
        ctx.font = '800 50px ' + KUFI;
        let y = 300;
        ofWrapText(ctx, headline, textW, 5).forEach((ln) => { ctx.fillText(ln, tx, y); y += 72; });
        y += 6;
        ctx.fillStyle = P.accent;
        ctx.fillRect(tx - 300, y, 300, 4);
        y += 64;
        ctx.fillStyle = P.sub;
        ctx.font = '600 33px ' + KUFI;
        ofWrapText(ctx, subline, textW, 4).forEach((ln) => { ctx.fillText(ln, tx, y); y += 52; });
        drawChip(tx, y + 30);
        drawBottom(tx, 'right');
      }

      const dataUrl = cv.toDataURL('image/jpeg', 0.92);
      try { if (photoEntry && photoEntry.objUrl) URL.revokeObjectURL(photoEntry.objUrl); } catch (_) { /* best-effort */ }
      imgEl.src = dataUrl;
      imgEl.style.display = '';
      OFFICE_STATE.fahmyImage = { dataUrl, day: spec.day || (OFFICE_STATE.fahmyKit && OFFICE_STATE.fahmyKit.day) || '' };
    } catch (_) {
      // never show a broken box — the rest of the kit stays fully usable
      try { imgEl.style.display = 'none'; } catch (_) { /* best-effort */ }
    }
  };
  window.officeDownloadFahmyImage = function () {
    const st = OFFICE_STATE.fahmyImage;
    if (!st || !st.dataUrl) { toast('الصورة لسه بترسم — ثانية وتبقى جاهزة'); return; }
    try {
      const a = document.createElement('a');
      a.href = st.dataUrl;
      a.download = 'MAVI-' + (st.day || 'post') + '.jpg';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('الصورة اتنزلت ✅ — انشريها بإيدك زي ما اتفقنا');
    } catch (_) { toast('مقدرتنزليها تلقائيًا — اضغطي كليك يمين على الصورة واحفظيها'); }
  };

  window.officeCopyText = async function (txt) {
    try {
      await navigator.clipboard.writeText(txt);
      toast('اتنسخ ✅ — النشر والإرسال بإيدك زي ما اتفقنا');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('اتنسخ ✅'); } catch (_) { toast('انسخيه يدوي من الصندوق'); }
      ta.remove();
    }
  };

  window.officeFahmyPostsModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيجمع أقوى القطع من بياناتك ويكتب المنشورات... ثواني</div>`;
    ovl.classList.add('on');
    let d;
    try {
      d = await officeApi('/fahmy/skill/posts');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">📝 منشورات جاهزة</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر التجهيز</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
      return;
    }
    modal.innerHTML = `
      <h3 style="margin:0;color:#172b4b">📝 منشورات جاهزة للنشر — من أرقامك الحقيقية</h3>
      <div class="sub" style="margin-top:4px">فهمي كتبها على القطع الأعلى طلبًا والموسم الحالي. انسخي وانشري على صفحاتك بنفسك ${d.season_ar ? '· ' + esc(d.season_ar) : ''}</div>
      <div style="margin-top:8px;font-size:11.5px;color:#1a7f37;background:#f7fbf7;border:1px solid #bfdfc2;border-radius:10px;padding:7px 12px">🔒 المنشورات من بيانات الكتالوج العام بس — وكل حاجة بتنشر بإيدك، مفيش نشر تلقائي.</div>
      <div style="display:grid;gap:12px;margin-top:12px">
        ${d.posts.map(p => `
          <div style="border:1px solid #dbe4ef;border-radius:14px;padding:13px 15px;background:#f8fafc">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
              <strong style="font-size:14px;color:#172b4b">${esc(p.title_ar)}</strong>
              ${p.best_time_ar ? `<span class="of-pill test">${esc(p.best_time_ar)}</span>` : ''}
            </div>
            <div style="margin-top:9px;background:#fff;border:1px dashed #c9d6e5;border-radius:11px;padding:10px 12px;font-size:13px;line-height:1.9;color:#243b53;white-space:pre-wrap" dir="auto">${esc(p.caption_ar)}</div>
            <div class="of-actions" style="margin-top:10px">
              <button type="button" class="btn primary sm" onclick='officeCopyText(${jsAttr(p.caption_ar)})'>📋 انسخي المنشور</button>
              <a class="btn sm" href="${esc(p.image_url)}" target="_blank" rel="noopener">🖼 صورة البوست</a>
              <a class="btn sm" href="${esc(p.link_url)}" target="_blank" rel="noopener">🔗 الصفحة</a>
            </div>
          </div>`).join('')}
      </div>
      <div class="of-actions" style="margin-top:14px">
        <button type="button" class="btn sm" onclick="officeFahmyPostsModal()">↻ جهّز تاني</button>
        <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
      </div>`;
  };

  window.officeFahmyOutreachModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيكتب رسايل الوصول من مواقف نظامك الحقيقية... ثواني</div>`;
    ovl.classList.add('on');
    let d;
    try {
      d = await officeApi('/fahmy/skill/outreach');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">💬 رسايل وصول</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر التجهيز</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
      return;
    }
    const groups = {};
    for (const dr of d.drafts) (groups[dr.situation_ar] = groups[dr.situation_ar] || []).push(dr);
    const groupNames = Object.keys(groups);
    modal.innerHTML = `
      <h3 style="margin:0;color:#172b4b">💬 رسايل وصول للعميلات — فهمي يكتب وإنتي تبعتين</h3>
      <div class="sub" style="margin-top:4px">رسايل من مواقف نظامك الحقيقية: الجاهز للتسليم، المتأخرات، المقاسات الناقصة، التصاميم المستنية، والباقي من الدفع.</div>
      <div style="margin-top:8px;font-size:11.5px;color:#1a7f37;background:#f7fbf7;border:1px solid #bfdfc2;border-radius:10px;padding:7px 12px">🔒 الرسايل بتتجهز عندنا — أسماء ورسايل العميلات مش بتخرج من النظام لأي مزود، ومفيش إرسال تلقائي: الضغطة الأخيرة بإيدك على واتساب.</div>
      ${groupNames.length ? groupNames.map(g => `
        <details style="margin-top:12px" open>
          <summary style="cursor:pointer;font-size:13.5px;font-weight:800;color:#23538d">${esc(g)} (${groups[g].length}) ‹</summary>
          <div style="display:grid;gap:10px;margin-top:10px">
            ${groups[g].map(dr => `
              <div style="border:1px solid #e2e8f0;border-radius:13px;padding:11px 13px;background:#fbfcfe">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
                  <span style="font-size:13px;font-weight:700;color:#172b4b">${esc(dr.customer_name)} ${dr.ref ? `· <span style="color:#5a6b82;font-weight:400">${esc(dr.ref)}</span>` : ''}</span>
                  ${dr.age_days ? `<span class="of-pill test">منذ ${esc(String(dr.age_days))} يوم</span>` : ''}
                </div>
                <div style="margin-top:8px;background:#fff;border:1px dashed #c9d6e5;border-radius:11px;padding:10px 12px;font-size:12.5px;line-height:1.9;color:#243b53;white-space:pre-wrap">${esc(dr.message_ar)}</div>
                <div class="of-actions" style="margin-top:9px">
                  <a class="btn primary sm" href="${esc(dr.wa_link)}" target="_blank" rel="noopener">💬 افتحي واتساب وأرسلي</a>
                  <button type="button" class="btn sm" onclick='officeCopyText(${jsAttr(dr.message_ar)})'>📋 انسخي النص</button>
                </div>
              </div>`).join('')}
          </div>
        </details>`).join('') : '<div style="margin-top:14px;text-align:center;color:#5a6b82;padding:16px">مفيش مواقف محتاجة متابعة دلوقتي — كل حاجة سليمة ✅</div>'}
      <div class="of-actions" style="margin-top:14px">
        <button type="button" class="btn sm" onclick="officeFahmyOutreachModal()">↻ جهّز تاني</button>
        <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
      </div>`;
  };

  window.officeFahmyGeoScan = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيفحص صفحات موقعك حالًا... ثواني</div>`;
    ovl.classList.add('on');
    try {
      await officeApi('/fahmy/geo/scan', { method: 'POST', body: {} });
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      toast((err && err.message) || 'تعذر الفحص');
    }
    await window.officeFahmyGeoModal();
  };

  window.officeFahmyPostingModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيقرا إيقاع طلباتك الحقيقي... ثواني</div>`;
    ovl.classList.add('on');
    let p;
    try {
      const r = await officeApi('/fahmy/skill/posting');
      p = r.posting;
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">📣 مهارة أفضل وقت للنشر</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر التحليل</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
      return;
    }
    const maxN = Math.max(1, ...p.days.map(d => d.orders));
    modal.innerHTML = `
      <h3 style="margin:0;color:#172b4b">📣 مهارة أفضل وقت للنشر — من إيقاع طلباتك الحقيقي</h3>
      <div class="sub" style="margin-top:4px">بنقرا أيام الطلب الفعلية وقنواتها من نظامك، ونقولك تنشري إمتى وفين.</div>
      <div style="display:flex;gap:6px;align-items:flex-end;height:120px;margin-top:14px;padding:0 6px">
        ${p.days.slice().reverse().map(d => `
          <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px" title="${esc(d.name)}: ${d.orders} طلب">
            <span style="font-size:10.5px;color:#5a6b82">${d.orders}</span>
            <div style="width:100%;height:${Math.round((d.orders / maxN) * 80) + 6}px;background:${d.orders === maxN ? '#1a7f37' : '#23538d'};border-radius:6px 6px 0 0;opacity:${d.orders === maxN ? '1' : '.75'}"></div>
            <span style="font-size:10.5px;color:#41566e">${esc(d.name)}</span>
          </div>`).join('')}
      </div>
      <div style="margin-top:12px;background:#eef3fb;border:1px solid #d5e0f0;border-radius:11px;padding:10px 12px">
        <div style="font-size:12px;font-weight:800;color:#2b4a77;margin-bottom:4px">🧠 توصيات النشر</div>
        <ul style="margin:0;padding-inline-start:20px;line-height:1.9;font-size:13px;color:#31517d">
          ${p.advice.map(x => `<li>${esc(x)}</li>`).join('')}
        </ul>
      </div>
      <div class="of-actions" style="margin-top:14px">
        <button type="button" class="btn sm" onclick="officeFahmyPostingModal()">↻ حلّل تاني</button>
        <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
      </div>`;
  };

  window.officeFahmyToggleStep = async function (day, step) {
    if (!isOwner()) return;
    try {
      await officeApi('/fahmy/exec', { method: 'POST', body: { day, step } });
      await window.officeOpenFahmyModal();
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      toast((err && err.message) || 'تعذر تسجيل الخطوة');
    }
  };

  window.officeFahmyResetExec = async function (day) {
    if (!isOwner()) return;
    try {
      await officeApi('/fahmy/exec', { method: 'POST', body: { day, action: 'reset' } });
      await window.officeOpenFahmyModal();
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      toast((err && err.message) || 'تعذر تصفير التنفيذ');
    }
  };

  window.officeFahmyRetryAi = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    modal.classList.add('of-wide');
    modal.innerHTML = `<div style="padding:24px;text-align:center;color:#5a6b82">فهمي بيعيد البحث الذكي دلوقتي... ممكن ياخد ثواني</div>`;
    ovl.classList.add('on');
    try {
      await officeApi('/fahmy/retry-ai', { method: 'POST', body: {} });
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      toast((err && err.message) || 'تعذر إعادة المحاولة');
    }
    await window.officeOpenFahmyModal();
  };

  /* «فكّر في فكرة جديدة لليوم» — the AI idea is replaced WHOLESALE (post +
     ad + creative + photo). One confirm first: today's card disappears. */
  window.officeFahmyNewIdea = async function () {
    if (!isOwner()) return;
    const ok = confirm('الفكرة الحالية لليوم (البوست والإعلان والصورة) هتتمسح بالكامل ويعملها فهمي من جديد — متأكدة؟');
    if (!ok) return;
    return window.officeFahmyRetryAi();
  };

  window.officeMarkFahmyRead = async function () {
    try {
      await officeApi('/fahmy/read', { method: 'POST', body: {} });
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      toast(err.message || 'تعذر تسجيل القراءة');
    }
    OFFICE_STATE.fahmy = { unread: 0, loadedOnce: true };
    const dot = document.getElementById('of-fahmy-dot');
    if (dot) dot.style.display = 'none';
    const ovl = document.getElementById('ovl');
    if (ovl) ovl.classList.remove('on');
  };

  window.officeFahmyCheckConnection = async function () {
    const btn = document.getElementById('of-fahmy-check-btn');
    const out = document.getElementById('of-fahmy-check-result');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    if (out) out.textContent = 'فحص الاتصال شغال... ممكن ياخد ثواني';
    try {
      const r = await officeApi('/fahmy/check', { method: 'POST', body: {} });
      if (out) {
        const sev = r.severity || (r.ok ? 'ok' : 'warn');
        const icon = sev === 'ok' ? '✅ ' : (sev === 'info' ? 'ℹ️ ' : (sev === 'fail' ? '❌ ' : '⚠️ '));
        const color = sev === 'ok' ? '#1a7f37' : (sev === 'info' ? '#3b6ea5' : (sev === 'fail' ? '#b4444f' : '#7a4d00'));
        out.textContent = icon + (r.message_ar || '');
        out.style.color = color;
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (out) { out.textContent = '⚠️ ' + (err.message || 'تعذر فحص الاتصال — فهمي شغال بالتحليل المحلي.'); out.style.color = '#7a4d00'; }
    } finally {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  };

  window.officeFahmyRemoveKey = async function () {
    if (!isOwner()) return;
    const btn = document.getElementById('of-fahmy-key-unset-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'بيتشيل...'; }
    try {
      const r = await officeApi('/fahmy/key/unset', { method: 'POST', body: {} });
      toast((r && r.message_ar) || 'اتشال المفتاح');
      setTimeout(() => { window.officeOpenFahmyModal && window.officeOpenFahmyModal(); }, 1200);
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      toast((err && err.message) || 'تعذر شيل المفتاح');
      if (btn) { btn.disabled = false; btn.textContent = 'شيل المفتاح المحفوظ'; }
    }
  };

  window.officeSaveFahmyKey = async function () {
    const input = document.getElementById('of-fahmy-key-input');
    const btn = document.getElementById('of-fahmy-key-save-btn');
    const out = document.getElementById('of-fahmy-check-result');
    const key = input ? String(input.value || '').trim() : '';
    if (!key) {
      if (out) { out.textContent = 'الصقي المفتاح الأول وبعدين دوسي حفظ.'; out.style.color = '#7a4d00'; }
      return;
    }
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try {
      const r = await officeApi('/fahmy/key', { method: 'POST', body: { key } });
      if (out) { out.textContent = '✅ ' + (r.message_ar || 'اتحفظ المفتاح واتفعّل.'); out.style.color = '#1a7f37'; }
      if (input) input.value = '';
      // today's local idea (if any) upgrades to the researched one on the next load
      setTimeout(() => { officeOpenFahmyModal(); }, 1200);
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (out) { out.textContent = '⚠️ ' + (err.message || 'تعذر حفظ المفتاح — تأكدي إنه متنسخ كامل.'); out.style.color = '#7a4d00'; }
    } finally {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  };

  /* ---------- Alibaba DashScope (Qwen): owner-only SECOND provider ---------- */
  function currentDsModel() {
    const sel = document.getElementById('of-ds-model');
    const v = sel ? String(sel.value || '') : '';
    return /^qwen[a-z0-9._-]{0,40}$/.test(v) ? v : 'qwen-flash';
  }
  /* A Model Studio workspace answers on its own MaaS host, not on the public
     dashscope endpoint. Empty means "keep the default endpoint". The route
     writes office_ds_host on every save, so this must travel with each call
     or a plain save would silently reset a configured host. */
  function currentDsHost() {
    const el = document.getElementById('of-ds-host-input');
    return el ? String(el.value || '').trim().toLowerCase() : '';
  }
  async function officePrefillDsConfig() {
    try {
      const cfg = await officeApi('/ai/config');
      const ali = (cfg && cfg.alibaba) || {};
      const hostEl = document.getElementById('of-ds-host-input');
      const modelEl = document.getElementById('of-ds-model');
      if (hostEl && !hostEl.value && ali.custom_host && ali.host) hostEl.value = String(ali.host);
      if (modelEl && ali.model && [...modelEl.options].some(o => o.value === ali.model)) modelEl.value = String(ali.model);
    } catch { /* panel stays usable with the defaults */ }
  }
  function dsOut(text, color) {
    const out = document.getElementById('of-ds-result');
    if (out) { out.textContent = text; out.style.color = color; }
    return out;
  }

  window.officeDsRemoveKey = async function () {
    if (!isOwner()) return;
    const btn = document.getElementById('of-ds-key-unset-btn');
    const input = document.getElementById('of-ds-key-input');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try {
      const r = await officeApi('/ai/alibaba/config', { method: 'POST', body: { model: currentDsModel(), enabled: false, api_key: '', host: currentDsHost() } });
      const s = (r && r.alibaba) || {};
      dsOut('✓ اتشال مفتاح DashScope واتعطّل المزوّد الاحتياطي.', '#1a7f37');
      if (input) input.value = '';
      void s;
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      dsOut('✗ ' + ((err && err.message) || 'مقدرتش نشيل المفتاح — جربي تاني.'), '#8c3038');
    } finally {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  };

  window.officeSaveDsKey = async function () {
    if (!isOwner()) return;
    const input = document.getElementById('of-ds-key-input');
    const btn = document.getElementById('of-ds-key-save-btn');
    const key = input ? String(input.value || '').trim() : '';
    if (!key) { dsOut('✗ الصقي مفتاح DashScope الأول — بيبدأ بـ sk-.', '#7a4d00'); return; }
    const body = { model: currentDsModel(), enabled: true, api_key: key, host: currentDsHost() };
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try {
      const r = await officeApi('/ai/alibaba/config', { method: 'POST', body });
      const s = (r && r.alibaba) || {};
      dsOut(
        s.status === 'ready'
          ? '✓ اتحفظ المفتاح والاتصال جاهز بموديل ' + s.model + ' — هيشتغل كطبقة احتياطية ورا الأساسي.'
          : '✗ اتحفظ المفتاح بس الحالة: ' + (s.status || 'غير معروفة'),
        s.status === 'ready' ? '#1a7f37' : '#7a4d00',
      );
      if (input) input.value = '';
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      dsOut('✗ ' + ((err && err.message) || 'مقدرتش نحفظ المفتاح — اتأكدي إنه sk- من غير مسافات.'), '#8c3038');
    } finally {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  };

  window.officeTestDs = async function () {
    if (!isOwner()) return;
    const btn = document.getElementById('of-ds-test-btn');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try {
      const r = await officeApi('/ai/alibaba/test', { method: 'POST', body: {} });
      if (r && r.ok) dsOut('✓ الاتصال شغال — ' + r.model + ' رد في ' + r.latency_ms + 'ms.', '#1a7f37');
      else dsOut('✗ ' + ((r && r.error_code) || 'الاتصال فشل'), '#8c3038');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      dsOut('✗ ' + ((err && err.message) || 'مقدرتش نختبر الاتصال — جربي تاني.'), '#8c3038');
    } finally {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  };

  /* ---------- apply / restore suggestions on draft cards (owner) ---------- */
  window.officeApplySuggestion = async function (jobId) {
    const sel = document.querySelector(`input[name="of-sug-${CSS.escape(jobId)}"]:checked`);
    if (!sel || !sel.value) {
      toast('اختاري اقتراح من القائمة الأول، وبعدين دوسي تطبيق');
      return;
    }
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    const job = findJobAny(jobId);
    if (!job) { toast('المسودة مش موجودة — حدّثي الصفحة'); return; }
    OFFICE_INFLIGHT.add(lockKey);
    let hasFresh = false;
    let authEnded = false;
    try {
      const res = await officeApi(`/jobs/${encodeURIComponent(jobId)}/apply-suggestion`, {
        method: 'POST',
        body: {
          suggestion_id: sel.value,
          expected_revision: job.revision,
          expected_result_hash: job.result_hash || '',
        },
      }, OFFICE_SESSION_GEN, currentUserId());
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        hasFresh = await fetchOfficeBundle({ sync: false, expectedGen: OFFICE_SESSION_GEN, expectedUid: currentUserId() });
      }
      const apply = res && res.apply ? res.apply : {};
      toast(`✓ اتنفذ فعليًا: ${apply.summary_ar || 'التعديل اتسجل على النظام'}`);
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      if (err && err.status === 409) {
        OFFICE_STATE.staleAlerts[jobId] = {
          code: err.code || 'stale_conflict',
          message: err.message || 'المسودة اتغيرت قبل التطبيق — حدّثيها وراجعيها قبل التطبيق.',
        };
      } else {
        toast(err.message || 'تعذر تطبيق الاقتراح');
      }
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
      if (!authEnded) {
        if (hasFresh) await rerenderAfterLockRelease(OFFICE_SESSION_GEN, currentUserId(), true);
        else await rerenderAfterLockRelease(OFFICE_SESSION_GEN, currentUserId(), OFFICE_STATE.loadedOnce);
      }
    }
  };

  window.officeRestoreSuggestion = async function (jobId, applyId) {
    const lockKey = `job:${jobId}`;
    if (OFFICE_INFLIGHT.has(lockKey)) return;
    OFFICE_INFLIGHT.add(lockKey);
    let authEnded = false;
    try {
      const res = await officeApi(`/jobs/${encodeURIComponent(jobId)}/restore-suggestion`, {
        method: 'POST',
        body: { apply_id: applyId },
      }, OFFICE_SESSION_GEN, currentUserId());
      const apply = res && res.apply ? res.apply : {};
      toast(apply.restored_at ? '✓ رجعت القيمة السابقة على النظام' : 'تعذر الاسترجاع');
      if (typeof VIEW !== 'undefined' && (VIEW === 'office' || VIEW === 'dash')) {
        await fetchOfficeBundle({ sync: false, expectedGen: OFFICE_SESSION_GEN, expectedUid: currentUserId() });
        await rerenderAfterLockRelease(OFFICE_SESSION_GEN, currentUserId(), true);
      }
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) { authEnded = true; return; }
      toast(err.message || 'تعذر الاسترجاع');
    } finally {
      OFFICE_INFLIGHT.delete(lockKey);
    }
  };

  /* ---------- 🛡 فحص الأمان الذكي — animated 7-step real checks (owner) ---------- */
  let SECURITY_SEQ = 0;
  const SECURITY_STEPS_AR = { ok: 'محقّق ✓', warn: 'تنبيه', fail: 'محتاج مراجعة' };
  window.officeSecurityCheckModal = async function () {
    if (!isOwner()) return;
    const modal = document.getElementById('modal');
    const ovl = document.getElementById('ovl');
    if (!modal || !ovl) return;
    const seq = ++SECURITY_SEQ;
    modal.classList.add('of-wide');
    modal.innerHTML = `
      <h3 style="margin:0;color:#172b4b">🛡 فحص الأمان الذكي</h3>
      <div class="sub" style="margin-top:4px">فحص حقيقي بخطوات ظاهرة واحدة واحدة — كل خطوة بتفحص حاجة فعلية في النظام مش شكلية.</div>
      <div style="padding:28px;text-align:center;color:#5a6b82" id="of-sec-loading">فحص الأمان بيشتغل دلوقتي...</div>`;
    ovl.classList.add('on');
    let data;
    try {
      data = await officeApi('/security-checklist');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      modal.innerHTML = `
        <h3 style="margin:0;color:#172b4b">🛡 فحص الأمان الذكي</h3>
        <div class="of-error-box" style="margin-top:12px"><strong>تعذر تشغيل الفحص</strong>${esc((err && err.message) || '')}</div>
        <div class="of-actions" style="margin-top:12px"><button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button></div>`;
      return;
    }
    if (seq !== SECURITY_SEQ) return;

    function secStepHtml(st, revealed) {
      const cls = st.status === 'ok' ? '#1a7f37' : (st.status === 'warn' ? '#8a5a00' : '#b4444f');
      const icon = st.status === 'ok' ? '✅' : (st.status === 'warn' ? '⚠️' : '❌');
      return `
        <div class="of-sec-step" data-sec-step="${esc(st.id)}" style="border:1px solid #e2e8f0;border-inline-start:4px solid ${cls};border-radius:12px;padding:12px 14px;background:#fbfcfe;${revealed ? '' : 'opacity:.35;filter:grayscale(.6)'}">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
            <strong style="font-size:14px;color:#172b4b">${icon} ${esc(st.title_ar)}</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="of-pill test">${esc(st.tag_ar)}</span>
              <span class="of-pill ${st.status === 'ok' ? 'ok' : (st.status === 'warn' ? 'warn' : 'urgent')}">${esc(SECURITY_STEPS_AR[st.status] || st.status)}</span>
            </div>
          </div>
          <div style="margin:8px 0 6px;background:#fff8d6;border:1px dashed #e8d48a;border-radius:9px;padding:7px 10px;font-size:12px;color:#6b5316;align-self:flex-end;width:fit-content;max-width:100%">
            قاعدتك: «${esc(st.rule_ar)}»
          </div>
          <div style="font-size:12.5px;line-height:1.8;color:#41566e">${esc(st.detail_ar)}</div>
        </div>`;
    }

    function secShell(revealedCount, stepsHtml, finalBanner) {
      const segs = data.steps.map((st, i) => {
        const done = i < revealedCount;
        const color = done ? (st.status === 'ok' ? '#1a7f37' : (st.status === 'warn' ? '#d9a13c' : '#b4444f')) : '#e5e9f0';
        return `<span style="flex:1;height:7px;border-radius:5px;background:${color};transition:background .3s"></span>`;
      }).join('');
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
          <span style="font-size:12px;font-weight:700;color:#41566e">🛡 فحص ذكي للأمان — خطوات حقيقية</span>
          <span style="font-size:13px;font-weight:800;color:#172b4b" id="of-sec-counter">${Math.min(revealedCount, data.steps.length)} / ${data.steps.length}</span>
        </div>
        <div style="display:flex;gap:5px;margin-top:8px" id="of-sec-bar">${segs}</div>
        <div style="display:grid;gap:9px;margin-top:14px" id="of-sec-steps">${stepsHtml}</div>
        ${finalBanner || ''}
        <div class="of-actions" style="margin-top:14px">
          <button type="button" class="btn primary sm" onclick="officeSecurityCheckModal()">↻ أعيدي الفحص</button>
          <button type="button" class="btn sm" onclick="document.getElementById('ovl').classList.remove('on')">إغلاق</button>
        </div>`;
    }

    // reveal steps one by one (animated, like the video), then the verdict banner
    const total = data.steps.length;
    let i = 0;
    function revealNext() {
      if (seq !== SECURITY_SEQ) return;
      i += 1;
      const shown = data.steps.slice(0, i).map(st => secStepHtml(st, true));
      const pending = data.steps.slice(i).map(st => secStepHtml(st, false));
      let banner = '';
      if (i >= total) {
        banner = data.safe
          ? `<div id="of-sec-final" style="margin-top:14px;border:2px solid #1a7f37;border-radius:14px;background:#f0faf1;padding:16px;text-align:center">
               <div style="font-size:19px;font-weight:800;color:#14532d">✅ النظام أصبح آمنًا</div>
               <div style="font-size:12.5px;color:#1a7f37;margin-top:4px">${esc(data.banner_ar)}</div>
             </div>`
          : `<div id="of-sec-final" style="margin-top:14px;border:2px solid #b4444f;border-radius:14px;background:#fdf4f4;padding:16px;text-align:center">
               <div style="font-size:19px;font-weight:800;color:#8c3038">⚠️ النظام محتاج مراجعة في نقطة</div>
               <div style="font-size:12.5px;color:#b4444f;margin-top:4px">${esc(data.banner_ar)}</div>
             </div>`;
      }
      modal.innerHTML = secShell(i, shown.concat(pending), banner);
      if (i < total) {
        setTimeout(revealNext, 420);
      }
    }
    revealNext();
  };

  window.officeShowReadinessModal = async function () {
    if (!isOwner()) return;
    const gen = OFFICE_SESSION_GEN;
    const uid = currentUserId();
    try {
      const r = await officeApi('/readiness', {}, gen, uid);
      if (!isCurrentSession(gen, uid)) return;
      const checks = Array.isArray(r.checks) ? r.checks : [];
      const q = r.queue_summary || {};
      const modal = document.getElementById('modal');
      const ovl = document.getElementById('ovl');
      if (!modal || !ovl) return;
      modal.classList.add('of-wide');
      modal.innerHTML = `
        <div class="inv-modal-head">
          <div>
            <h3>🚀 تقرير جاهزية التشغيل الفعلي — MAVI ERP + الشركة الافتراضية</h3>
            <p>فحص حي لقاعدة البيانات، ربط الـ١٧ دور بأقسام الـ ERP، عزل الصلاحيات، وضوابط ما قبل الرفع العام.</p>
          </div>
          <button type="button" class="inv-close" aria-label="إغلاق" onclick="closeModal()">×</button>
        </div>

        <div class="of-facts-grid" style="margin-top:10px">
          <div class="of-fact-item"><span>في الطابور</span><strong>${Number(q.queued || 0)}</strong></div>
          <div class="of-fact-item"><span>بانتظار مراجعة المالكة</span><strong>${Number(q.review || 0)}</strong></div>
          <div class="of-fact-item"><span>مسودات معتمدة</span><strong>${Number(q.approved || 0)}</strong></div>
          <div class="of-fact-item"><span>نُفِّذ بالأدوات وتحقق ✓</span><strong>${Number(q.executed_verified || 0)}</strong></div>
          <div class="of-fact-item"><span>فشل تنفيذ (بالسبب)</span><strong>${Number(q.executed_failed || 0)}</strong></div>
          <div class="of-fact-item"><span>مسجّل استخدام يدوي</span><strong>${Number(q.used_manually || 0)}</strong></div>
        </div>

        <div class="of-readiness-list">
          ${checks.map(c => `
            <div class="of-readiness-item" data-readiness-check="${esc(c.id)}">
              <div>
                <strong>${c.ok ? '✅' : (c.warn ? '⚠️' : '❌')} ${esc(c.label_ar)}</strong>
                <small>${esc(c.detail_ar)}</small>
              </div>
              <span class="of-pill ${c.ok ? 'ok' : (c.warn ? 'warn' : 'urgent')}">${c.ok ? 'جاهز' : (c.warn ? 'تنبيه قبل الرفع' : 'يلزم المراجعة')}</span>
            </div>
          `).join('')}
        </div>

        <div class="row" style="margin-top:14px">
          <button type="button" class="btn ghost sm" onclick="closeModal();go('system')">فتح النسخ والأمان ›</button>
          <button type="button" class="btn primary" onclick="closeModal()">تمت المراجعة</button>
        </div>
      `;
      ovl.classList.add('on');
    } catch (err) {
      if (err && (err.status === 401 || err.staleSession)) return;
      if (isCurrentSession(gen, uid)) toast(err.message || 'تعذر فحص جاهزية التشغيل');
    }
  };
})();
