
// كاش خاص بالتقارير (لا يوجد كاش عام مسبق للاستمارات الرسمية بالتطبيق)
let reportThermalFormsCache = [];
async function loadReportThermalForms() {
  try {
    reportThermalFormsCache = await fetchAllPages('thermal_official_forms?select=id,line_name,inspection_date,created_by,rows&order=inspection_date.desc');
  } catch (e) { reportThermalFormsCache = []; }
}

let _reportLineNames = [];   // v335-C6r7: أسماء الخطوط من الخادم (بلا قراءة حالة)

// v335-C6r8: بيانات التقرير الثانوية (المعالجات / استمارات الحراري الرسمية / القراءات الحرارية الخام).
// كل طلب مرتبط بنطاق ثابت مُلتقَط عند البدء (خطوط/تواريخ/أنواع) وبهوية الجلسة الحالية (جيل المصادقة + الرمز + المستخدم + عصر المسح).
// يُرجع reportEnsureAux حزمة مُصدَّقة لنطاقها {ok, failed, stale, scope, rows:{treat,forms,raw}}؛ المستهلك يستعمل الحزمة لا الخانة العامة.
// الخانة العامة _reportAux كاش فقط: لا تُكتب إلا من ردّ جلسة سليمة وهو أحدث طلب بدأ لتلك الخانة، وتُمسح عند مسح بيانات المستخدم.
// الحالة: null = لم تُحمَّل، {ok:true, rows} = حُمّلت (قد تكون فارغة فعلاً)، {ok:false} = فشلت. الفشل لا يُعرض صفراً.
let _reportAux = { treat: null, forms: null, raw: null };
const _reportAuxTicket = { treat: 0, forms: 0, raw: 0 };
let _reportCountSeq = 0, _reportTowersSeq = 0, _reportExportSeq = 0;
const REPORT_AUX_TTL = 120000;
function reportPurgeDerived() {
  reportInvalidateAux();
  try { hubVisualReset(); } catch (e) {}
  window._editOrigin = null; _hubEditPending = null;   // v335-C6r12 (N19): أصل تعديل الأرشيف لا يعبر الخروج/تبديل الحساب   // v335-C6r11 (N03): أرشيف الكشف البصري بطبقات — يُمسح عند الخروج/تبديل الحساب
  _reportLineNames = [];
  _reportBasis = { kind: 'historical', stale: false, liveOff: false };
}
function _reportSess() { return { gen: _csAuthGen, tok: CS_AUTH.token, uid: currentUser ? String(currentUser.id) : null, epoch: _reportEpoch }; }
function _reportSessOk(s) { return !!s && s.gen === _csAuthGen && s.tok === CS_AUTH.token && s.epoch === _reportEpoch && !!currentUser && String(currentUser.id) === s.uid; }
function _reportAuxScopeKey(lines, from, to) { return (lines ? lines.slice().sort().join('|') : '*') + '#' + (from || '') + '#' + (to || ''); }
// بصمة كل مرشّحات التقرير الحالية (خطوط/تواريخ/أنواع/تصنيفات/نمط الأبراج): تغيّرها أثناء الانتظار = ردّ لنطاق آخر
function reportScopeSig() {
  const mode = (document.querySelector('input[name="repTowersMode"]:checked') || {}).value || 'all';
  return JSON.stringify([getReportSelectedLines(), document.getElementById('repFrom').value, document.getElementById('repTo').value, getReportSelectedTypes(), getReportSelectedCategories(), mode,
    document.getElementById('repTowerFrom').value, document.getElementById('repTowerTo').value, mode === 'specific' ? Array.from(document.querySelectorAll('.repTowerChk:checked')).map(b => b.value) : null]);
}
function reportCaptureScope() {
  return Object.freeze({ lines: getReportSelectedLines(), from: document.getElementById('repFrom').value, to: document.getElementById('repTo').value, types: getReportSelectedTypes(), sig: reportScopeSig(), listSig: reportListSig(), sess: _reportSess() });
}
// بصمة قائمة الأبراج: الخطوط + التواريخ + الأنواع فقط (اختيار الأبراج نفسه لا يعيد بناء القائمة)
function reportListSig() { return JSON.stringify([getReportSelectedLines(), document.getElementById('repFrom').value, document.getElementById('repTo').value, getReportSelectedTypes()]); }
async function _reportAuxFetch(table, extra, dateCol, lines, from, to) {
  // thermal_official_forms: the server allow-list (40_data_access) permits no line/date filter on this table, so it is read whole (only when the thermal type is selected) and scoped on the client by getReportFilteredThermalForms
  if (table === 'thermal_official_forms') { lines = null; from = ''; to = ''; }
  const out = [];
  const parts = [];
  if (from) parts.push(`${dateCol}=gte.${from}`);
  if (to) parts.push(`${dateCol}=lte.${to}`);
  if (extra) parts.push(extra);
  const tail = parts.length ? '&' + parts.join('&') : '';
  const targets = lines && lines.length ? lines : [null];
  for (const ln of targets) {
    const q = `${table}?select=${table === 'thermal_official_forms' ? 'id,line_name,inspection_date,created_by,rows' : '*'}` + (ln ? `&line_name=eq.${encodeURIComponent(ln)}` : '') + tail;
    (await fetchAllPages(q)).forEach(r => out.push(r));
  }
  return out;
}
// يضمن تحميل ما تحتاجه الأنواع المختارة لنطاق مُلتقَط. stale=true: انتهت الجلسة/المسح أثناء الانتظار (النتيجة لا تُستهلك).
async function reportEnsureAux(types, force, scope) {
  scope = scope || reportCaptureScope();
  const { lines, from, to, sess } = scope;
  try { await csDirsEnsure(lines); } catch (e) {}   // N25-R5
  const key = _reportAuxScopeKey(lines, from, to);
  const failed = []; const rows = { treat: [], forms: [], raw: [] };
  const run = async (slot, fn) => {
    const c = _reportAux[slot];
    if (!force && c && c.ok && c.key === key && (Date.now() - c.at) <= REPORT_AUX_TTL) { rows[slot] = c.rows; return true; }
    const my = ++_reportAuxTicket[slot];
    let res;
    try { res = { ok: true, key, at: Date.now(), rows: await fn() }; } catch (e) { res = { ok: false, key, at: Date.now(), rows: [] }; }
    if (!_reportSessOk(sess)) return null;                                    // جلسة/مسح تغيّر: لا يُكتب شيء
    if (my === _reportAuxTicket[slot]) _reportAux[slot] = res;               // الأحدث بدءاً فقط يملأ الكاش
    rows[slot] = res.rows;
    return res.ok;
  };
  let stale = false;
  if (types.includes('treatment')) {
    const r = await run('treat', async () => { const out = await _reportAuxFetch('treatments', 'order=created_at.desc', 'treatment_date', lines, from, to); if (csLiveEnabled() && !(await _reportEnsureMarks(force))) throw new Error('report_marks_unavailable'); return out; });
    if (r === null) stale = true; else if (!r) failed.push('treatment');
  }
  if (!stale && types.includes('thermal')) {
    const r1 = await run('forms', () => _reportAuxFetch('thermal_official_forms', 'order=inspection_date.desc', 'inspection_date', lines, from, to));
    const r2 = r1 === null ? null : await run('raw', () => _reportAuxFetch('thermal_inspections', 'point_type=eq.tower&order=inspection_date.desc', 'inspection_date', lines, from, to));
    if (r1 === null || r2 === null) stale = true; else if (!r1 || !r2) failed.push('thermal');
  }
  if (!_reportSessOk(sess)) stale = true;
  return { ok: !failed.length && !stale, failed, stale, scope, rows };
}
// جلسة + نطاق + تذكرة تصدير ما زالت هي الحالية (يُستدعى بعد كل انتظار وقبل الإخراج مباشرة)
function reportExportValid(scope, seq) { return seq === _reportExportSeq && reportScopeCurrent(scope); }
function reportScopeChangedText() { return '⚠️ تغيّرت المرشّحات أو الجلسة أثناء تجهيز التقرير — لم يُصدَّر شيء، أعد التصدير'; }
function reportAuxText(failed) {
  const names = { treatment: 'المعالجات', thermal: 'الكشف الحراري' };
  return '⚠️ تعذّر تحميل ' + failed.map(f => names[f] || f).join(' و') + ' — لا يُعرض صفراً ولا يُصدَّر تقرير ناقص';
}
// ردّ ما زال صالحاً لهذا النطاق: الجلسة نفسها والمرشّحات لم تتغيّر
function reportScopeCurrent(scope, listOnly) { return !!scope && _reportSessOk(scope.sess) && (listOnly ? reportListSig() === scope.listSig : reportScopeSig() === scope.sig); }
// يُبطل كاش التقارير الثانوي (بعد حذف/تعديل) ويمنع أي طلب جارٍ من إعادة ملئه
function reportInvalidateAux() { try { reportRowsDrop(); } catch (e) {} _reportAux = { treat: null, forms: null, raw: null }; Object.keys(_reportAuxTicket).forEach(k => { _reportAuxTicket[k]++; }); }
// v335-C6r7: الدخول = الهيكل + الخيارات + أسماء الخطوط فقط. المعالجات والاستمارات الحرارية والأرشيف الحراري والكشوفات لا تُقرأ هنا؛
// تُجلب عند حاجة التقرير/الإجراء المحدد وبنطاقه (reportEnsureAux / fetchInspectionsForReport).
async function openReportsPage() {
  reportInvalidateAux();
  await (csLiveEnabled() ? csLineNames().then(r => { if (r && r.ok) _reportLineNames = r.lines.slice(); }) : loadFullRecordsCache(true)).catch(()=>{});

  const lineSet = new Set();
  (fullRecordsCache||[]).forEach(r => { if (r.line_name) lineSet.add(r.line_name); });
  if (csLiveEnabled()) { _reportLineNames.forEach(n => lineSet.add(n)); }
  lineCatalogNames().forEach(n => lineSet.add(n));   // N25-R6s3: الفهرس الموحّد دائماً (خط جديد بلا سجل يظهر ونتيجته فارغة)
  const uniqueLines = sortLineNames([...lineSet]);   // N25-R6s
  const linesWrap = document.getElementById('repLinesWrap');
  linesWrap.innerHTML = uniqueLines.map(n => `
    <label style="display:flex;align-items:center;gap:4px;font-size:0.78rem;padding:2px 0">
      <input type="checkbox" class="repLineChk" value="${n.replace(/"/g,'&quot;')}" onchange="onReportLinesPick()">
      <span>${n}</span>
    </label>`).join('');
  document.getElementById('repLinesAll').checked = true;
  linesWrap.style.display = 'none';

  document.getElementById('repFrom').value = '';
  document.getElementById('repTo').value = '';
  document.querySelector('input[name="repTowersMode"][value="all"]').checked = true;
  document.getElementById('repTowerFrom').value = '';
  document.getElementById('repTowerTo').value = '';
  document.getElementById('repCategoryAll').checked = true;
  document.querySelectorAll('.repCatChk').forEach(cb => { cb.checked = false; cb.disabled = true; });
  // حماية: لو تغيّرت بنية أزرار اختيار الأبراج مستقبلاً، لا نُسقط تهيئة الصفحة كلها
  const allTowersRadio = document.querySelector('input[name="repTowersMode"][value="all"]');
  if (allTowersRadio) allTowersRadio.checked = true;
  // الدخول لا يحسب عدداً ولا يقرأ بيانات: يُحسب عند أول تغيير مرشّح أو إجراء
  document.getElementById('repTowersRangeWrap').style.display = 'none';
  document.getElementById('repTowersSpecificWrap').style.display = 'none';
  document.getElementById('repResultCount').textContent = 'ℹ️ اختر الخطوط/الأنواع — يُحسب العدد وتُقرأ البيانات عند التغيير أو عند التصدير';
}

function onReportCategoryAllToggle() {
  const allChecked = document.getElementById('repCategoryAll').checked;
  document.querySelectorAll('.repCatChk').forEach(cb => { cb.disabled = allChecked; if (allChecked) cb.checked = false; });
  updateReportResultCount();
}
function onReportCategoryPick() {
  const anyChecked = Array.from(document.querySelectorAll('.repCatChk')).some(cb => cb.checked);
  if (anyChecked) document.getElementById('repCategoryAll').checked = false;
  else document.getElementById('repCategoryAll').checked = true;
  document.querySelectorAll('.repCatChk').forEach(cb => cb.disabled = !anyChecked && document.getElementById('repCategoryAll').checked);
  updateReportResultCount();
}
// null = بدون تصفية تصنيف (كل الأبراج)
function getReportSelectedCategories() {
  if (document.getElementById('repCategoryAll').checked) return null;
  const picked = Array.from(document.querySelectorAll('.repCatChk:checked')).map(cb => cb.value);
  return picked.length ? picked : null;
}

function onReportLinesAllToggle() {
  const allChecked = document.getElementById('repLinesAll').checked;
  document.getElementById('repLinesWrap').style.display = allChecked ? 'none' : 'grid';
  if (allChecked) document.querySelectorAll('.repLineChk').forEach(cb => cb.checked = false);
  onReportFilterChange();
}
// N25-R6s3: عند تغيّر إعدادات الخطوط والصفحة مفتوحة: يُضاف الخط الجديد لقائمة الخطوط ويبقى ما اختاره المستخدم
function refreshReportLineChecks() {
  const wrap = document.getElementById('repLinesWrap'); if (!wrap || !wrap.children.length) return;
  const boxes = Array.prototype.slice.call(wrap.querySelectorAll('.repLineChk')), have = boxes.map(b => b.value), checked = new Set(boxes.filter(b => b.checked).map(b => b.value));
  const want = sortLineNames(Array.from(new Set(have.concat(lineCatalogNames()))));
  if (want.length === have.length && want.every(n => have.indexOf(n) >= 0)) return;
  wrap.innerHTML = want.map(n => `
    <label style="display:flex;align-items:center;gap:4px;font-size:0.78rem;padding:2px 0">
      <input type="checkbox" class="repLineChk" value="${n.replace(/"/g,'&quot;')}"${checked.has(n) ? ' checked' : ''} onchange="onReportLinesPick()">
      <span>${n}</span>
    </label>`).join('');
}
try { registerLineSelector('reports', refreshReportLineChecks); } catch (e) {}
try { registerLineSelector('hubTreatLines', () => { const v = document.getElementById('hubLinesView'); if (v && v.style.display !== 'none' && typeof hubBrowseType !== 'undefined' && hubBrowseType === 'treat' && !(typeof _hubTreat !== 'undefined' && _hubTreat && _hubTreat.line)) hubTreatRenderLines(); }); } catch (e) {}
function onReportLinesPick() {
  const anyChecked = Array.from(document.querySelectorAll('.repLineChk')).some(cb => cb.checked);
  document.getElementById('repLinesAll').checked = !anyChecked;
  onReportFilterChange();
}
// null = بدون تصفية (كل الخطوط)
function getReportSelectedLines() {
  if (document.getElementById('repLinesAll').checked) return null;
  const picked = Array.from(document.querySelectorAll('.repLineChk:checked')).map(cb => cb.value);
  return picked.length ? picked : null;
}

function onReportTowersModeChange() {
  const mode = document.querySelector('input[name="repTowersMode"]:checked').value;
  document.getElementById('repTowersRangeWrap').style.display = mode === 'range' ? 'grid' : 'none';
  document.getElementById('repTowersSpecificWrap').style.display = mode === 'specific' ? '' : 'none';
  if (mode === 'specific') updateReportTowersList();
  updateReportResultCount();
}

function getReportSelectedTypes() {
  return Array.from(document.querySelectorAll('.repTypeChk:checked')).map(cb => cb.value);
}

