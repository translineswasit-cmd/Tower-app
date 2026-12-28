// ========================
// DAILY REPORT (الموقف اليومي للخطوط)
// ========================
let dailyReportRows = [];
let _drPlanSeq = 0, _drPlanItems = [];   // N25R56
let editingDailyReportId = null;
let dailyReportTabRequestSeq = 0;

function showDailyReportHome() {
  switchDailyReportTab('new');
  resetDailyReportForm();
}

function startNewDailyReport() {
  try { if (window.ResumeDraft) ResumeDraft.discard('dr'); } catch (e) {}   // N25R59: «تقرير جديد» طلب صريح
  resetDailyReportForm();
  switchDailyReportTab('new');
}

function resetDailyReportForm() {
  _drFromArchive = false; _drStash = null; try { drShowReturnBar(false); } catch (e) {}
  editingDailyReportId = null;
  document.getElementById('dr_date').value = new Date().toISOString().split('T')[0];
  document.getElementById('dailyReportRowsWrap').innerHTML = '';
  document.getElementById('dailyReportActions').style.display = 'none';
  document.getElementById('dailyReportSaveBar').style.display = 'none';
  dailyReportRows = [];
  _drPlanSeq++; _drPlanItems = []; { const pb = document.getElementById('drPlanSuggest'); if (pb) pb.innerHTML = ''; }   // N25R56
}

let _drReturn = null;   // N25R55: لقطة موضع الأرشيف عند فتح التعديل الصريح (تُستهلك مرة واحدة عند العودة)
let _drArchSeq = 0;
async function switchDailyReportTab(tab) {
  const requestId = ++dailyReportTabRequestSeq;
  document.getElementById('drTabNewBtn').classList.toggle('active', tab === 'new');
  document.getElementById('drTabArchiveBtn').classList.toggle('active', tab === 'archive');
  document.getElementById('drTabPeriodBtn').classList.toggle('active', tab === 'period');
  document.getElementById('drNewView').style.display = tab === 'new' ? '' : 'none';
  document.getElementById('drArchiveView').style.display = tab === 'archive' ? '' : 'none';
  // تُخفى دائماً أولاً؛ لا تُظهَر إلا بعد اكتمال تحميل period-summary.js بنجاح أدناه (لا نجعل
  // واجهة تقرير الفترة قابلة للتفاعل قبل اكتمال تحميل الملف الكسول الخاص بها).
  document.getElementById('drPeriodView').style.display = 'none';
  if (tab === 'archive') {
    const _b = document.getElementById('drArchiveBody');
    const snap = _drReturn; _drReturn = null;                      // N25R55: العودة من التعديل تستعيد السنة/الشهر/موضع التمرير/التركيز (مرة واحدة)
    if (!snap) { delete _b.dataset.archiveMonth; delete _b.dataset.archiveYear; if (_b._arc) { _b._arc.selecting = false; _b._arc.sel.clear(); _b._arc.scrolls = {}; } }
    renderDailyReportArchive(snap);
  } else { try { if (window.ArcUI) ArcUI.invalidate(); } catch (e) {} }
  if (tab !== 'period') return;
  try {
    await ensurePeriodSummaryLoaded();
  } catch (e) {
    if (requestId !== dailyReportTabRequestSeq) return;
    showToast('❌ تعذر تحميل ميزة تقرير الفترة، تأكد من الاتصال وحاول مرة ثانية', 'error');
    return;
  }
  if (requestId !== dailyReportTabRequestSeq) return;
  document.getElementById('drPeriodView').style.display = '';
}

async function renderDailyReportArchive(snap) {
  const body = document.getElementById('drArchiveBody'), my = ++_drArchSeq, uid = currentUser ? String(currentUser.id) : '';
  body.innerHTML = '<div class="empty-state">⏳ جاري التحميل...</div>';
  try {
    await ensureArchiveUi();
    const list = await fetchAllPages('daily_reports?select=id,report_date,created_by,created_at&order=report_date.desc,id.desc')   // فهرس مختصر: التفاصيل تُجلب عند فتح المعاينة فقط;
    if (my !== _drArchSeq || !currentUser || String(currentUser.id) !== uid) return;      // رجوع/تبديل حساب أثناء الجلب: لا نرسم فوق شاشة أخرى
    if (snap) ArcUI.restore(body, snap);
    renderMonthlyArchive(body, list, {
      kind: 'daily_report', dateField: 'report_date', rootLabel: 'التقارير اليومية',
      empty: 'لا توجد تقارير محفوظة بعد',
      reload: () => renderDailyReportArchive(),
      onOpen: (id) => previewDailyReportFromArchive(id),
      card: rep => {
        return `<div class="dep-card-header">
            <div class="dep-card-title">📅 ${ArcUI.esc(rep.report_date)}</div>
            <div class="dep-card-meta">👤 ${ArcUI.esc(rep.created_by || '—')}</div>
          </div>`;
      }
    });
  } catch (e) {
    if (my !== _drArchSeq) return;
    body.innerHTML = '<div class="empty-state">❌ تعذر تحميل الأرشيف — تأكد من الاتصال وحاول مرة ثانية</div>';
  }
}

