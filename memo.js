// ========================
// MEMO (مذكرة)
// v335-C6r18 (N23): محرّر Word مدمج (نموذج واحد MemoDoc + MemoEditor)، معاينة وPDF متعدد الصفحات وWord من نفس النموذج.
// ========================
let editingMemoId = null;
// v335-C5r5: العدد "المعتمد" = الذي أكّده الخادم لهذه المذكرة (null = لم يُحدَّد بعد). لا يُعتمد في الطباعة/التصدير الرسمي إلا هو.
// حقل العدد قابل للتعديل: الفارغ في مذكرة جديدة = تلقائي (يحدده الخادم عند الحفظ ضمن قفل الترقيم)، وأي رقم مكتوب = طلب يدوي صريح.
// الرقم المقترح المعروض قبل الحفظ ليس حجزاً ولا يتحول إلى رقم يدوي إلا إذا كتبه المستخدم بنفسه.
let memoOfficialNumber = null;
let memoOfficialYear = null;       // N25R57: سنة تاريخ المذكرة المؤكَّدة بالخادم (لتنبيه تغيير السنة)
let _memoSugSeq = 0, _memoSugCode = null;
let memoSuggestedNumber = null;
let memoArchiveStale = { stale: false, at: null };

// ---- N23: حالة المذكرة (نموذج MemoDoc) ----
let memoCleanSig = '', _memoStash = null;     // N25R55 Archive2: توقيع الحالة «النظيفة» (آخر حفظ/تحميل) + مسودة محفوظة مؤقتاً عند التعديل الصريح من الأرشيف
let memoState = null;          // {mode:'legacy'|'v1', from, subject:{r}, body:[], table:{c}|null, after:[], closing:{r}, base:{…}}
let memoOrig = null;           // نصوص المذكرة القديمة كما جاءت (تُرسل كما هي إن لم تتغيّر → لا تغيير صامت)
let memoEdMap = {};            // area → Ed (subject/body/after/closing)
let memoCellEds = [];          // محرّرات خلايا الجدول
let memoBar = null;
let memoActiveCell = null;     // {r,c}
let memoSelMode = false, memoSel = null;   // N25-R15: وضع تحديد الخلايا للدمج؛ memoSel = {a:{r,c}, b:{r,c}|undefined}
const memoMD = () => window.MemoDoc, memoME = () => window.MemoEditor;
const MEMO_ALL_FACES = [['SA', 400], ['SA', 700], ['TA', 400], ['PT', 400], ['TNR', 400], ['TNR', 700]];
let memoFacesDrawn = '';
let memoFontTimer = null;

function memoFlagTouched() { if (memoState) { memoState.touched = true; if (memoState.mode === 'legacy') memoState.mode = 'v1'; } }
function memoFontNote(html) { const el = document.getElementById('memoFontNote'); if (el) el.innerHTML = html || ''; }
function memoRedrawEditors() {
  const E = memoME(), act = E.getActive();
  Object.keys(memoEdMap).concat([]).forEach(k => { const ed = memoEdMap[k]; const s = (act === ed) ? ed.sel() : null; ed.draw(s ? s.s : undefined, s ? s.e : undefined); });
  memoCellEds.forEach(ed => { const s = (act === ed) ? ed.sel() : null; ed.draw(s ? s.s : undefined, s ? s.e : undefined); });
}
// يضمن تحميل خطوط ما هو مكتوب الآن (الفشل يُعرض صراحةً؛ لا خط بديل صامت). يُعاد الرسم عند وصول خط جديد.
function memoEnsureFonts() {
  if (!memoState) return Promise.resolve(true);
  const D = memoMD(), faces = D.neededFaces(memoState), key = faces.map(f => f.join(':')).join('|');
  return D.ensureFonts(faces).then(r => {
    if (!r.ok) { memoFontNote('<span style="color:#c0392b;font-weight:700">⚠️ تعذّر تحميل الخط: ' + r.failed.join('، ') + ' — لن يُنشأ PDF/معاينة بهذا الخط (ولن يُستبدل بخط آخر). '+(navigator.onLine===false?'اتصل بالإنترنت مرة واحدة ثم أعد المحاولة.':'')+' <button type="button" onclick="memoRepairFonts()" style="margin-inline-start:6px;padding:3px 10px;border-radius:8px;border:1px solid #c0392b;background:#fff;color:#c0392b;font-family:inherit;cursor:pointer">إعادة تنزيل الخطوط وإصلاحها</button></span>'); return false; }
    memoFontNote(memoStoreWarn ? memoStoreWarnHtml() : '');
    if (key !== memoFacesDrawn) { memoFacesDrawn = key; memoRedrawEditors(); }
    return true;
  });
}
let memoPreP = null, memoStoreWarn = false;
function memoStoreWarnHtml() { return '<span style="color:#b9770e;font-weight:700">⚠️ الخطوط تعمل الآن لكن تعذّر حفظها على الجهاز — لن يعمل التصدير بلا إنترنت حتى يُحفظ. <button type="button" onclick="memoRepairFonts()" style="margin-inline-start:6px;padding:3px 10px;border-radius:8px;border:1px solid #b9770e;background:#fff;color:#b9770e;font-family:inherit;cursor:pointer">إعادة المحاولة</button></span>'; }
function memoPrefetchFonts(force) {
  if (memoPreP && !force) return memoPreP;
  const D = memoMD(); if (!D || !D.prefetchFonts) return Promise.resolve(null);
  const p = D.prefetchFonts({ force: !!force }).then(r => { memoStoreWarn = r.ok && !r.offlineReady; if (!r.offlineReady) memoPreP = null; if (memoState) memoEnsureFonts(); else if (memoStoreWarn) memoFontNote(memoStoreWarnHtml()); return r; }).catch(() => { memoPreP = null; return null; });
  memoPreP = p; return p;
}
// زر الإصلاح: إعادة تنزيل كل الخطوط وفحصها واستبدال أي نسخة تالفة على الجهاز (لا حذف لبيانات المذكرات ولا استبدال خط بآخر)
window.memoRepairFonts = async function () {
  if (navigator.onLine === false) { showToast('⚠️ لا يوجد اتصال — اتصل بالإنترنت ثم أعد المحاولة', 'error'); return; }
  showToast('⏳ جارٍ تنزيل الخطوط وفحصها…', 'info');
  memoPreP = null; const r = await memoPrefetchFonts(true);
  if (r && r.ok && r.offlineReady) { showToast('✅ الخطوط سليمة ومحفوظة على الجهاز (جاهزة بلا إنترنت)', 'success'); memoFontNote(''); }
  else if (r && r.ok) { showToast('⚠️ الخطوط سليمة لكن تعذّر حفظها على الجهاز: ' + r.unsaved.join('، ') + ' — غير جاهزة بلا إنترنت', 'error'); }
  else showToast('❌ تعذّر إصلاح: ' + ((r && r.failed || []).join('، ') || 'خطأ'), 'error');
};
function memoScheduleFonts() { clearTimeout(memoFontTimer); memoFontTimer = setTimeout(memoEnsureFonts, 250); }
function memoOnChange() { memoScheduleFonts(); }

function memoDestroyEditors() {
  const E = memoME(); Object.keys(memoEdMap).forEach(k => memoEdMap[k].destroy()); memoEdMap = {};
  memoCellEds.forEach(e => e.destroy()); memoCellEds = [];
  if (memoBar) memoBar.hide(true);
}
function memoMountEditors() {
  const E = memoME();
  memoDestroyEditors();
  const line = (id, area, key) => new E.Ed(document.getElementById(id), { area, single: true, noBreak: area === 'stitle' || area === 'sname', getBase: () => memoState.base[area], getParas: () => [memoState[key]], setParas: ps => { memoState[key] = memoMD().mkLine(ps[0].r, ps[0].a); }, onChange: memoOnChange });
  const rich = (id, area) => new E.Ed(document.getElementById(id), { area, single: false, getBase: () => memoState.base[area], getParas: () => memoState[area], setParas: ps => { memoState[area] = ps; }, onChange: memoOnChange });
  memoEdMap.subject = line('memo_subject_ed', 'subject', 'subject');
  memoEdMap.body = rich('memo_body_ed', 'body');
  memoEdMap.after = rich('memo_after_ed', 'after');
  memoEdMap.closing = line('memo_closing_ed', 'closing', 'closing');
  memoEdMap.stitle = line('memo_stitle_ed', 'stitle', 'stitle');
  memoEdMap.sname = line('memo_sname_ed', 'sname', 'sname');
  memoEdMap.att = new E.Ed(document.getElementById('memo_att_ed'), { area: 'att', single: false, getBase: () => memoState.base.att, getParas: () => memoState.att || [{ r: [] }], setParas: ps => { memoState.att = ps; }, onChange: memoOnChange });
  if (!memoBar) {
    memoBar = new E.Bar(document.getElementById('memoFmtBar'), {
      getState: () => memoState, touch: memoFlagTouched, changed: memoOnChange,
      editorsOf: area => (memoEdMap[area] ? [memoEdMap[area]] : []), tableCells: () => memoCellEds,
      // الشريط الواحد يُنقل (بنفس عقدة DOM) فوق المحرّر النشط؛ الخلية = فوق الجدول (لا فوق الخلية كي لا يغطي نصاً)
      anchorOf: ed => (ed.cfg.area === 'table' ? document.getElementById('memoTableEl').parentNode : ed.el)
    });
    E.setBar(memoBar);
    document.getElementById('memo_from').addEventListener('input', () => { if (memoState) { memoState.from = document.getElementById('memo_from').value; if (memoState.from.trim()) memoFlagTouched(); } });
  }
  renderMemoTableEditor(); renderMemoAttachmentsEditor();
  memoFacesDrawn = ''; memoEnsureFonts();
  memoPrefetchFonts();     // N25R53: كل الخطوط وأوزانها (SA/TNR/TA/PT) تُنزَّل وتُفحص وتُحفظ على الجهاز فوراً، لا عند أول استخدام
}
function memoSetState(st, orig) {
  memoState = st; memoOrig = orig || null;
  document.getElementById('memo_from').value = st.from || '';
  memoMountEditors();
}
// ---- N25R55 Archive2: حماية المسودة غير المحفوظة عند «تعديل» مذكرة من الأرشيف ----
const memoVal = id => { const el = document.getElementById(id); return el ? el.value : ''; };
function memoSig() { try { if (memoState) memoState.from = memoVal('memo_from'); return JSON.stringify([memoState, memoVal('memo_date'), memoVal('memo_to'), memoVal('memo_number')]); } catch (e) { return String(Math.random()); } }
function memoMarkClean() { memoCleanSig = memoSig(); }
function memoDraftDirty() {
  if (!memoState || memoSig() === memoCleanSig) return false;
  try { const D = memoMD(); return !!(D.parasPlain(memoState.body).trim() || D.runsText(memoState.subject.r).trim()); } catch (e) { return true; }
}
function memoStashDraft() {
  try { memoState.from = memoVal('memo_from'); _memoStash = { st: JSON.parse(JSON.stringify(memoState)), orig: memoOrig, id: editingMemoId, off: memoOfficialNumber, offY: memoOfficialYear, num: memoVal('memo_number'), date: memoVal('memo_date'), to: memoVal('memo_to'), scope: memoScope() }; } catch (e) { _memoStash = null; }
}
function memoRestoreStash() {      // يعيد المسودة إلى المحرر (يُستدعى عند فتح «مذكرة جديدة» والعرض ظاهر)
  const k = _memoStash; _memoStash = null;
  if (!k || k.scope !== memoScope()) return false;
  editingMemoId = k.id; memoOfficialNumber = k.off; memoOfficialYear = k.offY == null ? null : k.offY;
  ensureMemoNumberUI();
  document.getElementById('memo_number').value = k.num; document.getElementById('memo_date').value = k.date; document.getElementById('memo_to').value = k.to;
  memoActiveCell = null; memoSelMode = false; memoSel = null;
  memoSetState(k.st, k.orig); memoSetStatus(''); memoUpdateNumberHint();
  memoCleanSig = '';          // لم تُحفظ بعد: تبقى «غير نظيفة» فيُسأل عنها مجدداً
  return true;
}
async function memoDraftChoice() {      // 'keep' | 'drop' | null (إلغاء)
  if (!window.ArcUI) return 'drop';
  return await ArcUI.dialog((panel, fin) => {
    panel.innerHTML = '<h3 style="color:#2E4057">📝 مسودة غير محفوظة في المحرر</h3><div class="arc-kv">المحرر يحتوي كتابة لم تُحفظ بعد. فتح مذكرة للتعديل سيستبدل المحرر.</div><div class="arc-act" style="flex-direction:column"><button type="button" data-first id="mdKeep" style="background:#2E4057;color:#fff">احتفظ بالمسودة وعدّل المذكرة</button><button type="button" id="mdDrop" style="background:#FED7D7;color:#C53030">تجاهل المسودة</button><button type="button" id="mdNo">إلغاء</button></div>';
    panel.querySelector('#mdKeep').onclick = () => fin('keep'); panel.querySelector('#mdDrop').onclick = () => { try { if (window.ResumeDraft) ResumeDraft.discard('memo'); } catch (e) {} fin('drop'); }; panel.querySelector('#mdNo').onclick = () => fin(null);
  });
}