// يرجّع كل أرقام الأبراج المتاحة ضمن فلتر الخط/التاريخ/النوع الحالي (بدون فلتر الأبراج نفسه) — لبناء قائمة "أبراج معينة"
// يجلب الكشوفات المطلوبة للتقارير مباشرة من السيرفر بفلترة الخط والتاريخ — بدل الاعتماد على كاش
// شامل محمَّل مسبقاً. هذا يعني حجم الطلب محدود بالفترة المختارة فقط، لا يكبر مع تراكم البيانات.
// v335-C4: أساس التقرير. بلا تاريخ (من/إلى فارغان) = "الحالة الحالية" من الحالة الحيّة المعتمدة (نفس fullRecordsCache + طبقة العمليات المعلّقة المحلية، بلا حاسبة حالة ثانية).
// بتاريخ = "تاريخي": كشوفات الفترة كما سُجّلت (جدول inspections) ولا تعكس المعالجات اللاحقة. الأصل في قاعدة البيانات لا يُلمس أبداً: الإلغاء الكامل إخفاء فقط.
let _reportBasis = { kind: 'historical', stale: false, liveOff: false };
function reportBasisText(ascii, basis) {
  const b = basis || _reportBasis;
  if (ascii) return b.kind === 'current' ? ('Basis: CURRENT state (after treatments)' + (b.stale ? ' - MAY BE STALE (refresh failed)' : '')) : ('Basis: HISTORICAL (inspections as recorded; later treatments not reflected)' + (b.liveOff ? ' - live state off' : ''));
  return b.kind === 'current'
    ? '📍 الأساس: الحالة الحالية (بعد المعالجات)' + (b.stale ? ' — ⚠️ قد تكون قديمة: تعذّر التحديث الحيّ' : '')
    : '🕘 الأساس: تاريخي — الكشوفات كما سُجّلت بالفترة (لا تعكس المعالجات اللاحقة)' + (b.liveOff ? ' — الحالة الحيّة غير مفعّلة' : '');
}
// علامات الإلغاء الكامل: إن تعذّر الحصول عليها حديثاً (والحالة الحيّة مفعّلة) لا نعرض تقريراً كاملاً بلا تصفية
async function _reportEnsureMarks(force) {
  if (!csLiveEnabled()) return true;
  if (!force && _opsMarks.ok && (Date.now() - _opsMarks.at) < 20000) return true;
  const t0 = Date.now();
  try { await opsLoadMarks(); } catch (e) {}
  return !!(_opsMarks.ok && _opsMarks.at >= t0);
}
// v335-C6r7: التقرير الحالي يقرأ نطاقه فقط (الخطوط المحددة، أو كل الخطوط عند التقرير الشامل الصريح) بقراءة تفصيلية وحداثة لكل خط؛
// نجاح النقل لا يعني اكتمال التغطية: برج غير مهيّأ/قيد الإصلاح داخل النطاق يمنع تقريراً «حالياً» كاملاً (PDF/Excel/أعداد) بسبب واضح، وخط غير ذي صلة خارج النطاق لا يمنعه.
function reportCoverageError(cov) {
  const e = new Error('report_coverage_incomplete'); e.coverage = cov; return e;
}
function reportErrorText(e) {
  const m = String(e && e.message);
  if (m === 'report_coverage_incomplete') {
    const c = e.coverage || {};
    return '⚠️ التقرير الحالي غير مكتمل التغطية: ' + csCoverageText(c) +
      ((c.incomplete || []).length ? ' — الخطوط: ' + c.incomplete.slice(0, 4).join('، ') + (c.incomplete.length > 4 ? '…' : '') : '') + ' — لا يُصدَّر تقرير حالي ناقص. يمكن إصدار تقرير تاريخي لنفس الفترة.';
  }
  if (m === 'report_current_unavailable') return '⚠️ تعذّر تحميل الحالة الحالية — لن يُنشأ تقرير غير مكتمل';
  return '⚠️ تعذّر التحقق من الكشوفات الملغاة — لن يُنشأ تقرير غير مُصفّى';
}
// ---- v335-C6r23 (P01-C): قراءة خفيفة لعدّاد النتيجة + قراءة خطوط متعددة بمساواة الخط + ذاكرة قصيرة العمر لصفوف الخادم الخام ----
// العدّ لا يعتمد إلا على: id (الإلغاء/الأحدث)، line_name/tower_number/inspection_date (مفتاح اليوم والتكرار)، created_at (الأحدث). dayCompose وdedupeLatestPerTowerDate
// وreportTowerPasses لا تقرأ غيرها لتحديد أي سجل يبقى. التصدير لا يستعمل هذا المسار أبداً (select=* كاملاً دائماً).
const REPORT_COUNT_FIELDS = 'id,line_name,tower_number,tower_id,inspection_date,created_at';
const REPORT_ROWS_TTL = 20000;            // = حداثة علامات الإلغاء (_reportEnsureMarks)
const REPORT_LINES_CONCURRENCY = 3;
let _reportRowsCache = null;              // { key, at, rows } — صفوف الخادم الخام فقط (قبل dayCompose/الإلغاء؛ تُطبَّق العلامات الحالية دائماً عند كل استعمال)
let _reportRowsInflight = new Map();      // key -> Promise (تجنّب تنزيل مكرر لنفس النطاق)
function reportRowsDrop() { _reportRowsCache = null; _reportRowsInflight = new Map(); }
// الذاكرة مسموحة فقط إن أمكن إثبات عدم وجود أعمال محلية معلّقة تغيّر ما سيراه الخادم؛ وإلا تُتجاوز (قراءة جديدة كل مرة)
function _reportRowsCacheAllowed() {
  try { return csLiveEnabled() && _hcOpsEmptyProven() && getTotalPendingCount() === 0; } catch (e) { return false; }
}
function _reportRowsKey(lines, from, to, sess) {
  return JSON.stringify([lines ? lines.slice().sort() : null, from || '', to || '', sess.gen, sess.tok, sess.uid, sess.epoch, typeof _reportRowsGen === 'number' ? _reportRowsGen : -1]);
}
// ترتيب الخادم: created_at تنازلياً ثم id تصاعدياً (مفتاح الكسر الثانوي الذي يضيفه app_data_read)
function _reportRowOrder(a, b) {
  const ta = Date.parse(a.created_at), tb = Date.parse(b.created_at);
  if (ta !== tb && !(isNaN(ta) && isNaN(tb))) return isNaN(ta) ? 1 : isNaN(tb) ? -1 : tb - ta;
  const ca = String(a.created_at || ''), cb = String(b.created_at || '');
  if (ca !== cb) return ca < cb ? 1 : -1;
  const ia = String(a.id), ib = String(b.id);
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}
// خطوط متعددة: طلب مساواة لكل خط (حد التوازي 3). أي فشل ⇒ استثناء بلا نتيجة جزئية (ذرّي). الترتيب المدمج = ترتيب الاستعلام الواحد الأصلي.
async function _reportFetchLinesEq(baseQuery, lines) {
  const sep = baseQuery.includes('?') ? '&' : '?';
  const results = new Array(lines.length); let next = 0, failed = null;
  const worker = async () => {
    while (!failed) {
      const i = next++; if (i >= lines.length) return;
      try { results[i] = await fetchAllPages(baseQuery + sep + 'line_name=eq.' + encodeURIComponent(lines[i])); }
      catch (e) { if (!failed) failed = e; return; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(REPORT_LINES_CONCURRENCY, lines.length) }, worker));
  if (failed) throw failed;
  return [].concat.apply([], results).sort(_reportRowOrder);
}
async function fetchInspectionsForReport(lines, from, to, force, out, opts) {
  try { await csDirsEnsure(lines); } catch (e) {}   // N25-R5: دليل الأبراج لتطبيق مفاتيح الهوية/المرشّح
  if (!(await _reportEnsureMarks(force))) throw new Error('report_marks_unavailable');
  let rows, basisNow = null;
  if (!from && !to && csLiveEnabled()) {
    const t0 = Date.now();
    const scope = lines && lines.length ? lines.slice() : null;
    // v335-C6r7: تماسك الملخّص/التفصيل. بعد القراءة كل صف بمعرّف ضمن النطاق يجب أن يكون تفصيلياً (ملاحظات/دورات من نفس إصدار الملخّص).
    // خط فقد تفصيله (ملخّص بإصدار أحدث / ردّ أقدم أُهمل / ختم أُبطل) يُعاد قراءته تفصيلاً مرة واحدة بالقوة، وإلا لا تقرير حالي.
    let sres = null, names = [], cov = null, scopeRows = [], lacking = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const only = attempt > 0 ? lacking : scope;
      try { sres = await csLoadScope(only, attempt > 0 ? true : !!force, 'detail'); } catch (e) { sres = null; }
      if (sres && (sres.aborted || sres.stale)) throw new Error('report_current_unavailable');
      if (attempt === 0) names = sres && sres.lines && sres.lines.length ? sres.lines : (scope || []);
      cov = csScopeCoverage(names, 'detail');
      scopeRows = (fullRecordsCache || []).filter(r => r && (!lines || lines.includes(r.line_name)));
      lacking = names.filter(ln => cov.unread.includes(ln) || scopeRows.some(r => r.line_name === ln && hasValidInspectionId(r.id) && !_rowHasDetail(r)));
      if (!lacking.length) break;
    }
    if (!names.length || lacking.length) throw new Error('report_current_unavailable');          // خط من النطاق بلا تفصيل متماسك: لا أساس حالياً
    const fresh = !!sres && sres.ok && names.every(ln => (loadedLineDetailAt[ln] || 0) >= t0 - (force ? 0 : 120000)) && !_cacheUnresolved;
    if (cov.incomplete.length) throw reportCoverageError(cov);
    _reportBasis = { kind: 'current', stale: !fresh, liveOff: false, coverage: cov, lines: names };
    basisNow = _reportBasis;
    rows = scopeRows;
  } else {
    _reportBasis = { kind: 'historical', stale: false, liveOff: !from && !to };
    basisNow = _reportBasis;
    const light = !!(opts && opts.light) && csLiveEnabled();   // العدّ فقط؛ التصدير لا يمرّر opts أبداً
    const sel = light ? REPORT_COUNT_FIELDS : '*';
    const readRows = async () => {
      if (!from && !to && !lines) return fetchAllPages('inspections?select=' + sel + '&order=created_at.desc');
      let query = 'inspections?select=' + sel + '&order=created_at.desc';
      if (from) query += `&inspection_date=gte.${from}`;
      if (to) query += `&inspection_date=lte.${to}`;
      if (lines && lines.length === 1) query += `&line_name=eq.${encodeURIComponent(lines[0])}`;
      let got;
      if (lines && lines.length > 1 && csLiveEnabled()) got = await _reportFetchLinesEq(query, lines);   // v335-C6r23: الخطوط المختارة فقط
      else got = await fetchAllPages(query);
      if (lines && lines.length > 1) got = got.filter(r => lines.includes(r.line_name));
      return got;
    };
    if (light && _reportRowsCacheAllowed()) {
      const sess = _reportSess(), gen0 = _reportRowsGen, key = _reportRowsKey(lines, from, to, sess);
      const c = _reportRowsCache;
      if (c && c.key === key && (Date.now() - c.at) <= REPORT_ROWS_TTL) rows = c.rows.slice();
      else {
        let pr = _reportRowsInflight.get(key);
        if (!pr) { pr = readRows().finally(() => { if (_reportRowsInflight.get(key) === pr) _reportRowsInflight.delete(key); }); _reportRowsInflight.set(key, pr); }
        const got = await pr;
        rows = got.slice();
        // يُخزَّن فقط إن بقيت الجلسة والجيل والنطاق كما بدأت القراءة ولم تظهر أعمال معلّقة أثناءها
        if (_reportSessOk(sess) && gen0 === _reportRowsGen && key === _reportRowsKey(lines, from, to, _reportSess()) && _reportRowsCacheAllowed()) _reportRowsCache = { key, at: Date.now(), rows: got };
      }
    } else rows = await readRows();
  }
  if (basisNow && basisNow.kind === 'historical') rows = dayCompose(rows, id => csLiveEnabled() && opsIsVoided(id));   // v335-C6r14 (N20): التقرير التاريخي = كشف يومي واحد لكل (خط، برج، تاريخ)
  if (out && typeof out === 'object') out.basis = basisNow;   // v335-C6r8c: أساس هذه القراءة نفسها (لا المتغيّر العام المشترك)
  return rows.filter(r => !(csLiveEnabled() && opsIsVoided(r.id))).map(r => Object.assign({}, r, { _basis: basisNow }));   // إلغاء كامل = إخفاء (الأصل باقٍ في قاعدة البيانات)
}
// يُرجع المصفوفة أو null بعد تنبيه صريح (لا تقرير كامل غير مُصفّى بصمت)
async function reportLoadInspections(types, force, out) {
  try {
    if (!(await _reportEnsureMarks(force))) throw new Error('report_marks_unavailable');
    return types.includes('inspection') ? await getReportFilteredInspections(force, out) : [];
  } catch (e) {
    showToast(reportErrorText(e), 'error');
    return null;
  }
}


