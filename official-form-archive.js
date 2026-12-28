/* official-form-archive.js — v335-C5r6
   أرشيف الاستمارات الرسمية: القائمة والبحث والحذف وفتح سجل (يحمّل المحرر عند الفتح فقط). الجلب من الخادم عند فتح الأرشيف.
   يُحمَّل ويُنفَّذ مرة واحدة فقط عند أول طلب فعلي؛ لا يعمل شيء منه عند بدء التطبيق ولا عند فتح قائمة الكشف الحراري.
   سكربت كلاسيكي: يشارك الربط العام (let/const/function) مع index.html. */
(function mount_thermalOfficialFormArchiveView() {
  // الواجهة تُركَّب عند أول تحميل للوحدة فقط (نفس المعرّفات والأحداث والتخطيط تماماً)
  const page = document.getElementById('page-thermal');
  if (!page || document.getElementById('thermalOfficialFormArchiveView')) return;
  page.insertAdjacentHTML('beforeend', `
  <div id="thermalOfficialFormArchiveView" style="display:none">
    <div class="records-toolbar">
      <div class="page-title" style="margin:0">📂 أرشيف الاستمارات الرسمية</div>
    </div>
    <input type="search" id="officialFormArchiveSearch" placeholder="🔍 بحث محلي (الخط / التاريخ / المُنشئ)" oninput="renderOfficialFormArchiveList()" style="width:100%;box-sizing:border-box;padding:10px;margin:8px 0;border:1.5px solid #E2E8F0;border-radius:8px;font-family:inherit">
    <div id="officialFormArchiveBody"><div class="empty-state">⏳ جاري التحميل...</div></div>
  </div>
`);
})();

let _ofArchive = { rows: [], stale: false, at: null };

let _ofReturn = null;   // N25R55: لقطة موضع الأرشيف (سنة/شهر/تمرير/تركيز) + نص البحث عند فتح المحرر بطلب صريح؛ تُستهلك مرة واحدة عند العودة
let _ofArchSeq = 0;
function showThermalOfficialFormArchiveImpl() {
  pushLevel(showThermalOfficialFormHome);
  thermalShowView('thermalOfficialFormArchiveView');
  const _b = document.getElementById('officialFormArchiveBody'), _q = document.getElementById('officialFormArchiveSearch');
  const ret = _ofReturn; _ofReturn = null;
  if (ret) { _q.value = ret.q || ''; renderOfficialFormArchive(ret.snap); }
  else { delete _b.dataset.archiveMonth; delete _b.dataset.archiveYear; if (_b._arc) { _b._arc.selecting = false; _b._arc.sel.clear(); _b._arc.scrolls = {}; } _q.value = ''; renderOfficialFormArchive(); }
}
async function renderOfficialFormArchive(snap) {
  const body = document.getElementById('officialFormArchiveBody'), my = ++_ofArchSeq, uid = currentUser ? String(currentUser.id) : '';
  body.innerHTML = '<div class="empty-state">⏳ جاري التحميل...</div>';
  let rows, stale = false, at = null, fresh = false;
  try { await ensureArchiveUi(); } catch (e) { body.innerHTML = '<div class="empty-state">❌ تعذر تحميل واجهة الأرشيف — تأكد من الاتصال وحاول مرة ثانية</div>'; return; }
  try {
    rows = await fetchAllPages('thermal_official_forms?select=id,line_name,wire_type,inspection_date,inspection_time,created_by,client_uuid&order=inspection_date.desc,id.desc');   // فهرس مختصر بلا الجدول (rows): يُجلب عند فتح المعاينة
    at = Date.now(); fresh = true;
  } catch (e) { const c = docqCacheGet('thermal_form'); rows = c.rows; stale = true; at = c.at; }
  if (my !== _ofArchSeq || !currentUser || String(currentUser.id) !== uid) return;      // رجوع/تبديل حساب أثناء الجلب: لا كاش ولا عرض
  if (fresh) docqCachePutLight('thermal_form', rows, ['rows', 'ambient_temp']);       // يُكتب بعد التحقق من الجلسة فقط
  _ofArchive = { rows, stale, at };
  if (snap) ArcUI.restore(body, snap);
  renderOfficialFormArchiveList();
}
function renderOfficialFormArchiveList() {
  const body = document.getElementById('officialFormArchiveBody');
  if (!window.ArcUI) { ensureArchiveUi().then(() => renderOfficialFormArchiveList()).catch(() => {}); return; }
  const term = ((document.getElementById('officialFormArchiveSearch') || {}).value || '').trim();
  let list = docqMerge('thermal_form', _ofArchive.rows || []);
  if (term) list = list.filter(f => [f.line_name, lineOfficialName(f.line_name), f.inspection_date, f.created_by].some(v => String(v || '').includes(term)));
  list.sort((a, b) => archiveLineOrder(a, b, 'inspection_date'));
  const esc = ArcUI.esc;
  const banner = _ofArchive.stale ? docqStaleBanner(_ofArchive.at) : '';
  renderMonthlyArchive(body, list, {
    kind: 'official_form', dateField: 'inspection_date', banner, searching: !!term, rootLabel: 'الاستمارات الرسمية',
    empty: term ? 'لا نتائج مطابقة' : 'لا توجد استمارات محفوظة بعد',
    canDelete: f => !(f._pending === 'create' || docqIsLocal(f.id)),       // غير المؤكَّد بالخادم لا يُحذف من هنا (يُلغى من صفحة «المعلّقة»)
    reload: () => renderOfficialFormArchive(),
    onOpen: (id) => openOfficialFormFromArchive(id),
    card: f => {
      const n = Array.isArray(f.rows) ? f.rows.length : null;
      const badge = docqBadge(f);
      return `<div class="dep-card-header">
          <div class="dep-card-title">📄 ${esc(lineOfficialName(f.line_name))}</div>
          <div class="dep-card-meta">📅 ${esc(f.inspection_date)}${n != null ? ' | 🗼 ' + n + ' برج' : ''} | 👤 ${esc(f.created_by || '—')}</div>
        </div>
        ${badge ? `<div style="margin-top:6px;font-size:0.78rem">${badge}</div>` : ''}`;
    }
  });
}