// ---- الجدول ----
const memoCellText = c => memoMD().runsText(c.r).trim();
function addMemoTable() {
  if (!memoState) return;
  memoState.table = memoMD().plainToTable([['', ''], ['', '']]);
  renderMemoTableEditor();
}
function memoTablePopulated() { return memoState && memoState.table ? memoState.table.c.reduce((a, row) => a + row.filter(c => memoCellText(c) !== '').length, 0) : 0; }
async function removeMemoTable() {
  if (!memoState || !memoState.table) return;
  const D = memoMD(), filled = memoTablePopulated(), hasAfter = D.afterHasText(memoState);
  if (filled || hasAfter) {
    const msg = '🗑️ تأكيد حذف الجدول؟' + (filled ? ' يحتوي ' + filled + ' خلية مكتوبة ولا يمكن التراجع.' : '') + (hasAfter ? ' نص ما بعد الجدول لن يُحذف، سيُنقل إلى نهاية المتن.' : '');
    if (!confirm(msg)) return;
  }
  if (hasAfter) memoMoveAfterToBody();
  memoState.table = null; memoActiveCell = null; memoSelMode = false; memoSel = null;
  memoState.after = [{ r: [] }];
  renderMemoTableEditor();
  const ed = memoEdMap.body; if (ed) ed.draw();
  if (hasAfter) showToast('ℹ️ نُقل نص ما بعد الجدول إلى نهاية المتن (لم يُحذف)');
}
// يُلحق فقرات ما بعد الجدول بالمتن مع تثبيت مظهرها (أساس حقل ما بعد الجدول → تنسيق صريح على كل مقطع)
function memoMoveAfterToBody() {
  const D = memoMD(), bb = memoState.base.body, ab = memoState.base.after, moved = D.cleanParas(memoState.after);
  moved.forEach(p => { p.r = p.r.map(r => { const o = Object.assign({}, r); ['f', 's', 'b', 'i'].forEach(k => { if (o[k] == null && ab[k] !== bb[k]) o[k] = ab[k]; }); return o; }); });
  const body = memoState.body.slice();
  if (body.length === 1 && !body[0].r.length) body.length = 0;
  memoState.body = D.cleanParas(body.concat(moved));
  memoFlagTouched();
}
function addMemoTableRow() {
  if (!memoState || !memoState.table) return;
  const cols = memoState.table.c[0].length;
  memoState.table.c.push(Array.from({ length: cols }, () => ({ r: [] })));
  renderMemoTableEditor();
}
function addMemoTableCol() {
  if (!memoState || !memoState.table) return;
  memoState.table.c.forEach(row => row.push({ r: [] }));
  renderMemoTableEditor();
}
function deleteMemoTableRow() {
  const t = memoState && memoState.table; if (!t) return;
  if (!memoActiveCell) { showToast('اضغط داخل خلية من الصف المراد حذفه أولاً', 'error'); return; }
  if (t.c.length <= 1) { showToast('⚠️ هذا آخر صف — استخدم «حذف الجدول» لإزالة الجدول', 'error'); return; }
  const D = memoMD(), r = memoActiveCell.r, filled = D.tableLineLoss(t, 'row', r);
  if (filled && !confirm('🗑️ حذف الصف ' + (r + 1) + '؟ يحتوي ' + filled + ' خلية مكتوبة ولا يمكن التراجع. بقية الخلايا تبقى كما هي (الخلية المدموجة الممتدة لصفوف أخرى لا تُفقد: يقلّ امتدادها).')) return;
  D.tableDeleteRow(t, r); memoActiveCell = { r: Math.min(r, t.c.length - 1), c: memoActiveCell.c };
  memoSel = null; renderMemoTableEditor();
}
function deleteMemoTableCol() {
  const t = memoState && memoState.table; if (!t) return;
  if (!memoActiveCell) { showToast('اضغط داخل خلية من العمود المراد حذفه أولاً', 'error'); return; }
  if (t.c[0].length <= 1) { showToast('⚠️ هذا آخر عمود — استخدم «حذف الجدول» لإزالة الجدول', 'error'); return; }
  const D = memoMD(), c = memoActiveCell.c, filled = D.tableLineLoss(t, 'col', c);
  if (filled && !confirm('🗑️ حذف العمود ' + (c + 1) + '؟ يحتوي ' + filled + ' خلية مكتوبة ولا يمكن التراجع. بقية الخلايا تبقى كما هي (الخلية المدموجة الممتدة لأعمدة أخرى لا تُفقد: يقلّ امتدادها).')) return;
  D.tableDeleteCol(t, c); memoActiveCell = { r: memoActiveCell.r, c: Math.min(c, t.c[0].length - 1) };
  memoSel = null; renderMemoTableEditor();
}
// ---- N25-R15: دمج الخلايا (أفقي/عمودي/مستطيل) ----
const memoSpanOfCell = (r, c) => { const x = memoState.table.c[r][c]; return { rs: Math.max(1, (x.rs | 0)), cs: Math.max(1, (x.cs | 0)) }; };
function memoSelRect() {   // المستطيل المحيط بالخليتين المضغوطتين (بكامل امتداد أي خلية مدموجة مضغوطة)
  if (!memoSel || !memoSel.a || !memoSel.b || !memoState || !memoState.table) return null;
  const e = p => { const s = memoSpanOfCell(p.r, p.c); return { r0: p.r, r1: p.r + s.rs - 1, c0: p.c, c1: p.c + s.cs - 1 }; }, x = e(memoSel.a), y = e(memoSel.b);
  return { r0: Math.min(x.r0, y.r0), r1: Math.max(x.r1, y.r1), c0: Math.min(x.c0, y.c0), c1: Math.max(x.c1, y.c1) };
}
function memoToggleSelMode(force) {
  if (!memoState || !memoState.table) return;
  memoSelMode = typeof force === 'boolean' ? force : !memoSelMode; memoSel = null; renderMemoTableEditor();
}
function memoSelTap(r, c) {
  if (!memoSelMode) return;
  if (!memoSel || memoSel.b) memoSel = { a: { r, c } }; else memoSel.b = { r, c };
  memoMarkActiveCell();
}
function memoMergeCells() {
  const t = memoState && memoState.table; if (!t) return;
  if (!memoSelMode) { memoToggleSelMode(true); showToast('ℹ️ اضغط الخلية الأولى ثم الخلية الأخيرة للنطاق، ثم «دمج الخلايا»'); return; }
  if (!memoSel || !memoSel.a) { showToast('اضغط الخلية الأولى ثم الخلية الأخيرة للنطاق', 'error'); return; }
  if (!memoSel.b) { showToast('اضغط الخلية الأخيرة لإكمال النطاق', 'error'); return; }
  const D = memoMD(), R = memoSelRect(), res = D.tableMerge(t, R.r0, R.c0, R.r1, R.c1);
  if (!res.ok) {
    showToast(res.code === 'single' ? '⚠️ اختر خليتين متجاورتين أو أكثر للدمج' : res.code === 'partial' ? '⚠️ لا يمكن الدمج: النطاق يقطع خلية مدموجة (صف ' + (res.at.r + 1) + '، عمود ' + (res.at.c + 1) + '). وسّع التحديد ليشملها كاملة أو اختر نطاقاً آخر' : '⚠️ نطاق غير صالح', 'error'); return;
  }
  memoFlagTouched(); memoSelMode = false; memoSel = null; memoActiveCell = { r: res.r0, c: res.c0 };
  renderMemoTableEditor(); memoOnChange();
  showToast('✅ تم دمج الخلايا' + (res.filled > 1 ? ' — نُقلت نصوص ' + res.filled + ' خلايا بترتيب القراءة (صف ثم عمود) في سطور متتالية' : '') + (res.mixedAlign ? ' — اختلفت المحاذاة فاعتُمدت محاذاة أول خلية مكتوبة' : ''));
}
function memoUnmergeCell() {
  const t = memoState && memoState.table; if (!t) return;
  const p = memoSelMode && memoSel && memoSel.a ? memoSel.a : memoActiveCell;
  if (!p) { showToast('اضغط داخل الخلية المدموجة أولاً', 'error'); return; }
  if (!memoMD().tableUnmerge(t, p.r, p.c)) { showToast('الخلية المحدّدة غير مدموجة', 'error'); return; }
  memoFlagTouched(); memoSel = null; memoActiveCell = { r: p.r, c: p.c }; renderMemoTableEditor(); memoOnChange();
  showToast('✅ فُكّ الدمج — النص كله بقي في الخلية العليا اليمنى');
}
function memoMarkActiveCell() {
  const tbl = document.getElementById('memoTableEl'); if (!tbl) return;
  const R = memoSelRect(), A = memoSelMode && memoSel && memoSel.a && !memoSel.b ? memoSel.a : null;
  tbl.querySelectorAll('td').forEach(td => {
    const r = +td.dataset.r, c = +td.dataset.c, sp = memoState && memoState.table ? memoSpanOfCell(r, c) : { rs: 1, cs: 1 };
    td.classList.toggle('mc-row', !memoSelMode && !!memoActiveCell && r === memoActiveCell.r); td.classList.toggle('mc-col', !memoSelMode && !!memoActiveCell && c === memoActiveCell.c);
    const inRect = !!R && !(r + sp.rs - 1 < R.r0 || r > R.r1 || c + sp.cs - 1 < R.c0 || c > R.c1);
    td.classList.toggle('mc-sel', inRect || (!!A && A.r === r && A.c === c));
  });
  const hint = document.getElementById('memoCellHint'), sb = document.getElementById('memoSelBtn');
  if (sb) sb.textContent = memoSelMode ? '✖️ إنهاء التحديد' : '☑️ تحديد خلايا';
  if (hint) hint.textContent = memoSelMode ? (!memoSel ? 'وضع التحديد: اضغط الخلية الأولى ثم الأخيرة (نطاق مستطيل) ثم «دمج الخلايا».' : !memoSel.b ? 'اضغط الخلية الأخيرة لإكمال النطاق.' : 'النطاق المحدّد مظلَّل بالأزرق — اضغط «دمج الخلايا» أو اضغط خلية لبدء نطاق جديد.')
    : memoActiveCell ? 'الخلية المحدّدة: صف ' + (memoActiveCell.r + 1) + '، عمود ' + (memoActiveCell.c + 1) + (memoState && memoState.table && (memoSpanOfCell(memoActiveCell.r, memoActiveCell.c).rs > 1 || memoSpanOfCell(memoActiveCell.r, memoActiveCell.c).cs > 1) ? ' (مدموجة)' : '') + ' — «حذف الصف/العمود» يحذف المظلَّل فقط.' : 'اضغط داخل خلية لتحديد الصف/العمود المراد حذفه (يظهر مظلَّلاً).';
}