// ---- v335-C4: عرض حالة المكوّن في التقارير (لا حاسبة حالة ثانية) ----
// التقرير الحالي: يُستعمل حكم الخادم المخزَّن عند الاستيعاب (condition/data_status/applicability) + طبقة المعلّقات المحلية (opsPendingObserved / csPendingTreated).
// التقرير التاريخي: لا يُستعمل أي حكم «اليوم»؛ الفارغ/المفقود = «غير مسجَّل» لا «سليم».
// v335-C6r8c: صف التقرير يحمل أساسه المُلتقَط (_basis)؛ الأساس العام المشترك احتياط فقط
function reportIsCurrent(r) { const b = (r && r._basis) || _reportBasis; return !!b && b.kind === 'current'; }
function reportAuthComp(r, key) {
  if (!reportIsCurrent(r) || !r || typeof csComps !== 'function') return null;
  const info = csComps(r.line_name, r.tower_number);
  if (!info || info.sid == null || String(info.sid) !== String(r.id)) return null;   // الحكم يخصّ صف المصدر الحالي نفسه فقط
  return { comp: info.byK[key] || null, complete: !!info.complete };
}
function reportPendObserved(r, key) { try { return !!opsPendingObserved(r.id, key); } catch (e) { return false; } }
function reportPendTreated(r, key) { try { const p = csPendingTreated(r.id); return !!(p && p.has(key)); } catch (e) { return false; } }
// 'defect' | 'treated' | 'healthy' | 'unknown' | 'invalid' | 'na'
function reportTextStatus(r, key, text) {
  const t = (text == null ? '' : String(text)).trim();
  if (reportIsCurrent(r)) {
    const po = reportPendObserved(r, key);
    if (!po) {
      const a = reportAuthComp(r, key);
      if (a && a.comp) {
        const c = a.comp;
        if (c.ap === 'not_applicable') return 'na';
        if (c.ds === 'invalid') return 'invalid';
        if (c.ds !== 'known') return 'unknown';
        if (c.cond === 'treated') return 'treated';
        if (c.cond === 'defect') return reportPendTreated(r, key) ? 'treated' : 'defect';
        if (c.cond === 'ok') return 'healthy';   // تعداد الخادم الفعلي: ok/defect/treated/unknown (لا يُغيَّر؛ يُترجَم هنا لعرض التقرير فقط)
        return 'unknown';
      }
      if (a && a.complete && !a.comp) return 'unknown';
    }
    if (t !== '' && reportPendTreated(r, key)) return 'treated';
  }
  if (t === '') return 'unknown';
  return t === 'سليم' ? 'healthy' : 'defect';
}
// مرحلة عوازل لفيز: 'damaged' | 'healthy' | 'treated' | 'unknown' | 'invalid' | 'na' (+ arr)
function reportPhaseInfo(r, circuit, ph) {
  const key = (circuit === 2 ? 'ins2_' : 'ins_') + ph;
  const st = safeParseJSON(circuit === 2 ? r.insulator_state_2 : r.insulator_state);
  const arr = st && typeof st === 'object' && Array.isArray(st[ph]) ? st[ph] : null;
  const shape = !arr || !arr.length ? 'unknown' : (opsIsBoolArr(arr) ? 'ok' : 'invalid');
  let comp = null;
  if (reportIsCurrent(r) && !reportPendObserved(r, key)) { const a = reportAuthComp(r, key); comp = a && a.comp; }
  if (comp) {
    if (comp.ap === 'not_applicable') return { st: 'na' };
    if (comp.ds === 'invalid') return { st: 'invalid' };
    if (comp.ds !== 'known' || shape !== 'ok') return { st: shape === 'invalid' ? 'invalid' : 'unknown' };
    if (arr.some(Boolean)) return { st: 'damaged', arr };
    if (comp.cond === 'treated' || comp.cond === 'defect') return { st: 'treated', arr };
    return comp.cond === 'ok' ? { st: 'healthy', arr } : { st: 'unknown' };   // defect بلا ضرر متبقٍ في الصف = معالجة معلّقة محلياً
  }
  if (shape !== 'ok') return { st: shape };
  if (arr.some(Boolean)) return { st: 'damaged', arr };
  if (reportIsCurrent(r) && reportPendTreated(r, key)) return { st: 'treated', arr };
  return { st: 'healthy', arr };
}
function reportCircuitInsEval(r, circuit, label) {
  const phases = ['R', 'S', 'T'].map(ph => Object.assign({ ph }, reportPhaseInfo(r, circuit, ph)));
  const dmg = phases.filter(p => p.st === 'damaged'), bad = phases.filter(p => p.st === 'unknown' || p.st === 'invalid');
  const trt = phases.filter(p => p.st === 'treated'), na = phases.filter(p => p.st === 'na');
  const lines = [];
  if (bad.length) lines.push(`${label}: بيانات الفيز ${bad.map(p => p.ph).join('، ')} ${bad.some(p => p.st === 'invalid') ? 'غير صالحة' : 'غير معروفة/غير مسجَّلة'} — لا تُعدّ سليمة`);
  if (trt.length) lines.push(`${label}: ✔ تمت المعالجة (الفيز ${trt.map(p => p.ph).join('، ')})` + (dmg.length ? ' — ويتبقى ضرر بفيز آخر (في الصورة)' : ' — لا ضرر متبقٍ'));
  if (!dmg.length && !bad.length && !trt.length) lines.push(na.length === 3 ? `${label}: غير منطبق` : `${label}: سليمة (لا يوجد ضرر مسجّل)`);
  let stateJSON = null;
  if (dmg.length) { const o = {}; phases.forEach(p => { o[p.ph] = p.arr && (p.st === 'damaged' || p.st === 'healthy' || p.st === 'treated') ? p.arr : []; }); stateJSON = JSON.stringify(o); }
  return { damaged: dmg.length > 0, lines, stateJSON };
}
const REPORT_CELL_KEYS = {
  'تقاطعات الحديد': ['iron', 'iron_intersections'], 'قواعد البرج': ['foundation', 'tower_foundations'], 'ملحقات البرج': ['attachment', 'tower_attachments'],
  'أسلاك R': ['wire_r1', 'wires_r1'], 'أسلاك S': ['wire_s1', 'wires_s1'], 'أسلاك T': ['wire_t1', 'wires_t1'],
  'أسلاك R (الدائرة الثانية)': ['wire_r1_c2', 'wires_r1_c2'], 'أسلاك S (الدائرة الثانية)': ['wire_s1_c2', 'wires_s1_c2'], 'أسلاك T (الدائرة الثانية)': ['wire_t1_c2', 'wires_t1_c2'],
  'الأرضي 1': ['ground_1', 'ground_1'], 'الأرضي 2': ['ground_2', 'ground_2'], 'مسببات الحرائق': ['fire', null]
};
const REPORT_INS_COLS = { 'عوازل الدائرة الأولى R': [1, 'R'], 'عوازل الدائرة الأولى S': [1, 'S'], 'عوازل الدائرة الأولى T': [1, 'T'], 'عوازل الدائرة الثانية R': [2, 'R'], 'عوازل الدائرة الثانية S': [2, 'S'], 'عوازل الدائرة الثانية T': [2, 'T'] };
function reportFireText(r) { const n = (r.fire_causes_notes == null ? '' : String(r.fire_causes_notes)).trim(); return n || (r.sev_fire ? 'مسبب مسجَّل بدرجة خطورة' : ''); }
// خلية Excel لتقرير الكشف: عوازل (حالياً وتاريخياً: لا «سليم» للمجهول)، ونصوص (الحالي فقط: معالَج/غير معروف/غير منطبق)
function reportCell(c, r) {
  const ins = REPORT_INS_COLS[c.label];
  if (ins) {
    if (ins[0] === 2 && !isDoubleCircuitLine(r.line_name, r.insulator_state_2)) return '';
    const pi = reportPhaseInfo(r, ins[0], ins[1]);
    return ({ na: 'غير منطبق', invalid: 'بيانات غير صالحة', unknown: 'غير معروف / غير مسجَّل', healthy: 'سليم', treated: '✔ تمت المعالجة (لا ضرر متبقٍ)' })[pi.st] || c.get(r);
  }
  const m = REPORT_CELL_KEYS[c.label];
  if (m && reportIsCurrent(r)) {
    const raw = m[0] === 'fire' ? reportFireText(r) : r[m[1]];
    const t = (raw == null ? '' : String(raw)).trim();
    const st = reportTextStatus(r, m[0], raw);
    if (st === 'na') return 'غير منطبق';
    if (st === 'invalid') return 'بيانات غير صالحة';
    if (st === 'unknown') return 'غير مسجَّل / غير معروف';
    if (st === 'treated') return '✔ تمت المعالجة' + (t && t !== 'سليم' ? ' (الوصف الأصلي: ' + t + ')' : '');
    if (st === 'healthy') return 'سليم';
  }
  return c.get(r);
}

// v335-C6r8: يرجع null إن تغيّر النطاق/الجلسة أثناء الانتظار (ردّ قديم لا يُستهلك)
let _reportTowerLabels = {};
async function getReportAvailableTowers(scope) {
  scope = scope || reportCaptureScope();
  const { lines, from, to, types } = scope;
  const towers = new Set(), tlab = {};
  const addT = (r) => { const k = reportTowerKey(r); if (k != null) { towers.add(k); if (!tlab[k]) tlab[k] = reportTowerKeyLabel(r, k); } };
  const aux = await reportEnsureAux(types, false, scope);
  if (aux.stale || !reportScopeCurrent(scope, true)) return null;
  if (!aux.ok) showToast(reportAuxText(aux.failed), 'error');
  if (types.includes('inspection')) {
    let rows;
    try { rows = await fetchInspectionsForReport(lines, from, to, undefined, undefined, { light: true }); }
    catch (e) { showToast(String(e && e.message) === 'report_coverage_incomplete' ? reportErrorText(e) : '⚠️ تعذّر تحميل قائمة الأبراج (الحالة/الإلغاءات غير متاحة)', 'error'); rows = []; }
    rows.forEach(r => { if (r.tower_number != null) addT(r); });
  }
  if (types.includes('treatment')) {
    (aux.rows.treat || []).forEach(t => {
      if (!opsIsVoided(t.id) && (!lines || lines.includes(t.line_name)) && (!from || (t.treatment_date||'') >= from) && (!to || (t.treatment_date||'') <= to) && t.tower_number != null) {
        addT(t);
      }
    });
  }
  if (types.includes('thermal')) {
    (aux.rows.forms || []).forEach(f => {
      if (lines && !lines.includes(f.line_name)) return;
      if (from && (f.inspection_date||'') < from) return;
      if (to && (f.inspection_date||'') > to) return;
      (Array.isArray(f.rows) ? f.rows : []).forEach(row => { if (row.tower_number) towers.add(String(row.tower_number)); });
    });
    // القراءات الخام أيضاً — بدونها ما تظهر بقائمة الاختيار الأبراج اللي إلها قراءة ميدانية بس
    (aux.rows.raw || []).forEach(r => {
      if (r.point_type !== 'tower') return;
      if (lines && !lines.includes(r.line_name)) return;
      if (from && (r.inspection_date||'') < from) return;
      if (to && (r.inspection_date||'') > to) return;
      if (r.tower_number != null) addT(r);
    });
  }
  if (!reportScopeCurrent(scope, true)) return null;
  _reportTowerLabels = tlab;
  const isA = k => String(k).indexOf('A:') === 0;   // الفعّالة أولاً بترتيب الرقم، ثم المؤرشفة
  return [...towers].sort((a,b) => (isA(a) - isA(b)) || (parseInt(a)||0) - (parseInt(b)||0) || a.localeCompare(b));
}

async function updateReportTowersList() {
  const wrap = document.getElementById('repTowersWrap');
  wrap.innerHTML = '<div style="font-size:0.8rem;color:#718096;grid-column:1/-1">⏳ جاري التحميل...</div>';
  const mySeq = ++_reportTowersSeq;
  const towers = await getReportAvailableTowers(reportCaptureScope());
  if (towers === null || mySeq !== _reportTowersSeq) return;   // v335-C6r8: ردّ لنطاق/جلسة قديمة لا يكتب القائمة
  if (!towers.length) { wrap.innerHTML = '<div style="font-size:0.8rem;color:#718096;grid-column:1/-1">لا توجد أبراج مطابقة</div>'; return; }
  wrap.innerHTML = towers.map(tn => `
    <label style="display:flex;align-items:center;gap:4px;font-size:0.78rem;padding:2px 0">
      <input type="checkbox" class="repTowerChk" value="${tn}" checked onchange="updateReportResultCount()">
      <span>${_reportTowerLabels[tn] || ('برج ' + tn)}</span>
    </label>`).join('');
}
function toggleAllReportTowers() {
  const boxes = document.querySelectorAll('.repTowerChk');
  if (!boxes.length) return;
  const allChecked = Array.from(boxes).every(b => b.checked);
  boxes.forEach(b => b.checked = !allChecked);
  updateReportResultCount();
}

// دالة تحقق موحّدة: هل رقم برج معيّن يمر فلتر الأبراج الحالي (كل / نطاق / معيّنة)؟
// N25-R12: مفتاح اختيار البرج في التقرير = هويته الدائمة: برج فعّال → رقمه الحالي؛ برج مؤرشف → 'A:'+tower_id (لا رقمه القديم الذي قد يحمله برج آخر). القائمة والمرشّح يستعملان المفتاح نفسه.
function reportTowerKey(r) {
  const n = csFilterNumber(r); if (n != null) return String(n);
  try { if (r && r.tower_id && csRowIdent(r) === 'retired') return 'A:' + String(r.tower_id); } catch (e) {}
  return null;
}
function reportTowerKeyLabel(r, key) {
  if (String(key).indexOf('A:') !== 0) return 'برج ' + key;
  let n = r && r.tower_number; try { const e = csMap(r.line_name).byId[String(r.tower_id)]; if (e && e.rn != null) n = e.rn; } catch (e) {}
  return '🗄️ برج مؤرشف (كان رقمه ' + (n == null ? '؟' : n) + ')';
}
// ملاحظة هوية السطر في الملفات: التقرير الحالي = حالة الأبراج الفعّالة (لا لقطات) فلا ملاحظة؛ التاريخي/النشاط = لقطة الرقم + الرقم الحالي أو «مؤرشف» حيث يختلفان
function reportIdNote(r) { try { return reportIsCurrent(r) ? '' : csRowNote(r); } catch (e) { return ''; } }
function reportRowPasses(r) { return reportTowerPasses(reportTowerKey(r), true); }   // N25-R5: المرشّح يقارن الرقم الحالي لهوية البرج لا لقطة الصف
function reportTowerPasses(towerNumber, fromRow) {
  const mode = document.querySelector('input[name="repTowersMode"]:checked').value;
  if (mode === 'all') return true;
  if (towerNumber == null) return false;   // برج محذوف/غير محلول: لا يطابق مرشّح أرقام
  if (mode === 'range') {
    const from = parseFloat(document.getElementById('repTowerFrom').value);
    const to = parseFloat(document.getElementById('repTowerTo').value);
    const n = parseFloat(towerNumber);
    if (isNaN(n)) return false;
    if (!isNaN(from) && n < from) return false;
    if (!isNaN(to) && n > to) return false;
    return true;
  }
  // specific
  const selected = new Set(Array.from(document.querySelectorAll('.repTowerChk:checked')).map(b => b.value));
  return selected.has(String(towerNumber));
}

function onReportFilterChange() {
  if (document.querySelector('input[name="repTowersMode"]:checked').value === 'specific') updateReportTowersList();
  updateReportResultCount();
}

const isIssueSev = s => !!(s && s !== 'ok');

function treatmentMatchesCategories(t, categories) {
  if (!categories) return true;
  const items = t.items_treated || [];
  return categories.some(cat => {
    const prefixes = REPORT_CATEGORY_TREATMENT_PREFIXES[cat] || [];
    return items.some(it => prefixes.some(p => (it.key||'').startsWith(p) || (it.key||'') === p));
  });
}

// لو نفس البرج انسجّل أكثر من مرة بنفس التاريخ (تعديل متكرر أثناء نفس جلسة الكشف مثلاً)، نبقي آخر
// تسجيل فقط (الأحدث حسب created_at) — بدون هذا كان يظهر نفس البرج مكرر بالتقرير عدة مرات
function dedupeLatestPerTowerDate(rows, dateField) {
  const map = new Map();
  rows.forEach(r => {
    const key = csGroupKey(r) + '||' + (r[dateField] || '');   // N25-R5
    const existing = map.get(key);
    if (!existing || (r.created_at || '') > (existing.created_at || '')) map.set(key, r);
  });
  return [...map.values()];
}

async function getReportFilteredInspections(force, out, opts) {
  const lines = getReportSelectedLines(); // null = كل الخطوط
  const from = document.getElementById('repFrom').value;
  const to = document.getElementById('repTo').value;
  const rows = await fetchInspectionsForReport(lines, from, to, force, out, opts);
  const base = rows.filter(r => reportRowPasses(r));
  // ملاحظة مهمة: لا نفلتر بالتصنيف هنا — كل برج مطابق للخط/التاريخ/نطاق الأبراج يظهر بالتقرير دائماً،
  // والتصنيف المختار يتحكم بس بشنو المعلومات تُعرض بكل بطاقة (سليم أو تفاصيل الضرر) — راجع buildReportInspectionCardCanvas
  return sortByLineThenTower(dedupeLatestPerTowerDate(base, 'inspection_date'), 'tower_number');
}
function getReportFilteredTreatments(auxRows) {
  const lines = getReportSelectedLines();
  const from = document.getElementById('repFrom').value;
  const to = document.getElementById('repTo').value;
  const categories = getReportSelectedCategories();
  const base = (auxRows || []).filter(t =>
    !(csLiveEnabled() && opsIsVoided(t.id)) &&   // v335-C4: إلغاء كامل فقط؛ الإلغاء الجزئي لا يُخفي المعالجة كلها
    (!lines || lines.includes(t.line_name)) &&
    (!from || (t.treatment_date||'') >= from) &&
    (!to || (t.treatment_date||'') <= to) &&
    reportRowPasses(t)
  );
  const latest = dedupeLatestPerTowerDate(base, 'treatment_date');
  return sortByLineThenTower(latest.filter(t => treatmentMatchesCategories(t, categories)), 'tower_number');
}
function getReportFilteredThermalForms(auxRows) {
  const lines = getReportSelectedLines();
  const from = document.getElementById('repFrom').value;
  const to = document.getElementById('repTo').value;
  // التصنيف يُتجاهل هنا (متفق عليه) — الكشف الحراري بيانات حرارة بس، ماله علاقة بقواعد/حديد/عوازل
  // فلتر الأبراج يُطبَّق على مستوى الصفوف داخل كل استمارة (استمارة واحدة تغطي عدة أبراج)
  return (auxRows || [])
    .filter(f => (!lines || lines.includes(f.line_name)) && (!from || (f.inspection_date||'') >= from) && (!to || (f.inspection_date||'') <= to))
    .map(f => ({
      ...f,
      rows: (Array.isArray(f.rows) ? f.rows : [])
        .filter(row => row.tower_number && (!csIsZero(f.line_name) ? document.querySelector('input[name="repTowersMode"]:checked').value === 'all' : reportTowerPasses(row.tower_number)))
        .sort((a,b) => (parseInt(a.tower_number)||0) - (parseInt(b.tower_number)||0))
    }))
    .filter(f => f.rows.length);
}

// القراءات الحرارية الخام (من شاشة "كشف حراري ← جديد") — مصدر منفصل عن الاستمارات الرسمية
function getReportFilteredThermalRaw(auxRows) {
  const lines = getReportSelectedLines();
  const from = document.getElementById('repFrom').value;
  const to = document.getElementById('repTo').value;
  return (auxRows || []).filter(r =>
    r.point_type === 'tower' &&
    (!lines || lines.includes(r.line_name)) &&
    (!from || (r.inspection_date||'') >= from) &&
    (!to || (r.inspection_date||'') <= to) &&
    reportRowPasses(r)
  );
}