// ---- N25R55: معاينة للقراءة فقط للنسخة المحفوظة (لا تلمس حالة المحرر ولا dailyReportRows ولا تكتب بالخادم) ----
const drCanEdit = () => !!currentUser && (currentUser.role === 'admin' || currentUser.role === 'supervisor');   // نفس صلاحية الخادم (upd_roles)
const DR_FLAGS = [['visual', 'كشف بصري'], ['thermal', 'كشف حراري'], ['sched_no_outage', 'صيانة مبرمجة بدون إطفاء'], ['sched_outage', 'صيانة مبرمجة بإطفاء'], ['emergency_outage', 'صيانة طارئة بإطفاء'], ['fire_removal', 'إزالة مسببات حرائق']];
function drPreviewHtml(rep) {
  const e = ArcUI.esc, rows = Array.isArray(rep.rows) ? rep.rows : [];
  if (!rows.length) return '<div class="pv-msg">لا توجد خطوط بهذا التقرير</div>';
  return rows.map(r => `<div class="pv-card"><h4>📡 ${e(lineOfficialName(r.line_name))}</h4>
    <div class="pv-kv"><span>الجهد: ${e(r.voltage || '—')} ك.ف</span><span>الطول: ${e(r.length || '—')} كم</span><span>السعة: ${e(r.capacity || '—')} MVA</span><span>أبراج الشد: ${e(r.tension_towers || '—')}</span></div>
    <div>${DR_FLAGS.map(([k, l]) => `<span class="pv-pill ${r[k] ? '' : 'off'}">${r[k] ? '●' : '○'} ${l}</span>`).join('')}</div>
    <div class="pv-kv" style="margin-top:6px"><span>طول المسار بصرياً: ${e(r.visual_length || '—')}</span><span>أبراج شد كُشفت حرارياً: ${e(r.thermal_towers || '—')}</span><span>حمل الخط MW: ${e(r.thermal_load || '—')}</span></div>
    ${r.work_details ? `<div class="pv-txt"><b>تفاصيل العمل:</b> ${e(r.work_details)}</div>` : ''}${r.notes ? `<div class="pv-txt"><b>الملاحظات:</b> ${e(r.notes)}</div>` : ''}</div>`).join('');
}
async function previewDailyReportFromArchive(id) {
  const ok = ArcUI.guard(), body = document.getElementById('drArchiveBody');
  const snap = ArcUI.snapshot(body); let rep = null;
  const pv = ArcUI.openPreview({
    raw: true,   /* Plan2b1: النسخة المؤرشفة كما حُفظت */
    title: '⏳ جاري تحميل التقرير…', onClose: () => { try { ArcUI.invalidate(); } catch (e) {} },
    buttons: [
      { id: 'xl', label: '📥 تنزيل Excel', disabled: true, fn: () => exportDailyReportSnapshot(rep, 'download') },
      { id: 'sh', label: '📤 مشاركة', disabled: true, fn: () => exportDailyReportSnapshot(rep, 'share') },
      { id: 'edit', label: '✏️ تعديل التقرير', cls: 'pv-edit', disabled: true, fn: () => editDailyReportFromPreview(rep, snap) }
    ]
  });
  try {
    const res = await sbFetch(`daily_reports?id=eq.${encodeURIComponent(id)}&select=id,report_date,rows`);
    if (!res.ok) throw new Error('http');
    const list = await res.json();
    if (!ok()) return;                       // أُغلقت المعاينة/بدّل المستخدم حسابه أثناء الجلب
    if (!list.length) { pv.setTitle('❌ التقرير غير موجود (ربما حُذف)'); pv.setBody('<div class="pv-msg">❌ التقرير غير موجود (ربما حُذف) — حدّث الأرشيف</div>'); return; }
    rep = list[0];
    pv.setTitle('معاينة للقراءة فقط — ' + rep.report_date + ' — ' + (Array.isArray(rep.rows) ? rep.rows.length : 0) + ' خط');
    pv.setBody(drPreviewHtml(rep));
    pv.btn('xl').disabled = false; pv.btn('sh').disabled = !(navigator.canShare && navigator.share);
    const eb = pv.btn('edit'); if (drCanEdit()) eb.disabled = false; else { eb.title = 'تعديل التقارير للمدير والمشرف فقط'; eb.style.opacity = '.55'; eb.setAttribute('aria-disabled', 'true'); }
  } catch (e) {
    if (!ok()) return;
    pv.setTitle('⚠️ تعذّر عرض التقرير');
    pv.setBody('<div class="pv-msg">❌ تعذّر تحميل التقرير (تحقق من الاتصال — لا نسخة محلية له)</div>');
  }
}
// تنزيل/مشاركة النسخة المحفوظة نفسها (بدون المرور بحالة المحرر)
async function exportDailyReportSnapshot(rep, mode) {
  if (!rep || !Array.isArray(rep.rows) || !rep.rows.length) { showToast('⚠️ لا توجد خطوط للتصدير', 'error'); return; }
  try {
    const { blob, filename } = await buildDailyReportExcelFile(rep.report_date, rep.rows);
    if (mode === 'share') {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: filename });
      else showToast('⚠️ المشاركة المباشرة غير مدعومة بهذا المتصفح، استخدم "تنزيل Excel"', 'error');
      return;
    }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(() => URL.revokeObjectURL(url), 30000);   // لا نُبطل الرابط قبل أن يبدأ التنزيل
    showToast('📥 تم تنزيل الملف، تكدر ترفعه بالواتساب من ملفات الجهاز');
  } catch (err) { if (!(err && err.name === 'AbortError')) showToast('❌ تعذّر تجهيز الملف', 'error'); }
}
// التعديل بطلب صريح فقط: يحفظ مسودة المحرر الحالية (غير المرتبطة) ويعيدها عند العودة للأرشيف
let _drStash = null;
function editDailyReportFromPreview(rep, snap) {
  if (!rep || !drCanEdit()) return;
  try { syncDailyReportRowsFromDOM(); } catch (e) {}
  try { window.__drBase = { id: rep.id, h: ResumeDraft._hash(JSON.stringify([rep.report_date, rep.rows])) }; } catch (e) {}   // N25R59
  _drStash = { rows: JSON.parse(JSON.stringify(dailyReportRows)), date: document.getElementById('dr_date').value, id: editingDailyReportId, shown: document.getElementById('dailyReportActions').style.display };
  _drReturn = snap; _drFromArchive = true;
  window.arcUiClosePv();
  editingDailyReportId = rep.id;
  document.getElementById('dr_date').value = rep.report_date;
  dailyReportRows = JSON.parse(JSON.stringify(Array.isArray(rep.rows) ? rep.rows : []));
  renderDailyReportRows();
  populateAddLineSelect();
  document.getElementById('dailyReportActions').style.display = 'flex';
  document.getElementById('dailyReportSaveBar').style.display = 'flex';
  const shareBtn = document.getElementById('dr_share_btn');
  if (shareBtn) shareBtn.style.display = (navigator.canShare && navigator.share) ? '' : 'none';
  drShowReturnBar(true);
  switchDailyReportTab('new');
  showToast('✏️ وضع التعديل — لن يتغير الأرشيف إلا عند الحفظ');
}
let _drFromArchive = false;
function drShowReturnBar(on) {
  let b = document.getElementById('drReturnBar');
  if (!on) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'drReturnBar'; b.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#FEFCBF;border:1px solid #ECC94B;border-radius:8px;padding:8px;margin-bottom:10px'; const v = document.getElementById('drNewView'); v.insertBefore(b, v.firstChild); }
  b.innerHTML = '<span style="flex:1;font-size:.85rem">✏️ تعديل تقرير من الأرشيف</span><button type="button" class="btn-sm btn-secondary" style="min-height:40px" onclick="drReturnToArchive()">↩ العودة للأرشيف (إلغاء/تم)</button>';
}
// العودة للأرشيف: نفس السنة/الشهر/التمرير/التركيز، وتُعاد مسودة المحرر السابقة كما كانت
function drReturnToArchive() {
  _drFromArchive = false; drShowReturnBar(false);
  if (_drStash) {
    const st = _drStash; _drStash = null;
    editingDailyReportId = st.id; document.getElementById('dr_date').value = st.date; dailyReportRows = st.rows;
    if (dailyReportRows.length) { renderDailyReportRows(); populateAddLineSelect(); document.getElementById('dailyReportActions').style.display = st.shown || 'flex'; document.getElementById('dailyReportSaveBar').style.display = 'flex'; }
    else resetDailyReportForm();
  }
  switchDailyReportTab('archive');
}