// N25R55: الحذف النهائي (للمدير، متصلاً) عبر دالة الخادم الذرّية فقط؛ لا DELETE مباشر. يُستعمل من أرشيف الاستمارات ومن مركز السجلات.
async function deleteOfficialFormFromArchiveImpl(id) {
  if (docqIsLocal(id) || docqEntries('thermal_form').some(e => docqMatch(e, 'thermal_form', id) && e.action === 'create')) { showToast('⚠️ هذه الاستمارة لم تُؤكَّد بالخادم بعد: أكمل مزامنتها أو ألغِها من صفحة «المعلّقة»', 'error'); return; }
  try { await ensureArchiveUi(); } catch (e) { showToast('❌ تعذر تحميل واجهة الحذف', 'error'); return; }
  const out = await ArcUI.deleteFlow({ kind: 'official_form', scope: { mode: 'ids', ids: [String(id)] }, periodLabel: 'استمارة واحدة' });
  if (out.ok) { showToast('✅ تم حذف الاستمارة نهائياً'); }
  if ((out.ok || out.refresh) && document.getElementById('thermalOfficialFormArchiveView') && document.getElementById('thermalOfficialFormArchiveView').style.display === 'block') renderOfficialFormArchive();
  return out;
}

// حلّ السجل (الخادم ثم النسخة المحلية) مع أي تعديل/إنشاء معلّق — مشترك بين المعاينة والتعديل
async function ofResolveRecord(id) {
  let f = null, source = 'server';
  const pend = docqEntries('thermal_form').find(e => docqMatch(e, 'thermal_form', id));
  if (!docqIsLocal(id)) {
    try { const res = await sbFetch(`thermal_official_forms?id=eq.${id}`); if (res.ok) { const l = await res.json(); if (l.length) { f = l[0]; docqCacheTouchRow('thermal_form', f); if (navigator.onLine === false) source = 'cache'; } } } catch (e) {}   // بلا اتصال: نسخة الجهاز الكاملة (إن وُجدت) تُعرض موسومة قديمة
  }
  if (!f) {
    const cu = docqUuidOf(id);
    const c = docqCacheGet('thermal_form').rows.find(r => cu ? r.client_uuid === cu : String(r.id) === String(id));
    if (c && Array.isArray(c.rows)) { f = c; source = 'cache'; }      // الفهرس المختصر بلا جدول لا يُعرض كاستمارة كاملة
  }
  if (pend) { f = Object.assign({}, f || {}, pend.payload, { id: (f && f.id != null) ? f.id : (pend.ref_id != null ? pend.ref_id : docqLocalId(pend.client_uuid)) }); source = pend.rejected ? 'rejected' : 'pending'; }
  return f ? { f, pend, source } : null;
}
const ofCanEdit = () => !!currentUser && ['admin', 'supervisor', 'technician'].includes(currentUser.role);   // نفس upd_roles بالخادم