// حد الحرارة المرتفعة الخاص بملاحظات هذا التقرير (منفصل عمداً عن HOT_THRESHOLD العام المستخدم بشاشة أرشيف الكشف الحراري)
const REPORT_HOT_THRESHOLD = 80;
const IRAQI_MONTH_NAMES = ['كانون الثاني','شباط','آذار','نيسان','أيار','حزيران','تموز','آب','أيلول','تشرين الأول','تشرين الثاني','كانون الأول'];
function monthNameFromDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return IRAQI_MONTH_NAMES[d.getMonth()] + ' ' + d.getFullYear();
}

// يبني كل ملاحظات الكشف الحراري الخاصة ببرج معيّن (من القراءات الخام + صفوف الاستمارات الرسمية)
function getThermalNotesForTower(lineName, towerNumber, thermalRaw, thermalForms, gkey) {
  const notes = [];
  const legacyKey = lineName + '||' + String(towerNumber), formsOk = !gkey || gkey === legacyKey || String(gkey).indexOf('F:') === 0;   // N25-R5: صفوف الاستمارات الرسمية بلا هوية: لا تُربط بالرقم على خط أُعيد ترقيمه
  thermalRaw.forEach(r => {
    if (gkey && String(gkey).indexOf('F:') !== 0) { if (csGroupKey(r) !== gkey) return; }
    else if (r.line_name !== lineName || String(r.tower_number) !== String(towerNumber)) return;
    if (gkey && String(gkey).indexOf('F:') === 0) return;
    const phases = [['R', [r.r1, r.r2]], ['S', [r.s1, r.s2]], ['T', [r.t1, r.t2]]];
    let hot = [];
    phases.forEach(([p, vals]) => {
      vals.forEach(v => { if (v != null && parseFloat(v) >= REPORT_HOT_THRESHOLD) hot.push(`⚠️ بتاريخ ${r.inspection_date}، وجود ارتفاع حرارة على الفيز ${p} بمقدار ${v}°`); });
    });
    if (hot.length) notes.push(...hot);
    else notes.push(`✅ هذا البرج تم كشفه حرارياً بتاريخ ${r.inspection_date} والنتيجة سليم`);
  });
  thermalForms.forEach(f => {
    if (f.line_name !== lineName || !formsOk) return;
    (f.rows||[]).forEach(row => {
      if (String(row.tower_number) !== String(towerNumber)) return;
      const phases = [['R', row.r], ['S', row.s], ['T', row.t]];
      let hot = [];
      phases.forEach(([p, v]) => { if (v != null && parseFloat(v) >= REPORT_HOT_THRESHOLD) hot.push(`⚠️ بتاريخ ${f.inspection_date}، وجود ارتفاع حرارة على الفيز ${p} بمقدار ${v}°`); });
      if (hot.length) notes.push(...hot);
      else notes.push(`📄 هذا البرج مذكور باستمارة الكشف الحراري الرسمية لشهر ${monthNameFromDate(f.inspection_date)}`);
    });
  });
  return notes;
}

// بطاقة ملاحظات الكشف الحراري لبرج معيّن — نص فقط، بنفس أسلوب باقي بطاقات التقرير
async function buildThermalNotesCardCanvas(lineName, towerNumber, notes) {
  const CARD_W = 760, PAD = 18;
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  mctx.font = '13px Tahoma, Arial, sans-serif';
  const wrapped = [];
  notes.forEach(line => wrapArabicText(mctx, line, CARD_W - PAD*2).forEach(l => wrapped.push(l)));

  const headerH = 40;
  const bodyH = wrapped.length * 18 + 10;
  const totalH = headerH + bodyH + PAD;
  const scale = 1.3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(CARD_W * scale);
  canvas.height = Math.ceil(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, CARD_W, totalH);
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';

  let y = PAD + 12;
  ctx.fillStyle = '#1A2A46';
  ctx.font = 'bold 14px Tahoma, Arial, sans-serif';
  ctx.fillText(`الخط: ${lineOfficialName(lineName)||'-'}   |   برج: ${towerNumber||'-'}   |   🌡️ الكشف الحراري`, CARD_W - PAD, y);
  y += 18;
  ctx.strokeStyle = '#E2E8F0'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(CARD_W - PAD, y); ctx.stroke();
  y += 20;

  ctx.font = '13px Tahoma, Arial, sans-serif';
  ctx.fillStyle = '#3C3C3C';
  wrapped.forEach(line => { ctx.fillText(line, CARD_W - PAD, y); y += 18; });

  return { dataUrl: canvas.toDataURL('image/jpeg', 0.5), w: CARD_W, h: totalH };
}

// v335-C6r23 (P01-C): تأخير قصير لتغييرات المرشّحات المتتالية؛ كل استدعاء يُبطل أي حساب جارٍ فوراً (تسلسل _reportCountSeq) فلا يكتب ردّ قديم فوق عدد أحدث.
let _reportCountTimer = null, _reportCountWaiters = [];
const REPORT_COUNT_DEBOUNCE_MS = 250;
function updateReportResultCount() {
  ++_reportCountSeq;
  try { const el0 = document.getElementById('repResultCount'); if (el0) el0.textContent = '⏳ جاري الحساب...'; } catch (e) {}
  if (_reportCountTimer) clearTimeout(_reportCountTimer);
  return new Promise(res => {
    _reportCountWaiters.push(res);
    _reportCountTimer = setTimeout(() => {
      _reportCountTimer = null; const w = _reportCountWaiters; _reportCountWaiters = [];
      _updateReportResultCountNow().then(() => w.forEach(f => f()), () => w.forEach(f => f()));
    }, REPORT_COUNT_DEBOUNCE_MS);
  });
}
async function _updateReportResultCountNow() {
  // v335-C6r8: النطاق والجلسة مُلتقَطان عند البدء؛ ردّ قديم (نطاق آخر/طلب أحدث/جلسة منتهية) لا يكتب العدد ولا يُظهر فشله.
  const scope = reportCaptureScope(); const types = scope.types; const mySeq = ++_reportCountSeq;
  const mine = () => mySeq === _reportCountSeq && reportScopeCurrent(scope);
  const el = document.getElementById('repResultCount');
  el.textContent = '⏳ جاري الحساب...';
  let parts = [];
  const aux = await reportEnsureAux(types, false, scope);
  if (aux.stale || !mine()) return;
  if (types.includes('inspection')) {
    try { const n = (await getReportFilteredInspections(undefined, undefined, { light: true })).length; if (!mine()) return; parts.push(`📋 كشف: ${n} — ${reportBasisText(false)}`); }
    catch (e) { if (!mine()) return; parts.push(String(e && e.message) === 'report_coverage_incomplete' ? reportErrorText(e) : '⚠️ تعذّر تحميل الكشوفات (الحالة الحالية/الإلغاءات غير متاحة)'); }
  }
  if (types.includes('treatment')) parts.push(aux.failed.includes('treatment') ? '🔧 معالجة: ⚠️ تعذّر التحميل' : `🔧 معالجة: ${getReportFilteredTreatments(aux.rows.treat).length}`);
  if (types.includes('thermal') && aux.failed.includes('thermal')) parts.push('🌡️ كشف حراري: ⚠️ تعذّر التحميل');
  else if (types.includes('thermal')) {
    // نحسب عدد الأبراج المشمولة (من المصدرين معاً: القراءات الخام + صفوف الاستمارات الرسمية)
    // بدل عدد الاستمارات — لأن التقرير صار يعرض ملاحظة لكل برج لا جدول لكل استمارة
    const towers = new Set();
    getReportFilteredThermalRaw(aux.rows.raw).forEach(r => towers.add(csGroupKey(r)));
    getReportFilteredThermalForms(aux.rows.forms).forEach(f => (f.rows||[]).forEach(row => towers.add(!csIsZero(f.line_name) ? 'F:' + f.line_name + '||' + row.tower_number : f.line_name + '||' + row.tower_number)));
    parts.push(`🌡️ كشف حراري: ${towers.size} برج`);
  }
  try {   // N25-R5(r2): مرشّح الأبراج بالرقم على خط ترقيمه غير معروف = غير متاح صراحةً (لا مطابقة بالرقم)
    const m = document.querySelector('input[name="repTowersMode"]:checked');
    if (m && m.value !== 'all') { const ul = csIdentUnavailableLines(getReportSelectedLines() || lineCatalogNames()); if (ul.length) parts.push('⚠️ ' + CS_IDENT_UNAVAILABLE_TEXT + ' (' + ul.length + ' خط) — لا تطابق أرقام الأبراج هذه الخطوط'); }
  } catch (e) {}
  if (!mine()) return;
  el.textContent = parts.length ? parts.join(' | ') : 'اختر نوع بيانات واحد على الأقل';
}

// بطاقة كشف واحدة (كانفاس) — تعرض بس التصنيفات المختارة (أو كل شي لو "الكل")
// يحمّل صورة (Image) من data URL جاهز — بديل بسيط لا يحتاج تحويل SVG (svgStringToImageEl مخصصة لنصوص SVG فقط)
function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) { resolve(null); return; }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function buildReportInspectionCardCanvas(r, categories) {
  const CARD_W = 760, PAD = 18;
  const lines = [];
  // نفس تسميات درجات الخطورة المستخدمة بالاستمارة بالضبط — تُذكر قرب كل عنصر متضرر
  const SEV_LABELS = { critical: 'حرجة', moderate: 'متوسطة', simple: 'بسيطة', below_critical: 'دون الحرجة' };
  // كل تصنيف مختار يظهر دائماً — لو ما فيه ضرر يكتب "سليم"، لو فيه يكتب التفاصيل + درجة الخطورة.
  // بدون هذا، كان البرج السليم يختفي كلياً من التقرير المصنَّف بدل ما يظهر ويوضَّح إنه سليم.
  const addCat = (label, text, sevCode, key) => {
    const st = reportTextStatus(r, key, text);
    const t = (text == null ? '' : String(text)).trim();
    if (st === 'na') lines.push(`${label}: غير منطبق`);
    else if (st === 'invalid') lines.push(`${label}: بيانات غير صالحة — لا تُعتمد`);
    else if (st === 'unknown') lines.push(`${label}: غير مسجَّل / غير معروف`);
    else if (st === 'treated') lines.push(`${label}: ✔ تمت المعالجة` + (t && t !== 'سليم' ? ` (الوصف الأصلي: ${t})` : ''));
    else if (st === 'healthy') lines.push(`${label}: سليم`);
    else {
      const sevText = (sevCode && SEV_LABELS[sevCode]) ? ` — (${SEV_LABELS[sevCode]})` : '';
      lines.push(`${label}: ${t}${sevText}`);
    }
  };

  const showAll = !categories;
  const showInsulator = showAll || categories.includes('insulator');

  if (showAll || categories.includes('foundation')) addCat('🧱 قواعد البرج', r.tower_foundations, r.sev_foundation, 'foundation');
  if (showAll || categories.includes('iron')) { addCat('🔩 تقاطعات الحديد', r.iron_intersections, r.sev_iron, 'iron'); addCat('🔩 ملحقات البرج', r.tower_attachments, r.sev_iron, 'attachment'); }
  if (showAll || categories.includes('wires')) { addCat('〰️ أسلاك R', r.wires_r1, r.sev_wires, 'wire_r1'); addCat('〰️ أسلاك S', r.wires_s1, r.sev_wires, 'wire_s1'); addCat('〰️ أسلاك T', r.wires_t1, r.sev_wires, 'wire_t1'); }
  if (showAll || categories.includes('ground')) { addCat('🌍 الأرضي 1', r.ground_1, r.sev_ground, 'ground_1'); addCat('🌍 الأرضي 2', r.ground_2, r.sev_ground, 'ground_2'); }
  // ملاحظة: لا يوجد حقل fire_causes منفصل محفوظ فعلياً بقاعدة البيانات (fire_causes_notes هو الحقل الحقيقي الوحيد) —
  // الإشارة القديمة لـr.fire_causes كانت دائماً فارغة (مرجع لحقل غير موجود)، فما كانت تظهر أي قيمة إطلاقاً
  if (showAll || categories.includes('fire')) addCat('🔥 مسببات الحرائق', reportFireText(r), r.sev_fire, 'fire');
  if (showAll || categories.includes('road')) {
    lines.push(`🛣️ الطريق: ${r.road_access || 'لم يُسجَّل'}`);
    if (r.road_access_notes && r.road_access_notes.trim()) lines.push(`🛣️ ملاحظات الطريق: ${r.road_access_notes.trim()}`);
  }

  { const idn = reportIdNote(r); if (idn) lines.unshift('🏷️ هوية البرج: ' + idn); }   // N25-R12
  // الملاحظات العامة لآخر كشف — تظهر دائماً إذا كان فيها أي نص، بغض النظر عن التصنيف المختار
  if (r.notes && String(r.notes).trim()) lines.push(`📝 ملاحظات: ${r.notes.trim()}`);

  // صور العوازل — منفصلة كلياً عن بطاقة النص، وموزَّعة كل وحدة لحالها. هذا مهم جداً: لو رسمنا
  // الدائرتين بصورة واحدة مدمجة وكانت الاثنتان متضررتان، الصورة تتجاوز ارتفاع الصفحة بسهولة (تأكدنا
  // رياضياً: ممكن توصل لأكثر من ضعف الارتفاع المتاح)، فتنقطع الدائرة الثانية بصمت تام بلا أي أثر.
  // الحل: كل دائرة متضررة تُرسم كصورة PNG مستقلة، توزَّع على الصفحات بشكل مستقل بنفس آلية باقي البطاقات.
  const insuratorImageCards = [];
  if (showInsulator) {
    const isDouble = isDoubleCircuitLine(r.line_name, r.insulator_state_2);
    const names = isDouble ? { 1: '⚡ عوازل الدائرة الأولى', 2: '⚡ عوازل الدائرة الثانية' } : { 1: '⚡ العوازل' };
    let matNote = false;
    for (const c of (isDouble ? [1, 2] : [1])) {
      // v335-C4: لا يُكتب «سليمة» لما لا بيانات له (مفقود/غير صالح/غير معروف)؛ المعالَج يُسمّى معالَجاً في التقرير الحالي؛ التاريخي يعتمد الكشف نفسه
      const ev = reportCircuitInsEval(r, c, names[c]);
      ev.lines.forEach(l => lines.push(l));
      if (!ev.damaged) continue;
      // كل دائرة متضررة تُبنى كصورة مستقلة (forceSingleCircuit=true) بعنوانها الخاص — بدل صورة واحدة مدمجة
      const img = buildInsulatorExportPNG(ev.stateJSON, r.voltage, r.tower_type, r.line_name, c === 2 ? r.insulator_cycle_2 : r.insulator_cycle, null, null, r.tower_number, c === 2 ? r.insulator_chain_types_2 : r.insulator_chain_types, null, true);
      if (img) insuratorImageCards.push(await buildInsulatorImageCard(r, img, names[c]));
      if (!matNote && reportIsCurrent(r)) {
        const inf = (typeof csTowerInfo === 'function') ? csTowerInfo(r.line_name, r.tower_number) : null;
        if (inf && ['missing', 'incomplete', 'invalid'].indexOf(inf.materialsStatus) >= 0) { matNote = true; lines.push('⚠️ مادة السلاسل غير معروفة/غير مكتملة بالحالة الحيّة — الرسم لا يدلّ على نوع المادة'); }
      }
    }
  }
  if (!lines.length && !insuratorImageCards.length) lines.push('لا توجد بيانات لهذا التصنيف بهذا الكشف');

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  mctx.font = '13px Tahoma, Arial, sans-serif';
  const wrapped = [];
  lines.forEach(line => wrapArabicText(mctx, line, CARD_W - PAD*2).forEach(l => wrapped.push(l)));

  const headerH = 40;
  const bodyH = wrapped.length ? (wrapped.length * 18 + 10) : 0;
  const totalH = headerH + bodyH + PAD*2;
  const scale = 1.3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(CARD_W * scale);
  canvas.height = Math.ceil(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, CARD_W, totalH);
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';

  let y = PAD + 12;
  ctx.fillStyle = '#1A2A46';
  ctx.font = 'bold 14px Tahoma, Arial, sans-serif';
  ctx.fillText(`الخط: ${lineOfficialName(r.line_name)||'-'}   |   برج: ${r.tower_number||'-'}   |   التاريخ: ${r.inspection_date||'-'}   |   الفني: ${r.created_by_name||'-'}`, CARD_W - PAD, y);
  y += 18;
  ctx.strokeStyle = '#E2E8F0'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(CARD_W - PAD, y); ctx.stroke();
  y += 20;

  if (wrapped.length) {
    ctx.font = '13px Tahoma, Arial, sans-serif';
    ctx.fillStyle = '#3C3C3C';
    wrapped.forEach(line => { ctx.fillText(line, CARD_W - PAD, y); y += 18; });
  }

  const textCard = { dataUrl: canvas.toDataURL('image/jpeg', 0.5), w: CARD_W, h: totalH };
  return [textCard, ...insuratorImageCards];
}