// ---- N25-R15a: محاذاة الجدول كله وعرضه (٪ من عرض الطباعة) — مستقلان عن محاذاة النص داخل الخلايا ----
function memoApplyTableBox() {
  const t = memoState && memoState.table, tbl = document.getElementById('memoTableEl'); if (!tbl) return;
  const al = t && t.ta ? t.ta : 'c';
  tbl.style.width = t && t.tw ? t.tw + '%' : '100%';
  tbl.style.marginLeft = al === 'r' ? 'auto' : (al === 'c' ? 'auto' : '0'); tbl.style.marginRight = al === 'l' ? 'auto' : (al === 'c' ? 'auto' : '0');   // فيزيائي: يمين = الهامش الأيسر auto
  [['r', 'memoTaR'], ['c', 'memoTaC'], ['l', 'memoTaL']].forEach(([k, id]) => { const b = document.getElementById(id); if (b) { b.style.background = al === k ? '#2B6CB0' : ''; b.style.color = al === k ? '#fff' : ''; } });
  const lbl = document.getElementById('memoTwLabel'), rg = document.getElementById('memoTwRange');
  if (lbl) lbl.textContent = t && t.tw ? t.tw + '٪ من عرض الطباعة' : 'تلقائي';
  if (rg && t && t.tw) rg.value = t.tw;
}
function memoSetTableAlign(a) { const t = memoState && memoState.table; if (!t) return; t.ta = a; memoFlagTouched(); memoApplyTableBox(); memoOnChange(); }
function memoSetTableWidth(v) {
  const t = memoState && memoState.table; if (!t) return;
  if (v == null) delete t.tw; else t.tw = Math.max(30, Math.min(100, Math.round(Number(v)) || 100));
  memoFlagTouched(); memoApplyTableBox(); memoOnChange();
}
function memoTableWidthStep(d) {
  const t = memoState && memoState.table; if (!t) return; let cur = t.tw;
  if (!cur) { try { const D = memoMD(), lay = D.layoutDocument(memoOutputState(), memoHdr(false)); cur = Math.round(lay.tableAutoTotal / lay.contentW * 100); } catch (e) { cur = 60; } }
  memoSetTableWidth(Math.max(30, Math.min(100, Math.round(cur / 5) * 5 + d)));
}
function renderMemoTableEditor() {
  const wrap = document.getElementById('memoTableWrap'), addBtn = document.getElementById('memoAddTableBtn'), afterWrap = document.getElementById('memoAfterWrap');
  memoCellEds.forEach(e => e.destroy()); memoCellEds = [];
  const t = memoState && memoState.table;
  if (!t) { wrap.style.display = 'none'; addBtn.style.display = ''; if (afterWrap) afterWrap.style.display = 'none'; memoActiveCell = null; memoSelMode = false; memoSel = null; return; }
  addBtn.style.display = 'none'; wrap.style.display = 'block'; if (afterWrap) afterWrap.style.display = '';
  const E = memoME(), tbl = document.getElementById('memoTableEl'); tbl.textContent = '';
  const own = memoMD().tableOwners(t);
  tbl.classList.toggle('mc-selmode', memoSelMode);
  t.c.forEach((row, r) => {
    const tr = document.createElement('tr');
    row.forEach((cell, c) => {
      if (own[r][c].r !== r || own[r][c].c !== c) return;                    // خلية مغطّاة بدمج: لا td ولا محرّر
      const td = document.createElement('td'); td.style.cssText = 'border:1px solid #ddd;padding:2px'; td.dataset.r = r; td.dataset.c = c;
      const sp = memoSpanOfCell(r, c); if (sp.cs > 1) td.colSpan = sp.cs; if (sp.rs > 1) td.rowSpan = sp.rs;
      const div = document.createElement('div'); div.className = 'memo-ed memo-cell'; td.appendChild(div); tr.appendChild(td);
      memoCellEds.push(new E.Ed(div, { area: 'table', single: true, row: r, col: c, getBase: () => memoState.base.table, getParas: () => [memoState.table.c[r][c]], setParas: ps => { const old = memoState.table.c[r][c], nc = { r: ps[0].r }; if (ps[0].a) nc.a = ps[0].a; if (old && old.cs > 1) nc.cs = old.cs; if (old && old.rs > 1) nc.rs = old.rs; memoState.table.c[r][c] = nc; }, onChange: memoOnChange, onActive: () => { memoActiveCell = { r, c }; memoMarkActiveCell(); } }));
      if (memoSelMode) { div.setAttribute('contenteditable', 'false'); div.style.pointerEvents = 'none'; td.addEventListener('click', () => memoSelTap(r, c)); }
    });
    tbl.appendChild(tr);
  });
  if (memoActiveCell && (memoActiveCell.r >= t.c.length || memoActiveCell.c >= t.c[0].length)) memoActiveCell = null;
  memoMarkActiveCell(); memoApplyTableBox();
  if (memoBar) memoBar.refresh();
  memoScheduleFonts();
}

// ---- قسم المرفقات (اختياري) — فقرات منسّقة تترقم تلقائياً عند العرض/التصدير؛ تعيش في memoState.att (null = لا قسم) ----
function addMemoAttachments() {
  if (!memoState) return;
  memoState.att = [{ r: [] }];
  renderMemoAttachmentsEditor();
  const ed = memoEdMap.att; if (ed) ed.draw();
}
function removeMemoAttachments() {
  if (!memoState) return;
  memoState.att = null;
  renderMemoAttachmentsEditor();
  const ed = memoEdMap.att; if (ed) ed.draw();
}
function renderMemoAttachmentsEditor() {
  const wrap = document.getElementById('memoAttachmentsWrap'), addBtn = document.getElementById('memoAddAttachmentsBtn');
  const on = !!(memoState && memoState.att);
  wrap.style.display = on ? 'block' : 'none'; addBtn.style.display = on ? 'none' : '';
}

function showMemoHome() {
  if (memoBar) memoBar.hide(true);
  document.getElementById('memoHomeView').style.display = 'block';
  document.getElementById('memoNewView').style.display = 'none';
  document.getElementById('memoArchiveView').style.display = 'none';
}

