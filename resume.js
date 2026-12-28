/* resume.js — N25R59a UX-RESUME-01: استعادة الشاشة والمسودات بعد مغادرة التطبيق/إعادة التحميل (iOS).
   - حفظ محلي فقط (localStorage) بمفتاح لكل حساب: resume_v1:<uid>. لا خادم، لا ترقيم، لا إرسال تلقائي.
   - المزوّدون: المذكرة · التقرير اليومي · كشف البرج (جديد/تعديل) · المعالجة · الكشف الحراري · ورقة الواجب.
   - كل عملية استعادة/فحص مرتبطة بسياق (uid + رمز الجلسة + الدور + جيل + _csAuthGen)؛ أي تبديل يُبطلها فلا تُكتب نتيجة قديمة.
   - المسودة «متّسخة» فقط إن اختلفت بصمتها عن خط الأساس (آخر حفظ متحقَّق/فتح السجل)؛ لا تُمسح إلا بحفظ متحقَّق أو تجاهل صريح.
   - البصمة (S.last) لا تُحدَّث إلا بعد كتابة ناجحة مقروءة؛ الفشل (Quota) يُعاد تلقائياً. */
(function () {
  'use strict';
  var PFX = 'resume_v1:', NAV_MAX_AGE = 24 * 3600 * 1000;
  var NAV_ONLY = ['services', 'form', 'forms'];
  var S = { armed: false, restoring: false, timer: null, last: '', warned: false, gen: 0, own: null, base: {} };
  var P = {};

  // ---------- سياق الحساب ----------
  function uid() { try { return (typeof currentUser !== 'undefined' && currentUser && currentUser.id != null) ? String(currentUser.id) : null; } catch (e) { return null; } }
  function role() { try { return currentUser ? String(currentUser.role) : ''; } catch (e) { return ''; } }
  function tok() { try { return (typeof CS_AUTH !== 'undefined' && CS_AUTH) ? CS_AUTH.token : null; } catch (e) { return null; } }
  function au() { try { return typeof _csAuthGen !== 'undefined' ? _csAuthGen : 0; } catch (e) { return 0; } }
  function ctx() { return { u: uid(), tok: tok(), role: role(), gen: S.gen, au: au() }; }
  function valid(c) { return !!c && !!c.u && uid() === c.u && tok() === c.tok && !!c.tok && role() === c.role && S.gen === c.gen && au() === c.au; }
  function accountChanged() { S.gen++; S.armed = false; S.own = null; S.last = ''; S.base = {}; clearTimeout(S.timer); }

  // ---------- تخزين ----------
  function key(u) { return PFX + u; }
  function load(u) { try { var j = JSON.parse(localStorage.getItem(key(u)) || 'null'); if (j && j.v === 1 && String(j.uid) === String(u) && j.drafts) return j; } catch (e) {} return null; }
  function store(u, o, detached) {      // true فقط بعد كتابة ناجحة مقروءة مطابقة (الكتابة لمفتاح حساب آخر غير الحالي ممنوعة إلا بمسح مسودة محفوظة لصاحبها: detached)
    if (!detached && uid() !== String(u)) return false;
    try {
      o.v = 1; o.uid = String(u); o.ts = Date.now(); var s = JSON.stringify(o);
      localStorage.setItem(key(u), s);
      if (localStorage.getItem(key(u)) !== s) throw new Error('verify');
      S.warned = false; return true;
    } catch (e) { if (!S.warned) { S.warned = true; try { showToast('⚠️ تعذّر حفظ المسودة على الجهاز (المساحة ممتلئة) — سيُعاد المحاولة؛ احفظ عملك الآن', 'error'); } catch (x) {} } return false; }
  }
  function hash(s) { s = String(s); var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h >>> 0); }
  function sigOf(o) {      // البصمة للمحتوى فقط: base/id يتغيّران بعد الحفظ نفسه (معرّف جديد/مسح خط الأساس) ولا تعنيان تعديلاً من المستخدم
    if (o && typeof o === 'object' && !Array.isArray(o)) { var c = {}; Object.keys(o).forEach(function (k) { if (k !== 'base' && k !== 'id') c[k] = o[k]; }); o = c; }
    return hash(JSON.stringify(o));
  }
  function el(id) { return document.getElementById(id); }
  function shown(id) { var e = el(id); return !!e && e.style.display !== 'none' && e.offsetParent !== null; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function until(fn, ms, ok) { for (var t = 0; t < ms; t += 100) { if (ok && !ok()) return false; try { if (fn()) return true; } catch (e) {} await sleep(100); } return false; }
  function activePage() { var a = document.querySelector('.page.active'); return a ? a.id.replace('page-', '') : null; }
  function fieldsOf(root, filter) {
    var o = {}; if (!root) return o;
    root.querySelectorAll('input,select,textarea').forEach(function (f) { if (!f.id || (filter && !filter(f.id)) || /^(file|password|button|submit)$/.test(f.type)) return; o[f.id] = (f.type === 'checkbox' || f.type === 'radio') ? !!f.checked : f.value; });
    return o;
  }
  function applyFields(m) {
    Object.keys(m || {}).forEach(function (id) { var f = el(id); if (!f) return; var v = m[id];
      if (f.type === 'checkbox' || f.type === 'radio') f.checked = !!v;
      else if (f.tagName === 'SELECT') { if ([].some.call(f.options, function (o) { return o.value === v; })) f.value = v; }
      else f.value = v; });
  }

  // ---------- المزوّدون ----------
  P.memo = {
    cur: function () {
      if (typeof memoState === 'undefined' || !memoState || typeof memoSig !== 'function' || memoSig() === memoCleanSig) return null;   // أي حقل/جدول/مرفق/نص مختلف عن آخر حفظ
      memoState.from = memoVal('memo_from');
      return { st: JSON.parse(JSON.stringify(memoState)), orig: memoOrig || null, id: editingMemoId, off: memoOfficialNumber, offY: memoOfficialYear,
        num: memoVal('memo_number'), date: memoVal('memo_date'), to: memoVal('memo_to'), base: (window.__memoBase && String(window.__memoBase.id) === String(editingMemoId)) ? window.__memoBase.h : null };
    },
    allowed: function () { return typeof memoCanEdit === 'function' ? memoCanEdit() : (role() === 'admin' || role() === 'supervisor'); },
    baseOf: function () { return window.__memoBase || null; }, rebase: function (h) { if (window.__memoBase) window.__memoBase.h = h; },
    live: async function (d) {
      var id = d.id != null ? d.id : (window.__memoBase && window.__memoBase.id); if (id == null || (typeof docqIsLocal === 'function' && docqIsLocal(id))) return null;
      var r = await sbFetch('memos?id=eq.' + encodeURIComponent(id) + '&select=*'); if (!r.ok) return null; var j = await r.json();
      return Array.isArray(j) && j.length ? hash(JSON.stringify(j[0])) : 'missing';
    },
    apply: async function (d, ok) {
      await ensureMemoLoaded(); if (!ok()) return false; showPage('memo'); showMemoHome();
      _memoStash = { st: d.st, orig: d.orig || null, id: d.id, off: d.off, offY: d.offY, num: d.num, date: d.date, to: d.to, scope: memoScope() };
      await showMemoNew(); if (d.base && d.id != null) window.__memoBase = { id: d.id, h: d.base };
      return ok();
    }
  };
  P.dr = {
    cur: function () {
      if (typeof dailyReportRows === 'undefined' || !dailyReportRows.length) return null;
      try { syncDailyReportRowsFromDOM(); } catch (e) {}
      return { rows: JSON.parse(JSON.stringify(dailyReportRows)), date: el('dr_date') ? el('dr_date').value : '', id: editingDailyReportId, base: (window.__drBase && String(window.__drBase.id) === String(editingDailyReportId)) ? window.__drBase.h : null };
    },
    allowed: function () { return typeof drCanEdit === 'function' ? drCanEdit() : (role() === 'admin' || role() === 'supervisor'); },
    baseOf: function () { return window.__drBase || null; }, rebase: function (h) { if (window.__drBase) window.__drBase.h = h; },
    live: async function (d) {
      var id = d.id != null ? d.id : (window.__drBase && window.__drBase.id); if (id == null) return null;
      var r = await sbFetch('daily_reports?id=eq.' + encodeURIComponent(id) + '&select=report_date,rows'); if (!r.ok) return null; var j = await r.json();
      return Array.isArray(j) && j.length ? hash(JSON.stringify([j[0].report_date, j[0].rows])) : 'missing';
    },
    apply: async function (d, ok) {
      await ensureDailyReportLoaded(); if (!ok()) return false; showPage('dailyReport'); showDailyReportHome();
      editingDailyReportId = d.id == null ? null : d.id; _drFromArchive = false;
      el('dr_date').value = d.date || '';
      dailyReportRows = JSON.parse(JSON.stringify(d.rows));
      renderDailyReportRows(); populateAddLineSelect();
      el('dailyReportActions').style.display = 'flex'; el('dailyReportSaveBar').style.display = 'flex';
      var sb = el('dr_share_btn'); if (sb) sb.style.display = (navigator.canShare && navigator.share) ? '' : 'none';
      if (d.id != null && d.base) window.__drBase = { id: d.id, h: d.base };
      return true;
    }
  };
  P.insp = {
    cur: function () {
      var m = el('towerInspectionModal'); if (!m || !m.classList.contains('show') || typeof getFormData !== 'function') return null;
      if (typeof editingPendingInspectionIndex !== 'undefined' && editingPendingInspectionIndex != null) return null;   // كشف معلّق محفوظ أصلاً بطابور الجهاز
      var d = getFormData(); if (!d || !d.line_name || !d.tower_number) return null;
      var eid = (typeof editId !== 'undefined' && editId) ? editId : null;
      var bl = (typeof _opsBaseline !== 'undefined') ? _opsBaseline : null;
      var okbl = !!bl && bl.line === d.line_name && String(bl.tower) === String(d.tower_number);
      var ib = (eid && window.__inspBase && String(window.__inspBase.id) === String(eid)) ? window.__inspBase : null;
      var idn = okbl && bl.ident && !bl.ident.blocked ? bl.ident : null;
      return { editId: eid, line: d.line_name, tower: String(d.tower_number), data: d, base: ib ? ib.h : null,
        tid: idn ? String(idn.tower_id) : (ib && ib.tid ? String(ib.tid) : null), rev: idn ? idn.topology_rev : null,        // هوية البرج الدائمة وقت الكتابة
        bl: okbl ? { mode: bl.mode, vals: bl.vals, inherited: bl.inherited } : null,                                          // ما كان معروضاً/موروثاً عند الفتح (الأقسام المرصودة)
        pf: (typeof _prefillState !== 'undefined' && _prefillState) ? _prefillState.state : null };
    },
    allowed: function () { return !!role() && role() !== 'readonly'; },
    strict: true,      // تعذّر التحقق online ليس نجاحاً
    baseOf: function () { return window.__inspBase || null; }, rebase: function (h) { if (window.__inspBase) window.__inspBase.h = h; },
    verify: async function (b) {        // هوية البرج الدائمة: لا حفظ/تطبيق على برج مختلف (لا تُتجاوز ضوابط الحفظ القائمة)
      if (!b || !b.line || b.tower == null) return null;
      var cur = null; try { cur = csIdentSnap(b.line, b.tower); } catch (e) { cur = null; }
      if (b.tid && (!cur || (!cur.blocked && !cur.tower_id)) && navigator.onLine !== false) return { block: '⛔ تعذّر التحقق من هوية البرج الدائمة الآن (الخريطة غير محمّلة) — لم يُحفظ. حدّث الصفحة ثم أعد المحاولة؛ حقولك محفوظة' };
      if (cur && cur.blocked) return { block: '⛔ هوية هذا البرج غير محسومة الآن (تعارض ترقيم) — لا يمكن حفظ/تطبيق المسودة. حدّث الخريطة ثم أعد المحاولة' };
      if (b.tid && cur && cur.tower_id && String(cur.tower_id) !== String(b.tid)) return { block: '⛔ هذا الرقم صار لبرج آخر (تغيّر ترقيم الخط) — لم تُطبَّق المسودة/لم يُحفظ؛ حقولك محفوظة' };
      return null;
    },
    live: async function (d) {          // نسخة السجل المحدد بمعرّفه (لا آخر سجل للبرج)
      var id = d.editId != null ? d.editId : d.id; if (id == null) return null;
      var r = await sbFetch('inspections?select=id,updated_at,created_at&id=eq.' + encodeURIComponent(id)); if (!r.ok) return null; var j = await r.json();
      return Array.isArray(j) && j.length ? String(j[0].updated_at || j[0].created_at || '') : 'missing';      // نسخة السجل = رمز الإصدار نفسه الذي عُرض (updated_at)
    },
    apply: async function (d, ok) {
      showPage('form');
      var has = false; try { has = (getLineTowers(d.line) || []).some(function (t) { return String(t.num) === String(d.tower); }); } catch (e) {}
      if (!has) return false;
      try { switchToLineTab(d.line); } catch (e) {}
      await until(function () { return currentGridLine === d.line; }, 3000, ok); if (!ok()) return false;
      try { if (typeof featLoadModule === 'function') await featLoadModule('insp'); } catch (e) {} if (!ok()) return false;      // وحدة الكشف كسولة
      var v = await P.insp.verify({ line: d.line, tower: d.tower, tid: d.tid }); if (!ok()) return false;
      if (v && v.block) { try { showToast(v.block, 'error'); } catch (e) {} return false; }
      if (d.editId) {      // تعديل سجل محفوظ: يُفتح بنفس مسار التعديل لكن بقيم المسودة
        invalidatePrefill(); editId = d.editId; setFormData(d.data);
        el('formTitle').textContent = '✏️ تعديل السجل'; el('saveBtn').textContent = '💾 حفظ التعديل'; el('cancelEditBtn').style.display = 'inline-block';
        el('modalTowerTitle').textContent = '🗼 برج رقم ' + d.tower; el('towerInspectionModal').classList.add('show');
        window.__inspBase = { id: d.editId, h: d.base || '', line: d.line, tower: d.tower, tid: d.tid || null };
        return true;
      }
      // كشف جديد: يُفتح بالمسار العادي وتستقر تهيئته من آخر كشف (prefill) وهويته قبل تطبيق الحقول؛ لا invalidatePrefill ولا تجاوز لحجب الحفظ
      await openTowerModal(d.line, d.tower);
      if (!(await until(function () { return el('towerInspectionModal').classList.contains('show'); }, 4000, ok))) return false;
      if (!(await until(function () { var s = _prefillState && _prefillState.state; return s && s !== 'loading' && s !== 'idle'; }, 15000, ok))) return false;
      await sleep(150); if (!ok()) return false;
      var bl = _opsBaseline, idn = bl && bl.line === d.line && String(bl.tower) === String(d.tower) ? bl.ident : null;
      if (d.tid && (!idn || idn.blocked || String(idn.tower_id) !== String(d.tid))) {
        try { closeTowerInspectionModal(); showToast('⛔ المسودة تخص برجاً آخر أو هويته غير مثبتة الآن — لم تُطبَّق (محفوظة)', 'error'); } catch (e) {} return false;
      }
      if (d.bl && bl && bl.vals) {          // تغيّرت حالة البرج منذ كتابة المسودة؟
        var diff = Object.keys(d.bl.vals).filter(function (k) { return d.bl.vals[k] !== bl.vals[k]; });
        if (diff.length && !confirm('⚠️ حالة هذا البرج على الخادم تغيّرت منذ كتابة مسودتك (' + diff.length + ' قسم/أقسام).\n\nموافق = تطبيق مسودتك (الأقسام التي لم تلمسها لا تُرسَل)\nإلغاء = تجاهل المسودة نهائياً')) { try { closeTowerInspectionModal(); } catch (e) {} return 'discard'; }
        if (!ok()) return false;
      }
      setFormData(d.data);
      if (d.bl && bl) { bl.vals = d.bl.vals; bl.inherited = d.bl.inherited; bl.mode = d.bl.mode; }   // الأقسام الموروثة غير الملموسة تبقى «موروثة» لا «مُعدَّلة»
      try { _prefillUserEdited = true; } catch (e) {}
      return true;
    }
  };
  P.treat = {
    cur: function () {
      if (typeof currentTreatRecord === 'undefined' || !currentTreatRecord || !shown('treatItemsCard')) return null;
      var sev = {}; document.querySelectorAll('#treatSeverityPrompts select').forEach(function (s) { if (s.id) sev[s.id] = s.value; });
      return { line: el('treatLine').value, tower: el('treatTower').value, rid: currentTreatRecord.id,
        ins: treatInsulatorState, ins2: treatInsulatorState2, cyc: treatCycleState, cyc2: treatCycleState2, ct: treatChainTypes, ct2: treatChainTypes2,
        log: chainReplacementLog, other: otherDepTreatState, sev: sev, basis: (typeof _treatBasis !== 'undefined') ? _treatBasis : null };
    },
    allowed: function () { return !!role() && role() !== 'readonly'; },
    apply: async function (d, ok) {
      showPage('departures'); await sleep(150);
      var btn = [].slice.call(document.querySelectorAll('.dep-tab')).filter(function (b) { return /'treat'/.test(b.getAttribute('onclick') || ''); })[0]; if (!btn) return false;
      switchDepTab('treat', btn);
      var sel = el('treatLine');
      if (!(await until(function () { return sel.options.length > 1; }, 8000, ok))) return false;
      if (![].some.call(sel.options, function (o) { return o.value === d.line; })) return false;
      sel.value = d.line; onTreatLineChange();
      var ts = el('treatTower');
      if (!(await until(function () { return [].some.call(ts.options, function (o) { return o.value === d.tower; }); }, 10000, ok))) return false;
      ts.value = d.tower; await onTreatTowerChange(); if (!ok()) return false;
      if (!currentTreatRecord || !shown('treatItemsCard')) return false;
      if (String(currentTreatRecord.id) !== String(d.rid) || (d.basis && _treatBasis && !_treatBasisSame(d.basis, _treatBasis))) {
        if (!confirm('⚠️ حالة البرج على الخادم تغيّرت بعد كتابة مسودة المعالجة.\n\nموافق = تطبيق مسودتك فوق الحالة الأحدث\nإلغاء = تجاهل المسودة نهائياً')) { P.treat._discard = true; return 'discard'; }
        if (!ok()) return false;
      }
      treatInsulatorState = JSON.parse(JSON.stringify(d.ins)); treatInsulatorState2 = JSON.parse(JSON.stringify(d.ins2));
      treatCycleState = JSON.parse(JSON.stringify(d.cyc)); treatCycleState2 = JSON.parse(JSON.stringify(d.cyc2));
      treatChainTypes = JSON.parse(JSON.stringify(d.ct)); treatChainTypes2 = JSON.parse(JSON.stringify(d.ct2));
      chainReplacementLog = JSON.parse(JSON.stringify(d.log || []));
      otherDepTreatState = {};
      var r = currentTreatRecord;
      if (el('treatPhasesWrap')) buildTreatInsulatorUI(r.voltage || 132, r.tower_type || '', r.line_name || '', 1);
      if (el('treatPhasesWrap2')) buildTreatInsulatorUI(r.voltage || 132, r.tower_type || '', r.line_name || '', 2);
      document.querySelectorAll('#treatItemsBody button[data-key]').forEach(function (b) { var k = b.dataset.key; if (d.other && k in d.other && (b.dataset.treated === 'true') !== !!d.other[k]) toggleOtherDep(k, b); });
      return true;
    }
  };
  P.th = {
    cur: function () {
      var v = el('thermalNewView'); if (!v || v.style.display === 'none' || v.offsetParent === null) return null;
      var f = fieldsOf(v), line = (typeof currentThermalLine !== 'undefined') ? currentThermalLine : null;
      var sess = (line && typeof activeThermalSessions !== 'undefined') ? activeThermalSessions[line] : null;
      return { f: f, line: line, sess: sess ? JSON.parse(JSON.stringify(sess)) : null };
    },
    isEmpty: function (c) { return !Object.keys(c.f).some(function (k) { return k !== 'th_date' && k !== 'th_line_name' && c.f[k] !== '' && c.f[k] !== false; }); },
    allowed: function () { return !!role() && role() !== 'readonly'; },
    apply: async function (d, ok) {
      showPage('thermal'); showThermalNew();
      if (!(await until(function () { return el('th_point') && typeof switchToThermalTab === 'function'; }, 8000, ok))) return false;
      if (d.line && d.sess) {
        if (!activeThermalSessions[d.line]) { activeThermalSessions[d.line] = d.sess; try { persistThermalSessions(); } catch (e) {} }
        switchToThermalTab(d.line); await sleep(200); if (!ok()) return false;
      } else { applyFields({ th_line_name: d.f.th_line_name, th_date: d.f.th_date, th_ambient: d.f.th_ambient }); }
      if (d.f.th_point) { applyFields({ th_point: d.f.th_point }); try { onThermalPointChange(); } catch (e) {} await sleep(500); if (!ok()) return false; }
      applyFields(d.f);
      return true;
    }
  };
  P.wo = {
    cur: function () {
      if (typeof woTeamMembers === 'undefined' || !shown('woNewView')) return null;
      return { id: editingWorkOrderId, date: el('wo_date').value, line: el('wo_line').value, type: el('wo_work_type').value, drv: el('wo_driver_select').value, drvc: el('wo_driver_custom').value,
        team: JSON.parse(JSON.stringify(woTeamMembers)), shared: JSON.parse(JSON.stringify(woSharedMembers)), base: (editingWorkOrderId && window.__woBase && String(window.__woBase.id) === String(editingWorkOrderId)) ? window.__woBase.h : null };
    },
    isEmpty: function (c) { return !c.id && !c.line && !c.type && !c.drv && !c.drvc && !c.team.some(function (n) { return String(n || '').trim(); }) && !c.shared.some(function (m) { return String((m && (m.name || m.department)) || '').trim(); }); },
    allowed: function () { return !!role() && role() !== 'readonly'; },
    baseOf: function () { return window.__woBase || null; }, rebase: function (h) { if (window.__woBase) window.__woBase.h = h; },
    live: async function (d) {
      var id = d.id != null ? d.id : (window.__woBase && window.__woBase.id); if (id == null || (typeof docqIsLocal === 'function' && docqIsLocal(id))) return null;
      var r = await sbFetch('work_orders?id=eq.' + encodeURIComponent(id) + '&select=*'); if (!r.ok) return null; var j = await r.json();
      return Array.isArray(j) && j.length ? hash(JSON.stringify(stripU(j[0]))) : 'missing';
    },
    apply: async function (d, ok) {
      await ensureWorkOrdersLoaded(); if (!ok()) return false; showPage('workOrders'); await openWorkOrdersHome(); if (!ok()) return false;
      editingWorkOrderId = d.id == null ? null : d.id;
      applyFields({ wo_date: d.date, wo_line: d.line, wo_work_type: d.type, wo_driver_select: d.drv, wo_driver_custom: d.drvc });
      try { onWoDriverSelectChange(); } catch (e) {} el('wo_driver_custom').value = d.drvc || '';
      woTeamMembers = JSON.parse(JSON.stringify(d.team)); woSharedMembers = JSON.parse(JSON.stringify(d.shared));
      renderWoTeamMembers(); renderWoSharedMembers();
      if (d.id != null) el('woCancelEditBtn').style.display = '';
      if (d.id != null && d.base) window.__woBase = { id: d.id, h: d.base };
      return true;
    }
  };
  function stripU(o) { var r = {}; Object.keys(o).sort().forEach(function (k) { if (k[0] !== '_') r[k] = o[k]; }); return r; }
  var ORDER = ['memo', 'dr', 'insp', 'treat', 'th', 'wo'];
  var MAPK = { memo: 'memo', dailyReport: 'dr', form: 'insp', departures: 'treat', thermal: 'th', workOrders: 'wo' };

  // ---------- الحفظ ----------
  function capture(k) {
    var p = P[k], c = null; try { c = p.cur(); } catch (e) { c = null; } if (!c) return null;
    if (p.isEmpty && p.isEmpty(c)) return null;
    if (S.base[k] !== undefined && sigOf(c) === S.base[k]) return null;      // مطابقة آخر حفظ متحقَّق/الحالة المعروضة عند الفتح: ليست مسودة
    return c;
  }
  function captureNav() {
    var pg = activePage(); if (!pg) return null;
    var n = { page: pg, role: role(), y: Math.round(window.scrollY || 0) };
    if (pg === 'memo') n.memoView = shown('memoNewView') ? 'new' : (shown('memoArchiveView') ? 'archive' : 'home');
    if (pg === 'dailyReport') n.drTab = shown('drArchiveView') ? 'archive' : 'new';
    if (pg === 'departures') n.depTab = shown('depTreatView') ? 'treat' : '';
    if (pg === 'workOrders') n.woTab = shown('woArchiveView') ? 'archive' : 'new';
    try { if (pg === 'form' && typeof currentGridLine !== 'undefined') n.line = currentGridLine || (el('f_line_name') ? el('f_line_name').value : '') || null; } catch (e) {}
    return n;
  }
  function persistNow() {
    if (!S.armed || S.restoring || !valid(S.own)) return;
    var u = S.own.u;
    try {
      var o = load(u) || { drafts: {} };
      var nav = captureNav(); if (nav) o.nav = nav;
      ORDER.forEach(function (k) { var d = null; try { d = capture(k); } catch (e) { d = null; } if (d) o.drafts[k] = d; });
      var s = JSON.stringify(o.nav) + '|' + ORDER.map(function (k) { return o.drafts[k] ? k + sigOf(o.drafts[k]) : ''; }).join(',');
      if (s === S.last) return;
      if (store(u, o)) S.last = s;        // البصمة بعد نجاح الكتابة فقط؛ الفشل يُعاد بدورة الأربع ثوانٍ دون اشتراط تغيير جديد
    } catch (e) {}
  }
  function schedule() { clearTimeout(S.timer); S.timer = setTimeout(persistNow, 500); }
  function sigNow(k) { try { var c = P[k].cur(); return c ? sigOf(c) : undefined; } catch (e) { return undefined; } }
  function saved(k, sig, c) {        // حفظ متحقَّق: خط الأساس = حالة لحظة الحفظ؛ ما كُتب أثناء الحفظ يبقى مسودة. c = سياق الحساب لحظة بدء الحفظ
    if (c && !valid(c)) {            // انتهى الحفظ بعد تبديل الحساب/الجلسة/الدور: لا يلمس حالة الحساب الحالي إطلاقاً؛ يُزال فقط ما خُزّن لصاحبه إن كان هو نفسه الذي حُفظ
      try { var o0 = load(c.u); if (o0 && o0.drafts[k] && sig != null && sigOf(o0.drafts[k]) === sig) { delete o0.drafts[k]; store(c.u, o0, true); } } catch (e) {}
      return;
    }
    if (S.restoring) return;
    S.base[k] = sig !== undefined ? sig : sigNow(k);
    if (k === 'dr') window.__drBase = null; if (k === 'memo') window.__memoBase = null; if (k === 'insp') window.__inspBase = null; if (k === 'wo') window.__woBase = null;
    var c = S.own; if (!valid(c)) return;
    var now = sigNow(k), newer = sig !== undefined && now !== undefined && now !== sig;      // N25R59c: كُتب تعديل أحدث أثناء الحفظ؟
    if (!newer) { var o = load(c.u); if (o && o.drafts[k]) { delete o.drafts[k]; store(c.u, o); } }
    S.last = '';
    if (newer) persistNow(); else schedule();      // الأحدث يُكتب فوراً (لا ينتظر دورة التخزين) فيصمد أمام إعادة تحميل فورية؛ المخزَّن القديم لا يُحذف إلا إن طابق ما حُفظ
  }
  function discard(k) { if (S.restoring) return; saved(k, undefined, ctx()); }
  function mark(k) { if (S.restoring) return; S.base[k] = sigNow(k); }      // الحالة المعروضة الأصلية (سجل المعالجة عند الفتح) = خط الأساس
  async function guard(k) {       // قبل الحفظ: إن عادت الشبكة وكان سجل الخادم أحدث مما بدأ منه التعديل ⇒ تنبيه
    var p = P[k]; if (!p || !p.baseOf) return true;
    var b = p.baseOf(); if (!b) return true; var c = ctx(), live = null;
    if (p.verify) { var v = null; try { v = await p.verify(b); } catch (e) { v = null; } if (!valid(c)) return false; if (v && v.block) { try { showToast(v.block, 'error'); } catch (e) {} return false; } }
    if (!b.h || !p.live) return true;
    try { live = await p.live(Object.assign({}, b)); } catch (e) { live = null; }
    if (!valid(c)) return false;
    if (!live) { if (p.strict && navigator.onLine !== false) { try { showToast('⛔ تعذّر التحقق من نسخة السجل على الخادم الآن — لم يُحفظ. حقولك محفوظة؛ أعد المحاولة عند استقرار الاتصال', 'error'); } catch (e) {} return false; } return true; }
    if (live === b.h) return true;
    var go = confirm('⚠️ السجل على الخادم تغيّر بعد أن بدأتَ تعديله (نسخة أحدث).\n\nموافق = متابعة الحفظ فوق النسخة الأحدث\nإلغاء = إيقاف الحفظ لمراجعة السجل');
    if (go) p.rebase(live);
    return go;
  }

  // ---------- الاسترجاع ----------
  async function restore() {
    S.armed = false; S.own = null; S.gen++;
    var c = ctx(); var ok = function () { return valid(c); };
    if (!c.u || !c.tok) return;
    S.restoring = true;
    try {
      var o = load(c.u); if (!o) return;
      var nav = o.nav, roleOk = !nav || !nav.role || nav.role === c.role, recent = !!nav && (Date.now() - (o.ts || 0)) < NAV_MAX_AGE;
      var want = ORDER.filter(function (k) { return o.drafts[k]; });
      var navPick = (nav && recent && roleOk) ? (MAPK[nav.page] || null) : null;
      var pick = navPick ? (o.drafts[navPick] ? navPick : null) : (want[0] || null);
      var did = false;
      if (pick) {
        var p = P[pick], d = o.drafts[pick];
        if (p.allowed()) {
          var go = true;
          if (d.base && p.live) {
            var live = null; try { live = await p.live(d); } catch (e) { live = null; }
            if (!ok()) return;
            if (live && live !== d.base) {
              go = confirm('⚠️ السجل على الخادم تغيّر بعد كتابة مسودتك (نسخة أحدث).\n\nموافق = استعادة مسودتك فوق السجل (سيحلّ محلّ الأحدث عند الحفظ)\nإلغاء = تجاهل المسودة نهائياً والإبقاء على السجل الأحدث');
              if (!ok()) return;
              if (!go) { var o2 = load(c.u); if (o2) { delete o2.drafts[pick]; store(c.u, o2); } }
            }
          }
          if (go) {
            var res = false; try { res = await p.apply(d, ok); } catch (e) { res = false; try { console.warn('[resume] تعذّرت استعادة المسودة', pick, e); } catch (x) {} }
            if (!ok()) return;
            if (res === 'discard') { var o3 = load(c.u); if (o3) { delete o3.drafts[pick]; store(c.u, o3); } }
            else if (res) { did = true; try { showToast('♻️ استُعيدت مسودتك غير المحفوظة'); } catch (e) {} }
          }
        }
      }
      if (!did && nav && recent && roleOk && NAV_ONLY.indexOf(nav.page) >= 0) {
        try { showPage(nav.page); if (nav.page === 'form' && nav.line) { try { if (activeInspectionLines.indexOf(nav.line) >= 0) switchToLineTab(nav.line); } catch (e) {} } } catch (e) {}
      }
      if (nav && recent && roleOk && (did || NAV_ONLY.indexOf(nav.page) >= 0) && nav.y) setTimeout(function () { try { if (ok() && activePage() === nav.page) window.scrollTo(0, nav.y); } catch (e) {} }, 400);
    } finally {
      S.restoring = false; S.last = '';
      if (ok()) { S.own = c; S.armed = true; }
    }
  }

  function wipeUi() {      // تبديل الحساب بنفس الصفحة: لا يبقى أي محتوى من الحساب السابق
    accountChanged(); S.restoring = true;
    try { var m = el('towerInspectionModal'); if (m) m.classList.remove('show'); } catch (e) {}
    try { if (typeof editId !== 'undefined') editId = null; if (typeof clearForm === 'function') clearForm(); } catch (e) {}
    try { if (typeof resetDailyReportForm === 'function') resetDailyReportForm(); } catch (e) {}
    try { if (typeof _memoStash !== 'undefined') _memoStash = null; if (typeof memoState !== 'undefined') { memoState = null; memoOrig = null; editingMemoId = null; } var n = el('memoNewView'); if (n) n.style.display = 'none'; var h = el('memoHomeView'); if (h) h.style.display = 'block'; } catch (e) {}
    try { if (typeof startNewWorkOrder === 'function' && el('wo_date')) startNewWorkOrder(); } catch (e) {}
    try { if (typeof currentTreatRecord !== 'undefined') { currentTreatRecord = null; var tc = el('treatItemsCard'); if (tc) tc.style.display = 'none'; var tl = el('treatLine'); if (tl) tl.value = ''; var tt = el('treatTower'); if (tt) tt.innerHTML = '<option value="">-- اختر رقم البرج --</option>'; } } catch (e) {}
    try { if (typeof resetThermalReadingInputs === 'function' && el('th_point')) resetThermalReadingInputs(); } catch (e) {}
    window.__drBase = window.__memoBase = window.__inspBase = window.__woBase = null;
    S.restoring = false; S.last = '';
  }

  function boot() {
    document.addEventListener('input', schedule, true);
    document.addEventListener('change', schedule, true);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { clearTimeout(S.timer); persistNow(); } });
    window.addEventListener('pagehide', function () { clearTimeout(S.timer); persistNow(); });
    window.addEventListener('beforeunload', function () { persistNow(); });
    document.addEventListener('freeze', function () { persistNow(); });
    setInterval(function () { if (document.visibilityState === 'visible') persistNow(); }, 4000);   // شبكة أمان + إعادة محاولة الكتابة الفاشلة
  }
  boot();

  window.ResumeDraft = {
    restore: restore, ctx: ctx, valid: valid, saved: saved, discard: discard, mark: mark, guard: guard, sigNow: sigNow, persistNow: persistNow, wipeUi: wipeUi, accountChanged: accountChanged,
    disarm: function () { S.armed = false; S.last = ''; },
    _has: function (k) { var u = uid(); var o = u && load(u); return !!(o && o.drafts[k]); }, _hash: hash, _stripHash: function (o) { return hash(JSON.stringify(stripU(o))); }, _S: S
  };
})();