// بطاقة صورة عازل مستقلة (دائرة واحدة فقط) — تُستخدم بدل تضمين الصورة داخل بطاقة النص، حتى تُوزَّع
// على الصفحات بشكل مستقل ولا تنقطع لو تجاوزت المساحة المتبقية بالصفحة الحالية
async function buildInsulatorImageCard(r, insImg, titleLabel) {
  const CARD_W = 760, PAD = 18;
  const insImgEl = await loadImageFromDataUrl(insImg.dataUrl);
  const insDrawW = Math.min(CARD_W - PAD*2, 680);
  const insDrawH = insImgEl ? insDrawW * (insImg.h / insImg.w) : 0;
  const headerH = 34;
  const totalH = headerH + insDrawH + PAD*1.5;
  const scale = 1.3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(CARD_W * scale);
  canvas.height = Math.ceil(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, CARD_W, totalH);
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';

  let y = PAD;
  ctx.fillStyle = '#1A2A46';
  ctx.font = 'bold 13px Tahoma, Arial, sans-serif';
  ctx.fillText(`${titleLabel} — الخط: ${lineOfficialName(r.line_name)||'-'} | برج: ${r.tower_number||'-'}`, CARD_W - PAD, y);
  y += 16;

  if (insImgEl) {
    const insX = CARD_W - PAD - insDrawW;
    try { ctx.drawImage(insImgEl, insX, y, insDrawW, insDrawH); } catch(e) { console.warn('[tower-app] فشل رسم صورة العازل المستقلة بالتقرير', e); }
  }

  return { dataUrl: canvas.toDataURL('image/jpeg', 0.5), w: CARD_W, h: totalH };
}
// تحويل تصنيفات التقرير إلى أعمدة Excel مطابقة (من نفس تعريف EXPORT_COLUMNS الموحّد أصلاً)
const REPORT_CATEGORY_EXPORT_COLUMN_LABELS = {
  foundation: ['قواعد البرج'],
  iron: ['تقاطعات الحديد', 'ملحقات البرج'],
  insulator: ['عوازل الدائرة الأولى R', 'عوازل الدائرة الأولى S', 'عوازل الدائرة الأولى T', 'عوازل الدائرة الثانية R', 'عوازل الدائرة الثانية S', 'عوازل الدائرة الثانية T'],
  wires: ['أسلاك R', 'أسلاك S', 'أسلاك T'],
  ground: ['الأرضي 1', 'الأرضي 2'],
  fire: ['مسببات الحرائق'],
  road: ['وجود طريق', 'ملاحظات الطريق']
};
const REPORT_ALWAYS_COLUMNS = ['اسم الخط', 'تاريخ الكشف', 'رقم البرج', 'نوع البرج', 'الجهد', 'الموظف'];
function getReportExcelColumns(categories) {
  if (!categories) return EXPORT_COLUMNS; // "الكل" = كل الأعمدة
  const labels = new Set(REPORT_ALWAYS_COLUMNS);
  labels.add('ملاحظات');
  categories.forEach(cat => (REPORT_CATEGORY_EXPORT_COLUMN_LABELS[cat]||[]).forEach(l => labels.add(l)));
  return EXPORT_COLUMNS.filter(c => labels.has(c.label));
}

async function exportUnifiedReportExcel() {
  const types = getReportSelectedTypes();
  if (!types.length) { showToast('⚠️ اختر نوع بيانات واحد على الأقل', 'error'); return; }
  const categories = getReportSelectedCategories();
  showToast('⏳ جاري تجهيز البيانات...');

  const scopeE = reportCaptureScope(); const seqE = ++_reportExportSeq;
  const basisE = {};
  const inspections = await reportLoadInspections(types, true, basisE);
  if (inspections === null) return;
  const auxE = await reportEnsureAux(types, true, scopeE);
  // v335-C6r8: تغيّر المرشّحات/الجلسة أو تصدير أحدث أثناء التحضير = إلغاء صريح (لا خلط نطاقات ولا ناتج فارغ كاذب)
  if (auxE.stale || seqE !== _reportExportSeq || !reportScopeCurrent(scopeE)) { showToast(reportScopeChangedText(), 'error'); return; }
  if (!auxE.ok) { showToast(reportAuxText(auxE.failed), 'error'); return; }
  const treatments = types.includes('treatment') ? getReportFilteredTreatments(auxE.rows.treat) : [];
  const thermalForms = types.includes('thermal') ? getReportFilteredThermalForms(auxE.rows.forms) : [];
  const thermalRaw = types.includes('thermal') ? getReportFilteredThermalRaw(auxE.rows.raw) : [];

  if (!inspections.length && !treatments.length && !thermalForms.length && !thermalRaw.length) {
    showToast('⚠️ لا توجد بيانات مطابقة لإصدار تقرير', 'error');
    return;
  }

  await ensureXLSXLoaded(); // Lazy load: يضمن اكتمال تحميل XLSX قبل الاستخدام
  if (!reportExportValid(scopeE, seqE)) { showToast(reportScopeChangedText(), 'error'); return; }   // v335-C6r8c: بعد انتظار المكتبة
  const wb = XLSX.utils.book_new();

  if (inspections.length) {
    const cols = getReportExcelColumns(categories);
    const data = inspections.map(r => { const o = {}; cols.forEach(c => { o[c.label] = reportCell(c, r); }); return o; });
    { const notes = inspections.map(reportIdNote); if (notes.some(Boolean)) data.forEach((o, i) => { o['هوية البرج'] = notes[i]; }); }   // N25-R12: عمود الهوية فقط حيث يوجد فرق (رقم حالي مختلف / مؤرشف)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'كشف');
  }
  if (treatments.length) {
    const data = treatments.map(t => ({
      'اسم الخط': t.line_name,
      'رقم البرج': t.tower_number,
      'تاريخ المعالجة': t.treatment_date,
      'المعالج': t.treated_by || '',
      'العناصر المعالَجة': (t.items_treated||[]).map(i => i.label).join('، ')
    }));
    { const notes = treatments.map(t => { try { return csRowNote(t); } catch (e) { return ''; } }); if (notes.some(Boolean)) data.forEach((o, i) => { o['هوية البرج'] = notes[i]; }); }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'معالجات');
  }
  if (thermalForms.length || thermalRaw.length) {
    const data = [];
    // المصدر الأول: القراءات الخام (شاشة "كشف حراري ← جديد")
    thermalRaw.forEach(r => {
      data.push({
        'اسم الخط': r.line_name,
        'تاريخ الكشف': r.inspection_date,
        'المصدر': 'قراءة ميدانية',
        'الفني': r.created_by_name || '',
        'رقم البرج': r.tower_number,
        'R': r.r1, 'S': r.s1, 'T': r.t1,
        'الحمل (MW)': '',
        'الحرارة المحيطة': r.ambient_temp,
        'ملاحظات': '',
        ...((n) => n ? { 'هوية البرج': n } : {})((() => { try { return csRowNote(r); } catch (e) { return ''; } })())
      });
    });
    // المصدر الثاني: صفوف الاستمارات الرسمية
    thermalForms.forEach(f => {
      (f.rows||[]).forEach(row => {
        data.push({
          'اسم الخط': f.line_name,
          'تاريخ الكشف': f.inspection_date,
          'المصدر': 'استمارة رسمية',
          'الفني': f.created_by || '',
          'رقم البرج': row.tower_number,
          'R': row.r, 'S': row.s, 'T': row.t,
          'الحمل (MW)': row.load_mw,
          'الحرارة المحيطة': row.ambient,
          'ملاحظات': row.notes || ''
        });
      });
    });
    data.sort((a,b) => (a['اسم الخط']||'').localeCompare(b['اسم الخط']||'', 'ar') || (parseInt(a['رقم البرج'])||0) - (parseInt(b['رقم البرج'])||0));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'كشف حراري');
  }

  if (types.includes('inspection')) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ 'أساس بيانات الكشف': reportBasisText(false, basisE.basis) }]), 'أساس التقرير');
  if (!reportExportValid(scopeE, seqE)) { showToast(reportScopeChangedText(), 'error'); return; }   // v335-C6r8c: فوراً قبل كتابة الملف
  XLSX.writeFile(wb, 'تقرير_' + (types.includes('inspection') ? ((basisE.basis || _reportBasis).kind === 'current' ? 'حالي_' : 'تاريخي_') : '') + new Date().toISOString().split('T')[0] + '.xlsx');
  showToast('✅ تم تصدير Excel');
}

async function generateUnifiedReportPDF() {
  const types = getReportSelectedTypes();
  if (!types.length) { showToast('⚠️ اختر نوع بيانات واحد على الأقل', 'error'); return; }
  const categories = getReportSelectedCategories();

  const scopeP = reportCaptureScope(); const seqP = ++_reportExportSeq;
  const basisP = {};
  const inspections = await reportLoadInspections(types, true, basisP);
  if (inspections === null) return;
  const auxP = await reportEnsureAux(types, true, scopeP);
  if (auxP.stale || seqP !== _reportExportSeq || !reportScopeCurrent(scopeP)) { showToast(reportScopeChangedText(), 'error'); return; }
  if (!auxP.ok) { showToast(reportAuxText(auxP.failed), 'error'); return; }
  const treatments = types.includes('treatment') ? getReportFilteredTreatments(auxP.rows.treat) : [];
  const thermalRaw = types.includes('thermal') ? getReportFilteredThermalRaw(auxP.rows.raw) : [];
  const thermalForms = types.includes('thermal') ? getReportFilteredThermalForms(auxP.rows.forms) : [];

  if (!inspections.length && !treatments.length && !thermalRaw.length && !thermalForms.length) {
    showToast('⚠️ لا توجد بيانات مطابقة لإصدار تقرير', 'error');
    return;
  }

  showToast('⏳ جاري تحضير التقرير...');

  // قائمة موحّدة لكل (خط، برج) مذكور بأي من الأنواع المختارة — بدل أقسام منفصلة، كل برج يطلع
  // مرة وحدة وتحته كل بياناته بالترتيب: كشف ← معالجة ← ملاحظات الكشف الحراري (لو وُجدت)
  const towerMap = new Map();
  function addTower(line_name, tower_number, gkey) {
    if (!line_name || tower_number == null || tower_number === '') return;
    const key = gkey || (line_name + '||' + tower_number);
    if (!towerMap.has(key)) towerMap.set(key, { line_name, tower_number, gkey: key });
  }
  inspections.forEach(r => addTower(r.line_name, r.tower_number, csGroupKey(r)));   // N25-R5: البرج = هويته الدائمة على خط أُعيد ترقيمه
  treatments.forEach(t => addTower(t.line_name, t.tower_number, csGroupKey(t)));
  thermalRaw.forEach(r => addTower(r.line_name, r.tower_number, csGroupKey(r)));
  thermalForms.forEach(f => (f.rows||[]).forEach(row => addTower(f.line_name, row.tower_number, !csIsZero(f.line_name) ? 'F:' + f.line_name + '||' + row.tower_number : null)));
  const towerList = sortByLineThenTower([...towerMap.values()], 'tower_number');

  // v335-C6r8c: كل انتظار غير متزامن (مكتبة/بطاقات/مشاركة) يُتبع بإعادة التحقق من الجلسة والنطاق وتذكرة التصدير؛ الإبطال يوقف الإخراج
  const stopIfStale = () => { if (!reportExportValid(scopeP, seqP)) { const e = new Error('report_export_aborted'); e.aborted = true; throw e; } };
  try {
    await ensureJsPDFLoaded(); // Lazy load: يضمن اكتمال تحميل jsPDF قبل الاستخدام
    stopIfStale();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginX = 30, marginTop = 50, marginBottom = 26;
    let y = marginTop;

    function ensureSpace(h) {
      // لا نقفز لصفحة جديدة إلا لو فيه محتوى مرسوم أصلاً بالصفحة الحالية — بدون هذا الشرط،
      // أول بطاقة كبيرة كانت تدفع فوراً لصفحة ثانية وتترك الصفحة الأولى شبه فارغة (بس العنوان)
      if (y > marginTop && y + h > pageH - marginBottom) { doc.addPage(); y = marginTop; }
    }
    async function drawCard(card) {
      stopIfStale();
      const drawW = pageW - marginX*2;
      const drawH = card.h * (drawW / card.w);
      ensureSpace(drawH + 8);
      doc.addImage(card.dataUrl, 'JPEG', marginX, y, drawW, drawH);
      y += drawH + 8;
    }

    doc.setFontSize(13); doc.setTextColor(0,0,0);
    doc.text('Unified Report', pageW/2, 26, { align: 'center' });
    doc.setFontSize(9);
    doc.text(new Date().toLocaleDateString('en-GB') + (types.includes('inspection') ? '  |  ' + reportBasisText(true, basisP.basis) : ''), pageW/2, 38, { align: 'center' });
    y = 50;

    for (const { line_name, tower_number, gkey } of towerList) {
      const insForTower = inspections.filter(r => csGroupKey(r) === gkey);
      const treatForTower = treatments.filter(t => csGroupKey(t) === gkey);
      const thermalNotes = types.includes('thermal') ? getThermalNotesForTower(line_name, tower_number, thermalRaw, thermalForms, gkey) : [];

      for (const r of insForTower) { for (const card of await buildReportInspectionCardCanvas(r, categories)) await drawCard(card); }
      for (const t of treatForTower) { try { t._idNote = csRowNote(t); } catch (e) { t._idNote = ''; } await drawCard(await buildTreatLogRecordCanvas(t)); }   // N25-R12
      if (thermalNotes.length) await drawCard(await buildThermalNotesCardCanvas(line_name, tower_number, thermalNotes));
    }

    stopIfStale();
    const blob = doc.output('blob');
    const filename = 'تقرير_' + (types.includes('inspection') ? ((basisP.basis || _reportBasis).kind === 'current' ? 'حالي_' : 'تاريخي_') : '') + new Date().toISOString().split('T')[0] + '.pdf';
    stopIfStale();
    await shareOrDownloadFile(blob, filename, 'application/pdf');
    showToast('✅ تم تجهيز التقرير');
  } catch (err) {
    if (err && err.aborted) { showToast(reportScopeChangedText(), 'error'); return; }
    console.error(err);
    showToast('❌ تعذر تجهيز التقرير', 'error');
  }
}

// ========================
// المركز الموحّد: تصفح خط ← تاريخ ← تفاصيل (كشف بصري / كشف حراري / سجل معالجات)
// ========================
let hubBrowseType = null; // 'visual' | 'thermal' | 'treat'
let hubSelectedLine = null;
let hubSelectedDate = null;
let hubDayIndex = null;

function showHubView(id) {
  ['hubHomeView','hubLinesView','hubDatesView','hubDetailView'].forEach(v => {
    const el = document.getElementById(v);
    if (el) el.style.display = (v === id) ? '' : 'none';
  });
}

async function openRecordsHub() {
  showHubView('hubHomeView');
  hubBrowseType = null; hubSelectedLine = null; hubSelectedDate = null; hubDayIndex = null;
  await openReportsPage(); // يهيّئ فلاتر ونتائج قسم التصدير (كما هو تماماً)
}