function memoDigits(v) {
  return String(v == null ? '' : v).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776)).trim();
}
// ===== N25R57: الترقيم السنوي (٢/الرقم) من تاريخ المذكرة =====
// الخادم هو المرجع النهائي؛ هنا للعرض والتحقق الأولي فقط. البادئة «٢/» ثابتة. السنة من memo_date حصراً.
const MEMO_ANNUAL_START = 2027;
function memoYearOf(d) { const m = /^(\d{4})-\d{2}-\d{2}$/.exec(String(d || '')); return m ? parseInt(m[1], 10) : null; }
function memoIsAnnualYear(y) { return y != null && y >= MEMO_ANNUAL_START; }
function memoToAr(n) { return String(n).replace(/[0-9]/g, d => String.fromCharCode(1632 + parseInt(d, 10))); }
function memoAnnualFmt(seq) { return '٢/' + memoToAr(seq); }       // الصيغة المخزَّنة والمعروضة
// يحلّل «٢/١» بأي أرقام (عربية/فارسية/إنجليزية) وبفراغات/علامات اتجاه وشرطات مائلة بديلة؛ أو تسلسلاً عارياً. يعيد التسلسل (نص) أو null
function memoAnnualSeq(v, allowBare) {
  const t = memoDigits(String(v == null ? '' : v).replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\s]+/g, '').replace(/[\u2044\u2215\uff0f\\]/g, '/'));
  let m = /^2\/([1-9][0-9]{0,8})$/.exec(t); if (m) return m[1];
  if (allowBare) { m = /^([1-9][0-9]{0,8})$/.exec(t); if (m) return m[1]; }
  return null;
}
// مفتاح مقارنة موحّد: A:<تسلسل> للسنوي، وإلا الأرقام العارية (القديم)
function memoNumKey(v) { const q = memoAnnualSeq(v, false); return q ? 'A:' + q : memoDigits(v); }
function memoFieldIsOfficial() { return memoOfficialNumber !== null && memoNumKey(document.getElementById('memo_number').value) === memoNumKey(memoOfficialNumber); }
function memoBdi(t) { return '<bdi dir="rtl">' + String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</bdi>'; }
// نيّة العدد من حقل الشاشة: {mode:'auto'|'manual'|'keep', number?, error?}
function memoNumberIntent() {
  const raw = document.getElementById('memo_number').value, v = memoDigits(raw);
  const y = memoYearOf(document.getElementById('memo_date').value), annual = memoIsAnnualYear(y);
  const existing = !!editingMemoId && memoOfficialNumber !== null;
  if (existing) {
    if (v !== '' && memoNumKey(raw) === memoNumKey(memoOfficialNumber)) return { mode: 'keep' };
    if (v === '') return { error: 'اكتب رقماً للمذكرة أو أعد رقمها الحالي ' + memoOfficialNumber };
    if (memoAnnualSeq(memoOfficialNumber, false)) return { error: 'العدد السنوي المعتمد ' + memoOfficialNumber + ' مقفل ولا يُغيَّر — أعد كتابته كما هو' };      // N25R57a: لا تحرير للعدد السنوي المعتمد (لا فتح لإعادة استعماله)
    if (memoAnnualSeq(raw, true) && memoAnnualSeq(raw, false)) return { error: 'لا يُحوَّل عدد قديم معتمد إلى عدد سنوي — التصحيح بين النظامين إجراء صريح منفصل' };
  } else if (v === '') return { mode: 'auto' };
  if (annual) {
    const q = memoAnnualSeq(raw, true);
    if (!q) return { error: 'العدد لسنة ' + memoToAr(y) + ' بصيغة ٢/الرقم (مثل ٢/١)' };
    return { mode: 'manual', number: memoAnnualFmt(q) };
  }
  if (memoAnnualSeq(raw, false)) return { error: 'صيغة ٢/الرقم تخص سنة ' + memoToAr(MEMO_ANNUAL_START) + ' وما بعدها — تاريخ المذكرة قبل ذلك' };
  if (!/^[1-9][0-9]{0,14}$/.test(v)) return { error: 'العدد أرقام فقط (بدون أصفار بادئة أو رموز)' };
  return { mode: 'manual', number: v };
}
function memoUpdateNumberHint() {
  const el = document.getElementById('memoNumberHint'); if (!el) return;
  const it = memoNumberIntent();
  let h = '';
  if (it.error) h = '<span style="color:#c0392b">⚠️ ' + it.error + '</span>';
  else if (it.mode === 'auto') h = '🔢 <b>تلقائي</b> — يُحدِّد الخادم العدد النهائي عند الحفظ' + (memoSuggestedNumber ? ' (المقترح الآن ' + memoBdi(memoSuggestedNumber) + '، وليس محجوزاً)' : (_memoSugCode === 'annual_sequence_exhausted' ? ' <span style="color:#c0392b">(بلغت سلسلة هذه السنة حدّها الأقصى — لا يمكن إصدار عدد جديد)</span>' : ' (يُحدَّد عند الاتصال)'));
  else if (it.mode === 'manual') h = '✍️ <b>عدد يدوي صريح: ' + memoBdi(it.number) + '</b> — يُحفظ كما هو إن كان متاحاً، وإلا يُرفض بدون تغيير أي عدد آخر ' + '<a href="#" onclick="memoSetAuto();return false" style="margin-right:8px">↺ تلقائي</a>';
  else if (memoOfficialYear != null && memoOfficialNumber !== null && (memoAnnualSeq(memoOfficialNumber, false) ? memoYearOf(document.getElementById('memo_date').value) !== memoOfficialYear : memoIsAnnualYear(memoYearOf(document.getElementById('memo_date').value)) !== memoIsAnnualYear(memoOfficialYear)))
    h = '<span style="color:#c0392b">⚠️ العدد الحالي ' + memoBdi(memoOfficialNumber) + ' يخص سنة ' + memoToAr(memoOfficialYear) + ' — تغيير تاريخ المذكرة إلى سنة/نظام ترقيم آخر لا يغيّر العدد تلقائياً ولن يقبله الخادم؛ أعد التاريخ إلى سنته (التصحيح بين السنوات إجراء صريح منفصل)</span>';
  else h = '🔒 العدد الحالي <b>' + memoBdi(memoOfficialNumber) + '</b> — يبقى كما هو مع تعديل المحتوى، غيّره هنا فقط إن أردت تغييراً صريحاً';
  el.style.color = '#4A5568'; el.innerHTML = h;
}
function memoSetAuto() { const f = document.getElementById('memo_number'); f.value = (editingMemoId && memoOfficialNumber !== null) ? String(memoOfficialNumber) : ''; memoUpdateNumberHint(); }
// تغيّر التاريخ: يُعاد حساب الاقتراح فوراً (بلا حجز) ولا يُمسّ عدد مؤكَّد
function memoOnDateChange() {
  const f = document.getElementById('memo_number'); if (f) f.setAttribute('inputmode', memoIsAnnualYear(memoYearOf(document.getElementById('memo_date').value)) ? 'text' : 'numeric');
  memoUpdateNumberHint(); memoRefreshSuggestion();
}
async function memoRefreshSuggestion() {
  if (editingMemoId && memoOfficialNumber !== null) return;
  const my = ++_memoSugSeq, date = document.getElementById('memo_date').value;
  memoSuggestedNumber = null; memoUpdateNumberHint();
  _memoSugCode = null; const sug = await generateNextMemoNumber(date);
  if (my !== _memoSugSeq || document.getElementById('memo_date').value !== date) return;      // ردّ متأخر لتاريخ سابق: يُهمَل
  memoSuggestedNumber = sug; if (!(editingMemoId && memoOfficialNumber !== null)) memoUpdateNumberHint();
}
function memoSetStatus(html) { const el = document.getElementById('memoSaveStatus'); if (el) el.innerHTML = html || ''; }
function ensureMemoNumberUI() {
  const f = document.getElementById('memo_number');
  f.readOnly = false; f.setAttribute('inputmode', 'numeric'); f.setAttribute('autocomplete', 'off');
  f.oninput = memoUpdateNumberHint;
  const dt = document.getElementById('memo_date'); if (dt) { dt.onchange = memoOnDateChange; dt.oninput = memoOnDateChange; }
  if (!document.getElementById('memoNumberHint')) {
    const h = document.createElement('div'); h.id = 'memoNumberHint'; h.style.cssText = 'font-size:0.74rem;margin-top:4px;line-height:1.6';
    f.parentNode.appendChild(h);
  }
  if (!document.getElementById('memoSaveStatus')) {
    const st = document.createElement('div'); st.id = 'memoSaveStatus'; st.style.cssText = 'font-size:0.8rem;margin:8px 0';
    const actions = document.querySelector('#memoNewView .form-actions'); if (actions) actions.parentNode.insertBefore(st, actions);
  }
}
// العدد المسموح بظهوره في الطباعة/التصدير الرسمي: المعتمد من الخادم فقط (لا عدد مؤقت ولا مقترح ولا غير محفوظ)
function memoGuardOfficialOutput() {
  const v = memoDigits(document.getElementById('memo_number').value);
  if (memoOfficialNumber === null) { showToast('⚠️ العدد لم يُحدَّد بعد — احفظ المذكرة (والعدد يُحدَّد بالخادم عند توفر الاتصال) ثم اطبع/صدّر', 'error'); return false; }
  if (!memoFieldIsOfficial()) { showToast('⚠️ غيّرت العدد ولم يُحفظ التغيير بعد — احفظ أولاً ليُؤكَّد العدد', 'error'); return false; }
  return true;
}

async function showMemoNew() {
  pushLevel(showMemoHome);
  document.getElementById('memoHomeView').style.display = 'none';
  document.getElementById('memoNewView').style.display = 'block';
  document.getElementById('memoArchiveView').style.display = 'none';
  if (_memoStash && memoRestoreStash()) { showToast('📝 استُعيدت مسودتك غير المحفوظة'); memoOnDateChange(); return; }
  editingMemoId = null; memoOfficialNumber = null; memoOfficialYear = null;       // «مذكرة جديدة» تبدأ مذكرة جديدة دائماً (سابقاً: يبقى معرّف التعديل السابق)
  document.getElementById('memo_date').value = new Date().toISOString().split('T')[0];
  ensureMemoNumberUI(); memoSetStatus('');
  document.getElementById('memo_number').value = '';
  document.getElementById('memo_to').value = 'الى / السيـد المـديـر الـمحتـرم...';
  memoActiveCell = null; memoSelMode = false; memoSel = null;
  memoSetState(memoMD().newState(), null); memoMarkClean();
  memoOnDateChange();      // اقتراح فقط حسب التاريخ، يُعرض ولا يُحجز ولا يُملأ بالحقل
}

function showMemoArchive() {
  if (memoBar) memoBar.hide(true);
  pushLevel(showMemoHome);
  document.getElementById('memoHomeView').style.display = 'none';
  document.getElementById('memoNewView').style.display = 'none';
  document.getElementById('memoArchiveView').style.display = 'block';
  const _mb = document.getElementById('memoArchiveBody'), _ret = _memoReturn; _memoReturn = null;     // N25R55: العودة من التعديل تستعيد السنة/الشهر/البحث/التمرير/التركيز
  if (!_ret) { const _b = _mb; delete _mb.dataset.archiveMonth; delete _mb.dataset.archiveYear; if (_b._arc) { _b._arc.selecting = false; _b._arc.sel.clear(); _b._arc.scrolls = {}; } }
  renderMemoArchive(false, _ret);
}
let _memoReturn = null, _memoArchSeq = 0;

// اقتراح العدد التالي (أعلى عدد صالح محفوظ + 1) — للعرض فقط وليس حجزاً. null عند أي فشل/أوفلاين (لا رقم وهمي).
async function generateNextMemoNumber(date) {
  try {
    const d = date != null ? date : document.getElementById('memo_date').value, y = memoYearOf(d);
    if (y != null) {
      const o = await csCall('app_memo_info_y', { p_date: d });
      if (o && o.ok === true && o.next != null) return String(o.next_display != null ? o.next_display : (o.scheme === 'annual' ? memoAnnualFmt(o.next) : o.next));
      if (o && o.ok === false && o.code === 'annual_sequence_exhausted') { _memoSugCode = o.code; return null; }
      if (o && o.ok === false && o.code === 'http_404' && !memoIsAnnualYear(y)) { /* خادم بلا SQL92: الطريق القديم للسنوات القديمة */ }
      else return null;      // بلا اتصال/رفض، أو سنة سنوية بخادم قديم: لا رقم مقترح (لا رقم وهمي)
    }
    const out = await csCall('app_memo_info');
    if (out && out.ok === true && out.next != null) return String(out.next);
  } catch (e) {}
  return null;
}

// يبني حمولة الحفظ: الأعمدة النصية (إسقاط نصي للبحث/الأرشيف/الإصدارات الأقدم) + layout المنظَّم عند الحاجة فقط.
function memoBuildPayload(intent) {
  const D = memoMD(), st = memoState;
  st.from = document.getElementById('memo_from').value;
  let content = D.parasPlain(st.body), subject = D.runsText(st.subject.r).replace(/\n/g, ' '), table = D.plainTableData(st);
  if (memoOrig) {                                 // مذكرة قديمة لم يتغيّر نصها: تُرسل النصوص الأصلية حرفياً
    const big = 1e7;
    if (memoOrig.content != null && D.cleanText(memoOrig.content, big) === content) content = memoOrig.content;
    if (memoOrig.subject != null && D.cleanText(memoOrig.subject, big).replace(/\n/g, ' ') === subject) subject = memoOrig.subject;
    const norm = t => JSON.stringify(Array.isArray(t) && t.length ? t.map(r => (r || []).map(c => D.cleanText(c == null ? '' : c, big))) : null);
    if (memoOrig.table_data !== undefined && norm(memoOrig.table_data) === JSON.stringify(table)) table = memoOrig.table_data || null;
  }
  let attachments = D.attPlainList(st.att), senderTitle = D.runsText(st.stitle.r).replace(/\n/g, ' '), senderName = D.runsText(st.sname.r).replace(/\n/g, ' ');
  if (memoOrig) {                                 // مذكرة قديمة لم تتغيّر مرفقاتها/عنوانها/اسمها: القيم الأصلية حرفياً
    if (memoOrig.attachments !== undefined && D.normList(memoOrig.attachments) === D.normList(attachments)) attachments = memoOrig.attachments || null;
    if (memoOrig.sender_title != null && D.normPlain(memoOrig.sender_title) === D.normPlain(senderTitle)) senderTitle = memoOrig.sender_title;
    if (memoOrig.sender_name != null && D.normPlain(memoOrig.sender_name) === D.normPlain(senderName)) senderName = memoOrig.sender_name;
  }
  const payload = {
    memo_date: document.getElementById('memo_date').value, memo_to: document.getElementById('memo_to').value, subject, content,
    sender_title: senderTitle, sender_name: senderName,
    table_data: table, attachments, number_mode: intent.mode
  };
  if (st.mode === 'v1') payload.layout = D.layoutFromState(st);
  return payload;
}

async function saveMemo() {
  if (!memoState) return;
  const _rc = ResumeDraft.ctx();   // N25R59b
  if (editingMemoId && !docqIsLocal(editingMemoId) && !(await ResumeDraft.guard('memo'))) return;   // N25R59a: سجل أحدث بالخادم؟ تنبيه قبل الحفظ
  const _rs0 = ResumeDraft.sigNow('memo');
  const date = document.getElementById('memo_date').value;
  if (!date || !memoMD().parasPlain(memoState.body).trim()) { showToast('⚠️ اكمل التاريخ ومحتوى المذكرة', 'error'); return; }
  const intent = memoNumberIntent();
  if (intent.error) { showToast('⚠️ ' + intent.error, 'error'); memoUpdateNumberHint(); return; }
  const payload = memoBuildPayload(intent);
  if (payload.layout && JSON.stringify(payload.layout).length > 250000) { showToast('⚠️ المذكرة أطول من الحد المسموح للتنسيق (≈250 ألف حرف مع التنسيق) — اختصرها أو قسّمها', 'error'); return; }
  if (intent.mode === 'manual') payload.memo_number = intent.number;
  // القيم كاملة + الهوية + نيّة العدد تُحفظ على الجهاز أولاً؛ فشل الحفظ = لا إرسال وتبقى الحقول. الهوية الدائمة تُثبَّت فوراً (حفظ ثانٍ يدمج بنفس المذكرة).
  const sentKey = memoNumKey(document.getElementById('memo_number').value), sigAtSave = memoSig();
  let myRef = null;
  const r = await docqSubmit('memo', editingMemoId, payload, (ref) => { myRef = ref; editingMemoId = ref; });
  if (!r.ok) {
    memoSetStatus('<span style="color:#c0392b;font-weight:700">⛔ لم يُحفظ: ' + (r.reason === 'other_user' ? 'هذه المذكرة المعلّقة تخص مستخدماً آخر' : 'تعذّر الحفظ على الجهاز (الذاكرة ممتلئة)') + ' — لم يُرسل شيء وبقيت الحقول</span>');
    showToast(r.reason === 'other_user' ? '⛔ هذه المذكرة المعلّقة تخص مستخدماً آخر على هذا الجهاز' : '⛔ تعذّر الحفظ على الجهاز — لم يُرسل شيء وبقيت الحقول', 'error');
    return;
  }
  if (String(editingMemoId) === String(myRef)) { memoCleanSig = sigAtSave; try { if (window.ResumeDraft) ResumeDraft.saved('memo', _rs0, _rc); } catch (e) {} }      // N25R59a: ما كُتب أثناء الحفظ يبقى مسودة (memoCleanSig = لحظة الحفظ)      // حُفظت (مؤكَّدة أو معلّقة بالجهاز): لا تُعدّ مسودة
  if (String(editingMemoId) !== String(myRef)) {          // انتقل المستخدم لمذكرة أخرى أثناء الانتظار: لا نلمس شاشته
    showToast(r.state === 'confirmed' ? '✅ تم حفظ المذكرة السابقة (مؤكَّدة بالخادم)' : (r.state === 'rejected' ? '⛔ رفض الخادم المذكرة السابقة — بصفحة المعلّقة للمراجعة' : '📱 حُفظت المذكرة السابقة على الجهاز فقط'), r.state === 'rejected' ? 'error' : undefined);
    return;
  }
  if (r.state === 'confirmed' && r.row) {
    const _wasClean = memoSig() === sigAtSave;          // لم يعدّل المستخدم شيئاً أثناء الإرسال: تحديث خانة العدد الرسمي ليس مسودة
    memoOfficialNumber = r.row.memo_number == null ? '' : String(r.row.memo_number);
    memoOfficialYear = memoYearOf(r.row.memo_date) || memoYearOf(date);
    if (memoNumKey(document.getElementById('memo_number').value) === sentKey) document.getElementById('memo_number').value = memoOfficialNumber;     // لم يغيّره المستخدم أثناء الإرسال
    if (_wasClean) memoMarkClean();
    memoSetStatus(docqStatusHTML('confirmed') + ' — العدد: <b>' + memoBdi(memoOfficialNumber) + '</b>');
    showToast('✅ ' + (intent.mode === 'auto' ? 'تم حفظ المذكرة بالأرشيف — العدد ' + memoOfficialNumber : 'تم حفظ المذكرة بالأرشيف'));
  } else if (r.state === 'rejected') {
    memoSetStatus(docqStatusHTML('rejected', r.code));
    showToast('⛔ ' + (DOCQ_MSG[r.code] || r.code), 'error');
  } else {
    memoSetStatus(docqStatusHTML('pending') + (intent.mode === 'auto' ? ' — العدد يُحدَّد عند المزامنة' : ''));
    showToast('📱 حُفظت المذكرة على الجهاز فقط — لم تُؤكَّد بالخادم بعد');
  }
  memoUpdateNumberHint();
}

let memoArchiveCache = [];

function renderMemoCards(list, searching = false) {
  const body = document.getElementById('memoArchiveBody');
  const banner = (memoArchiveStale.stale ? docqStaleBanner(memoArchiveStale.at) : '') + (searching && _memoBodyHits.offline ? '<div class="arc-note" style="font-size:.8rem;color:#975A16;margin:4px 0">ℹ️ بلا اتصال: البحث بالعنوان والرقم والجهة والتاريخ فقط (البحث في المتن يحتاج اتصالاً)</div>' : '');
  renderMonthlyArchive(body, list, {
    kind: 'memo', dateField: 'memo_date', banner, searching, rootLabel: 'المذكرات',
    empty: searching ? 'لا توجد نتائج' : 'لا توجد مذكرات محفوظة بعد',
    canDelete: m => !(m._pending === 'create' || docqIsLocal(m.id)),      // غير المؤكَّدة بالخادم لا تُحذف من هنا
    reload: () => renderMemoArchive(true),
    onOpen: (id) => openMemoFromArchive(id),
    card: m => {
      const preview = m.subject || (m.content || '').split('\n').map(l => l.trim()).filter(l => l)[0] || 'بدون عنوان';
      const num = (m._pending && m.number_mode === 'manual') ? (m.memo_number + ' (مطلوب)') : (m.memo_number || (m._pending === 'create' ? 'يُحدَّد عند المزامنة' : '—'));
      const badge = docqBadge(m);
      return `
        <div class="dep-card-header">
          <div class="dep-card-title">📝 ${String(preview).replace(/</g, '&lt;')}</div>
          <div class="dep-card-meta">🔢 العدد: ${memoBdi(num)} | 📅 ${String(m.memo_date == null ? '' : m.memo_date).replace(/</g, '&lt;')} | 👤 ${String(m.created_by || '—').replace(/</g, '&lt;')}</div>
          ${badge ? '<div style="font-size:12px;margin-top:4px">' + badge + '</div>' : ''}
        </div>`;
    }
  });
}

// N25R55 Archive2: الفهرس بلا المتن؛ البحث بالعنوان/الرقم/الجهة/التاريخ محلي فوري، وبالمتن يُسأل الخادم بكلمات البحث فقط (نتيجة معرّفات) عند الاتصال
let _memoBodies = null, _memoBodiesScope = '', _memoBodyHits = { key: '', map: {}, offline: false }, _memoBodyTimer = null, _memoBodySeq = 0;
function memoSearchTerms(q) { return (q || '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5); }
function filterMemoArchive(q) {
  const terms = memoSearchTerms(q);
  if (!terms.length) { clearTimeout(_memoBodyTimer); _memoBodySeq++; renderMemoCards(memoArchiveCache); return; }
  const key = terms.join(' ');
  const hits = _memoBodyHits.key === key ? _memoBodyHits.map : {};
  const filtered = memoArchiveCache.filter(m => {
    const hay = [m.subject || '', m.content || '', m.memo_number || '', memoDigits(m.memo_number || ''), m.memo_to || '', m.memo_date || ''].join(' ').toLowerCase();
    return terms.every(t => hay.includes(t) || hay.includes(memoDigits(t)) || (hits[t] && hits[t].has(String(m.id))));
  });
  renderMemoCards(filtered, true);
  if (_memoBodyHits.key !== key) {
    clearTimeout(_memoBodyTimer); const my = ++_memoBodySeq, sc = memoScope();
    _memoBodyTimer = setTimeout(async () => {
      const map = {}; let off = navigator.onLine === false;
      if (!off) {
        try {
          // يُجلب المتن فقط إن وُجدت مذكرة بلا متن محلي كامل (النسخ الكاملة الموجودة تُبحث محلياً دون تنزيل)؛ مرة واحدة، بالذاكرة فقط، ومربوط بنطاق الجلسة
          let bodies = (_memoBodies && _memoBodiesScope === sc) ? _memoBodies : null;
          if (!bodies && memoArchiveCache.some(m => m.content === undefined)) {
            const all = await fetchAllPages('memos?select=id,content&order=id.asc'); const m = new Map();
            all.forEach(r => m.set(String(r.id), String(r.content || '').toLowerCase()));
            if (my !== _memoBodySeq || sc !== memoScope()) return;       // تبدّلت الجلسة أثناء الجلب: لا يُحفظ شيء ولا تُعرض نتائج
            _memoBodies = m; _memoBodiesScope = sc; bodies = m;
          }
          if (bodies) for (const t of terms) { const set = new Set(); bodies.forEach((c, id) => { if (c.includes(t)) set.add(id); }); map[t] = set; }
        } catch (e) { off = true; }
      }
      if (my !== _memoBodySeq || sc !== memoScope()) return;
      _memoBodyHits = { key, map: off ? {} : map, offline: off };
      filterMemoArchive(q);
    }, 350);
  }
}

async function renderMemoArchive(keepSearch, snap) {
  const body = document.getElementById('memoArchiveBody'), my = ++_memoArchSeq, sc = memoScope();
  body.innerHTML = '<div class="empty-state">⏳ جاري التحميل...</div>';
  const searchInput = document.getElementById('memoSearchInput');
  if (searchInput && !keepSearch && !(snap && snap.extra && snap.extra.q != null)) searchInput.value = '';
  if (searchInput && snap && snap.extra && snap.extra.q != null) searchInput.value = snap.extra.q;
  try { await ensureArchiveUi(); } catch (e) { body.innerHTML = '<div class="empty-state">❌ تعذر تحميل واجهة الأرشيف — تأكد من الاتصال وحاول مرة ثانية</div>'; return; }
  let list, stale = false, at = null;
  let fresh = false;
  try {
    list = await fetchAllPages('memos?select=id,memo_number,memo_date,subject,memo_to,created_by,client_uuid&order=memo_date.desc,id.desc');     // فهرس مختصر بلا المتن: يُجلب عند فتح المعاينة
    at = Date.now(); fresh = true;
  } catch (e) { const c = docqCacheGet('memo'); list = c.rows; stale = true; at = c.at; }     // بلا اتصال: آخر نسخة محفوظة على الجهاز (قديمة دائماً) + المعلّقة
  if (my !== _memoArchSeq || !sc || sc !== memoScope()) return;                              // رجوع/تبديل حساب أثناء الجلب: لا كاش ولا عرض لحساب آخر
  if (fresh) docqCachePutLight('memo', list, ['content', 'table_data', 'attachments', 'sender_title', 'sender_name', 'layout']);     // يُكتب بعد التحقق من الجلسة فقط
  memoArchiveStale = { stale, at }; if (!stale) { _memoBodies = null; _memoBodyHits = { key: '', map: {}, offline: false }; }      // فهرس جديد: يُعاد جلب المتن عند أول بحث بالمتن
  memoArchiveCache = docqMerge('memo', list);
  if (snap) ArcUI.restore(body, snap);
  filterMemoArchive(searchInput ? searchInput.value : '');
}

// ---- أرشيف المذكرات: فتح البطاقة = معاينة للقراءة فقط (لا تغيير بيانات ولا حجز عدد)؛ التعديل بزر «تعديل المذكرة» وحده ----
// تحميل سجل المذكرة (الخادم + أي تعديل معلّق محفوظ على الجهاز). يرمي عند الفشل؛ يُرجع null إن لم تُوجد.
async function memoLoadRecord(id) {
  const pend = docqEntries('memo').find(e => docqMatch(e, 'memo', id) && (!currentUser || String(e.uid) === String(currentUser.id)));
  let m = null, official = null, wantNumber = null, officialDate = null;
  if (docqIsLocal(id)) {
    if (!pend) return null;
    m = Object.assign({}, pend.payload, { id });
  } else {
    let base = null;
    try {
      const res = await sbFetch(`memos?id=eq.${encodeURIComponent(id)}`);
      if (res.status === 401 || res.status === 403) { const fe = new Error('forbidden'); fe.code = 'FORBIDDEN'; throw fe; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const list = await res.json();
      if (!Array.isArray(list)) throw new Error('bad');
      if (!list.length) return null;
      base = list[0];
    } catch (e) {
      if (e && e.code === 'FORBIDDEN') throw e;
      if (!pend) throw e;                       // بلا اتصال: تُفتح فقط المذكرة التي لها تعديل معلّق محفوظ كاملاً على الجهاز
      base = Object.assign({}, docqCacheGet('memo').rows.find(x => String(x.id) === String(id)) || { id });
    }
    m = Object.assign({}, base, pend ? pend.payload : {});     // حمولة قديمة بلا layout لا تمحو layout المخزَّن: يُصالَح نصها مع التنسيق (stateFromLayout)
    official = base.memo_number == null ? (base.memo_number === undefined ? null : '') : String(base.memo_number); officialDate = base.memo_date || null;
    if (pend && pend.payload.number_mode === 'manual') wantNumber = pend.payload.memo_number;
  }
  const D = memoMD();
  let st = m.layout ? D.stateFromLayout(m.layout, m) : null;
  if (!st) st = D.legacyState(m);
  return { id, m, pend, official, wantNumber, st, officialDate };
}
const memoCanEdit = () => !!currentUser && (currentUser.role === 'admin' || currentUser.role === 'supervisor');   // نفس شرط الخادم (app_memo_save)
let memoPvSeq = 0, memoPvRec = null, memoPvScope = '';
// نطاق الجلسة: المستخدم + رمز الجلسة؛ أي تغيّر (خروج/استبدال حساب) يُبطل المعاينة وما قيد التحميل/الرسم/الطباعة
const memoScope = () => (typeof currentUser !== 'undefined' && currentUser) ? String(currentUser.id) + '|' + ((typeof CS_AUTH !== 'undefined' && CS_AUTH && CS_AUTH.token) || '') : '';
// طبقة معاينة: تدخل مكدّس _dlg (صنف modal-bg show) تحت الهيدر؛ الإزاحة العلوية = ارتفاع الهيدر المقيس ويُعاد قياسها عند تغيّر الحجم
function memoOvTop(ov) {
  const h = document.getElementById('appHeader'); ov.style.setProperty('--memo-ov-top', Math.max(0, Math.round(h ? h.getBoundingClientRect().bottom : 0)) + 'px');
}
const memoOvResizers = new Map();
function memoOvMount(ov) {
  ov.className = 'modal-bg show'; memoOvTop(ov);
  const fn = () => memoOvTop(ov); window.addEventListener('resize', fn); memoOvResizers.set(ov, fn);
  document.body.appendChild(ov);
  if (typeof dlgScan === 'function') dlgScan();
}
function memoOvUnmount(ov) {
  if (!ov) return;
  const fn = memoOvResizers.get(ov); if (fn) { window.removeEventListener('resize', fn); memoOvResizers.delete(ov); }
  if (ov.isConnected) ov.remove();
  if (typeof dlgSync === 'function') dlgSync();      // فكّ القفل/الـinert فوراً قبل أي خطوة تالية (مثل الدخول إلى التحرير)
}
function memoPvAlive(my) { return my === memoPvSeq && !!memoPvScope && memoPvScope === memoScope(); }
function memoSessionEnd() {                        // يُستدعى عند الخروج/استبدال الجلسة: لا تبقى معاينة ولا سجل محتفَظ به ولا إطار طباعة
  memoPvSeq++; memoPvRec = null; memoPvScope = ''; _memoStash = null; _memoBodies = null; _memoBodiesScope = ''; _memoBodyHits = { key: '', map: {}, offline: false }; _memoBodySeq++; clearTimeout(_memoBodyTimer); _memoArchSeq++;
  memoPvUnmountAll();
}
function memoPvUnmountAll() {
  const fr = document.getElementById('memoPrintFrame'); if (fr) fr.remove();
  memoOvUnmount(document.getElementById('memoArchivePv')); memoOvUnmount(document.getElementById('memoPreviewOv'));
}

function memoClosePreview() {
  memoPvSeq++;                                   // أي استجابة متأخرة بعد الإغلاق تُهمَل
  memoPvRec = null; memoPvScope = '';
  const fr = document.getElementById('memoPrintFrame'); if (fr) fr.remove();
  memoOvUnmount(document.getElementById('memoArchivePv'));   // القفل والرجوع واستعادة التمرير والتركيز يتولاها مكدّس _dlg؛ الأرشيف (الفلتر/القائمة) لم يُمسّ
}
async function openMemoFromArchive(id) {
  const my = ++memoPvSeq; const scope = memoPvScope = memoScope();
  if (!scope) { memoPvScope = ''; return; }
  let ov = document.getElementById('memoArchivePv');
  if (ov) memoOvUnmount(ov);
  ov = document.createElement('div'); ov.id = 'memoArchivePv'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'معاينة المذكرة');
  const bar = document.createElement('div'); bar.className = 'pv-bar';
  const mkb = (txt, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; if (cls) b.className = cls; b.onclick = fn; return b; };
  const back = mkb('→ رجوع', 'pv-back', () => memoClosePreview());
  const printB = mkb('🖨️ طباعة', 'pv-print', () => memoPrintRecord(my)); printB.disabled = true;
  const editB = mkb('✏️ تعديل المذكرة', 'pv-edit', () => memoEditFromPreview(my)); editB.disabled = true;
  const ttl = document.createElement('div'); ttl.className = 'pv-ttl'; ttl.textContent = '⏳ جاري تحميل المذكرة…';
  bar.append(back, printB, editB, ttl); ov.appendChild(bar);
  const msg = document.createElement('div'); msg.className = 'pv-msg'; msg.textContent = '⏳ جاري التحميل…'; ov.appendChild(msg);
  memoOvMount(ov);
  memoPvRec = null;
  const fail = (text, retry) => {
    if (my !== memoPvSeq) return;
    msg.textContent = ''; const t = document.createElement('div'); t.textContent = text; msg.appendChild(t);
    if (retry) { const r = mkb('↻ إعادة المحاولة', '', () => openMemoFromArchive(id)); r.style.cssText = 'margin-top:12px;height:38px;padding:0 16px;border:none;border-radius:8px;font-family:inherit;font-weight:700;background:#2E4057;color:#fff'; msg.appendChild(r); }
    ttl.textContent = '⚠️ تعذّر عرض المذكرة';
  };
  let rec;
  try { rec = await memoLoadRecord(id); } catch (e) {  if (!memoPvAlive(my)) return; if (e && e.code === 'FORBIDDEN') fail('⛔ لا تملك صلاحية عرض هذه المذكرة — المذكرات للمدير والمشرف', false); else fail('❌ تعذّر تحميل المذكرة — تحقق من الاتصال ثم أعد المحاولة', true); return; }
  if (!memoPvAlive(my)) { if (my === memoPvSeq) memoSessionEnd(); return; }
  if (!rec) { fail('❌ المذكرة غير موجودة (ربما حُذفت)', false); return; }
  memoPvRec = rec; rec.scope = scope;
  let canvases;
  try {
    const D = memoMD();
    ({ canvases } = await D.renderPages(rec.st, memoPvHdr(rec), 2));
  } catch (e) { if (!memoPvAlive(my)) { if (my === memoPvSeq) memoSessionEnd(); return; } fail(e && e.code === 'FONT_FAIL' ? memoFontFailMsg(e) : '❌ تعذّر رسم المعاينة: ' + (e && e.message ? e.message : 'خطأ غير معروف'), true); return; }
  if (!memoPvAlive(my)) { if (my === memoPvSeq) memoSessionEnd(); return; }                  // وصلت الاستجابة بعد إغلاق/فتح مذكرة أخرى
  msg.remove();
  const pages = document.createElement('div'); pages.className = 'pv-pages';
  canvases.forEach((cv, i) => { cv.setAttribute('aria-label', 'صفحة ' + (i + 1)); pages.appendChild(cv); });
  ov.appendChild(pages);
  const num = rec.official ? ('العدد ' + rec.official) : (rec.official === '' ? 'بلا عدد' : 'العدد يُحدَّد عند المزامنة');
  ttl.textContent = 'معاينة للقراءة فقط — ' + num + ' — ' + canvases.length + ' صفحة' + (rec.pend ? ' — يوجد تعديل معلّق على الجهاز' : '');
  printB.disabled = false;
  editB.disabled = false;
  if (!memoCanEdit()) { editB.title = 'تعديل المذكرات للمدير والمشرف فقط'; editB.style.opacity = '.55'; editB.setAttribute('aria-disabled', 'true'); }
}
function memoPvHdr(rec) {
  const m = rec.m, num = rec.official != null && rec.official !== '' ? rec.official : (rec.wantNumber != null ? String(rec.wantNumber) : '');
  return { number: rec.official ? num : '', date: m.memo_date || '', to: m.memo_to || 'الى / السيـد المـديـر الـمحتـرم...', from: (rec.st.from || '').trim() };
}
// طباعة صفحات المعاينة: نفس الصور (نفس أبعاد PDF: عرض 555pt وإزاحة 20pt) داخل iframe مخفي
async function memoPrintRecord(my) {
  const rec = memoPvRec; if (!rec) return;
  if (!memoPvAlive(my) || rec.scope !== memoScope()) { memoSessionEnd(); return; }
  try {
    const { canvases } = await memoMD().renderPages(rec.st, memoPvHdr(rec), 3);
    if (!memoPvAlive(my) || rec.scope !== memoScope()) { if (my === memoPvSeq) memoSessionEnd(); return; }
    const alive = () => memoPvAlive(my) && rec.scope === memoScope();
    // iOS: طباعة iframe تُضيف رأس/تذييل المتصفح (الرابط والتاريخ وأرقام الصفحات) ولا يمكن إيقافها من الصفحة → نستخدم نفس PDF النظيف ونمرّره لقائمة المشاركة (منها «طباعة»)
    if (typeof _dlg !== 'undefined' && _dlg.ios) { await memoSharePdfForPrint(canvases, rec, alive, my); return; }
    memoPrintCanvases(canvases, alive);
  } catch (e) { showToast(e && e.code === 'FONT_FAIL' ? memoFontFailMsg(e) : '❌ تعذرت الطباعة', 'error'); }
}
// بناء PDF المذكرة (نفس مقاسات exportMemoPDF: A4، عرض 555pt، هامش علوي 20pt، صفحة لكل canvas بلا صفحات زائدة)
async function memoBuildPdfBlob(canvases) {
  const D = memoMD();
  await ensureJsPDFLoaded();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth(), w = 555, h = w * D.H / D.W;
  canvases.forEach((cv, i) => { if (i) doc.addPage(); doc.addImage(cv.toDataURL('image/png'), 'PNG', (pageW - w) / 2, 20, w, h); });
  return doc.output('blob');
}
async function memoSharePdfForPrint(canvases, rec, alive, my) {
  showToast('⏳ جاري تجهيز ملف PDF للطباعة...');
  const blob = await memoBuildPdfBlob(canvases);
  if (!alive()) { if (my === memoPvSeq) memoSessionEnd(); return; }       // تغيّرت الجلسة أثناء التجهيز
  const nm = 'مذكرة_' + ((rec.m && rec.m.memo_date) || '') + (rec.official ? '_' + rec.official : '') + '.pdf';
  await shareOrDownloadFile(blob, nm, 'application/pdf');
  showToast('✅ ملف PDF جاهز — من قائمة المشاركة اختر «طباعة» (بدون رأس/تذييل المتصفح)');
}
function memoPrintCanvases(canvases, alive) {
  alive = alive || (() => true);
  const html = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title></title><style>@page{size:A4;margin:0}html,body{margin:0;padding:0}.pg{width:595pt;height:841pt;overflow:hidden;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}.pg img{display:block;width:555pt;margin:20pt auto 0}</style></head><body>' + canvases.map(cv => '<div class="pg"><img src="' + cv.toDataURL('image/png') + '"></div>').join('') + '</body></html>';
  let frame = document.getElementById('memoPrintFrame'); if (frame) frame.remove();
  frame = document.createElement('iframe'); frame.id = 'memoPrintFrame'; frame.setAttribute('data-dlg-keep', ''); frame.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentWindow.document; doc.open(); doc.write(html); doc.close();
  const imgs = Array.from(doc.images), go = () => { if (!alive()) { frame.remove(); return; } try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { showToast('❌ تعذرت الطباعة', 'error'); } };
  Promise.all(imgs.map(im => im.complete ? 1 : new Promise(r => { im.onload = im.onerror = r; }))).then(() => setTimeout(go, 150));
}
async function memoEditFromPreview(my) {
  if (!memoPvRec) return;
  if (!memoPvAlive(my) || memoPvRec.scope !== memoScope()) { memoSessionEnd(); return; }
  if (!memoCanEdit()) { showToast('⛔ تعديل المذكرات للمدير والمشرف فقط — المعاينة والطباعة متاحتان', 'error'); return; }
  const rec = memoPvRec; let keep = false;
  if (memoDraftDirty()) {            // مسودة غير محفوظة: لا تُفقد بصمت
    const ch = await memoDraftChoice();
    if (!ch) return;
    if (!memoPvAlive(my) || memoPvRec !== rec) return;
    keep = ch === 'keep';
  }
  try { const _b = document.getElementById('memoArchiveBody'), _q = document.getElementById('memoSearchInput'); if (window.ArcUI && _b) _memoReturn = ArcUI.snapshot(_b, { q: _q ? _q.value : '' }); } catch (e) { _memoReturn = null; }
  memoClosePreview();
  if (keep) memoStashDraft(); else _memoStash = null;
  memoEnterEdit(rec);
}
// الدخول إلى التحرير (الوحيد المسموح به من الأرشيف): نفس ما كان يفعله فتح البطاقة سابقاً
function memoEnterEdit(rec) {
  if (rec.scope !== memoScope() || !memoCanEdit()) return;
  try {
    const { id, m, pend, official, wantNumber, st } = rec;
    editingMemoId = docqIsLocal(id) ? id : (m.id != null ? m.id : id);
    memoOfficialNumber = official; memoOfficialYear = memoYearOf(rec.officialDate);
    try { const _bid = editingMemoId; window.__memoBase = null; if (window.ResumeDraft && !docqIsLocal(_bid)) sbFetch('memos?id=eq.' + encodeURIComponent(_bid) + '&select=*').then(r => r.ok ? r.json() : null).then(j => { if (Array.isArray(j) && j.length && String(editingMemoId) === String(_bid)) window.__memoBase = { id: _bid, h: ResumeDraft._hash(JSON.stringify(j[0])) }; }).catch(() => {}); } catch (e) {}   // N25R59: بصمة نسخة الخادم التي بدأ منها التعديل (تنبيه سجل أحدث عند الاستعادة)
    document.getElementById('memoHomeView').style.display = 'none';
    document.getElementById('memoNewView').style.display = 'block';
    document.getElementById('memoArchiveView').style.display = 'none';
    if (_memoReturn) pushLevel(showMemoArchive);      // N25R55: «رجوع» من المحرر يعيد الأرشيف لنفس السنة/الشهر/البحث/التمرير
    ensureMemoNumberUI();
    const numberField = document.getElementById('memo_number');
    numberField.value = wantNumber != null ? String(wantNumber) : (pend && pend.payload.number_mode === 'manual' ? String(pend.payload.memo_number) : (official !== null ? official : ''));
    document.getElementById('memo_date').value = m.memo_date || '';
    document.getElementById('memo_to').value = m.memo_to || 'الى / السيـد المـديـر الـمحتـرم...';
    memoActiveCell = null; memoSelMode = false; memoSel = null;
    memoSetState(st, st.mode === 'legacy' ? { content: m.content, subject: m.subject, table_data: m.table_data, attachments: m.attachments, sender_title: m.sender_title, sender_name: m.sender_name } : null);
    memoSetStatus(pend ? docqStatusHTML(pend.rejected ? 'rejected' : 'pending', pend.rejected && pend.rejected.code) : '');
    memoUpdateNumberHint();
    if (st.notes && st.notes.length) showToast('ℹ️ عُدِّل ' + st.notes.map(n => ({ body: 'المتن', subject: 'الموضوع', table: 'الجدول', att: 'المرفقات', stitle: 'عنوان مقدم الطلب', sname: 'اسم مقدم الطلب' }[n] || n)).join('، ') + ' من نسخة أقدم من التطبيق؛ أُعيد تنسيق هذه الأجزاء إلى الافتراضي وبقي غيرها', undefined);
    else showToast('📂 تم تحميل المذكرة، تكدر تعدّلها');
    memoMarkClean();
  } catch (e) { showToast('❌ تعذر الفتح', 'error'); }
}

// ---- المخرجات: نموذج واحد → معاينة / PDF / Word ----
function memoOutputState() {
  const D = memoMD(); const st = JSON.parse(JSON.stringify(memoState)); st.from = document.getElementById('memo_from').value || '';
  return st;
}
function memoHdr(official) {
  return {
    number: official ? (document.getElementById('memo_number').value || '') : '', date: document.getElementById('memo_date').value || '', to: document.getElementById('memo_to').value || '',
    from: (document.getElementById('memo_from').value || '').trim()
  };
}
function memoFontFailMsg(e) { return '❌ تعذّر تحميل الخط (' + (e.failed || []).join('، ') + ') — لم يُنشأ الملف ولم يُستبدل الخط بآخر. ' + (navigator.onLine === false ? 'اتصل بالإنترنت مرة واحدة ثم أعد المحاولة' : 'اضغط «إعادة تنزيل الخطوط وإصلاحها» في محرر المذكرة'); }

function memoCloseEditorPreview() { memoOvUnmount(document.getElementById('memoPreviewOv')); }
async function previewMemo() {
  if (!memoState) return;
  const official = memoFieldIsOfficial();
  showToast('⏳ جاري تحضير المعاينة...');
  const sc = memoScope();
  try {
    const { canvases } = await memoMD().renderPages(memoOutputState(), memoHdr(official), 2);
    if (sc !== memoScope()) return;               // تغيّرت الجلسة أثناء الرسم
    const ov = document.createElement('div'); ov.id = 'memoPreviewOv'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'معاينة المذكرة');
    const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:10px;align-items:center;justify-content:space-between;color:#fff;margin-bottom:10px;font-size:0.85rem';
    const ttl = document.createElement('div'); ttl.textContent = 'معاينة — ' + canvases.length + ' صفحة (هي نفسها صفحات PDF)' + (official ? '' : ' — العدد غير معتمد بعد فلا يظهر');
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕ إغلاق'; x.style.cssText = 'padding:8px 14px;border:none;border-radius:8px;font-family:inherit;font-weight:700'; x.onclick = () => memoCloseEditorPreview();
    bar.append(ttl, x); ov.appendChild(bar);
    canvases.forEach((cv, i) => { cv.style.cssText = 'display:block;width:min(100%,560px);height:auto;margin:0 auto 12px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.4)'; cv.setAttribute('aria-label', 'صفحة ' + (i + 1)); ov.appendChild(cv); });
    const old = document.getElementById('memoPreviewOv'); if (old) memoOvUnmount(old);
    memoOvMount(ov);
  } catch (e) { showToast(e && e.code === 'FONT_FAIL' ? memoFontFailMsg(e) : '❌ تعذرت المعاينة: ' + (e && e.message ? e.message : 'خطأ غير معروف'), 'error'); }
}

async function exportMemoPDF() {
  if (!memoGuardOfficialOutput()) return;
  showToast('⏳ جاري تحضير ملف PDF...');
  try {
    const D = memoMD();
    const { canvases } = await D.renderPages(memoOutputState(), memoHdr(true), 3);
    await ensureJsPDFLoaded(); // Lazy load: يضمن اكتمال تحميل jsPDF قبل الاستخدام
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
    const pageW = doc.internal.pageSize.getWidth(), w = 555, h = w * D.H / D.W;       // نفس هوامش PDF السابق (20pt) وعرض الصفحة 555pt
    canvases.forEach((cv, i) => { if (i) doc.addPage(); doc.addImage(cv.toDataURL('image/png'), 'PNG', (pageW - w) / 2, 20, w, h); });
    const blob = doc.output('blob');
    const filename = 'مذكرة_' + (document.getElementById('memo_date').value || '') + '.pdf';
    await shareOrDownloadFile(blob, filename, 'application/pdf');
    showToast('✅ تم تجهيز ملف PDF (' + canvases.length + ' صفحة، بدون أي نص زائد)');
  } catch (e) {
    showToast(e && e.code === 'FONT_FAIL' ? memoFontFailMsg(e) : '❌ تعذر تجهيز الملف: ' + (e && e.message ? e.message : 'خطأ غير معروف'), 'error');
  }
}

// ---- مكتبة docx الخاصة بالمذكرة: نسخة مثبّتة 9.7.1 (MIT) من ملف التطبيق نفسه، بلا شبكة وبفحص SHA-256 ----
// معزولة تماماً: تُنفَّذ داخل دالة فلا تلمس window.docx ولا ensureDocxLoaded (وهما لميزات أخرى تحمّل 8.5.0 من unpkg).
const MEMO_DOCX_URL = './vendor/docx-9.7.1.iife.js', MEMO_DOCX_SHA256 = 'd5ec4f5a8b99740845974f5f6f020d6e5b1b6c27026195befc67eb37035c84c7';
let _memoDocxP = null;
function memoLoadDocx() {
  if (_memoDocxP) return _memoDocxP;
  _memoDocxP = (async () => {
    const res = await fetch(MEMO_DOCX_URL); if (!res.ok) throw new Error('docx HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    if (window.crypto && crypto.subtle) { const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map(x => x.toString(16).padStart(2, '0')).join(''); if (h !== MEMO_DOCX_SHA256) throw new Error('docx hash mismatch'); }
    const lib = (new Function(new TextDecoder().decode(buf) + '\n;return docx;'))();
    if (!lib || !lib.Packer || !lib.Document) throw new Error('docx invalid');
    return lib;
  })().catch(e => { _memoDocxP = null; throw e; });
  return _memoDocxP;
}

// ملاحظة Word: أسماء الخطوط تُكتب كما هي في الملف ولا تُضمَّن به؛ تظهر بنفس الشكل فقط إذا كان الخط مثبّتاً على جهاز القارئ، وإلا يستبدله Word.
async function shareMemoWord() {
  if (!memoGuardOfficialOutput()) return;
  showToast('⏳ جاري تحضير ملف Word...');
  try {
    let lib; try { lib = await memoLoadDocx(); } catch (e) { throw new Error('LIB_MISSING'); }      // مكتبة docx مثبّتة ومعزولة لمسار المذكرة فقط
    const blob = await memoMD().buildDocxBlob(memoOutputState(), memoHdr(true), lib);
    const filename = 'مذكرة_' + (document.getElementById('memo_date').value || '') + '.docx';
    await shareOrDownloadFile(blob, filename, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    showToast('✅ تم تجهيز ملف Word — الخطوط بأسمائها (غير مضمَّنة): تظهر كما صُمِّمت فقط إن كانت مثبّتة عند فاتح الملف');
  } catch (e) {
    if (e && e.message === 'LIB_MISSING') {
      // فشل تحميل مكتبة Word (مشكلة اتصال بالإنترنت) — نستخدم نسخة احتياطية أبسط (كل نص مستخدم مُهرَّب)
      try {
        const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
          <head><meta charset="utf-8"><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->
          </head><body>${memoMD().buildDocHtml(memoOutputState(), memoHdr(true))}</body></html>`;
        const blob = new Blob(['﻿', html], { type: 'application/msword' });
        const filename = 'مذكرة_' + (document.getElementById('memo_date').value || '') + '.doc';
        await shareOrDownloadFile(blob, filename, 'application/msword');
        showToast('⚠️ تم تجهيز نسخة احتياطية (تأكد من الإنترنت لجودة أفضل بالمرة القادمة)');
      } catch (e2) {
        showToast('❌ تعذر تجهيز الملف، تأكد من اتصال الإنترنت وحاول مرة ثانية', 'error');
      }
    } else {
      showToast('❌ تعذر تجهيز الملف: ' + (e && e.message ? e.message : 'خطأ غير معروف'), 'error');
    }
  }
}