function findLineInfo(lineName, voltage) {
  // N25R59a LINE-NAME-02: ربط بيانات بمطابقة تامة فقط (لا contains إطلاقاً). الاسم الرسمي ← مفتاحه بمطابقة حرفية؛ والجهد يحسم الخطوط المتشابهة.
  if (!lineName) return null;
  const norm = x => String(x == null ? '' : x).trim().replace(/\s+/g, ' ');
  const clean = norm(lineName), cache = Array.isArray(linesInfoCache) ? linesInfoCache : [];
  const keyed = typeof lineKeyOf === 'function' ? norm(lineKeyOf(clean)) : clean;
  const m = (n) => cache.filter(l => norm(l.name) === n);
  const pick = (arr) => {
    if (arr.length === 1) return arr[0];
    const v = Number(voltage) || (/(?:^|\s)(400|132)\s*ك\.ف$/.exec(clean) || [])[1];
    if (arr.length > 1 && v) { const f = arr.filter(l => Number(l.voltage) === Number(v)); if (f.length === 1) return f[0]; }
    return null;
  };
  let r = pick(m(clean)); if (r) return r;
  if (keyed !== clean) { r = pick(m(keyed)); if (r) return r; }
  const sfx = /^(.*?)\s+(400|132)\s*ك\.ف$/.exec(clean);      // اسم + لاحقة جهد ← الاسم الأساسي بالجهد نفسه (مطابقة تامة للاسم والجهد)
  if (sfx) { const b = norm(typeof lineKeyOf === 'function' ? lineKeyOf(sfx[1]) : sfx[1]); r = pick(m(b).filter(l => Number(l.voltage) === Number(sfx[2]))); if (r) return r; }
  return null;
}