// يرجّع كل المجموعات (خط+تاريخ) لنوع معيّن، بكل عناصرها
function getHubGroups(type) {
  const map = new Map();
  function ensure(line, date) {
    const key = line + '||' + date;
    if (!map.has(key)) map.set(key, { line_name: line, date, items: [], raw: [], forms: [] });
    return map.get(key);
  }
  if (type === 'visual') {
    // نستخدم "records" (كاش آخر 6 أشهر، محدود الحجم أصلاً) بدل fullRecordsCache — لأن الأخير صار
    // يحتوي "آخر حالة لكل برج" بس (رؤية latest_inspections)، وما يصلح لتصفّح تواريخ متعددة بالتاريخ
    // v335-C6r11 (N03): هذا المسار صار للوضع المحلي (انقطاع) فقط؛ الوضع المتصل يُحمَّل بطبقات (hubVisualOpen)
    (records||[]).forEach(r => { if (r.line_name && r.inspection_date && !hubVoided(r.id)) ensure(r.line_name, r.inspection_date).items.push(r); });
  } else if (type === 'treat') {
    // v335-C6r21 (P01-B1): لا مجموعات من جدول كامل — أرشيف المعالجات يُبنى عند الطلب (hubTreat*): خط ← فهرس تواريخ خفيف ← تفاصيل اليوم
  } else if (type === 'thermal') {
    (thermalRecords||[]).forEach(r => { if (r.line_name && r.inspection_date) ensure(r.line_name, r.inspection_date).raw.push(r); });
    (reportThermalFormsCache||[]).forEach(f => { if (f.line_name && f.inspection_date) ensure(f.line_name, f.inspection_date).forms.push(f); });
  }
  return map;
}

// ========================
// v335-C6r11 (N03): أرشيف الكشف البصري بطبقات: فهرس خطوط خفيف ← تواريخ الخط ← أبراج التاريخ ← تفاصيل كاملة عند الطلب
// (دلالات الأرشيف التاريخي كما هي: نافذة 6 أشهر، إخفاء الملغى بعلامات opsLoadMarks، لا استبدال بفهرس الحالة الحالية)
// ========================
function _hubLvHome() { _hubSeq++; showHubView('hubHomeView'); }
function _hubLvLines() { _hubSeq++; showHubView('hubLinesView'); }
function _hubLvDates() { _hubSeq++; showHubView('hubDatesView'); }
let _hubSeq = 0;   // يزيد مع كل تنقّل/رجوع/خروج: أي ردّ بدأ قبله يُهمَل
function _hubV0() { return { mode: null, lines: [], line: null, dates: [], date: null, towers: [] }; }
let _hubV = _hubV0();
function hubVisualReset() { _hubSeq++; _hubV = _hubV0(); hubDayIndex = null; }
function hubVoided(id) { try { return typeof opsIsVoided === 'function' && opsIsVoided(id); } catch (e) { return false; } }
function hubCutoffDate() { const d = new Date(); d.setMonth(d.getMonth() - 6); return d.toISOString().split('T')[0]; }
const HUB_LIGHT_FIELDS = 'id,line_name,tower_number,tower_id,tower_type,created_by_name,created_at,inspection_date,sev_foundation,sev_iron,sev_insulator,sev_wires,sev_ground,sev_fire';
function _hubGuard() {
  const seq = ++_hubSeq, s = _reportSess();
  return { seq, ok: () => seq === _hubSeq && _reportSessOk(s) && hubBrowseType === 'visual' };
}

// فهرس الخطوط: SQL 52 إن وُجد (وضع حيّ)، وإلا إسقاط خفيف (id,line_name,inspection_date) على app_data_read نفسه
async function hubFetchLineIndex(cutoff) {
  if (typeof csLiveEnabled === 'function' && csLiveEnabled()) {
    const r = await csCall('app_visual_archive_index', { p_from: cutoff });
    if (r && r.stale) { const e = new Error('session_changed'); e.stale = true; throw e; }
    if (r && r.ok === true && Array.isArray(r.lines)) return r.lines.map(x => ({ line_name: x.line_name, dates: Number(x.dates) || 0, towers: Number(x.towers) || 0 }));
    if (r && r.code === 'network') throw new Error('network');
  }
  const rows = await fetchAllPages(`inspections?select=id,line_name,tower_number,inspection_date&inspection_date=gte.${cutoff}&order=created_at.desc`);
  const per = new Map();
  rows.forEach(r => {
    if (!r.line_name || !r.inspection_date || hubVoided(r.id)) return;
    if (!per.has(r.line_name)) per.set(r.line_name, { line_name: r.line_name, dset: new Set(), tset: new Set() });
    const o = per.get(r.line_name); o.dset.add(r.inspection_date); o.tset.add(String(r.tower_number) + '|' + r.inspection_date);   // v335-C6r14 (N20): كشف يومي = (برج، تاريخ)
  });
  return [...per.values()].map(o => ({ line_name: o.line_name, dates: o.dset.size, towers: o.tset.size }));
}

async function hubVisualOpen() {
  const g = _hubGuard();
  _hubV = _hubV0();
  const cutoff = hubCutoffDate();
  let idx = null, err = null;
  const [, res] = await Promise.all([
    (typeof opsLoadMarks === 'function' ? opsLoadMarks() : Promise.resolve()).catch(() => {}),
    hubFetchLineIndex(cutoff).then(v => ({ v }), e => ({ e }))
  ]);
  if (!g.ok()) return;
  if (res && res.v) idx = res.v; else err = res && res.e;
  if (err && err.stale) return;
  if (idx) { _hubV.mode = 'remote'; _hubV.lines = idx; }
  else {
    // انقطاع/فشل: السجلات المحلية المحفوظة (نفس سلوك loadRecords السابق) — تصفّح محلي كامل
    _hubV.mode = 'local';
    if (!(records && records.length)) { try { records = JSON.parse(localStorage.getItem(DB_KEY) || '[]'); } catch (e) { records = []; } }
    showToast('⚠️ تعذر الاتصال، عرض بيانات محفوظة', 'error');
  }
  renderHubLines();
  showHubView('hubLinesView');
}

async function hubVisualOpenLine(line) {
  const g = _hubGuard();
  showToast('⏳ جاري التحميل...');
  const cutoff = hubCutoffDate();
  let rows;
  try {
    const out = await Promise.all([
      (typeof opsLoadMarks === 'function' ? opsLoadMarks() : Promise.resolve()).catch(() => {}),
      fetchAllPages(`inspections?select=id,tower_number,inspection_date&line_name=eq.${encodeURIComponent(line)}&inspection_date=gte.${cutoff}&order=inspection_date.desc`)
    ]);
    rows = out[1];
  } catch (e) { if (g.ok() && !(e && e.stale)) showToast('❌ تعذّر تحميل تواريخ الخط', 'error'); return; }
  if (!g.ok()) return;
  hubSelectedLine = line; _hubV.line = line; _hubV.dates = rows; _hubV.date = null; _hubV.towers = [];
  pushLevel(_hubLvLines);
  renderHubDates();
  showHubView('hubDatesView');
}

async function hubVisualOpenDate(date) {
  const g = _hubGuard();
  showToast('⏳ جاري التحميل...');
  let rows;
  try {
    rows = await fetchAllPages(`inspections?select=${HUB_LIGHT_FIELDS}&line_name=eq.${encodeURIComponent(hubSelectedLine)}&inspection_date=eq.${encodeURIComponent(date)}&order=tower_number.asc`);
  } catch (e) { if (g.ok() && !(e && e.stale)) showToast('❌ تعذّر تحميل أبراج هذا التاريخ', 'error'); return; }
  if (!g.ok()) return;
  hubSelectedDate = date; _hubV.date = date; _hubV.towers = rows;
  pushLevel(_hubLvDates);
  renderHubDetail();
  showHubView('hubDetailView');
}