// فتح بطاقة الأرشيف = معاينة للقراءة فقط (لا محرر ولا كتابة)؛ التعديل والتصدير بأزرار مستقلة
async function openOfficialFormFromArchiveImpl(id, tok) {
  try { await ensureArchiveUi(); } catch (e) { showToast('❌ تعذر تحميل واجهة المعاينة', 'error'); return; }
  if (!thNavOk(tok)) return;
  const ok = ArcUI.guard(), body = document.getElementById('officialFormArchiveBody'), q = document.getElementById('officialFormArchiveSearch');
  const snap = ArcUI.snapshot(body); let rec = null;
  const pv = ArcUI.openPreview({
    raw: true, title: '⏳ جاري تحميل الاستمارة…', onClose: () => { try { ArcUI.invalidate(); } catch (e) {} },
    buttons: [
      { id: 'pr', label: '🖨️ طباعة', disabled: true, fn: () => ofPreviewRun(rec, () => printOfficialFormImpl()) },
      { id: 'pdf', label: '📄 PDF', disabled: true, fn: () => ofPreviewRun(rec, () => exportOfficialFormPDFImpl()) },
      { id: 'wd', label: '📝 Word', disabled: true, fn: () => ofPreviewRun(rec, () => shareOfficialFormWordImpl()) },
      { id: 'edit', label: '✏️ تعديل الاستمارة', cls: 'pv-edit', disabled: true, fn: () => ofEditFromPreview(rec, snap, q && q.value) }
    ]
  });
  try {
    const r = await ofResolveRecord(id);
    if (!ok() || !thNavOk(tok)) return;                       // أُغلقت المعاينة/غادر المستخدم/بدّل الحساب أثناء الجلب
    if (!r) { pv.setTitle('❌ غير موجودة'); pv.setBody('<div class="pv-msg">❌ تعذّر تحميل الاستمارة: إما حُذفت أو لا اتصال ولا نسخة محلية كاملة لها (لم تُفتح سابقاً على هذا الجهاز) — حدّث الأرشيف عند الاتصال</div>'); return; }
    rec = r; const f = r.f, e = ArcUI.esc;
    const rows = Array.isArray(f.rows) ? f.rows : [];
    const cell = (v) => e(v == null ? '' : v), ct = (x, k) => (x == null || x[k] == null || x[k] === '') ? '' : String(x[k]);   // نفس مبدأ ofCellText: العرض درجة وحدها
    const note = r.source === 'cache' ? '⚠️ نسخة محلية قديمة (لم تُقرأ من الخادم الآن)' : r.source === 'pending' ? '📱 تتضمن تعديلاً معلّقاً على الجهاز' : r.source === 'rejected' ? '⛔ رفضها الخادم — بصفحة المعلّقة' : '';
    pv.setTitle('معاينة للقراءة فقط — ' + (f.line_name || '') + ' — ' + (f.inspection_date || ''));
    pv.setBody('<div class="pv-card"><h4>📄 ' + e(f.line_name) + '</h4><div class="pv-kv"><span>نوع السلك: ' + e(f.wire_type || '—') + '</span><span>التاريخ: ' + e(f.inspection_date || '—') + '</span><span>الوقت: ' + e(f.inspection_time || '—') + '</span><span>👤 ' + e(f.created_by || '—') + '</span></div>' + (note ? '<div style="color:#B7791F;font-weight:700;font-size:.82rem">' + e(note) + '</div>' : '') + '</div>' +
      '<div style="overflow-x:auto"><table class="pv-t"><thead><tr><th>البرج</th><th>المسافة</th><th>T</th><th>S</th><th>R</th><th>الحمل MW</th><th>الجو</th><th>ملاحظات</th></tr></thead><tbody>' +
      rows.filter(x => x && (x.tower_number !== '' && x.tower_number != null || x.t || x.s || x.r || x.notes)).map(x => '<tr><td>' + cell(x.tower_number) + '</td><td>' + cell(x.distance) + '</td><td>' + cell(ct(x, 't')) + '</td><td>' + cell(ct(x, 's')) + '</td><td>' + cell(ct(x, 'r')) + '</td><td>' + cell(x.load_mw) + '</td><td>' + cell(x.ambient) + '</td><td>' + cell(x.notes) + '</td></tr>').join('') + '</tbody></table></div>');
    ['pr', 'pdf', 'wd'].forEach(k => { pv.btn(k).disabled = false; });
    const eb = pv.btn('edit'); if (ofCanEdit()) eb.disabled = false; else { eb.title = 'غير مسموح لك بتعديل الاستمارات'; eb.style.opacity = '.55'; eb.setAttribute('aria-disabled', 'true'); }
  } catch (e) {
    if (!ok()) return; pv.setTitle('⚠️ تعذّر عرض الاستمارة'); pv.setBody('<div class="pv-msg">❌ تعذّر عرض الاستمارة</div>');
  }
}
// الطباعة/PDF/Word للنسخة المحفوظة نفسها: تُحمَّل وحدات المحرر/التصدير عند الضغط فقط، وتُقرأ القيم من لقطة لا من حقول المحرر
async function ofPreviewRun(rec, fn) {
  if (!rec) return;
  try { await thermalEnsure(['officialForm', 'officialExport']); } catch (e) { showToast('❌ تعذر تحميل أدوات التصدير، تأكد من الاتصال', 'error'); return; }
  await ofRunSnapshot(rec.f, fn);
}
// التعديل بطلب صريح: يغلق المعاينة ويفتح المحرر؛ تُحفظ لقطة الموضع للعودة
async function ofEditFromPreview(rec, snap, q) {
  if (!rec || !ofCanEdit()) return;
  try { await thermalEnsure(['officialForm']); } catch (e) { showToast('❌ تعذر تحميل المحرر، تأكد من الاتصال', 'error'); return; }
  _ofReturn = { snap, q: q || '' };
  window.arcUiClosePv();
  openOfficialFormRecordInEditor(rec.f, rec.pend, rec.source);
}
(window.__thermalModules = window.__thermalModules || {}).officialArchive = true;