// N25-R25a: مفتاح برج خاص بالتقرير (لا يستعمل csGroupKey الذي يدمج بالرقم عند الصفر): tower_id عند وجوده، وإلا مفتاح قديم منفصل خط+رقم — لا يُدمج سجل قديم مع موثّق أبداً
function drTowerKey(r) { return r.tower_id ? 'T:' + r.tower_id : 'U:' + String(r.line_name == null ? '' : r.line_name).replace(/\s+/g, ' ').trim() + '||' + String(r.tower_number); }
// N25-R25: ترتيب أرقام الأبراج ثابت (عددي ثم نصي) + حروف تمييز الأرقام المشتركة
const DR_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
function drNumCmp(a, b) { const x = Number(a), y = Number(b); if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y; return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0; }
// جلب كل الصفحات بترتيب ثابت (الخادم يرفض limit أكبر من حدّه فلا اقتطاع صامت)؛ آخر صفحة أقصر من الحجم؛ أي فشل يرمي
const DR_FETCH_STATS = {};
async function drFetchAllPages(table, query, order) {
  const PAGE = 1000; let off = 0, pages = 0, last = -1; const all = [];
  while (true) {
    const res = await sbFetch(`${table}?${query}&order=${order}&limit=${PAGE}&offset=${off}`);
    if (!res.ok) throw new Error(table + ' HTTP ' + res.status);
    const ch = await res.json(); if (!Array.isArray(ch)) throw new Error(table + ' bad response');
    pages++; last = ch.length; for (const r of ch) all.push(r);
    if (ch.length < PAGE) break;
    off += PAGE; if (pages > 500) throw new Error(table + ' too many pages');
  }
  DR_FETCH_STATS[table] = { pages, rows: all.length, lastPageRows: last };
  return all;
}
async function generateDailyReport() {
  const date = document.getElementById('dr_date').value;
  if (!date) { showToast('⚠️ اختر التاريخ أولاً', 'error'); return; }
  // تحذير مهم: التقرير يقرأ من السيرفر مباشرة — لو فيه بيانات لسا بجهازك ما وصلت (أوف لاين أو نت
  // ضعيف)، التقرير يطلع ناقص بصمت (مثلاً كشفت 30 برج ووصل السيرفر منهم 1-2 بس وقت التوليد)
  const pending = getTotalPendingCount();
  if (pending > 0) {
    const proceed = confirm(`⚠️ عندك ${pending} عنصر بجهازك لسا ما وصل السيرفر (بانتظار الرفع).\n\nلو تولّد التقرير الحين، ممكن يطلع ناقص (ما يشمل هذي البيانات لحد ما توصل).\n\nتأكد من اتصال النت وانتظر لين يوصل صفر بالشارة، وبعدها ولّد التقرير.\n\nتبي تكمل التوليد الحين على أي حال؟`);
    if (!proceed) return;
  }
  _drFromArchive = false; _drStash = null; try { drShowReturnBar(false); } catch (e) {}
  editingDailyReportId = null;

  document.getElementById('dailyReportRowsWrap').innerHTML = '<div class="empty-state">⏳ جاري التوليد...</div>';
  try {
    try { await csDirsEnsure(); } catch (e) {}   // N25-R5: ترقيم الخطوط (لمفاتيح الهوية)
    // N25-R25: جلب كل صفحات كل مصدر بترتيب ثابت؛ أي صفحة تفشل = فشل التوليد كله (لا تقرير جزئي)
    const [insp, therm, lineTherm, treat] = await Promise.all([
      drFetchAllPages('inspections', `select=line_name,tower_number,tower_id&inspection_date=eq.${date}`, 'id.asc'),
      drFetchAllPages('thermal_inspections', `select=line_name,tower_number,tower_id&inspection_date=eq.${date}`, 'id.asc'),
      drFetchAllPages('line_entry_thermal', `select=line_name&inspection_date=eq.${date}`, 'created_at.asc'),
      drFetchAllPages('treatments', `select=line_name,tower_number,tower_id,items_treated&treatment_date=eq.${date}`, 'id.asc')
    ]);

    const byLine = {};
    // N25-R25: مجموعة أبراج بهوية: كل هوية تُعد مرة واحدة ولو سُجّلت بأكثر من رقم ذلك اليوم؛ الأرقام تُحفظ كما سُجّلت (مرتّبة ثابتاً)
    class IdSet { constructor() { this.m = new Map(); }
      add(k, n) { let e = this.m.get(k); if (!e) { e = new Set(); this.m.set(k, e); } e.add(String(n)); return this; }
      get size() { return this.m.size; }
      entries() { return [...this.m].map(([key, set]) => ({ key, nums: [...set].sort(drNumCmp) })).sort((a, b) => drNumCmp(a.nums[0], b.nums[0]) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)); } }
    function ensure(line) {
      if (!byLine[line]) byLine[line] = {
        visualTowers: new IdSet(),
        thermalTowers: new IdSet(),
        hasThermal: false,
        lineEntryThermal: false,
        // معالجات: مصفوفة كائنات { tower, types: Set }
        ironTowers: new IdSet(),      // حديد → بدون إطفاء
        insulatorTowers: new IdSet(), // عوازل → بإطفاء
        wireTowers: new IdSet(),      // أسلاك → بإطفاء
        groundTowers: new IdSet(),    // أرضي → بإطفاء
        foundationTowers: new IdSet(),// قواعد → بدون إطفاء
        fireTowers: new IdSet(),      // حرائق
        hasOutage: false,           // يُحدَّث لاحقاً
        hasNoOutage: false
      };
      return byLine[line];
    }

    insp.forEach(r => {
      if (!r.line_name) return;
      const e = ensure(r.line_name);
      if (r.tower_number != null) e.visualTowers.add(drTowerKey(r), String(r.tower_number));
    });
    therm.forEach(r => {
      if (!r.line_name) return;
      const e = ensure(r.line_name);
      e.hasThermal = true;
      if (r.tower_number != null) e.thermalTowers.add(drTowerKey(r), String(r.tower_number));
    });
    lineTherm.forEach(r => {
      if (!r.line_name) return;
      const e = ensure(r.line_name);
      e.hasThermal = true;
      e.lineEntryThermal = true;
    });

    treat.forEach(r => {
      if (!r.line_name) return;
      const e = ensure(r.line_name);
      let items = r.items_treated;
      if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = []; } }
      if (!Array.isArray(items)) return;
      const tNum = r.tower_number != null ? String(r.tower_number) : null, tKey = drTowerKey(r);
      items.forEach(it => {
        const k = (it.key || '').toLowerCase();
        if (k.startsWith('ins'))  { if (tNum) e.insulatorTowers.add(tKey, tNum); }
        else if (k === 'iron')    { if (tNum) e.ironTowers.add(tKey, tNum); }
        else if (k.startsWith('wire')) { if (tNum) e.wireTowers.add(tKey, tNum); }
        else if (k.startsWith('ground')) { if (tNum) e.groundTowers.add(tKey, tNum); }
        else if (k === 'foundation') { if (tNum) e.foundationTowers.add(tKey, tNum); }
        else if (k === 'fire')    { if (tNum) e.fireTowers.add(tKey, tNum); }
      });
    });

    // تحديد نوع الصيانة وبناء الملاحظات
    dailyReportRows = Object.keys(byLine).map(lineName => {
      const info = byLine[lineName];
      // أنواع تحتاج إطفاء: عوازل + أسلاك + أرضي
      const outageTypes = info.insulatorTowers.size > 0 || info.wireTowers.size > 0 || info.groundTowers.size > 0;
      // أنواع بدون إطفاء: حديد + قواعد
      const noOutageTypes = info.ironTowers.size > 0 || info.foundationTowers.size > 0;
      const hasFire = info.fireTowers.size > 0;

      // N25-R25: الأرقام المشتركة على مستوى الخط لذلك اليوم عبر كل الفئات: رقم واحد لأكثر من هوية → حرف تمييز ثابت (أ، ب…)
      const sets = [info.visualTowers, info.thermalTowers, info.ironTowers, info.insulatorTowers, info.wireTowers, info.groundTowers, info.foundationTowers, info.fireTowers];
      const byNum = new Map();
      sets.forEach(st => st.m.forEach((nums, key) => nums.forEach(n => { if (!byNum.has(n)) byNum.set(n, new Set()); byNum.get(n).add(key); })));
      const shared = {};   // رقم -> { key -> حرف }
      [...byNum].filter(([, ks]) => ks.size > 1).sort((a, b) => drNumCmp(a[0], b[0])).forEach(([n, ks]) => {
        shared[n] = {}; [...ks].sort().forEach((k, i) => { shared[n][k] = DR_LETTERS[i] || String(i + 1); });
      });
      const lbl = (n, key) => (shared[n] && shared[n][key]) ? n + ' (' + shared[n][key] + ')' : n;
      const tok = e => e.nums.map(n => lbl(n, e.key)).join('/');
      const span = (e, tail) => e.nums.map(n => { const m = Number(n); return Number.isFinite(m) ? lbl(n, e.key) + '-' + (m + 1) : lbl(n, e.key); }).join(' / ');

      // بناء الملاحظات (النص الواحد نفسه يُعرض ويُحفظ ويُصدَّر)
      const notesParts = [];
      if (info.visualTowers.size > 0) notesParts.push(`تم الكشف البصري على الأبراج التالية: ${info.visualTowers.entries().map(tok).join('، ')}`);
      if (info.thermalTowers.size > 0) notesParts.push(`تم الكشف الحراري على الأبراج: ${info.thermalTowers.entries().map(tok).join('، ')}`);
      info.ironTowers.entries().forEach(e => notesParts.push(`تم تعويض تقاطعات حديد على البرج ${tok(e)}`));
      info.insulatorTowers.entries().forEach(e => notesParts.push(`العمل على تبديل عوازل البرج رقم ${tok(e)}`));
      info.wireTowers.entries().forEach(e => notesParts.push(`تم معالجة قطوعات جزئية بين الأبراج ${span(e)}`));
      info.groundTowers.entries().forEach(e => notesParts.push(`تم معالجة قطوعات جزئية بين الأبراج ${span(e)}`));
      info.foundationTowers.entries().forEach(e => notesParts.push(`تم معالجة قواعد البرج ${tok(e)}`));
      info.fireTowers.entries().forEach(e => notesParts.push(`تم إزالة مسببات الحرائق وقطع الأشجار بين الأبراج ${span(e)}`));
      const sn = Object.keys(shared).sort(drNumCmp);
      if (sn.length) {
        const notes = sn.map(n => { const ks = Object.keys(shared[n]), legacy = ks.some(k => k.indexOf('U:') === 0), lets = ks.map(k => shared[n][k]).sort().join('، ');
          return legacy ? 'الرقم ' + n + ' مشترك بين سجل موثّق بهوية وسجل قديم بلا هوية (لا يُعرف إن كانا البرج نفسه، فلم يُدمجا) ويتميزان بالحرف ' + lets
                        : 'برجان مختلفان حملا الرقم ' + n + ' في ذلك اليوم ويتميزان بالحرف ' + lets + ' (إعادة ترقيم)'; });
        notesParts.push('ملاحظة: ' + notes.join('؛ '));
      }

      const row = buildDailyReportRow(lineName, {
        visualTowers: info.visualTowers,
        thermalTowers: info.thermalTowers,
        hasThermal: info.hasThermal,
        // إذا بإطفاء، يلغي بدون إطفاء
        sched_outage: outageTypes,
        sched_no_outage: noOutageTypes && !outageTypes,
        fire: hasFire
      });

      // التفاصيل التشغيلية تذهب لحقل "تفاصيل العمل" بدل "الملاحظات"
      row.work_details = notesParts.join('، ');
      // حقل الملاحظات يبقى فقط للملاحظات الثابتة (مشترك مع...) التي تملأها buildDailyReportRow

      return row;
    });

    renderDailyReportRows();
    try { drPlanSuggestRender(); } catch (e) {}   // N25R56: اقتراحات المنهاج حسب تاريخ التقرير
    populateAddLineSelect();
    document.getElementById('dailyReportActions').style.display = 'flex';
    document.getElementById('dailyReportSaveBar').style.display = 'flex';
    const shareBtn = document.getElementById('dr_share_btn');
    if (shareBtn) shareBtn.style.display = (navigator.canShare && navigator.share) ? '' : 'none';
    if (!dailyReportRows.length) showToast('ℹ️ ما لقينا أي نشاط مسجل بهذا التاريخ، تكدر تضيف خط يدوياً');
  } catch (e) {
    dailyReportRows = []; editingDailyReportId = null;   // N25-R25: لا يُعتمد تقرير جزئي ولا يبقى تقرير قديم قابلاً للحفظ
    document.getElementById('dailyReportActions').style.display = 'none'; document.getElementById('dailyReportSaveBar').style.display = 'none';
    document.getElementById('dailyReportRowsWrap').innerHTML = '<div class="empty-state">❌ تعذر توليد التقرير (فشل تحميل بعض البيانات) — لم يُعتمد تقرير جزئي، أعد المحاولة</div>';
  }
}


