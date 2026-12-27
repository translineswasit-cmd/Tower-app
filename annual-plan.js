/* N25R56 PLAN-01 — المنهاج السنوي (وحدة كسولة). كل الكتابة عبر دوال الخادم app_plan_* (SQL88) برمز الجلسة؛ لا مفتاح إداري بالعميل.
   - الإنجاز يُسجَّل على الخادم فقط (مع حفظ التقرير اليومي) ولا يتغيّر بحذف التقارير؛ هنا عرض وتحرير وربط وتواريخ.
   - لا ربط تلقائي بين اسم الخط في المنهاج واسم خط التطبيق: الربط صريح ومراجَع بيد المدير.
   - الأخضر = إنجاز مثبت من الخادم، ويُرفق به رمز ✓ (لا اعتماد على اللون وحده). الخلية الفارغة ليست نشاطاً. */
(function () {
  'use strict';
  const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  const WORK = { maintenance: ['▰', 'صيانة'], washing: ['●', 'غسل عوازل'], visual: ['▲', 'كشف بصري'], fire_removal: ['⬡', 'إزالة مسببات حرائق'], thermal: ['◇', 'كشف حراري'] };
  const WORK_ORDER = ['maintenance', 'washing', 'visual', 'fire_removal', 'thermal'];
  const CACHE_KEY = 'annual_plan_cache_v1';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NUM = v => String(v);
  const uid = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.id != null) ? String(currentUser.id) : null;
  const role = () => (typeof currentUser !== 'undefined' && currentUser) ? currentUser.role : null;
  const canRead = () => role() === 'admin' || role() === 'supervisor';
  const AP = { seq: 0, plans: null, planId: null, data: null, view: 'year', month: new Date().getMonth() + 1, vf: 'all', edit: false, status: null, state: 'idle', cachedAt: null, fromCache: false, scope: null, panelRef: null };

  /* ---------- حراسة الحساب والطلبات المتأخرة ---------- */
  function guard() { const my = ++AP.seq, u = uid(); return () => my === AP.seq && !!u && u === uid(); }
  function gate() { const my = AP.seq, u = uid(); return () => my === AP.seq && !!u && u === uid(); }
  function resetState() { AP.seq++; AP.plans = null; AP.planId = null; AP.data = null; AP.status = null; AP.edit = false; AP.state = 'idle'; AP.cachedAt = null; AP.fromCache = false; AP.scope = null; }

  /* ---------- كاش محلي لكل حساب (آخر منهاج فُتح) مع علامة آخر تحديث ---------- */
  function cacheRead() { try { const o = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); return o && o.uid === uid() ? o : null; } catch (e) { return null; } }
  function cacheWrite() { try { if (!uid() || !AP.data) return; localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: uid(), at: Date.now(), plans: AP.plans, planId: AP.planId, data: AP.data })); } catch (e) {} }
  function purge() { AP.seq++; AP.plans = null; AP.planId = null; AP.data = null; AP.status = null; AP.edit = false; AP.state = 'idle'; try { localStorage.removeItem(CACHE_KEY); } catch (e) {} try { closePanel(); } catch (e) {} const r = document.getElementById('apRoot'); if (r) r.innerHTML = ''; }

  /* ---------- نداء الخادم ---------- */
  const isNet = r => !r || r.net === true || r.code === 'network' || r.code === 'http_0';
  const isMissing = r => !!r && !r.net && (r.http === 404 || r.code === 'http_404' || r.code === 'PGRST202');
  const MSG = {
    forbidden: 'هذا الإجراء للمدير فقط', conflict: 'عُدّل المنهاج من جهاز آخر — حُدّثت النسخة، أعد المحاولة', another_approved: 'يوجد منهاج معتمد آخر لنفس السنة', name_taken: 'اسم مستخدم من قبل لنفس السنة',
    line_already_linked: 'هذا الخط مربوط بصف آخر من المنهاج', date_out_of_month: 'التاريخ خارج شهر هذا البند أو سنته', manual_not_allowed: 'الإدخال اليدوي للغسل فقط', bad_request: 'بيانات غير صالحة',
    not_approved: 'المنهاج غير معتمد', row_has_evidence: 'الصف له إنجازات مثبتة — التغيير يحتاج سبب مراجعة موثّقاً', line_not_in_catalog: 'الاسم غير موجود في كتالوج الخطوط — لا ربط بالتخمين', line_duplicate_in_catalog: 'الاسم مكرر في الكتالوج — لا يمكن تحديد الهوية', voltage_mismatch: 'جهد الخط في التطبيق يخالف جهد صف المنهاج', server_incomplete: 'الخادم غير مكتمل التركيب أو معطَّل جزئياً — لا اعتماد ولا تسجيل حتى يُصلَح', op_conflict: 'معرّف العملية استُعمل لطلب مختلف — أعد المحاولة', duplicate: 'هذا التاريخ مسجَّل مسبقاً', archived: 'المنهاج مؤرشف — للعرض فقط', denied: 'لا صلاحية',  has_evidence: 'لا يمكن إرجاعه لمسودة وفيه إنجازات', invalid_session: 'انتهت الجلسة — سجّل الدخول من جديد', session_changed: 'تغيّر الحساب أثناء العملية', not_found: 'غير موجود', bad_op: 'عملية غير صالحة'
  };
  function failText(r) {
    if (isMissing(r)) return 'يحتاج تحديث الخادم (SQL88 غير مثبّت بعد)';
    if (isNet(r)) return 'لا يوجد اتصال — هذه العملية تحتاج اتصالاً';
    return MSG[r.code] || ('تعذّرت العملية (' + (r.code || 'خطأ') + ')');
  }
  async function call(name, args) { if (typeof csCall !== 'function') return { ok: false, code: 'network', net: true }; return csCall(name, args || {}); }
  const toast = (m, t) => { try { showToast(m, t); } catch (e) {} };

  /* ---------- تحميل ---------- */
  async function loadList(ok) {
    const st = await call('app_plan_status'); if (!ok()) return false;
    if (st && st.ok) AP.status = st; else AP.status = null;
    if (!(st && st.ok)) {
      if (isMissing(st)) { AP.state = 'needs_server'; return false; }
      if (isNet(st)) { const c = cacheRead(); if (c && c.data) { AP.plans = c.plans; AP.planId = c.planId; AP.data = c.data; AP.cachedAt = c.at; AP.fromCache = true; AP.state = 'ready'; return true; } AP.state = 'offline'; return false; }
      AP.state = 'error'; AP.errCode = st && st.code; return false;
    }
    const ls = await call('app_plan_list'); if (!ok()) return false;
    if (!(ls && ls.ok)) { AP.state = isNet(ls) ? 'offline' : 'error'; AP.errCode = ls && ls.code; return false; }
    AP.plans = ls.plans || []; return true;
  }
  async function loadPlan(id, ok) {
    const r = await call('app_plan_read', { p_plan_id: id }); if (!ok()) return false;
    if (!(r && r.ok)) { if (isNet(r)) { const c = cacheRead(); if (c && c.data && c.planId === id) { AP.data = c.data; AP.planId = id; AP.cachedAt = c.at; AP.fromCache = true; AP.state = 'ready'; return true; } } AP.state = isNet(r) ? 'offline' : 'error'; AP.errCode = r && r.code; return false; }
    AP.data = r; AP.planId = id; AP.fromCache = false; AP.cachedAt = Date.now(); AP.state = 'ready'; cacheWrite(); return true;
  }
  function pickDefault() {
    const ps = AP.plans || []; if (!ps.length) return null;
    const y = new Date().getFullYear();
    return (ps.find(p => p.is_daily) || ps.find(p => p.plan_year === y && p.status !== 'archived') || ps.find(p => p.status !== 'archived') || ps[0]).plan_id;
  }
  async function open() {
    if (!canRead()) { toast('⚠️ المنهاج السنوي للمدير والمشرف', 'error'); return; }
    const ok = guard(); AP.state = 'loading'; render();
    if (!(await loadList(ok))) { if (ok()) render(); return; }
    const want = (AP.planId && (AP.plans || []).some(p => p.plan_id === AP.planId)) ? AP.planId : pickDefault();
    if (!want) { AP.data = null; AP.planId = null; AP.state = 'ready'; render(); return; }
    await loadPlan(want, ok); if (ok()) render();
  }
  async function refresh() { const ok = guard(); const keep = snapScroll(); if (!(await loadList(ok))) { if (ok()) render(); return; } const id = AP.planId && (AP.plans || []).some(p => p.plan_id === AP.planId) ? AP.planId : pickDefault(); if (id) await loadPlan(id, ok); if (ok()) { render(); restoreScroll(keep); } }
  async function switchPlan(id) { const ok = guard(); AP.state = 'loading'; render(); await loadPlan(id, ok); if (ok()) render(); }

  /* ---------- حسابات ---------- */
  function model() {
    const d = AP.data; if (!d) return null;
    const rows = (d.rows || []).slice().sort((a, b) => a.row_no - b.row_no), byRow = new Map(); rows.forEach(r => byRow.set(r.row_id, r));
    const cells = new Map(); (d.items || []).forEach(i => { const k = i.row_id + '|' + i.month; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
    const evByItem = new Map(); (d.evidence || []).forEach(e => { if (!evByItem.has(e.item_id)) evByItem.set(e.item_id, []); evByItem.get(e.item_id).push(e); });
    return { rows, byRow, cells, evByItem };
  }
  function rowState(r) { if (r.state) return r.state === 'ready' ? 'linked' : r.state; const n = (r.links || []).length; if (!n) return 'unmapped'; if (n > 1 && !r.completion_rule) return 'needs_rule'; return 'linked'; }
  const STATE_L = { unmapped: 'غير مربوط', needs_review: 'يحتاج مراجعة (الاسم تغيّر/غاب/تكرر في الكتالوج)', needs_rule: 'يحتاج قاعدة الإنجاز', needs_ack: 'اسم مجمّع — يحتاج إقرار المالك', linked: 'مربوط' };
  const stateLabel = s => STATE_L[s] || s;
  const stateShort = s => s === 'unmapped' ? 'غير مربوط' : s === 'needs_review' ? 'يحتاج مراجعة' : s === 'needs_rule' ? 'يحتاج قاعدة' : s === 'needs_ack' ? 'يحتاج إقرار' : '';
  function stats(m, month, vf) {
    let total = 0, done = 0;
    (AP.data.items || []).forEach(i => { const r = m.byRow.get(i.row_id); if (!r) return; if (month && i.month !== month) return; if (vf !== 'all' && r.voltage_kv !== Number(vf)) return; total++; if (i.done) done++; });
    return { total, done, left: total - done, pct: total ? Math.min(100, Math.round(done * 100 / total)) : 0 };
  }
  const isApproved = () => !!(AP.data && AP.data.plan && AP.data.plan.status === 'approved');
  const canWrite = () => role() === 'admin' && !!(AP.status && AP.status.can_write) && !AP.fromCache;
  const isArchived = () => !!(AP.data && AP.data.plan && AP.data.plan.status === 'archived');
  const canEdit = () => canWrite() && !isArchived();
  const healthy = () => !!(AP.data && AP.data.healthy !== false && AP.status && AP.status.healthy !== false && AP.status.trigger_active !== false);
  const when = t => { try { return new Date(t).toLocaleString('ar-IQ-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } };

  /* ---------- حفظ الموضع ---------- */
  function snapScroll() { const w = document.getElementById('apGridWrap'); return { y: window.scrollY, gx: w ? w.scrollLeft : 0, gy: w ? w.scrollTop : 0 }; }
  function restoreScroll(s) { if (!s) return; const w = document.getElementById('apGridWrap'); if (w) { w.scrollLeft = s.gx; w.scrollTop = s.gy; } window.scrollTo(0, s.y); }

  /* ---------- الرسم ---------- */
  const CSS = `
#apRoot .ap-bar{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#apRoot .ap-bar button,#apRoot .ap-bar select{min-height:44px;padding:8px 12px;border:none;border-radius:8px;background:#EDF2F7;color:#2D3748;font:inherit;font-weight:700;cursor:pointer}
#apRoot .ap-bar button.on{background:#2E4057;color:#fff}#apRoot .ap-warn{background:#FFFBEB;border:1px solid #F6E05E;color:#744210;padding:8px 10px;border-radius:8px;margin:8px 0;font-size:.85rem}
#apRoot .ap-info{color:#718096;font-size:.8rem;margin:4px 0}#apRoot .ap-prog{background:#EDF2F7;border-radius:99px;height:14px;overflow:hidden;margin:6px 0}#apRoot .ap-prog i{display:block;height:100%;background:#38A169}
#apGridWrap{overflow:auto;max-height:68vh;-webkit-overflow-scrolling:touch;border:1px solid #CBD5E0;border-radius:8px;background:#fff}
#apGrid{border-collapse:separate;border-spacing:0;font-size:.82rem;min-width:100%}#apGrid th,#apGrid td{border-bottom:1px solid #E2E8F0;border-inline-start:1px solid #EDF2F7;padding:3px;text-align:center;background:#fff}
#apGrid thead th{position:sticky;top:0;z-index:3;background:#EDF2F7;min-width:46px}#apGrid .ap-c1{position:sticky;inset-inline-start:0;z-index:2;min-width:150px;max-width:190px;text-align:start;background:#F7FAFC;font-weight:700}
#apGrid .ap-c2{position:sticky;inset-inline-start:150px;z-index:2;min-width:38px;background:#F7FAFC}#apGrid thead .ap-c1,#apGrid thead .ap-c2{z-index:4;background:#E2E8F0}
.ap-sym{min-width:34px;min-height:34px;margin:1px;padding:0 4px;border:1px solid #A0AEC0;border-radius:8px;background:#fff;color:#2D3748;font-size:1.05rem;cursor:pointer;font-family:inherit}
.ap-sym.done{background:#C6F6D5;border-color:#2F855A;color:#22543D;font-weight:800}.ap-sym.done::after{content:"✓";font-size:.7rem;margin-inline-start:2px}.ap-sym.add{border-style:dashed;color:#A0AEC0}
.ap-mrow{background:#fff;border-radius:10px;padding:10px;margin:8px 0;box-shadow:0 1px 5px rgba(0,0,0,.07)}.ap-mrow h4{margin:0 0 6px;color:#1a2e4a;font-size:.95rem}.ap-badge{display:inline-block;font-size:.72rem;padding:1px 7px;border-radius:99px;background:#FEEBC8;color:#7B341E;margin-inline-start:4px}
#apPanel{z-index:600;align-items:flex-end}#apPanel .ap-sheet{background:#fff;width:100%;max-width:560px;max-height:88vh;overflow:auto;border-radius:14px 14px 0 0;padding:14px;-webkit-overflow-scrolling:touch}
#apPanel h3{margin:0 0 8px;color:#1a2e4a;font-size:1.02rem}#apPanel .ap-kv{font-size:.85rem;color:#4A5568;margin:4px 0}#apPanel .ap-dt{display:flex;gap:8px;align-items:center;justify-content:space-between;border-bottom:1px solid #EDF2F7;padding:6px 0;font-size:.88rem}
#apPanel .ap-day{margin:8px 0 2px;font-size:.9rem;color:#1a2e4a}#apPanel .ap-day.void{text-decoration:line-through;color:#A0AEC0}#apPanel .ap-dt.dim{color:#A0AEC0}#apPanel .ap-dt.void{text-decoration:line-through;color:#A0AEC0}#apPanel button.ap-b{min-height:44px;padding:8px 12px;border:none;border-radius:8px;background:#EDF2F7;color:#2D3748;font:inherit;font-weight:700;cursor:pointer;margin:3px}
#apPanel button.ap-b.pri{background:#2E4057;color:#fff}#apPanel button.ap-b.dng{background:#FED7D7;color:#9B2C2C}#apPanel input,#apPanel select{min-height:42px;padding:6px 10px;border:1.5px solid #CBD5E0;border-radius:8px;font:inherit;width:100%;box-sizing:border-box;margin:3px 0}
`;
  function ensureCss() { if (document.getElementById('apCss')) return; const s = document.createElement('style'); s.id = 'apCss'; s.textContent = CSS; document.head.appendChild(s); }
  function root() { return document.getElementById('apRoot'); }

  function render() {
    ensureCss(); const r = root(); if (!r) return;
    const keep = r.querySelector('#apGridWrap') ? snapScroll() : null;
    if (AP.state === 'loading') { r.innerHTML = '<div class="empty-state">⏳ جاري التحميل…</div>'; return; }
    if (AP.state === 'needs_server') { r.innerHTML = '<div class="ap-warn">⚙️ <b>يحتاج تحديث الخادم</b> — دوال المنهاج السنوي (SQL88) غير مثبّتة بعد. بقية التطبيق يعمل كالمعتاد، والتقرير اليومي لا يتأثر.</div>'; return; }
    if (AP.state === 'offline') { r.innerHTML = '<div class="empty-state">📡 لا يوجد اتصال ولا نسخة محفوظة لهذا الحساب. افتح المنهاج مرة واحدة متصلاً ليُحفظ للعرض دون اتصال.</div>'; return; }
    if (AP.state === 'error') { r.innerHTML = '<div class="empty-state">❌ تعذّر تحميل المنهاج (' + esc(AP.errCode || 'خطأ') + ') <br><button class="btn btn-secondary" onclick="AnnualPlan.refresh()">إعادة المحاولة</button></div>'; return; }
    if (isArchived()) AP.edit = false;
    const plans = AP.plans || [], admin = canEdit();
    let h = '<div class="ap-bar">';
    h += '<select id="apPlanSel" aria-label="المنهاج" onchange="AnnualPlan.switchPlan(this.value)">' + plans.map(p => '<option value="' + esc(p.plan_id) + '"' + (p.plan_id === AP.planId ? ' selected' : '') + '>' + esc(p.name) + ' — ' + NUM(p.plan_year) + (p.is_daily ? ' ✅ المعتمد للتقرير' : p.status === 'approved' ? ' (معتمد)' : p.status === 'archived' ? ' (مؤرشف)' : ' (مسودة)') + '</option>').join('') + '</select>';
    h += '<button onclick="AnnualPlan.refresh()">🔄 تحديث</button></div>';
    if (!AP.data) { r.innerHTML = h + '<div class="empty-state">لا يوجد منهاج بعد' + (admin ? ' — استورد المسودة بتنفيذ ملف البذرة (SQL88 seed) بعد مراجعته.' : '.') + '</div>'; return; }
    const d = AP.data, m = model(), p = d.plan, all = stats(m, 0, 'all');
    if (AP.fromCache) h += '<div class="ap-warn">📴 بيانات محفوظة بتاريخ ' + esc(when(AP.cachedAt)) + ' — لا تُظهر إنجازات أحدث. تحتاج اتصالاً للتحديث والتعديل.</div>';
    if (p.status !== 'approved') h += '<div class="ap-warn">' + (p.status === 'archived' ? '🗄️ منهاج مؤرشف — للعرض فقط.' : '📝 مسودة: لا تُسجَّل إنجازات منها حتى يعتمدها المدير للتقرير اليومي.') + '</div>';
    if (!healthy()) h += '<div class="ap-warn">⛔ سلامة الخادم غير مكتملة (المشغّل/الحمايات غير فعّالة) — القراءة متاحة، أما الاعتماد والتسجيل اليدوي والاشتقاق فمعلّقة حتى يُصلَح التركيب. لا تُحسب إنجازات جديدة تلقائياً.</div>';
    h += '<div class="ap-info">الإنجاز المثبت: ' + NUM(all.done) + ' من ' + NUM(all.total) + ' (' + NUM(all.pct) + '٪) — يُحسب كل بند مرة واحدة مهما تكرر. حذف التقارير لا يغيّره. ' + (AP.fromCache ? '' : 'آخر تحديث: ' + esc(when(AP.cachedAt))) + '</div><div class="ap-prog"><i style="width:' + all.pct + '%"></i></div>';
    h += '<div class="ap-bar"><button class="' + (AP.view === 'year' ? 'on' : '') + '" onclick="AnnualPlan.setView(\'year\')">📅 سنوي</button><button class="' + (AP.view === 'month' ? 'on' : '') + '" onclick="AnnualPlan.setView(\'month\')">🗓️ شهري</button>';
    if (canWrite() && !isArchived()) h += '<button class="' + (AP.edit ? 'on' : '') + '" onclick="AnnualPlan.toggleEdit()">✏️ تحرير</button><button onclick="AnnualPlan.copyPlan()">📄 نسخ كمنهاج جديد</button>' + ((p.status === 'draft' || (p.status === 'approved' && !p.is_daily)) && healthy() ? '<button onclick="AnnualPlan.approve()">✅ ' + (p.status === 'approved' ? 'جعله المعتمد للتقرير اليومي' : 'اعتماد للتقرير اليومي') + '</button>' : '') + (p.status !== 'archived' && !p.is_daily ? '<button onclick="AnnualPlan.archive()">🗄️ أرشفة</button>' : '') + (p.status === 'archived' ? '<button onclick="AnnualPlan.unarchive()">↩️ إخراج من الأرشيف</button>' : '');
    else if (canWrite()) h += '<button onclick="AnnualPlan.copyPlan()">📄 نسخ كمنهاج جديد</button>' + (p.status === 'archived' ? '<button onclick="AnnualPlan.unarchive()">↩️ إخراج من الأرشيف</button>' : '');
    h += '</div>';
    h += '<div class="ap-info">الرموز: ▰ صيانة · ● غسل · ▲ كشف بصري · ⬡ إزالة مسببات حرائق · ◇ كشف حراري — الأخضر مع ✓ = منجز</div>';
    h += AP.view === 'year' ? yearHtml(m, admin) : monthHtml(m, admin);
    r.innerHTML = h; restoreScroll(keep);
  }

  function symBtn(it, m, admin) {
    const w = WORK[it.work] || ['?', it.work];
    return '<button class="ap-sym' + (it.done ? ' done' : '') + '" data-item="' + esc(it.item_id) + '" onclick="AnnualPlan.openItem(\'' + esc(it.item_id) + '\')" aria-label="' + esc(w[1] + (it.done ? ' — منجز' : ' — غير منجز')) + '">' + w[0] + '</button>';
  }
  function yearHtml(m, admin) {
    let h = '<div id="apGridWrap"><table id="apGrid"><thead><tr><th class="ap-c1">الخط</th><th class="ap-c2">ك.ف</th>';
    for (let i = 1; i <= 12; i++) h += '<th>' + esc(MONTHS[i - 1]) + '</th>';
    h += '</tr></thead><tbody>';
    m.rows.forEach(r => {
      const s = rowState(r);
      h += '<tr><td class="ap-c1">' + (AP.edit ? '<button class="ap-sym" onclick="AnnualPlan.rowDlg(\'' + esc(r.row_id) + '\')">⚙</button> ' : '') + esc(r.display_name) + (s !== 'linked' ? ' <span class="ap-badge">' + esc(stateShort(s)) + '</span>' : '') + '</td><td class="ap-c2">' + NUM(r.voltage_kv) + '</td>';
      for (let mo = 1; mo <= 12; mo++) {
        const its = (m.cells.get(r.row_id + '|' + mo) || []).slice().sort((a, b) => WORK_ORDER.indexOf(a.work) - WORK_ORDER.indexOf(b.work));
        h += '<td>' + its.map(i => symBtn(i, m, admin)).join('') + (AP.edit ? '<button class="ap-sym add" aria-label="إضافة" onclick="AnnualPlan.addDlg(\'' + esc(r.row_id) + '\',' + mo + ')">＋</button>' : '') + '</td>';
      }
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    if (AP.edit) h += '<div class="ap-bar"><button onclick="AnnualPlan.addRowDlg()">➕ إضافة خط للمنهاج</button><button onclick="AnnualPlan.renameDlg()">✏️ اسم المنهاج</button></div>';
    return h;
  }
  function monthHtml(m, admin) {
    const st = stats(m, AP.month, AP.vf);
    let h = '<div class="ap-bar"><select aria-label="الشهر" onchange="AnnualPlan.setMonth(this.value)">' + MONTHS.map((n, i) => '<option value="' + (i + 1) + '"' + (AP.month === i + 1 ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>';
    h += ['all', '400', '132'].map(v => '<button class="' + (AP.vf === v ? 'on' : '') + '" onclick="AnnualPlan.setVf(\'' + v + '\')">' + (v === 'all' ? 'الكل' : v + ' ك.ف') + '</button>').join('') + '</div>';
    h += '<div class="ap-info"><b>المطلوب ' + NUM(st.total) + '</b> · المنجز ' + NUM(st.done) + ' · المتبقي ' + NUM(st.left) + ' · الإنجاز ' + NUM(st.pct) + '٪</div><div class="ap-prog"><i style="width:' + st.pct + '%"></i></div><div id="apGridWrap" style="max-height:none;border:none;background:none">';
    const rows = m.rows.filter(r => (AP.vf === 'all' || r.voltage_kv === Number(AP.vf)) && (m.cells.get(r.row_id + '|' + AP.month) || []).length);
    if (!rows.length) h += '<div class="empty-state">لا بنود مخطّطة بهذا الشهر ضمن هذا التصفية</div>';
    rows.forEach(r => { const s = rowState(r), its = (m.cells.get(r.row_id + '|' + AP.month) || []).slice().sort((a, b) => WORK_ORDER.indexOf(a.work) - WORK_ORDER.indexOf(b.work)); h += '<div class="ap-mrow"><h4>' + esc(r.display_name) + ' <small>(' + NUM(r.voltage_kv) + ' ك.ف)</small>' + (s !== 'linked' ? '<span class="ap-badge">' + esc(stateShort(s)) + '</span>' : '') + (admin ? ' <button class="ap-b" onclick="AnnualPlan.editFromMonth(\'' + esc(r.row_id) + '\')">✏️ تعديل في السنوي</button>' : '') + '</h4>' + its.map(i => symBtn(i, m, admin) + ' <small>' + esc(WORK[i.work][1]) + (i.done ? ' ✓ ' + NUM(i.n_dates) + ' يوم' : '') + '</small>').join(' ') + '</div>'; });
    return h + '</div>';
  }

  /* ---------- أدوات الواجهة ---------- */
  function setView(v) { AP.view = v; render(); }
  function setMonth(v) { AP.month = Number(v); render(); }
  function setVf(v) { AP.vf = v; render(); }
  function toggleEdit() { if (!canEdit()) { if (isArchived()) toast('🗄️ المنهاج مؤرشف — للعرض فقط', 'error'); return; } AP.edit = !AP.edit; render(); }

  /* ---------- نافذة سفلية واحدة (تُغلق بزر الرجوع العام) ---------- */
  function openPanel(html) {
    ensureCss(); let ov = document.getElementById('apPanel');
    if (!ov) { ov = document.createElement('div'); ov.id = 'apPanel'; ov.className = 'modal-bg show'; ov.setAttribute('role', 'dialog'); ov.onclick = e => { if (e.target === ov) closePanel(); }; document.body.appendChild(ov); try { DLG_CLOSERS.apPanel = 'apClosePanel'; } catch (e) {} }
    ov.innerHTML = '<div class="ap-sheet">' + html + '</div>'; ov.className = 'modal-bg show';
    try { dlgScan(); } catch (e) {}
    return ov;
  }
  function closePanel() { const ov = document.getElementById('apPanel'); AP.panelRef = null; if (ov) { ov.remove(); try { dlgSync(); } catch (e) {} } }
  window.apClosePanel = closePanel;
  const find = id => (AP.data && AP.data.items || []).find(i => i.item_id === id);

  /* ---------- لوحة الرمز: نوع العمل وتواريخ الإنجاز ---------- */
  function openItem(itemId) {
    const it = find(itemId); if (!it) return; const m = model(), r = m.byRow.get(it.row_id), evs = (m.evByItem.get(itemId) || []).slice().sort((a, b) => a.done_date < b.done_date ? -1 : 1);
    AP.panelRef = itemId;
    const live = evs.filter(e => !e.voided && e.live !== false), s = rowState(r), w = WORK[it.work] || ['?', it.work], admin = canWrite();
    let h = '<h3>' + w[0] + ' ' + esc(w[1]) + ' — ' + esc(MONTHS[it.month - 1]) + '</h3><div class="ap-kv">الخط: <b>' + esc(r.display_name) + '</b> (' + NUM(r.voltage_kv) + ' ك.ف)</div>';
    h += '<div class="ap-kv">الحالة: <b>' + (it.done ? '✓ منجز' : 'غير منجز') + '</b>' + (it.done ? ' — ' + NUM(new Set(live.map(e => e.done_date)).size) + ' يوم فريد' : '') + '</div>';
    if (it.historical && !it.done) h += '<div class="ap-warn">📜 توجد أدلة تاريخية لهوية أخرى/ربط سابق لهذا البند — محفوظة للعرض لكنها لا تُحتسب إنجازاً للربط الحالي.</div>';
    if (s !== 'linked') h += '<div class="ap-warn">' + (s === 'unmapped' ? '🔗 هذا الصف غير مربوط بخط في التطبيق، فلا تُحتسب له تقارير تلقائياً.' : '⚠️ ' + esc(stateLabel(s)) + ' — لا يُحتسب تلقائياً (الغسل اليدوي فقط).') + '</div>';
    if (!isApproved()) h += '<div class="ap-warn">المنهاج غير معتمد: لا تُسجَّل إنجازات.</div>';
    h += '<div class="ap-kv"><b>تواريخ الإنجاز</b></div>';
    if (!evs.length) h += '<div class="ap-info">لا توجد تواريخ مثبتة.</div>';
    const byDay = new Map(); evs.forEach(e => { if (!byDay.has(e.done_date)) byDay.set(e.done_date, []); byDay.get(e.done_date).push(e); });
    Array.from(byDay.keys()).sort().forEach(day => {
      const list = byDay.get(day), dead = list.every(e => e.voided), hist = list.every(e => e.live === false);
      h += '<div class="ap-day' + (dead ? ' void' : '') + '"><b>' + esc(day) + '</b>' + (list.length > 1 ? ' <small>(' + NUM(list.length) + ' مصادر — يوم واحد)</small>' : '') + (hist && !dead ? ' <small>📜 تاريخي</small>' : '') + '</div>';
      list.forEach(e => {
        const rep = e.kind === 'daily_report', lbl = rep ? 'تقرير يومي' : 'إدخال يدوي';
        h += '<div class="ap-dt' + (e.voided ? ' void' : '') + '"><span>— ' + lbl + (e.line ? ' — ' + esc(e.line) : '') + (e.live === false && !e.voided ? ' (ربط/هوية سابقة)' : '') + (e.voided ? ' (مُلغى: ' + esc(e.void_reason || '') + ')' : '') + '</span><span>' +
          (rep ? '<button class="ap-b" onclick="AnnualPlan.openReport(\'' + esc(e.evidence_id) + '\')">👁️ التقرير</button>' : '') +
          (admin && !e.voided && isApproved() ? '<button class="ap-b dng" onclick="AnnualPlan.voidDlg(\'' + esc(e.evidence_id) + '\')">إلغاء</button>' : '') + '</span></div>';
      });
    });
    if (it.work === 'washing') {
      if (admin && isApproved() && healthy()) h += '<div class="ap-kv" style="margin-top:10px"><b>تسجيل غسل يدوياً</b> (لا يُستنتج من التقارير)</div><input type="date" id="apWashDate" min="' + p2(AP.data.plan.plan_year, it.month, 1) + '" max="' + p2(AP.data.plan.plan_year, it.month, lastDay(AP.data.plan.plan_year, it.month)) + '"><button class="ap-b pri" onclick="AnnualPlan.manualWash(\'' + esc(itemId) + '\')">💾 تسجيل</button>';
      else h += '<div class="ap-info">الغسل يُسجَّل يدوياً من المدير وهو متصل.</div>';
    }
    if (AP.edit && admin) h += '<div style="margin-top:8px"><button class="ap-b dng" onclick="AnnualPlan.removeItem(\'' + esc(itemId) + '\')">🗑️ إزالة هذا الرمز من المنهاج</button></div>';
    h += '<div style="margin-top:8px"><button class="ap-b" onclick="apClosePanel()">إغلاق</button></div>';
    openPanel(h);
  }
  const p2 = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const lastDay = (y, m) => new Date(y, m, 0).getDate();

  async function manualWash(itemId) {
    const el = document.getElementById('apWashDate'), v = el && el.value; if (!v) { toast('⚠️ اختر التاريخ', 'error'); return; }
    const ok = gate(); const r = await call('app_plan_manual_mark', { p_op_id: genUUID(), p_item_id: itemId, p_done_date: v }); if (!ok()) return;
    if (!(r && r.ok)) { toast('❌ ' + failText(r), 'error'); return; }
    toast(r.duplicate ? 'ℹ️ هذا التاريخ مسجّل مسبقاً' : '✅ سُجّل الغسل'); await reloadKeep(itemId);
  }
  async function reloadKeep(itemId) { const ok = guard(); const keep = snapScroll(); await loadPlan(AP.planId, ok); if (!ok()) return; render(); restoreScroll(keep); if (itemId && find(itemId)) openItem(itemId); }
  function voidDlg(evId) {
    openPanel('<h3>إلغاء إنجاز مثبت</h3><div class="ap-warn">إجراء إداري موثّق في سجل التدقيق؛ لا يحذف التقرير ولا يُمحى السجل، ويُستثنى التاريخ من العدّ.</div><input id="apVoidReason" placeholder="سبب الإلغاء (3 أحرف على الأقل)"><button class="ap-b dng" onclick="AnnualPlan.voidDo(\'' + esc(evId) + '\')">تأكيد الإلغاء</button><button class="ap-b" onclick="AnnualPlan.openItem(AnnualPlan._ref())">رجوع</button>');
  }
  async function voidDo(evId) {
    const rs = (document.getElementById('apVoidReason') || {}).value || ''; if (rs.trim().length < 3) { toast('⚠️ اكتب السبب', 'error'); return; }
    const ok = gate(); const r = await call('app_plan_evidence_void', { p_op_id: genUUID(), p_evidence_id: evId, p_reason: rs.trim() }); if (!ok()) return;
    if (!(r && r.ok)) { toast('❌ ' + failText(r), 'error'); return; } toast('✅ أُلغي وسُجّل بالتدقيق'); await reloadKeep(AP.panelRef);
  }

  /* ---------- معاينة التقرير المصدر (للقراءة فقط، عبر مسار الأرشيف المقبول) ---------- */
  async function openReport(evId) {
    const ev = (AP.data.evidence || []).find(e => e.evidence_id === evId); if (!ev) return;
    const ok = gate(), panelItem = AP.panelRef;
    if (!window.ArcUI && typeof ensureArchiveUi === 'function') { try { await ensureArchiveUi(); } catch (e) {} }
    if (!window.ArcUI) { toast('❌ تعذّر فتح المعاينة', 'error'); return; }
    const pv = ArcUI.openPreview({ title: 'تقرير ' + ev.done_date, buttons: [] });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { pv.setBody('<div class="pv-msg">📴 تفاصيل التقرير تحتاج اتصالاً. التاريخ المثبّت: <b>' + esc(ev.done_date) + '</b> (التقرير رقم ' + esc(ev.ref) + ')، والإنجاز محفوظ.</div>'); return; }
    try { if (typeof ensureDailyReportLoaded === 'function') await ensureDailyReportLoaded(); } catch (e) {}
    try {
      const res = await sbFetch('daily_reports?id=eq.' + encodeURIComponent(ev.ref) + '&select=id,report_date,rows'); if (!ok() || !pv.alive()) return;
      if (!res.ok) throw new Error('http');
      const list = await res.json(); if (!ok() || !pv.alive()) return;
      if (!list.length) { pv.setTitle('التقرير محذوف من الأرشيف'); pv.setBody('<div class="pv-msg">🗑️ <b>التقرير محذوف من الأرشيف</b><br>تاريخ الإنجاز المثبّت: ' + esc(ev.done_date) + ' — الإنجاز والعدّ محفوظان ولم يتغيّرا.</div>'); return; }
      const rep = list[0], rows = Array.isArray(rep.rows) ? rep.rows : [], mine = rows.find(x => x && String(x.line_name || '').trim() === String(ev.line || '').trim());
      const flagOf = { thermal: 'thermal', visual: 'visual', fire_removal: 'fire_removal' }[ev.work];
      const diff = rep.report_date !== ev.done_date || !mine || (flagOf ? mine[flagOf] !== true : !(mine.sched_no_outage === true || mine.sched_outage === true));
      pv.setTitle('معاينة للقراءة فقط — ' + rep.report_date);
      pv.setBody((diff ? '<div class="pv-card" style="border:1px solid #F6E05E">⚠️ التقرير بصيغته الحالية <b>يختلف</b> عمّا كان وقت تثبيت الإنجاز (تاريخ/خط/نشاط). الإنجاز المثبّت يبقى كما هو حتى يلغيه المدير صراحةً.</div>' : '') + (typeof drPreviewHtml === 'function' ? drPreviewHtml(rep) : ''));
    } catch (e) { if (ok() && pv.alive()) pv.setBody('<div class="pv-msg">📴 تعذّر تحميل التقرير (لا اتصال). التاريخ المثبّت: <b>' + esc(ev.done_date) + '</b>، والإنجاز محفوظ.</div>'); }
  }

  /* ---------- كتابة ---------- */
  const REVIEW_OPS = new Set(['remove_row', 'set_rule', 'set_link', 'ack_link', 'remove_link', 'set_voltage']);
  async function save(ops, review) {
    if (!canWrite()) { toast('⚠️ التحرير للمدير ومتصلاً فقط', 'error'); return false; }
    const ok = gate(), r = await call('app_plan_save', { p_op_id: genUUID(), p_plan_id: AP.planId, p_expected_rev: AP.data.plan.rev, p_ops: ops }); if (!ok()) return false;
    if (r && r.code === 'row_has_evidence' && !review) {
      const why = (typeof prompt === 'function') ? prompt('هذا الصف له إنجازات مثبتة. التغيير لا ينقل الإنجاز ولا يمحوه (الأدلة القديمة تبقى تاريخية). اكتب سبب المراجعة (5 أحرف على الأقل) أو اتركه فارغاً للإلغاء:') : null;
      if (why && why.trim().length >= 5) return save(ops.map(o => REVIEW_OPS.has(o.op) ? Object.assign({}, o, { review_reason: why.trim() }) : o), why.trim());
      toast('تم الإلغاء — لم يتغير شيء'); return false;
    }
    if (!(r && r.ok)) { toast('❌ ' + failText(r), 'error'); if (r && r.code === 'conflict') await reloadKeep(null); return false; }
    await reloadKeep(null); return true;
  }
  async function removeItem(id) { if (await save([{ op: 'remove_item', item_id: id }])) { closePanel(); toast('✅ أُزيل الرمز (الإنجازات المثبتة تبقى محفوظة)'); } }
  function addDlg(rowId, mo) {
    const have = new Set((AP.data.items || []).filter(i => i.row_id === rowId && i.month === mo).map(i => i.work));
    const opts = WORK_ORDER.filter(w => !have.has(w));
    openPanel('<h3>إضافة رمز — ' + esc(MONTHS[mo - 1]) + '</h3>' + (opts.length ? opts.map(w => '<button class="ap-b" onclick="AnnualPlan.addDo(\'' + esc(rowId) + '\',' + mo + ',\'' + w + '\')">' + WORK[w][0] + ' ' + esc(WORK[w][1]) + '</button>').join('') : '<div class="ap-info">كل الأنواع مضافة بهذا الشهر.</div>') + '<div><button class="ap-b" onclick="apClosePanel()">إغلاق</button></div>');
  }
  async function addDo(rowId, mo, w) { if (await save([{ op: 'add_item', row_id: rowId, month: mo, work: w }])) closePanel(); }
  function addRowDlg() {
    openPanel('<h3>إضافة خط للمنهاج</h3><div class="ap-info">الاسم للعرض فقط ولا ينشئ خطاً حقيقياً ولا يغيّر أي بيانات تشغيلية. الربط بخط التطبيق خطوة منفصلة صريحة.</div><input id="apNewName" placeholder="اسم الخط في المنهاج"><select id="apNewKv"><option value="132">132 ك.ف</option><option value="400">400 ك.ف</option></select><button class="ap-b pri" onclick="AnnualPlan.addRowDo()">إضافة</button><button class="ap-b" onclick="apClosePanel()">إلغاء</button>');
  }
  async function addRowDo() { const n = (document.getElementById('apNewName') || {}).value || '', k = Number((document.getElementById('apNewKv') || {}).value); if (!n.trim()) { toast('⚠️ اكتب الاسم', 'error'); return; } if (await save([{ op: 'add_row', display_name: n.trim(), voltage_kv: k }])) closePanel(); }
  function renameDlg() { openPanel('<h3>اسم المنهاج</h3><input id="apPlanName" value="' + esc(AP.data.plan.name) + '"><button class="ap-b pri" onclick="AnnualPlan.renameDo()">حفظ</button><button class="ap-b" onclick="apClosePanel()">إلغاء</button>'); }
  async function renameDo() { const n = (document.getElementById('apPlanName') || {}).value || ''; if (!n.trim()) return; if (await save([{ op: 'rename_plan', name: n.trim() }])) closePanel(); }

  /* ---------- نافذة الصف: تسمية/جهد/ترتيب/إزالة + الربط الصريح ---------- */
  function appLines() { const a = (typeof linesInfoCache !== 'undefined' && Array.isArray(linesInfoCache)) ? linesInfoCache : []; return a.map(l => ({ name: l.name, voltage: l.voltage })).filter(l => l.name); }
  function rowDlg(rowId, q) {
    const m = model(), r = m.byRow.get(rowId); if (!r) return; AP.panelRef = null; AP._row = rowId;
    const links = r.links || [], s = rowState(r), taken = new Set(), evN = r.has_evidence;
    (AP.data.rows || []).forEach(x => (x.links || []).forEach(l => taken.add(l.app_line_name)));
    const needle = (q || '').trim(), all = appLines().filter(l => !taken.has(l.name) && (!needle || l.name.indexOf(needle) >= 0 || lineQueryMatch(l.name, needle)));
    const okV = all.filter(l => Number(l.voltage) === r.voltage_kv).slice(0, 40), badV = all.filter(l => Number(l.voltage) !== r.voltage_kv).slice(0, 8);
    let h = '<h3>⚙ ' + esc(r.display_name) + '</h3><div class="ap-kv">الاسم الأصلي بالمنهاج (للمراجعة): <b>' + esc(r.source_label) + '</b> — ' + NUM(r.voltage_kv) + ' ك.ف' + (r.composite ? ' <span class="ap-badge">اسم مجمّع</span>' : '') + '</div><div class="ap-kv">حالة الربط: <b>' + esc(stateLabel(s)) + '</b></div>';
    if (evN) h += '<div class="ap-warn">🔒 لهذا الصف إنجازات مثبتة: أي تغيير في الربط/القاعدة/الإقرار يطلب سبب مراجعة ويُسجَّل، ولا ينقل الأخضر إلى هوية جديدة ولا يمحو الأدلة.</div>';
    h += '<input id="apRowName" value="' + esc(r.display_name) + '"><select id="apRowKv"><option value="132"' + (r.voltage_kv === 132 ? ' selected' : '') + '>132 ك.ف</option><option value="400"' + (r.voltage_kv === 400 ? ' selected' : '') + '>400 ك.ف</option></select><button class="ap-b pri" onclick="AnnualPlan.rowSave()">💾 حفظ الاسم والجهد</button>';
    h += '<button class="ap-b" onclick="AnnualPlan.rowMove(-1)">⬆️</button><button class="ap-b" onclick="AnnualPlan.rowMove(1)">⬇️</button><button class="ap-b dng" onclick="AnnualPlan.rowRemove()">🗑️ إزالة الصف</button>';
    h += '<h3 style="margin-top:12px">🔗 الربط بخطوط التطبيق (صريح — الاسم يطابق الكتالوج حرفياً)</h3><div class="ap-info">تغيير اسم العرض لا يغيّر الربط. الربط يُتحقق منه في الخادم: الاسم في الكتالوج + الجهد، بلا مطابقة تقريبية.</div>';
    links.forEach(l => { const bad = l.check && l.check !== 'ok'; h += '<div class="ap-dt"><span>' + esc(l.app_line_name) + (bad ? ' <small>⚠️ ' + esc(l.check === 'missing' ? 'غير موجود بالكتالوج' : l.check === 'duplicate' ? 'مكرر بالكتالوج' : l.check === 'voltage_mismatch' ? 'جهد مختلف' : l.check) + '</small>' : '') + '</span><button class="ap-b dng" onclick="AnnualPlan.unlink(\'' + esc(l.link_id) + '\')">فكّ</button></div>'; });
    if (links.length > 1) h += '<div class="ap-warn">صف بدائرتين أو أكثر: اختر قاعدة الإنجاز قبل أي احتساب تلقائي.</div><select id="apRule"><option value="">— لم تُحدَّد —</option><option value="any"' + (r.completion_rule === 'any' ? ' selected' : '') + '>أيّ دائرة تكفي</option><option value="all"' + (r.completion_rule === 'all' ? ' selected' : '') + '>كل الدوائر المربوطة مطلوبة</option></select><button class="ap-b pri" onclick="AnnualPlan.ruleSave()">حفظ القاعدة</button>';
    if (r.composite) h += '<div class="ap-info">🔌 خط مزدوج الدائرة: كشف واحد (بصري/حراري) على اسم الخط يُحتسب إنجازاً واحداً للصف دون تسجيل مستقل لكل دائرة — بيانات الدائرتين تبقى مستقلة في حالة الخطوط.</div>';
    h += '<input id="apLinkQ" placeholder="ابحث باسم خط التطبيق" value="' + esc(needle) + '" oninput="AnnualPlan.rowDlg(\'' + esc(rowId) + '\',this.value)">';
    h += okV.map(l => '<div class="ap-dt"><span>' + esc(l.name) + ' <small>(' + NUM(l.voltage) + ' ك.ف)</small></span><button class="ap-b" onclick="AnnualPlan.linkDo(this.dataset.n)" data-n="' + esc(l.name) + '">ربط</button></div>').join('') || '<div class="ap-info">لا خطوط بنفس الجهد مطابقة للبحث.</div>';
    if (badV.length) h += '<div class="ap-info">بجهد مختلف (لا يمكن ربطها بهذا الصف — غيّر جهد الصف إن كان خاطئاً أولاً):</div>' + badV.map(l => '<div class="ap-dt dim"><span>' + esc(l.name) + ' <small>(' + NUM(l.voltage) + ' ك.ف)</small></span></div>').join('');
    h += '<div><button class="ap-b" onclick="apClosePanel()">إغلاق</button></div>';
    const ov = openPanel(h); if (needle) { const i = ov.querySelector('#apLinkQ'); if (i) { i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (e) {} } }
  }
  async function ackDo() { const id = curRow(), why = ((document.getElementById('apAckWhy') || {}).value || '').trim(); if (why.length < 5) { toast('⚠️ اكتب سبب الإقرار (5 أحرف على الأقل)', 'error'); return; } if (await save([{ op: 'ack_link', row_id: id, reason: why }])) rowDlg(id); }
  function editFromMonth(rowId) { if (!canEdit()) return; const y = window.scrollY; AP.view = 'year'; AP.edit = true; render(); const t = document.querySelector('#apGrid [onclick*="' + rowId + '"]'); try { if (t) t.scrollIntoView({ block: 'center' }); else window.scrollTo(0, y); } catch (e) {} rowDlg(rowId); }
  const curRow = () => AP._row;
  async function rowSave() { const n = (document.getElementById('apRowName') || {}).value || '', k = Number((document.getElementById('apRowKv') || {}).value); if (!n.trim()) return; const id = curRow(); const cur = model().byRow.get(id), ops = [{ op: 'rename_row', row_id: id, display_name: n.trim() }]; if (cur && cur.voltage_kv !== k) ops.push({ op: 'set_voltage', row_id: id, voltage_kv: k }); if (await save(ops)) rowDlg(id); }
  async function rowMove(d) { const id = curRow(), r = model().byRow.get(id); if (!r) return; const to = Math.max(1, Math.min(AP.data.rows.length, r.row_no + d)); if (to === r.row_no) return; if (await save([{ op: 'move_row', row_id: id, to_pos: to }])) rowDlg(id); }
  async function rowRemove() { const id = curRow(); if (!confirm('إزالة هذا الصف من المنهاج؟ لا يمس أي خط أو كشف أو تقرير، والإنجازات المثبتة تبقى محفوظة.')) return; if (await save([{ op: 'remove_row', row_id: id }])) closePanel(); }
  async function linkDo(name) { const id = curRow(); if (!name) return; if (await save([{ op: 'set_link', row_id: id, app_line_name: name }])) rowDlg(id); }
  async function unlink(linkId) { const id = curRow(); if (await save([{ op: 'remove_link', link_id: linkId }])) rowDlg(id); }
  async function ruleSave() { const id = curRow(), v = (document.getElementById('apRule') || {}).value || ''; if (!v) { toast('⚠️ اختر القاعدة', 'error'); return; } if (await save([{ op: 'set_rule', row_id: id, rule: v }])) rowDlg(id); }

  /* ---------- نسخ / اعتماد / أرشفة ---------- */
  function copyPlan() { const y = (AP.data.plan.plan_year || new Date().getFullYear()) + 1; openPanel('<h3>نسخ كمنهاج جديد</h3><div class="ap-info">يُنسخ الهيكل والرموز والربط المراجَع فقط — بلا تواريخ إنجاز ولا أخضر. لا يمس الخطوط ولا الكشوفات ولا التقارير.</div><input id="apCpName" value="منهاج ' + y + '"><input id="apCpYear" type="number" inputmode="numeric" value="' + y + '"><button class="ap-b pri" onclick="AnnualPlan.copyDo()">نسخ</button><button class="ap-b" onclick="apClosePanel()">إلغاء</button>'); }
  async function copyDo() {
    const n = ((document.getElementById('apCpName') || {}).value || '').trim(), y = Number((document.getElementById('apCpYear') || {}).value); if (!n || !(y >= 2020 && y <= 2100)) { toast('⚠️ الاسم والسنة', 'error'); return; }
    const ok = gate(), r = await call('app_plan_copy', { p_op_id: genUUID(), p_plan_id: AP.planId, p_new_year: y, p_new_name: n }); if (!ok()) return;
    if (!(r && r.ok)) { toast('❌ ' + failText(r), 'error'); return; } closePanel(); toast('✅ أُنشئت مسودة جديدة'); AP.planId = r.plan_id; await refresh();
  }
  async function approve() {
    if (!canWrite()) return; if (!confirm('اعتماد هذا المنهاج للتقرير اليومي؟ تُحتسب منه التقارير المحفوظة بعد الاعتماد فقط ولا تُعاد التقارير القديمة تلقائياً.')) return;
    const ok = gate(), a = { p_op_id: genUUID(), p_plan_id: AP.planId, p_expected_rev: AP.data.plan.rev };
    let r = await call('app_plan_approve', a); if (!ok()) return;
    if (r && r.code === 'another_approved') { if (!confirm('يوجد منهاج آخر معتمد لنفس السنة. استبداله؟ (لا تُحذف إنجازاته ويبقى محفوظاً)')) return; r = await call('app_plan_approve', Object.assign({}, a, { p_op_id: genUUID(), p_replace: true })); if (!ok()) return; }
    if (!(r && r.ok)) { toast('❌ ' + failText(r), 'error'); if (r && r.code === 'conflict') await refresh(); return; }
    toast('✅ اعتُمد للتقرير اليومي'); await refresh();
  }
  async function setStatus(st, msg) {
    if (!canWrite() || !confirm(msg)) return; const ok = gate();
    const r = await call('app_plan_set_status', { p_op_id: genUUID(), p_plan_id: AP.planId, p_expected_rev: AP.data.plan.rev, p_status: st }); if (!ok()) return;
    if (!(r && r.ok)) { toast('❌ ' + failText(r), 'error'); return; } await refresh();
  }
  const archive = () => setStatus('archived', 'أرشفة هذا المنهاج؟ لا يُحذف شيء ولا الإنجازات.');
  const unarchive = () => setStatus('draft', 'إخراجه من الأرشيف كمسودة؟');

  /* ---------- نقاط الدخول والرجوع ---------- */
  window.AnnualPlan = { open, refresh, switchPlan, setView, setMonth, setVf, toggleEdit, openItem, manualWash, voidDlg, voidDo, openReport, removeItem, addDlg, addDo, addRowDlg, addRowDo, renameDlg, renameDo, rowDlg, rowSave, rowMove, rowRemove, linkDo, unlink, ruleSave, ackDo, editFromMonth, copyPlan, copyDo, approve, archive, unarchive, purge, reset: resetState, _ref: () => AP.panelRef, _state: AP };
})();