// صف تاريخي كامل (select=*) عند الحاجة فقط (فتح للتعديل / إلغاء برج). لا يُكتفى بتطابق id ولا بصف ملخّص (fullRecordsCache/records الجزئي):
// نجلب الصف من السيرفر دائماً، نتحقق من اكتماله، ثم نستبدل أي مدخل سابق بنفس id في records كي لا يحجب الصف الكامل صفٌّ جزئي.
function _hubIsFullRow(r) { return !!r && typeof r === 'object' && 'insulator_cycle' in r && 'insulator_svg_r' in r && 'tower_foundations' in r && 'created_at' in r; }
// لقطة هوية الإجراء (بدون زيادة المتسلسلة): تنقّل/رجوع/تغيير نطاق/خروج/تبديل صفحة أثناء الانتظار = إلغاء
function _hubActionSnap() {
  const seq = _hubSeq, s = _reportSess(), nav = pageNavigationRequestSeq, line = hubSelectedLine, date = hubSelectedDate;
  const det = document.getElementById('hubDetailView');
  return { ok: () => seq === _hubSeq && _reportSessOk(s) && nav === pageNavigationRequestSeq && hubBrowseType === 'visual' && hubSelectedLine === line && hubSelectedDate === date && !!det && det.style.display !== 'none' };
}
async function hubFetchFull(id, snap) {
  try {
    // v335-C6r14 (N20): البطاقة = كشف يومي؛ نجلب كل صفوف اليوم (غالباً صف واحد) ونركّبها في سجل واحد معرّفه معرّف الأساس
    const cur = (typeof getCurrentHubGroup === 'function' ? getCurrentHubGroup() : null), comp = cur && cur.items ? cur.items.find(x => String(x.id) === String(id)) : null;
    const ids = comp && comp._day && comp._day.ids && comp._day.ids.length ? comp._day.ids : [id];
    // app_data_read لا يدعم المعامل in: طلب eq لكل صف من صفوف اليوم (عادةً واحد أو اثنان) بالتوازي
    const resp = await Promise.all(ids.map(i => sbFetch(`inspections?select=*&id=eq.${encodeURIComponent(i)}`)));
    if (!snap.ok()) return null;
    if (!resp.every(r => r && r.ok)) return null;
    const rows = (await Promise.all(resp.map(r => r.json()))).map(a => Array.isArray(a) ? a[0] : null);
    if (!snap.ok()) return null;
    if (!rows.every(x => x && _hubIsFullRow(x)) || !rows.some(x => String(x.id) === String(id))) return null;
    const row = dayCompose(rows)[0];
    if (!row || String(row.id) !== String(id)) return null;
    const i = (records || []).findIndex(x => x.id === row.id);
    if (i >= 0) records[i] = row; else records.unshift(row);   // الاستبدال (لا التجاهل): الصف الكامل هو ما يجده editRecordImpl/opsDeleteInspection أولاً
    return row;
  } catch (e) { return null; }
}
// ---- v335-C6r12 (N19): أصل تعديل الأرشيف. التعديل يفتح صفحة النموذج؛ عند الحفظ/الإلغاء/الإغلاق/رجوع (كلها تمرّ عبر cancelEdit) نعود مباشرة لنفس
// طبقة الأرشيف (خط/تاريخ/سجل) ونفس موضع التمرير، بلا ضغطة رجوع إضافية. المحررات المفتوحة من مواقع أخرى بلا أصل = سلوكها كما كان.
let _hubEditPending = null;
function _hubScrollSnap(id) {
  const list = document.getElementById('hubDetailList');
  const row = list && list.querySelector('[data-rec-id="' + String(id).replace(/"/g, '') + '"]');
  const sc = [];
  for (let n = list; n && n !== document.body && n !== document.documentElement; n = n.parentElement) if (n.scrollTop > 0 || n.scrollLeft !== 0) sc.push([n, n.scrollTop, n.scrollLeft]);
  return { x: window.pageXOffset || 0, y: window.pageYOffset || 0, sc, rowTop: row ? row.getBoundingClientRect().top : null };
}
function _hubRestoreScroll(sn, id) {
  const nav = pageNavigationRequestSeq, hs = _hubSeq;
  const apply = () => {
    // تنقّل/خروج/تغيير طبقة بعد العودة: الاستدعاءات المؤجَّلة لا تحرّك أي صفحة أخرى
    const pg = document.getElementById('page-recordsHub');
    if (nav !== pageNavigationRequestSeq || hs !== _hubSeq || !pg || !pg.classList.contains('active') || hubBrowseType !== 'visual') return;
    sn.sc.forEach(r => { if (r[0].isConnected) { r[0].scrollTop = r[1]; r[0].scrollLeft = r[2]; } });
    try { window.scrollTo({ top: sn.y, left: sn.x, behavior: 'instant' }); } catch (e) { window.scrollTo(sn.x, sn.y); }
    const list = document.getElementById('hubDetailList');
    const row = list && list.querySelector('[data-rec-id="' + String(id).replace(/"/g, '') + '"]');
    if (row && sn.rowTop != null) { const d = row.getBoundingClientRect().top - sn.rowTop; if (Math.abs(d) > 1) window.scrollBy(0, d); }
  };
  apply(); requestAnimationFrame(() => { apply(); setTimeout(apply, 150); });
}
// يُستدعى من editRecordImpl فور تأكده من وجود السجل؛ يعيد الأصل (أو null) ويستهلك المعلّق
function hubEditNavReset() { _hubEditPending = null; }   // أي تنقّل بين الصفحات يُبطل طلب فتح معلّق (يُستدعى من showPage)
function hubTakeEditOrigin(id) {
  const o = _hubEditPending;
  if (!o || String(o.id) !== String(id)) return null;   // طلب آخر (أحدث) يملك الأصل: لا نمسّه
  _hubEditPending = null;
  if (o.nav !== pageNavigationRequestSeq || !_reportSessOk(o.sess) || o.hubSeq !== _hubSeq) return null;
  return o;
}
function _hubReturnFromEdit(o) {   // o.nav = ترقيم التنقّل بعد فتح النموذج؛ أي تنقّل لاحق أو خروج أو تغيير نطاق = لا عودة
  const form = document.getElementById('page-form');
  if (!(o.nav === pageNavigationRequestSeq && _reportSessOk(o.sess) && o.hubSeq === _hubSeq && hubBrowseType === 'visual' && hubSelectedLine === o.line && hubSelectedDate === o.date && form && form.classList.contains('active'))) return;
  const full = (records || []).find(x => x.id === o.id);
  const lr = (_hubV.towers || []).find(x => x.id === o.id);
  if (full && lr) Object.keys(lr).forEach(k => { if (k in full) lr[k] = full[k]; });   // أثر الحفظ المحلي على الصف الخفيف
  isGoingBack = true;
  if (pageStack.length && pageStack[pageStack.length - 1] === 'recordsHub') pageStack.pop();
  showPage('recordsHub');
  levelStack = o.levels.slice(); pageStack = o.pages.slice();
  renderHubDetail();
  showHubView('hubDetailView');
  _hubRestoreScroll(o.snap, o.id);
}
async function hubEditRecord(id) {
  const snap = _hubActionSnap();
  const sn = _hubScrollSnap(id), levels = levelStack.slice(), pages = pageStack.slice();
  if (_hubV.mode === 'remote') {
    const row = await hubFetchFull(id, snap);
    if (!snap.ok()) return;                                   // رجوع/تنقّل/خروج أثناء الجلب: لا محرر
    if (!row) { showToast('❌ تعذّر تحميل تفاصيل السجل', 'error'); return; }
  }
  const o = { id, line: hubSelectedLine, date: hubSelectedDate, nav: pageNavigationRequestSeq, hubSeq: _hubSeq, sess: _reportSess(), snap: sn, levels, pages, back: null };
  o.back = () => _hubReturnFromEdit(o);
  _hubEditPending = o;   // يحلّ محل أي طلب أقدم؛ يبقى حتى يُستهلك عند فتح المحرر أو ينتهي هذا الطلب نفسه (فشل تحميل/إبطال/سجل غير موجود)
  try { await editRecord(id); } catch (e) { /* المحرر سجّل الخطأ */ }
  if (_hubEditPending === o) _hubEditPending = null;   // لا يمسح أصل طلب أحدث
}

const HUB_TYPE_LABELS = { visual: '👁️ الكشف البصري', thermal: '🌡️ الكشف الحراري', treat: '🔧 سجل المعالجات' };

async function openHubBrowse(type) {
  hubBrowseType = type;
  pushLevel(_hubLvHome);
  await hubLoadChronological(type);
}

async function hubLoadChronological(type) {
  const seq = ++_hubSeq, session = _reportSess();
  const alive = () => seq === _hubSeq && _reportSessOk(session) && hubBrowseType === type;
  hubDayIndex = null;
  hubSelectedLine = hubSelectedDate = null;
  showHubView('hubLinesView');
  const list = document.getElementById('hubLinesList');
  list.textContent = 'جاري تحميل تواريخ الأرشيف…';
  let days = [], partial = false;
  try {
    if (type === 'visual') {
      _hubV = _hubV0();
      const cutoff = hubCutoffDate();
      await Promise.all([
        opsLoadMarks().catch(() => {}),
        fetchAllPages(`inspections?select=id,line_name,tower_number,inspection_date&inspection_date=gte.${cutoff}&order=created_at.desc`).then(rows => { days = rows; })
      ]);
      if (!alive()) return;
      _hubV.mode = 'remote';
      days = days.filter(r => !hubVoided(r.id)).map(r => [r.inspection_date, r.line_name]);
    } else if (type === 'treat') {
      await featLoadModule('hist');
      if (!alive()) return;
      hubTreatReset();
      _hubTreat = { sess: session, slim: null, line: null, partial: false, day: null };
      let rows;
      try {
        rows = await histFetchAll({}, { select: 'id,line_name,treatment_date,created_at', batch: HIST_SLIM_BATCH, alive, max: HUB_TREAT_INDEX_CAP });
      } catch (e) {
        if (!e.capped) throw e;
        rows = histMarkRows(e.rows); partial = true;
      }
      if (!alive()) return;
      days = rows.map(r => [r.treatment_date, r.line_name]);
    } else {
      await Promise.all([loadThermalArchive(), loadReportThermalForms()]);
      if (!alive()) return;
      days = [...getHubGroups('thermal').values()].map(g => [g.date, g.line_name]);
    }
  } catch (e) {
    if (!alive()) return;
    if (type === 'visual' && navigator.onLine === false) {
      _hubV.mode = 'local';
      if (!(records && records.length)) { try { records = JSON.parse(localStorage.getItem(DB_KEY) || '[]'); } catch (e) { records = []; } }
      days = [...getHubGroups('visual').values()].map(g => [g.date, g.line_name]);
      partial = true;
    } else {
      list.textContent = 'تعذّر تحميل الأرشيف';
      const retry = document.createElement('button');
      retry.className = 'btn-sm btn-primary'; retry.textContent = 'إعادة المحاولة';
      retry.onclick = () => hubLoadChronological(type);
      list.appendChild(retry); return;
    }
  }
  const index = new Map();
  days.forEach(([date, line]) => {
    if (!date || !line) return;
    if (!index.has(date)) index.set(date, new Set());
    index.get(date).add(line);
  });
  hubDayIndex = index;
  const dates = [...index.keys()].sort((a, b) => b.localeCompare(a));
  list.innerHTML = `<div class="page-title" style="grid-column:1/-1">${HUB_TYPE_LABELS[type]} — اختر التاريخ</div>`;
  if (partial) {
    const msg = document.createElement('p');
    msg.textContent = type === 'treat' ? 'تظهر أحدث التواريخ ضمن حد عرض الأرشيف.' : 'تُعرض التواريخ المحفوظة على هذا الجهاز.';
    list.appendChild(msg);
  }
  if (!dates.length) { list.append('لا توجد بيانات'); return; }
  dates.forEach(date => hubChronologicalCard(list, date, '📅', () => hubShowDayLines(date)));
}

function hubChronologicalCard(list, label, icon, open) {
  const card = document.createElement('button');
  card.type = 'button'; card.className = 'card';
  const image = document.createElement('span'); image.className = 'icon'; image.textContent = icon;
  const text = document.createElement('span'); text.className = 'label'; text.textContent = label;
  card.append(image, text); card.onclick = open; list.appendChild(card);
}

function hubShowDayLines(date) {
  if (!hubDayIndex || !hubDayIndex.has(date)) return;
  hubSelectedDate = date;
  pushLevel(_hubLvLines);
  renderHubDayLines();
  showHubView('hubDatesView');
}

function renderHubDayLines() {
  const list = document.getElementById('hubDatesList');
  list.innerHTML = '<div class="page-title" style="grid-column:1/-1"></div>';
  list.firstChild.textContent = hubSelectedDate + ' — اختر الخط';
  const date = hubSelectedDate;
  const lines = sortLineNames([...hubDayIndex.get(date)]);
  let previous = null;
  lines.forEach(line => {
    const voltage = lineVoltageForOrder(line);
    if (previous !== null && voltage !== previous) {
      const separator = document.createElement('hr');
      separator.style.gridColumn = '1/-1'; separator.style.width = '100%';
      list.appendChild(separator);
    }
    previous = voltage;
    hubChronologicalCard(list, line, '⚡', () => {
      hubSelectedLine = line;
      if (hubBrowseType === 'visual') _hubV.line = line;
      if (hubBrowseType === 'treat' && _hubTreat) _hubTreat.line = line;
      openHubDetail(date);
    });
  });
}

function renderHubLines() {
  const perLine = new Map();
  if (hubBrowseType === 'treat') return hubTreatRenderLines();
  if (hubBrowseType === 'visual' && _hubV.mode === 'remote') _hubV.lines.forEach(l => { if (l.dates > 0) perLine.set(l.line_name, l.dates); });
  else [...getHubGroups(hubBrowseType).values()].forEach(g => { perLine.set(g.line_name, (perLine.get(g.line_name)||0) + 1); });
  const lines = sortLineNames([...perLine.keys()]);   // N25-R6s
  const list = document.getElementById('hubLinesList');
  if (!lines.length) { list.innerHTML = `<div class="empty-state">لا توجد بيانات ${HUB_TYPE_LABELS[hubBrowseType]} بعد</div>`; return; }
  list.innerHTML = `<div class="page-title" style="grid-column:1/-1;font-size:1.05rem">${HUB_TYPE_LABELS[hubBrowseType]} — اختر الخط</div>` +
    lines.map(line => `<div class="card" onclick="openHubDates('${line.replace(/'/g,"\\'")}')"><span class="icon">⚡</span><span class="label">${lineOfficialName(line)}</span><span class="sublabel">${perLine.get(line)} تاريخ كشف</span></div>`).join('');
}

function openHubDates(line) {
  if (hubBrowseType === 'visual' && _hubV.mode === 'remote') return hubVisualOpenLine(line);
  hubSelectedLine = line;
  pushLevel(_hubLvLines);
  if (hubBrowseType === 'treat') { showHubView('hubDatesView'); return hubTreatLoadDates(line); }
  renderHubDates();
  showHubView('hubDatesView');
}

// N25R55 Archive3: ترتيب تاريخي بصري فقط (سنة/شهر) فوق بطاقات التواريخ؛ لا يغيّر المعرّفات ولا الأحداث ولا الحذف ولا حالة الخط.
const _HUB_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
function hubYmHeader(date, prev) {
  const m = /^(\d{4})-(\d{2})/.exec(date || ''); const ym = m ? m[1] + '-' + m[2] : '';
  if (ym === prev.ym) return ''; prev.ym = ym;
  return `<div class="hub-ym" style="grid-column:1/-1;font-weight:700;color:#1F3A5F;border-bottom:1px solid #CBD5E0;padding:6px 2px;margin-top:6px">${m ? m[1] + ' — ' + (_HUB_MONTHS[+m[2] - 1] || m[2]) : 'بلا تاريخ'}</div>`;
}
function renderHubDates() {
  if (hubDayIndex && hubDayIndex.has(hubSelectedDate)) { renderHubDayLines(); return; }
  let groups;
  if (hubBrowseType === 'treat') return hubTreatRenderDates();
  if (hubBrowseType === 'visual' && _hubV.mode === 'remote') {
    const per = new Map();   // v335-C6r14 (N20): عدد الأبراج = أبراج مميّزة لكل تاريخ (لا صفوفاً)
    _hubV.dates.forEach(r => { if (r.inspection_date && !hubVoided(r.id)) { if (!per.has(r.inspection_date)) per.set(r.inspection_date, new Set()); per.get(r.inspection_date).add(String(r.tower_number)); } });
    groups = [...per.entries()].map(([date, set]) => ({ line_name: hubSelectedLine, date, items: { length: set.size }, raw: [], forms: [] })).sort((a,b) => (b.date||'').localeCompare(a.date||''));
  } else {
    const map = getHubGroups(hubBrowseType);
    groups = [...map.values()].filter(g => g.line_name === hubSelectedLine).sort((a,b) => (b.date||'').localeCompare(a.date||''));
  }
  const list = document.getElementById('hubDatesList');
  if (!groups.length) { list.innerHTML = '<div class="empty-state">لا توجد تواريخ</div>'; return; }
  list.innerHTML = `<div class="page-title" style="grid-column:1/-1;font-size:1.05rem">${hubSelectedLine} — اختر التاريخ</div>` +
    (() => { const prev = { ym: null }; return groups.map(g => {
      let count, unit;
      if (hubBrowseType === 'thermal') { count = g.raw.length + g.forms.length; unit = 'قراءة/استمارة'; }
      else { count = g.items.length; unit = hubBrowseType === 'treat' ? 'معالجة' : 'برج'; }
      return hubYmHeader(g.date, prev) + `<div class="card" onclick="openHubDetail('${(g.date||'').replace(/'/g,"\\'")}')"><span class="icon">📅</span><span class="label">${g.date}</span><span class="sublabel">${count} ${unit}</span></div>`;
    }).join(''); })();
}

function openHubDetail(date) {
  if (hubBrowseType === 'visual' && _hubV.mode === 'remote') return hubVisualOpenDate(date);
  hubSelectedDate = date;
  pushLevel(_hubLvDates);
  if (hubBrowseType === 'treat') { showHubView('hubDetailView'); return hubTreatLoadDay(hubSelectedLine, date); }
  renderHubDetail();
  showHubView('hubDetailView');
}

function getCurrentHubGroup() {
  if (hubBrowseType === 'visual' && _hubV.mode === 'remote') {
    if (_hubV.line !== hubSelectedLine || _hubV.date !== hubSelectedDate) return undefined;
    return { line_name: hubSelectedLine, date: hubSelectedDate, items: dayCompose(_hubV.towers, hubVoided), raw: [], forms: [] };   // v335-C6r14 (N20): بطاقة واحدة لكل برج في التاريخ
  }
  if (hubBrowseType === 'treat') {
    const d = _hubTreat && _hubTreat.day;
    if (!d || d.line !== hubSelectedLine || d.date !== hubSelectedDate) return undefined;
    return { line_name: d.line, date: d.date, items: d.rows.filter(t => !hubVoided(t.id)), raw: [], forms: [] };
  }
  const map = getHubGroups(hubBrowseType);
  return map.get(hubSelectedLine + '||' + hubSelectedDate);
}

// ========================
// v335-C6r21 (P01-B1): أرشيف المعالجات عند الطلب. لا يوجد RPC تجميع للمعالجات، لذا: الخطوط من LINES_DATA (بلا عدّاد)،
// تواريخ الخط من فهرس خفيف (id,treatment_date,created_at لهذا الخط وحده، ≤1000 صف/طلب، بسقف) ثم تفاصيل اليوم على دفعات من 100.
// كل ردّ يُفحص بـ(تسلسل الطلب + _hubSeq + الجلسة + نوع الأرشيف)؛ لا تنزيل للجدول كاملاً ولا لخطوط لم تُفتح.
// ========================
const HUB_TREAT_INDEX_CAP = 20000;
let _hubTreat = null, _hubTreatReq = 0;
function hubTreatReset() { _hubTreatReq++; _hubTreat = null; }
function hubTreatDayRows() { return (_hubTreat && _hubTreat.day) ? _hubTreat.day.rows : []; }
function _hubTreatGuard() { const req = ++_hubTreatReq, s = _reportSess(), hs = _hubSeq; return { req, ok: () => req === _hubTreatReq && hs === _hubSeq && _reportSessOk(s) && hubBrowseType === 'treat' && !!_hubTreat }; }
function _hubTreatErrHtml(e, retryFn) {
  const off = (typeof histNetErr === 'function' && histNetErr(e));
  return `<div class="empty-state" style="${off ? 'background:#EBF4FF;color:#2C5282' : 'background:#FEF3C7;color:#92400E'};border-radius:8px;padding:12px;grid-column:1/-1" role="${off ? 'status' : 'alert'}">${off ? '📴 لا يوجد اتصال — يلزم الاتصال لتصفح أرشيف المعالجات' : '⚠️ تعذّر تحميل البيانات (خطأ بالخادم أو الاتصال). هذا لا يعني عدم وجود معالجات.'}<div style="margin-top:10px"><button class="btn-sm btn-primary" onclick="${retryFn}">🔄 إعادة المحاولة</button></div></div>`;
}

async function hubTreatOpen() {
  try { await featLoadModule('hist'); } catch (e) { showToast('❌ تعذر تحميل هذا الجزء، تأكد من الاتصال وحاول مرة ثانية', 'error'); return; }
  _hubTreatReq++;
  _hubTreat = { sess: _reportSess(), slim: null, line: null, partial: false, day: null };
  hubTreatRenderLines();
  showHubView('hubLinesView');
}

function hubTreatRenderLines() {
  const lines = lineCatalogNames();   // N25-R6s3
  const list = document.getElementById('hubLinesList');
  list.innerHTML = `<div class="page-title" style="grid-column:1/-1;font-size:1.05rem">${HUB_TYPE_LABELS.treat} — اختر الخط</div>` +
    lines.map(line => `<div class="card" onclick="openHubDates('${line.replace(/'/g, "\\'")}')"><span class="icon">⚡</span><span class="label">${escapeHtml(line)}</span><span class="sublabel">عرض تواريخ المعالجات</span></div>`).join('');
}

async function hubTreatLoadDates(line) {
  const g = _hubTreatGuard(), H = _hubTreat; if (!H) return;
  H.line = line; H.slim = null; H.day = null; H.partial = false;
  const list = document.getElementById('hubDatesList');
  list.innerHTML = '<div class="empty-state" style="grid-column:1/-1" role="status">⏳ جاري تحميل تواريخ المعالجات...</div>';
  try {
    if (navigator.onLine === false && !lcOffOK('treatments')) { const e = new Error('offline'); e.offline = true; throw e; }   // N25R50: مع النسخة المحلية تُقرأ المعالجات بلا اتصال
    let rows;
    try {
      rows = await histFetchAll({ line }, { select: 'id,line_name,treatment_date,created_at', batch: HIST_SLIM_BATCH, alive: g.ok, max: HUB_TREAT_INDEX_CAP });
    } catch (e) {
      if (e && e.capped) { rows = histMarkRows(e.rows); H.partial = true; } else throw e;
    }
    if (!g.ok()) return;
    H.slim = rows;
    hubTreatRenderDates();
  } catch (e) {
    if (!g.ok() || (e && (e.aborted || e.stale))) return;
    console.warn('[tower-app] تعذّر تحميل تواريخ المعالجات', e);
    list.innerHTML = _hubTreatErrHtml(e, 'hubTreatRetry()');
  }
}

function hubTreatRenderDates() {
  const H = _hubTreat, list = document.getElementById('hubDatesList');
  if (!H || !H.slim) return;
  const per = new Map();
  H.slim.forEach(t => { if (t.treatment_date && !hubVoided(t.id)) per.set(t.treatment_date, (per.get(t.treatment_date) || 0) + 1); });
  const groups = [...per.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  if (!groups.length) { list.innerHTML = '<div class="empty-state" style="grid-column:1/-1">لا توجد تواريخ</div>'; return; }
  list.innerHTML = `<div class="page-title" style="grid-column:1/-1;font-size:1.05rem">${escapeHtml(hubSelectedLine)} — اختر التاريخ</div>` +
    (H.partial ? `<div class="empty-state" style="grid-column:1/-1;color:#92400E;background:#FEF3C7;border-radius:8px;padding:10px" role="alert">⚠️ عُرضت أحدث ${HUB_TREAT_INDEX_CAP} معالجة لهذا الخط فقط — التواريخ الأقدم غير ظاهرة هنا (استخدم سجل المعالجات بفلتر التاريخ).</div>` : '') +
    (() => { const prev = { ym: null }; return groups.map(([date, count]) => hubYmHeader(date, prev) + `<div class="card" onclick="openHubDetail('${date.replace(/'/g, "\\'")}')"><span class="icon">📅</span><span class="label">${date}</span><span class="sublabel">${count} معالجة</span></div>`).join(''); })();
}

async function hubTreatLoadDay(line, date) {
  const g = _hubTreatGuard(), H = _hubTreat; if (!H) return;
  H.day = null;
  const summary = document.getElementById('hubDetailSummary'), list = document.getElementById('hubDetailList');
  summary.innerHTML = '<p role="status">⏳ جاري تحميل معالجات هذا التاريخ...</p>'; list.innerHTML = '';
  try {
    if (navigator.onLine === false && !lcOffOK('treatments')) { const e = new Error('offline'); e.offline = true; throw e; }   // N25R50: مع النسخة المحلية تُقرأ المعالجات بلا اتصال
    const rows = await histFetchAll({ line, from: date, to: date }, { alive: g.ok, onProgress: n => { if (g.ok()) summary.innerHTML = `<p role="status">⏳ جاري التحميل... ${n}</p>`; } });
    if (!g.ok()) return;
    H.day = { line, date, rows };
    renderHubDetail();
  } catch (e) {
    if (!g.ok() || (e && (e.aborted || e.stale))) return;
    console.warn('[tower-app] تعذّر تحميل معالجات التاريخ', e);
    summary.innerHTML = _hubTreatErrHtml(e, 'hubTreatRetry()'); list.innerHTML = '';
  }
}

// بعد المزامنة: إن كان الأرشيف مفتوحاً يُعاد جلب المستوى الظاهر فقط (فهرس الخط الحالي أو يومه)؛ وإلا يُمسح ما حُمّل
function hubTreatInvalidate() {
  const H = _hubTreat; if (!H) return;
  if (hubBrowseType !== 'treat') { hubTreatReset(); return; }
  const dv = document.getElementById('hubDetailView'), dt = document.getElementById('hubDatesView');
  if (dv && dv.style.display !== 'none' && hubSelectedDate) { hubTreatLoadDay(hubSelectedLine, hubSelectedDate); return; }
  if (dt && dt.style.display !== 'none' && hubSelectedLine && !hubDayIndex) { hubTreatLoadDates(hubSelectedLine); return; }
  H.slim = null; H.day = null;
}
function hubTreatRetry() {
  if (hubBrowseType !== 'treat' || !_hubTreat) return;
  const dv = document.getElementById('hubDetailView');
  if (dv && dv.style.display !== 'none' && hubSelectedDate) return hubTreatLoadDay(hubSelectedLine, hubSelectedDate);
  if (hubSelectedLine) return hubTreatLoadDates(hubSelectedLine);
}
function hubTreatRefreshView() {
  if (hubBrowseType !== 'treat' || !_hubTreat || !_hubTreat.day) return;
  const dv = document.getElementById('hubDetailView');
  if (dv && dv.style.display !== 'none') renderHubDetail();
}
function hubTreatApplyMarks() {
  const H = _hubTreat; if (!H) return;
  if (H.day) H.day.rows = histMarkRows(H.day.rows);
  if (H.slim) H.slim = histMarkRows(H.slim);
  hubTreatRefreshView();
  const dl = document.getElementById('hubDatesView');
  if (hubBrowseType === 'treat' && H.slim && dl && dl.style.display !== 'none') hubTreatRenderDates();
}

function renderHubDetail() {
  const g = getCurrentHubGroup();
  const summary = document.getElementById('hubDetailSummary');
  const list = document.getElementById('hubDetailList');
  if (!g) { summary.innerHTML = '<p>لا توجد بيانات</p>'; list.innerHTML = ''; return; }

  if (hubBrowseType === 'visual') {
    const withIssues = g.items.filter(r => ['sev_foundation','sev_iron','sev_insulator','sev_wires','sev_ground','sev_fire'].some(f => isIssueSev(r[f])));
    summary.innerHTML = `
      <h3 style="margin-top:0">${lineOfficialName(g.line_name)} — ${g.date}</h3>
      <p style="font-size:0.85rem;color:#4A5568">🗼 عدد الأبراج المكشوفة: <b>${g.items.length}</b> | ⚠️ فيها ضرر: <b>${withIssues.length}</b></p>
      <button class="btn btn-del" style="margin-top:10px" onclick="deleteWholeHubDate()">🗑️ حذف هذا الكشف بالكامل (كل أبراج هذا التاريخ)</button>
      <button class="btn btn-primary" style="margin-top:6px" onclick="exportHubGroupNow()">📄 تصدير هذا الكشف (PDF)</button>
    `;
    list.innerHTML = g.items.sort((a,b)=>(a.tower_number||0)-(b.tower_number||0)).map(r => `
      <div class="dep-card" data-rec-id="${r.id}">
        <div class="dep-card-header">
          <div class="dep-card-title">🗼 برج ${r.tower_number}</div>
          <div class="dep-card-meta">${r.tower_type||''} | 👤 ${r.created_by_name||'—'}</div>
        </div>
        <div style="margin-top:8px;display:flex;gap:8px">
          <button class="btn-sm" style="background:#EBF0F5;color:#2E4057;border:1px solid #CBD5E0;border-radius:6px;padding:4px 10px;font-size:0.78rem;cursor:pointer" onclick="hubEditRecord('${r.id}')">✏️ تعديل</button>
          ${(currentUser.role==='admin')?`<button class="btn-sm btn-del" onclick="hubDeleteSingleInspection('${r.id}')">🗑️ حذف</button>`:''}
        </div>
      </div>`).join('');

  } else if (hubBrowseType === 'treat') {
    summary.innerHTML = `
      <h3 style="margin-top:0">${lineOfficialName(g.line_name)} — ${g.date}</h3>
      <p style="font-size:0.85rem;color:#4A5568">🔧 عدد المعالجات: <b>${g.items.length}</b></p>
      <button class="btn btn-del" style="margin-top:10px" onclick="deleteWholeHubDate()">🗑️ حذف كل معالجات هذا التاريخ</button>
      <button class="btn btn-primary" style="margin-top:6px" onclick="exportHubGroupNow()">📄 تصدير هذا الكشف (PDF)</button>
    `;
    list.innerHTML = g.items.sort((a,b)=>(a.tower_number||0)-(b.tower_number||0)).map(t => `
      <div class="dep-card">
        <div class="dep-card-header">
          <div class="dep-card-title">🗼 برج ${t.tower_number}</div>
          <div class="dep-card-meta">👤 ${t.treated_by||'—'}</div>
        </div>
        <div class="dep-items" style="margin-top:8px">${(t.items_treated||[]).map(i=>`<span class="dep-item fixed">✅ ${i.label}</span>`).join('')}</div>
        <div style="margin-top:8px;display:flex;gap:8px">
          ${(currentUser.role==='admin')?`<button class="btn-sm" style="background:#EBF0F5;color:#2E4057;border:1px solid #CBD5E0;border-radius:6px;padding:4px 10px;font-size:0.78rem;cursor:pointer" onclick="openTreatmentEditModal('${t.id}')">✏️ تعديل</button><button class="btn-sm btn-del" onclick="hubDeleteSingleTreatment('${t.id}')">🗑️ حذف</button>`:''}
        </div>
      </div>`).join('');

  } else if (hubBrowseType === 'thermal') {
    summary.innerHTML = `
      <h3 style="margin-top:0">${lineOfficialName(g.line_name)} — ${g.date}</h3>
      <p style="font-size:0.85rem;color:#4A5568">🌡️ قراءات خام: <b>${g.raw.length}</b> | 📄 استمارات رسمية: <b>${g.forms.length}</b></p>
      <button class="btn btn-primary" style="margin-top:6px" onclick="exportHubGroupNow()">📄 تصدير هذا الكشف (PDF)</button>
    `;
    let html = '';
    if (g.forms.length) {
      html += '<h4 style="margin:10px 0 6px">📄 الاستمارات الرسمية</h4>' + g.forms.map(f => `
        <div class="dep-card">
          <div class="dep-card-header">
            <div class="dep-card-title">📄 استمارة (${(f.rows||[]).length} برج)</div>
            <div class="dep-card-meta">👤 ${f.created_by||'—'}</div>
          </div>
          <div style="margin-top:8px;display:flex;gap:8px">
            <button class="btn-sm" style="background:#EBF0F5;color:#2E4057;border:1px solid #CBD5E0;border-radius:6px;padding:4px 10px;font-size:0.78rem;cursor:pointer" onclick="openOfficialFormFromArchive('${f.id}')">👁️ معاينة</button>
            ${(currentUser.role==='admin')?`<button class="btn-sm btn-del" onclick="hubDeleteOfficialForm('${f.id}')">🗑️ حذف</button>`:''}
          </div>
        </div>`).join('');
    }
    if (g.raw.length) {
      html += '<h4 style="margin:10px 0 6px">🌡️ القراءات الخام</h4>' + g.raw.map(r => `
        <div class="dep-card">
          <div class="dep-card-header">
            <div class="dep-card-title">🗼 ${r.point_label||('برج '+(r.tower_number||''))}</div>
            <div class="dep-card-meta">R:${r.r1??'-'} S:${r.s1??'-'} T:${r.t1??'-'} | 👤 ${r.created_by_name||'—'}</div>
          </div>
          <div style="margin-top:8px">
            ${(currentUser.role==='admin')?`<button class="btn-sm btn-del" onclick="hubDeleteRawThermal('${r.id}')">🗑️ حذف</button>`:''}
          </div>
        </div>`).join('');
    }
    list.innerHTML = html || '<div class="empty-state">لا توجد قراءات</div>';
  }
}

async function hubDeleteSingleInspection(id) {
  if (!(currentUser.role === 'admin')) { showToast('⚠️ الحذف من صلاحيات المدير فقط', 'error'); return; }
  try {
    if (_hubV.mode === 'remote') {   // v335-C6r11: opsDeleteInspection يبحث في records؛ نجلب الصف الكامل عند الحاجة فقط وبحراسة التنقّل/الجلسة
      const snap = _hubActionSnap(); const row = await hubFetchFull(id, snap);
      if (!snap.ok()) return;
      if (!row) { showToast('⚠️ تعذّر إيجاد السجل', 'error'); return; }
    }
    await opsDeleteInspection(id);   // N25-R6u: نافذة تأكيد واحدة (الأثر + السبب)، ثم إلغاء كامل لكل صفوف الكشف اليومي بمعاملة واحدة؛ الشاشة تتحدّث بعد تأكيد الخادم
  } catch (e) { showToast('❌ تعذّر بدء الإلغاء', 'error'); }
}
async function hubDeleteSingleTreatment(id) {
  await deleteTreatmentRecord(id); // نفس الدالة المستخدمة بشاشة المغادرات — يضمن التزامن بكل مكان
  renderHubDetail();
}
async function hubDeleteOfficialForm(id) {
  await deleteOfficialFormFromArchive(id);
  await loadReportThermalForms();
  reportInvalidateAux();
  renderHubDetail();
}
async function hubDeleteRawThermal(id) {
  if (!(currentUser.role === 'admin')) { showToast('⚠️ الحذف من صلاحيات المدير فقط', 'error'); return; }
  if (!confirm('🗑️ تأكيد حذف هذي القراءة؟')) return;
  try {
    const res = await sbFetch(`thermal_inspections?id=eq.${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error();
    thermalRecords = thermalRecords.filter(r => r.id !== id);
    reportInvalidateAux();
    showToast('🗑️ تم الحذف');
    renderHubDetail();
  } catch (e) { showToast('❌ تعذر الحذف', 'error'); }
}

async function deleteWholeHubDate() {
  if (!(currentUser.role === 'admin')) { showToast('⚠️ الحذف من صلاحيات المدير فقط', 'error'); return; }
  const g = getCurrentHubGroup();
  if (!g) return;
  const n = g.items.length;
  const _dayRows = hubBrowseType === 'visual' ? g.items.flatMap(dayMemberRows) : g.items.slice();   // v335-C6r14 (N20): إلغاء التاريخ يطال كل صفوف كل كشف يومي
  if (hubBrowseType === 'visual') { await opsCancelInspectionUnit(_dayRows, { reasonDefault: 'إلغاء كشف ' + hubSelectedLine + ' بتاريخ ' + hubSelectedDate, onDone: () => { try { showHubView('hubDatesView'); renderHubDates(); } catch (e) {} } }); return; }   // N25-R6u: كل صفوف التاريخ كوحدة واحدة (أبراج عدة): معاينة الأثر + تأكيد واحد
  if (!confirm(`🗑️ تأكيد إلغاء كل بيانات ${hubSelectedLine} بتاريخ ${hubSelectedDate} (${n} سجل)؟ لا يُحذف الأصل: يُسجَّل إلغاء بسبب ويُخفى من السجلات.`)) return;
  if (hubBrowseType === 'visual' || hubBrowseType === 'treat') {   // v335-C4: عمليات void مسجَّلة بدل DELETE مباشر
    const rows = _dayRows;
    const done = hubBrowseType === 'visual' ? await opsDeleteInspections(rows) : await opsDeleteTreatments(rows);
    showToast(done === rows.length ? (hubBrowseType === 'visual' ? `📦 سُجّل إلغاء ${n} كشف يومي وسيُرسل` : `📦 سُجّل إلغاء ${done} من ${n} وسيُرسل`) : `⚠️ سُجّل إلغاء ${done} من ${rows.length} صف فقط`, done === rows.length ? undefined : 'error');
    goBackFromOperation();
    return;
  }
  showToast('⏳ جاري الحذف...');
  const table = hubBrowseType === 'visual' ? 'inspections' : 'treatments';
  const ids = g.items.map(x => x.id);
  const succeededIds = [];
  for (const id of ids) {
    try {
      const res = await sbFetch(`${table}?id=eq.${id}`, { method: 'DELETE' });
      if (res.ok) succeededIds.push(id);
      else console.warn('[tower-app] فشل حذف', table, id, 'HTTP', res.status);
    } catch (e) { console.warn('[tower-app] فشل حذف', table, id, e); }
  }
  // نمسح من الكاش بس اللي فعلاً انحذف — قبل كذا كان يُمسح الكل من الكاش حتى لو فشل الحذف الحقيقي بالسيرفر
  if (hubBrowseType === 'visual') {
    fullRecordsCache = fullRecordsCache.filter(r => !succeededIds.includes(r.id));
    rebuildLatestRecordsIndex();
    records = records.filter(r => !succeededIds.includes(r.id));
  }
  else treatmentsCache = treatmentsCache.filter(t => !succeededIds.includes(t.id));
  reportInvalidateAux();
  const success = succeededIds.length;
  showToast(success === n ? `🗑️ تم حذف ${success} من ${n}` : `⚠️ تم حذف ${success} من ${n} فقط — راجع سجل المتصفح لمعرفة السبب`, success === n ? undefined : 'error');
  goBackFromOperation(); // نرجع لقائمة التواريخ لأن هذا التاريخ ما عاد موجود
}

// تصدير سريع لنفس الخط والتاريخ المعروضين حالياً — يهيّئ فلاتر قسم التصدير تلقائياً ثم يصدّر PDF
async function exportHubGroupNow() {
  showHubView('hubHomeView');
  // نحدد بس هذا الخط بخانات الاختيار المتعددة (نلغي "الكل" ونعلّم خانة هذا الخط تحديداً)
  document.getElementById('repLinesAll').checked = false;
  document.getElementById('repLinesWrap').style.display = 'grid';
  document.querySelectorAll('.repLineChk').forEach(cb => { cb.checked = (cb.value === hubSelectedLine); });
  document.getElementById('repFrom').value = hubSelectedDate;
  document.getElementById('repTo').value = hubSelectedDate;
  // ترجمة صريحة بين تسميات المركز الموحّد وتسميات قسم التصدير — بدونها كان التصدير من قسم
  // المعالجات يفشل بصمت لأن 'treat' لا تطابق قيمة الـcheckbox 'treatment'
  const HUB_TYPE_TO_REPORT_TYPE = { visual: 'inspection', treat: 'treatment', thermal: 'thermal' };
  const wantedType = HUB_TYPE_TO_REPORT_TYPE[hubBrowseType];
  document.querySelectorAll('.repTypeChk').forEach(cb => { cb.checked = (cb.value === wantedType); });
  document.querySelector('input[name="repTowersMode"][value="all"]').checked = true;
  onReportTowersModeChange();
  await generateUnifiedReportPDF();
}