// ---- N25R56 PLAN-01: «مقترحات المنهاج لهذا الشهر» — اقتراح فقط؛ لا يسجّل إنجازاً ولا يغيّر مسار الحفظ ولا يضيف حقولاً للتقرير ----
function drPlanSuggestClear() { _drPlanSeq++; _drPlanItems = []; const b = document.getElementById('drPlanSuggest'); if (b) b.innerHTML = ''; }
const DR_PLAN_WORK = { maintenance: '▰ صيانة', washing: '● غسل عوازل (يدوي)', visual: '▲ كشف بصري', fire_removal: '⬡ إزالة مسببات حرائق', thermal: '◇ كشف حراري' };
async function drPlanSuggestRender() {
  const box = document.getElementById('drPlanSuggest'); if (!box) return;
  const date = (document.getElementById('dr_date') || {}).value, my = ++_drPlanSeq, uid0 = currentUser && currentUser.id;
  box.innerHTML = ''; _drPlanItems = [];
  if (!date || !drCanEdit() || typeof csCall !== 'function') return;
  let r = null; try { r = await csCall('app_plan_daily_suggest', { p_report_date: date }); } catch (e) { r = null; }
  if (my !== _drPlanSeq || !currentUser || currentUser.id !== uid0 || (document.getElementById('dr_date') || {}).value !== date) return;   // تاريخ/حساب تغيّر أثناء الطلب
  const note = (t, c) => { box.innerHTML = '<div class="ap-info" style="font-size:.8rem;color:' + (c || '#718096') + '">' + t + '</div>'; };
  if (!r || r.ok !== true) {   // N25R56 PLAN-02: فشل الاتصال/الخادم لا يُعرض كأنه «لا بنود»
    if (r && (r.http === 404 || r.code === 'http_404' || r.code === 'PGRST202')) return;   // المنهاج غير مثبّت: لا بطاقة
    if (r && (r.code === 'forbidden' || r.code === 'denied')) return;
    note('🗓️ تعذّر جلب مقترحات المنهاج الآن (لا اتصال أو خطأ خادم) — التقرير يعمل كالمعتاد.', '#B7791F'); return;
  }
  if (r.state === 'no_plan') { note('🗓️ لا يوجد منهاج معتمد للتقرير اليومي لهذه السنة.'); return; }
  if (r.healthy === false) { note('⚠️ تركيب المنهاج على الخادم غير سليم — لن تُسجَّل إنجازات تلقائياً، وأي تقرير يمس خطاً مربوطاً بالمنهاج سيُرفض حفظه (تبقى المسودة) حتى يُصلَح الخادم. التقارير غير المرتبطة بالمنهاج تُحفظ كالمعتاد. لا تُعرض مقترحات قابلة للإنجاز الآن.', '#C53030'); return; }   // Plan2a: التحذير يبقى ولا تستبدله بطاقة أخرى ولا يُعرض اقتراح كأنه سليم
  if (r.state === 'none_planned') { note('🗓️ لا بنود مخطّطة لهذا الشهر في المنهاج المعتمد.'); return; }
  if (r.state === 'all_done') { note('✅ أُنجزت كل بنود هذا الشهر في المنهاج المعتمد (' + (r.planned_n || 0) + ').', '#2F855A'); return; }
  const items = (r.items || []); if (!items.length) { note('🗓️ لا بنود قابلة للاقتراح لهذا التاريخ.'); return; }
  _drPlanItems = items;
  const e = window.ArcUI && window.ArcUI.esc ? window.ArcUI.esc : (x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const have = new Set(dailyReportRows.map(x => x.line_name));
  box.innerHTML = '<details class="form-card" open style="padding:10px"><summary style="font-weight:800;cursor:pointer">🗓️ مقترحات المنهاج لهذا الشهر (' + items.length + ' متبقٍ)</summary><div style="font-size:.76rem;color:#718096;margin:6px 0">للتذكير فقط: الإضافة لا تسجّل إنجازاً. يُحتسب الإنجاز من التقرير المحفوظ فعلاً على الخادم، وبحسب تاريخ التقرير لا تاريخ الجهاز.</div>' +
    items.map((it, i) => {
      const lines = it.lines || [], note = it.map_status === 'ready' ? '' : (it.map_status === 'needs_rule' ? ' <small style="color:#B7791F">— دائرتان بلا قاعدة إنجاز: لا يُحتسب تلقائياً</small>' : it.map_status === 'needs_review' ? ' <small style="color:#B7791F">— الربط يحتاج مراجعة (الاسم تغيّر/غاب): لا يُحتسب تلقائياً</small>' : it.map_status === 'needs_ack' ? ' <small style="color:#B7791F">— اسم مجمّع بانتظار إقرار المالك: لا يُحتسب تلقائياً</small>' : ' <small style="color:#B7791F">— غير مربوط بخط في التطبيق: لا يُحتسب تلقائياً</small>');
      const act = it.work === 'washing' ? '<small style="color:#718096">يُسجَّل من شاشة المنهاج</small>' : (lines.length ? lines.map((ln, j) => have.has(ln) ? '<small style="color:#718096">✔ الخط بالتقرير</small>' : '<button class="btn btn-secondary" style="min-height:40px;margin:2px" onclick="drPlanAddLine(' + i + ',' + j + ')">➕ إضافة ' + e(ln) + '</button>').join('') : '');
      return '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;border-top:1px solid #EDF2F7;padding:6px 0"><span style="flex:1 1 220px">' + e(it.display_name || it.source_label) + ' — <b>' + e(DR_PLAN_WORK[it.work] || it.work) + '</b>' + note + '</span>' + act + '</div>';
    }).join('') + '</details>';
}
function drPlanAddLine(i, j) {
  const it = _drPlanItems[i], ln = it && it.lines && it.lines[j]; if (!ln) return;
  syncDailyReportRowsFromDOM();
  if (dailyReportRows.some(r => r.line_name === ln)) { showToast('⚠️ الخط موجود بالتقرير بالفعل', 'error'); drPlanSuggestRender(); return; }
  dailyReportRows.push(buildDailyReportRow(ln, null));   // بلا أي خانة منجزة: المستخدم يفعّل الخانة بعد إنجاز العمل
  renderDailyReportRows();
  document.getElementById('dailyReportActions').style.display = 'flex'; document.getElementById('dailyReportSaveBar').style.display = 'flex';
  showToast('✅ أُضيف الخط — فعّل الخانة المناسبة بعد إنجاز العمل');
  drPlanSuggestRender();
}

function buildWorkDetailsText(row) {
  // التفاصيل التشغيلية باتت تُبنى مباشرة بدالة generateDailyReport وتُوضع بـwork_details
  // هذه الدالة تبقى للخطوط المضافة يدوياً أو المجموعات الجماعية فقط
  return '';
}

function buildDailyReportRow(lineName, info) {
  const li = findLineInfo(lineName);
  const row = {
    line_name: lineName,
    network: 'واسط',
    company: 'الوسطى',
    voltage: li ? li.voltage : '',
    length: li ? li.length : '',
    capacity: li ? li.capacity : '',
    tension_towers: li ? li.tension_towers : '',
    visual: info ? info.visualTowers.size > 0 : false,
    thermal: info ? info.hasThermal : false,
    sched_no_outage: info ? (info.sched_no_outage || false) : false,
    sched_outage: info ? (info.sched_outage || false) : false,
    emergency_outage: false,
    fire_removal: info ? (info.fire || false) : false,
    visual_length: '',
    thermal_towers: info ? info.thermalTowers.size || '' : '',
    thermal_load: '',
    work_details: '',
    notes: ''
  };
  row.work_details = buildWorkDetailsText(row);
  // الخطوط المشتركة: تُستخرج عبارة "مشترك مع..." من بيانات الخط تلقائياً لخانة الملاحظات
  if (li && li.notes) {
    const idx = li.notes.indexOf('مشترك مع');
    if (idx !== -1) row.notes = 'الخط ' + li.notes.substring(idx);
  }
  return row;
}

const BULK_LINE_GROUPS = {
  'BULK_THERMAL_400': {
    label: 'الكشف الحراري على مداخل خطوط 400 محطة واسط 400',
    workDetails: 'الكشف الحراري على مدخل الخط في محطة واسط 400',
    lines: ['واسط - واسط الحرارية رقم 1', 'واسط - واسط الحرارية رقم 2', 'واسط - شطرة', 'واسط - ميسان']
  },
  'BULK_THERMAL_132': {
    label: 'الكشف على مداخل خطوط 132 في محطة واسط 400',
    workDetails: 'الكشف الحراري على مدخل الخط 132 في محطة واسط 400',
    lines: ['واسط - شمال الكوت (1+2)', 'واسط - شمال الكوت رقم 3', 'واسط - شيخ سعد', 'واسط - الكوت القديمة',
      'واسط - مركز الكوت', 'واسط - شمال غرب الكوت (1+2)', 'واسط - دبوني', 'واسط - نعمانية رقم 3']
  }
};

function populateAddLineSelect() {
  const sel = document.getElementById('dr_add_line_select');
  const bulkOptions = Object.entries(BULK_LINE_GROUPS)
    .map(([key, g]) => `<option value="${key}">📦 ${g.label} (${g.lines.length} خطوط)</option>`).join('');
  sel.innerHTML = '<option value="">-- اختر خط أو مجموعة لإضافتها --</option>' +
    `<optgroup label="إضافة جماعية">${bulkOptions}</optgroup>` +
    `<optgroup label="خط منفرد">${sortLineRows(linesInfoCache, l => l.name, l => l.voltage).map(l => `<option value="${l.name}">${lineOfficialName(l.name)} (${l.voltage} ك.ف)</option>`).join('')}</optgroup>`;
}

function addBulkDailyReportLines(key) {
  const group = BULK_LINE_GROUPS[key];
  if (!group) return;
  syncDailyReportRowsFromDOM();
  let addedCount = 0, skipped = [];
  group.lines.forEach(lineName => {
    let row = dailyReportRows.find(r => r.line_name === lineName);
    if (row) {
      skipped.push(lineName);
      row.thermal = true;
      if (!row.work_details) row.work_details = group.workDetails;
    } else {
      row = buildDailyReportRow(lineName, null);
      row.thermal = true;
      row.work_details = group.workDetails;
      dailyReportRows.push(row);
      addedCount++;
    }
  });
  renderDailyReportRows();
  showToast(`✅ تمت إضافة ${addedCount} خط${skipped.length ? ` (و${skipped.length} كانت موجودة، تم تفعيل الكشف الحراري لها)` : ''}`);
}

function addDailyReportLine() {
  const sel = document.getElementById('dr_add_line_select');
  const value = sel.value;
  if (!value) return;
  if (BULK_LINE_GROUPS[value]) {
    addBulkDailyReportLines(value);
    sel.value = '';
    return;
  }
  const lineName = value;
  syncDailyReportRowsFromDOM();
  if (dailyReportRows.some(r => r.line_name === lineName)) { showToast('⚠️ الخط موجود بالتقرير بالفعل', 'error'); sel.value = ''; return; }
  dailyReportRows.push(buildDailyReportRow(lineName, null));
  sel.value = '';
  renderDailyReportRows();
  showToast('✅ تمت إضافة الخط');
}

function removeDailyReportLine(idx) {
  syncDailyReportRowsFromDOM();
  dailyReportRows.splice(idx, 1);
  renderDailyReportRows();
}

function syncDailyReportRowsFromDOM() {
  dailyReportRows.forEach((row, idx) => {
    const get = (id) => document.getElementById(id);
    ['visual','thermal','sched_no_outage','sched_outage','emergency_outage','fire_removal'].forEach(k => {
      const el = get(`dr_${k}_${idx}`); if (el) row[k] = el.checked;
    });
    ['visual_length','thermal_towers','thermal_load'].forEach(k => {
      const el = get(`dr_${k}_${idx}`); if (el) row[k] = el.value;
    });
    ['work_details','notes'].forEach(k => {
      const el = get(`dr_${k}_${idx}`); if (el) row[k] = el.value;
    });
  });
}

function renderDailyReportRows() {
  const wrap = document.getElementById('dailyReportRowsWrap');
  if (!dailyReportRows.length) { wrap.innerHTML = '<div class="empty-state">لا توجد خطوط بالتقرير حالياً</div>'; return; }
  wrap.innerHTML = dailyReportRows.map((row, idx) => `
    <div class="dr-row-card">
      <div class="dr-row-head">
        <div class="dr-row-title">📡 ${lineOfficialName(row.line_name)}</div>
        <button class="btn-sm btn-secondary" onclick="removeDailyReportLine(${idx})">✖ حذف</button>
      </div>
      <div class="dr-meta-grid">
        <span>الجهد: ${row.voltage||'—'} ك.ف</span>
        <span>طول الخط: ${row.length||'—'} كم</span>
        <span>السعة: ${row.capacity||'—'} MVA</span>
        <span>أبراج الشد: ${row.tension_towers||'—'}</span>
      </div>
      <div class="dr-checks">
        <label class="dr-check-pill"><input type="checkbox" id="dr_visual_${idx}" ${row.visual?'checked':''}> كشف بصري</label>
        <label class="dr-check-pill"><input type="checkbox" id="dr_thermal_${idx}" ${row.thermal?'checked':''}> كشف حراري</label>
        <label class="dr-check-pill"><input type="checkbox" id="dr_sched_no_outage_${idx}" ${row.sched_no_outage?'checked':''}> صيانة مبرمجة بدون إطفاء</label>
        <label class="dr-check-pill"><input type="checkbox" id="dr_sched_outage_${idx}" ${row.sched_outage?'checked':''}> صيانة مبرمجة بإطفاء</label>
        <label class="dr-check-pill"><input type="checkbox" id="dr_emergency_outage_${idx}" ${row.emergency_outage?'checked':''}> صيانة طارئة بإطفاء</label>
        <label class="dr-check-pill"><input type="checkbox" id="dr_fire_removal_${idx}" ${row.fire_removal?'checked':''}> إزالة مسببات حرائق</label>
      </div>
      <div class="dr-num-grid">
        <input id="dr_visual_length_${idx}" type="number" placeholder="طول المسار بصرياً (كم)" value="${row.visual_length}">
        <input id="dr_thermal_towers_${idx}" type="number" placeholder="عدد أبراج شد كُشفت حرارياً" value="${row.thermal_towers}">
        <input id="dr_thermal_load_${idx}" type="number" placeholder="حمل الخط (MW)" value="${row.thermal_load}">
      </div>
      <textarea class="dr-text-area" id="dr_work_details_${idx}" rows="2" placeholder="تفاصيل العمل">${row.work_details}</textarea>
      <button class="btn-sm btn-secondary" style="margin-bottom:8px" onclick="refreshWorkDetails(${idx})">🔄 تحديث تفاصيل العمل تلقائياً حسب التعليمات أعلاه</button>
      <textarea class="dr-text-area" id="dr_notes_${idx}" rows="2" placeholder="الملاحظات">${row.notes}</textarea>
    </div>
  `).join('');
}

function refreshWorkDetails(idx) {
  syncDailyReportRowsFromDOM();
  const row = dailyReportRows[idx];
  const generated = buildWorkDetailsText(row);
  document.getElementById(`dr_work_details_${idx}`).value = generated;
  row.work_details = generated;
}

async function saveDailyReport() {
  const _rc = ResumeDraft.ctx();   // N25R59b: سياق الحساب لحظة بدء الحفظ
  if (editingDailyReportId && !(await ResumeDraft.guard('dr'))) return;   // N25R59a
  if (!ResumeDraft.valid(_rc)) return;
  syncDailyReportRowsFromDOM();
  const _rs0 = ResumeDraft.sigNow('dr');
  const date = document.getElementById('dr_date').value;
  if (!date) { showToast('⚠️ اختر التاريخ أولاً', 'error'); return; }
  if (!dailyReportRows.length) { showToast('⚠️ لا توجد خطوط لحفظها', 'error'); return; }
  // N25R59c: الحمولة تُثبَّت عند البدء (نسخة عميقة + التاريخ + المعرّف + اسم الكاتب)؛ لا شيء بعد أي await يقرأ حالة الواجهة/الحساب الحالية
  const _rows = JSON.parse(JSON.stringify(dailyReportRows)), _editId = editingDailyReportId, _by = currentUser.full_name, _fromArch = _drFromArchive;
  const live = () => ResumeDraft.valid(_rc);      // false بعد تبدّل الحساب/الجلسة/الدور: لا كتابة ولا تغيير واجهة
  try {
    // إذا كنا نعدّل تقريرًا مفتوحًا من الأرشيف، نحدّثه مباشرة بنفس السجل
    if (_editId) {
      if (!live()) return;
      const res = await sbFetch(`daily_reports?id=eq.${_editId}`, {
        method: 'PATCH',
        body: JSON.stringify({ report_date: date, rows: _rows, created_by: _by })
      });
      if (!res.ok) await drSaveFail(res);
      try { if (window.ResumeDraft) ResumeDraft.saved('dr', _rs0, _rc); } catch (e) {}
      if (!live()) return;
      showToast('✅ تم تحديث التقرير المحفوظ');
      try { drPlanSuggestRender(); } catch (e) {}   // N25R56 PLAN-02: تحديث الاقتراحات بعد حفظ ناجح مؤكَّد
      if (_fromArch) drReturnToArchive();      // N25R55: بعد حفظ تعديل فُتح من الأرشيف نعود لنفس الموضع
      return;
    }

    // تقرير جديد: نتحقق أولاً هل يوجد تقرير محفوظ بنفس التاريخ لتجنب التكرار
    if (!live()) return;
    const checkRes = await sbFetch(`daily_reports?report_date=eq.${date}&select=id`);
    if (!live()) return;      // تبدّل الحساب أثناء GET: لا POST/PATCH ولا confirm
    const existing = await checkRes.json();
    if (!live()) return;
    if (existing.length) {
      const proceed = confirm('⚠️ يوجد تقرير محفوظ مسبقاً لهذا التاريخ. هل تريد استبداله بالبيانات الحالية؟');
      if (!live()) return;
      if (!proceed) { showToast('ℹ️ تم إلغاء الحفظ', 'error'); return; }
      const res = await sbFetch(`daily_reports?id=eq.${existing[0].id}`, {
        method: 'PATCH',
        body: JSON.stringify({ report_date: date, rows: _rows, created_by: _by })
      });
      if (!res.ok) await drSaveFail(res);
      try { if (window.ResumeDraft) ResumeDraft.saved('dr', _rs0, _rc); } catch (e) {}
      if (!live()) return;
      editingDailyReportId = existing[0].id;
      showToast('✅ تم استبدال التقرير المحفوظ بنفس التاريخ');
      try { drPlanSuggestRender(); } catch (e) {}   // N25R56 PLAN-02: تحديث الاقتراحات بعد حفظ ناجح مؤكَّد
      return;
    }

    if (!live()) return;
    const res = await sbFetch('daily_reports?on_conflict=client_uuid', {
      method: 'POST',
      headers:{'Prefer':'resolution=ignore-duplicates'},
      body: JSON.stringify({ report_date: date, rows: _rows, created_by: _by, client_uuid: genUUID() })
    });
    if (!res.ok) await drSaveFail(res);
    try { if (window.ResumeDraft) ResumeDraft.saved('dr', _rs0, _rc); } catch (e) {}
    if (!live()) return;
    showToast('✅ تم حفظ وأرشفة التقرير اليومي');
    try { drPlanSuggestRender(); } catch (e) {}   // N25R56 PLAN-02: تحديث الاقتراحات بعد حفظ ناجح مؤكَّد
  } catch (e) { if (!live()) return; showToast(e && e.pl090 ? '❌ لم يُحفظ التقرير: خادم المنهاج السنوي غير سليم التركيب فلا يمكن تسجيل الإنجاز بأمان. المسودة ما زالت أمامك — أبلغ المسؤول لإصلاح الخادم ثم أعد الحفظ' : e && e.pl089 ? '❌ لم يُحفظ التقرير: تعذّر تسجيل إنجاز المنهاج السنوي على الخادم، فأُلغي الحفظ كاملاً. المسودة ما زالت أمامك — أعد المحاولة، وإن تكرر أبلغ المسؤول' : '❌ تعذر حفظ التقرير', 'error'); }
}
// N25R56 PLAN-02: فشل حفظ مرتبط بتسجيل إنجاز المنهاج (state=PL089) ⇒ رسالة مفهومة؛ المسودة تبقى ولا يُعلن نجاح
async function drSaveFail(res) { let st = null; try { const j = await res.clone().json(); st = j && j.state; } catch (e) {} const er = new Error('save_failed'); er.pl089 = (st === 'PL089'); er.pl090 = (st === 'PL090'); throw er; }

async function buildDailyReportExcelFile(dateOverride, rowsOverride) {
  const date = dateOverride != null ? dateOverride : document.getElementById('dr_date').value;
  const reportRows = rowsOverride || dailyReportRows;   // N25R55: النسخة المحفوظة تُصدَّر مباشرة دون المرور بحالة المحرر؛ المخرجات نفسها
  await ensureExcelJSLoaded(); // Lazy load: يضمن اكتمال تحميل ExcelJS قبل الاستخدام
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('الموقف اليومي', { views: [{ rightToLeft: true }] });

  const COLS = 19; // A..S
  ws.columns = [
    { width: 6 },{ width: 16 },{ width: 12 },{ width: 32 },{ width: 9 },{ width: 11 },{ width: 11 },
    { width: 11 },{ width: 11 },{ width: 11 },{ width: 13 },{ width: 13 },{ width: 13 },{ width: 13 },
    { width: 14 },{ width: 14 },{ width: 14 },{ width: 40 },{ width: 32 }
  ];

  const thin = { style: 'thin' };
  const fullBorder = { top: thin, bottom: thin, left: thin, right: thin };
  function styleCell(cell, { fill, bold, size, wrap } = {}) {
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: !!wrap };
    cell.font = { bold: !!bold, size: size || 12 };
    cell.border = fullBorder;
    if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
  }

  // صف العنوان الرئيسي
  ws.mergeCells(1, 1, 1, 3);
  ws.mergeCells(1, 5, 1, 17);
  ws.getRow(1).height = 26;
  const dateCell = ws.getCell(1, 1);
  dateCell.value = date;
  styleCell(dateCell, { fill: 'FFFABD8C', bold: true, size: 14, wrap: true });
  const titleCell = ws.getCell(1, 5);
  titleCell.value = 'الموقف اليومي لاعمال صيانة خطوط نقل الطاقة الكهربائية';
  styleCell(titleCell, { fill: 'FFFABD8C', bold: true, size: 18, wrap: true });
  for (const col of [4, 18, 19]) styleCell(ws.getCell(1, col), {});

  // صفوف العناوين (مدمجة عمودياً للأعمدة الثابتة، وأفقياً لعمود النشاط)
  const headRow1 = 2, headRow2 = 3;
  ws.getRow(headRow1).height = 46;
  ws.getRow(headRow2).height = 24;
  const fixedHeaders = ['ت','الشركة العامة لنقل الطاقة','الشبكة','الخط','الجهد kv','طول الخط km','السعة MVA','عدد ابراج الشد في الخط'];
  fixedHeaders.forEach((label, i) => {
    const col = i + 1;
    ws.mergeCells(headRow1, col, headRow2, col);
    const cell = ws.getCell(headRow1, col);
    cell.value = label;
    styleCell(cell, { fill: 'FFFFFF00', bold: true, wrap: true });
    styleCell(ws.getCell(headRow2, col), { fill: 'FFFFFF00', bold: true, wrap: true });
  });
  ws.mergeCells(headRow1, 9, headRow1, 14);
  const activityHead = ws.getCell(headRow1, 9);
  activityHead.value = 'النشاط';
  styleCell(activityHead, { fill: 'FFFFFF00', bold: true, wrap: true });
  for (let c = 10; c <= 14; c++) styleCell(ws.getCell(headRow1, c), { fill: 'FFFFFF00', bold: true, wrap: true });
  const subHeaders = ['كشف بصري','كشف حراري','صيانة مبرمجة بدون اطفاء','صيانة مبرمجة باطفاء الخط','صيانة طارئة باطفاء الخط','ازالة مسببات حرائق'];
  subHeaders.forEach((label, i) => {
    const cell = ws.getCell(headRow2, 9 + i);
    cell.value = label;
    styleCell(cell, { fill: 'FFFFFF00', bold: true, wrap: true });
  });
  const tailHeaders = ['طول المسار المكشوف بصرياً km','عدد ابراج الشد المكشوفة حرارياً','حمل الخط المكشوف حرارياً MW','تفاصيل العمل','الملاحظات'];
  tailHeaders.forEach((label, i) => {
    const col = 15 + i;
    ws.mergeCells(headRow1, col, headRow2, col);
    const cell = ws.getCell(headRow1, col);
    cell.value = label;
    styleCell(cell, { fill: 'FFFFFF00', bold: true, wrap: true });
    styleCell(ws.getCell(headRow2, col), { fill: 'FFFFFF00', bold: true, wrap: true });
  });

  // صفوف البيانات
  reportRows.forEach((r, i) => {
    const rowNum = headRow2 + 1 + i;
    const row = ws.getRow(rowNum);
    row.height = 32;
    const values = [
      i + 1, r.company, r.network, (rowsOverride ? r.line_name : lineOfficialName(r.line_name)), r.voltage,   /* Plan2b1: النسخة المؤرشفة تُصدَّر كما حُفظت؛ الجديدة بالاسم الرسمي في عمود الخط فقط */ r.length, r.capacity, r.tension_towers,
      r.visual ? '●' : '', r.thermal ? '●' : '', r.sched_no_outage ? '●' : '', r.sched_outage ? '●' : '',
      r.emergency_outage ? '●' : '', r.fire_removal ? '●' : '',
      r.visual_length || '', r.thermal_towers || '', r.thermal_load || '', r.work_details || '', r.notes || ''
    ];
    values.forEach((val, ci) => {
      const cell = ws.getCell(rowNum, ci + 1);
      cell.value = val;
      const isLineCol = ci === 3;
      styleCell(cell, { fill: ci === 0 ? 'FFFFFF00' : null, bold: true, size: isLineCol ? 13 : 14, wrap: isLineCol || ci >= 17 });
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const filename = `الموقف_اليومي_${date}.xlsx`;
  return { blob, filename };
}

async function downloadDailyReportExcel() {
  syncDailyReportRowsFromDOM();
  if (!dailyReportRows.length) { showToast('⚠️ لا توجد خطوط للتنزيل', 'error'); return; }
  const { blob, filename } = await buildDailyReportExcelFile();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('📥 تم تنزيل الملف، تكدر ترفعه بالواتساب من ملفات الجهاز');
}

async function shareDailyReportExcel() {
  syncDailyReportRowsFromDOM();
  if (!dailyReportRows.length) { showToast('⚠️ لا توجد خطوط للمشاركة', 'error'); return; }
  try {
    const { blob, filename } = await buildDailyReportExcelFile();
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
    } else {
      showToast('⚠️ المشاركة المباشرة غير مدعومة بهذا المتصفح، استخدم "تنزيل Excel"', 'error');
    }
  } catch (err) {
    if (err && err.name !== 'AbortError') showToast('❌ تعذرت المشاركة', 'error');
  }
}

