/* archive-ui.js — N25R55
   واجهة موحّدة لجميع الأرشيفات المؤسَّسة على مستندات مستقلة: سنوات ← أشهر ← مستندات، تحديد فردي/متعدد، حذف شهر/سنة، معاينة للقراءة فقط.
   تُحمَّل عند أول طلب (renderMonthlyArchive في index.html تُحمّلها كسولاً). سكربت كلاسيكي يشارك الربط العام مع index.html.
   الحذف النهائي: للمدير فقط ومتصلاً فقط، عبر app_archive_delete_preview/apply (SQL86) — لا حذف مباشر ولا مفتاح إداري بالعميل. */
(function () {
  'use strict';
  if (window.ArcUI) return;
  const ARC = window.ArcUI = {};
  const KINDS = {
    daily_report: { name: 'التقارير اليومية', one: 'تقرير', table: 'daily_reports', docq: null },
    memo: { name: 'المذكرات', one: 'مذكرة', table: 'memos', docq: 'memo' },
    official_form: { name: 'الاستمارات الرسمية', one: 'استمارة', table: 'thermal_official_forms', docq: 'thermal_form' }
  };
  ARC.KINDS = KINDS;
  const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const NUM = n => archiveArabicNumber.format(n);
  const DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}(?:$|[T ])/;
  const isAdmin = () => !!currentUser && currentUser.role === 'admin';
  const scopeKey = () => (typeof currentUser !== 'undefined' && currentUser) ? String(currentUser.id) + '|' + ((typeof CS_AUTH !== 'undefined' && CS_AUTH && CS_AUTH.token) || '') : '';
  const monthLabel = (y, m) => archiveMonthNames[Number(m) - 1] + ' ' + NUM(Number(y));

  /* ---------- أنماط ---------- */
  if (!document.getElementById('arcUiCss')) {
    const st = document.createElement('style'); st.id = 'arcUiCss';
    st.textContent = `
.arc-bc { display:flex; flex-wrap:wrap; align-items:center; gap:4px; margin:6px 0 12px; font-size:.9rem; }
.arc-bc button { min-height:40px; padding:6px 10px; border:none; border-radius:8px; background:#EDF2F7; color:#2D3748; font:inherit; font-weight:700; cursor:pointer; }
.arc-bc .arc-cur { padding:6px 10px; font-weight:800; color:#1a2e4a; }
.arc-bc .arc-sep { color:#A0AEC0; }
.arc-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)); gap:10px; margin-bottom:18px; }
.arc-folder { position:relative; min-height:84px; padding:12px 10px; border-radius:12px; background:#fff; box-shadow:0 2px 8px rgba(0,0,0,.07); border-top:4px solid #2E4057; cursor:pointer; display:flex; flex-direction:column; gap:4px; text-align:center; }
.arc-folder:focus-visible, .arc-doc:focus-visible { outline:3px solid #F6AD55; outline-offset:2px; }
.arc-folder .arc-ico { font-size:1.6rem; line-height:1; } .arc-folder .arc-name { font-weight:800; color:#1a2e4a; font-size:1.02rem; } .arc-folder .arc-cnt { font-size:.78rem; color:#718096; }
.arc-folder.arc-undated { border-top-color:#A0AEC0; }
.arc-folder .arc-fdel { position:absolute; top:4px; inset-inline-start:4px; width:44px; height:44px; border:none; border-radius:10px; background:#FED7D7; color:#C53030; font-size:1.1rem; cursor:pointer; }
.arc-doc { position:relative; cursor:pointer; display:flex; gap:10px; align-items:flex-start; }
.arc-doc .arc-doc-in { flex:1; min-width:0; }
.arc-doc .arc-chk { flex:0 0 auto; width:30px; height:30px; display:flex; align-items:center; justify-content:center; font-size:1.4rem; }
.arc-doc.arc-sel { background:#EBF8FF; box-shadow:0 0 0 2px #3182CE; }
.arc-bar { display:flex; flex-wrap:wrap; gap:8px; margin:6px 0 10px; }
.arc-bar button { min-height:44px; padding:8px 14px; border:none; border-radius:8px; background:#EDF2F7; color:#2D3748; font:inherit; font-weight:700; cursor:pointer; }
.arc-bar button.arc-on { background:#2E4057; color:#fff; }
.arc-selbar { position:sticky; bottom:0; z-index:40; display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:10px; margin:10px -4px 0; background:#1a2e4a; color:#fff; border-radius:12px 12px 0 0; }
.arc-selbar .arc-selinfo { flex:1 1 100%; font-size:.85rem; }
.arc-selbar button { min-height:44px; padding:8px 14px; border:none; border-radius:8px; font:inherit; font-weight:700; cursor:pointer; background:#fff; color:#1a2e4a; }
.arc-selbar button.arc-danger { background:#C53030; color:#fff; } .arc-selbar button:disabled { opacity:.5; }
#arcPv { position:fixed; left:0; right:0; bottom:0; top:var(--arc-top,0px); inset-inline:0; z-index:650; display:block; padding:0; overflow:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain; background:#F4F6FA; }
#arcPv .pv-bar { position:sticky; top:0; z-index:2; display:flex; gap:6px; align-items:center; flex-wrap:wrap; background:#2E4057; color:#fff; padding:8px 10px; }
#arcPv .pv-bar button { height:40px; padding:0 12px; border:none; border-radius:8px; font:inherit; font-weight:700; font-size:.85rem; cursor:pointer; background:#fff; color:#2E4057; }
#arcPv .pv-bar button.pv-edit { background:#F6AD55; color:#1a202c; } #arcPv .pv-bar button:disabled { opacity:.5; }
#arcPv .pv-bar .pv-ttl { flex:1 1 100%; font-size:.8rem; opacity:.9; order:9; }
#arcPv .pv-body { padding:12px; max-width:760px; margin:0 auto; } #arcPv .pv-msg { margin:30px 16px; text-align:center; color:#2D3748; }
#arcPv .pv-card { background:#fff; border-radius:12px; padding:12px; margin-bottom:10px; box-shadow:0 2px 8px rgba(0,0,0,.06); }
#arcPv .pv-card h4 { margin:0 0 6px; color:#1a2e4a; } #arcPv .pv-kv { display:flex; flex-wrap:wrap; gap:4px 14px; font-size:.82rem; color:#4A5568; margin-bottom:6px; }
#arcPv .pv-pill { display:inline-block; padding:2px 8px; margin:2px; border-radius:99px; background:#C6F6D5; color:#22543D; font-size:.78rem; } #arcPv .pv-pill.off { background:#EDF2F7; color:#A0AEC0; }
#arcPv .pv-txt { white-space:pre-wrap; font-size:.88rem; margin-top:4px; } #arcPv table.pv-t { width:100%; border-collapse:collapse; font-size:.82rem; background:#fff; } #arcPv table.pv-t th, #arcPv table.pv-t td { border:1px solid #CBD5E0; padding:5px; text-align:center; } #arcPv table.pv-t th { background:#EDF2F7; }
#arcDlg.modal-bg { z-index:700; } #arcDlg .arc-panel { background:#fff; border-radius:14px; padding:18px; width:min(94vw,420px); max-height:90vh; overflow:auto; direction:rtl; }
#arcDlg h3 { margin:0 0 10px; color:#C53030; } #arcDlg .arc-kv { font-size:.9rem; line-height:1.9; } #arcDlg .arc-warn { background:#FFF5F5; border:1px solid #FEB2B2; border-radius:8px; padding:8px; margin:10px 0; font-size:.82rem; color:#742A2A; }
#arcDlg input[type=text] { width:100%; box-sizing:border-box; padding:12px; border:1.5px solid #CBD5E0; border-radius:8px; font:inherit; margin:6px 0; }
#arcDlg .arc-act { display:flex; gap:8px; margin-top:12px; } #arcDlg .arc-act button { flex:1; min-height:46px; border:none; border-radius:8px; font:inherit; font-weight:700; cursor:pointer; background:#EDF2F7; color:#2D3748; } #arcDlg .arc-act button.arc-danger { background:#C53030; color:#fff; } #arcDlg .arc-act button:disabled { opacity:.45; cursor:not-allowed; }
`;
    document.head.appendChild(st);
  }

  /* ---------- حالة كل أرشيف (تُحفظ على عنصر الجسم) ---------- */
  const S = body => body._arc || (body._arc = { sel: new Set(), selecting: false, scrolls: {}, rows: [], opts: null, idx: null, focusKey: null, restoreScroll: null });
  const levelKey = body => body.dataset.archiveMonth ? 'm:' + body.dataset.archiveMonth : (body.dataset.archiveYear ? 'y:' + body.dataset.archiveYear : 'root');

  function group(rows, dateField) {
    const sorted = rows.slice().sort((a, b) => String(b[dateField] || '').localeCompare(String(a[dateField] || '')));   // ثابت: يحافظ على ترتيب المُستدعي داخل اليوم الواحد
    const years = new Map(), undated = [], byId = new Map();
    for (const r of sorted) {
      byId.set(String(r.id), r);
      const m = DATE_RE.exec(String(r[dateField] || ''));
      if (!m) { undated.push(r); continue; }
      if (!years.has(m[1])) years.set(m[1], new Map());
      const mm = years.get(m[1]), k = m[1] + '-' + m[2];
      if (!mm.has(k)) mm.set(k, []);
      mm.get(k).push(r);
    }
    return { years, undated, byId, sorted, total: sorted.length };
  }
  const yearCount = mm => { let n = 0; mm.forEach(a => { n += a.length; }); return n; };

  /* ---------- الرسم ---------- */
  function render(body, rows, opts) {
    const s = S(body); s.rows = rows; s.opts = opts;
    if (!body._arcBound) { bind(body); body._arcBound = true; }
    const g = s.idx = group(rows, opts.dateField);
    for (const id of Array.from(s.sel)) if (!g.byId.has(id)) s.sel.delete(id);
    const canSel = !!opts.kind && isAdmin();
    if (!canSel) { s.selecting = false; s.sel.clear(); }
    let y = body.dataset.archiveYear || '', mk = body.dataset.archiveMonth || '';
    if (mk === 'undated') { if (!g.undated.length) mk = ''; y = ''; }
    else if (mk) { y = mk.slice(0, 4); if (!(g.years.get(y) || new Map()).has(mk)) mk = ''; }
    if (!mk && y && !g.years.has(y)) y = '';
    if (mk) body.dataset.archiveMonth = mk; else delete body.dataset.archiveMonth;
    if (y) body.dataset.archiveYear = y; else delete body.dataset.archiveYear;
    syncBack(body, s);
    let h = opts.banner || '';
    if (!g.total) { body.innerHTML = h + '<div class="empty-state">' + esc(opts.empty || 'لا توجد سجلات محفوظة بعد') + '</div>'; return; }
    const searching = !!opts.searching;
    if (canSel) h += '<div class="arc-bar"><button type="button" data-arc="toggle-sel" class="' + (s.selecting ? 'arc-on' : '') + '" aria-pressed="' + s.selecting + '">' + (s.selecting ? '✖ إنهاء التحديد' : '☑️ تحديد / حذف') + '</button>' +
      (s.selecting && (mk || searching) ? '<button type="button" data-arc="sel-all">' + (searching ? 'تحديد نتائج البحث (' + NUM(g.total) + ')' : 'تحديد كل الشهر (' + NUM(mk === 'undated' ? g.undated.length : (g.years.get(y).get(mk) || []).length) + ')') + '</button>' : '') + '</div>';
    // مسار التنقل
    const bc = [];
    if (searching) bc.push('<span class="arc-cur">🔍 نتائج البحث (' + NUM(g.total) + ')</span>');
    else {
      const root = (opts.rootLabel || 'الأرشيف');
      if (!y && !mk) bc.push('<span class="arc-cur">' + esc(root) + '</span>');
      else {
        bc.push('<button type="button" data-arc="bc-root">' + esc(root) + '</button><span class="arc-sep">/</span>');
        if (mk === 'undated') bc.push('<span class="arc-cur">بلا تاريخ</span>');
        else if (mk) bc.push('<button type="button" data-arc="bc-year">' + NUM(Number(y)) + '</button><span class="arc-sep">/</span><span class="arc-cur">' + esc(archiveMonthNames[Number(mk.slice(5)) - 1]) + '</span><span class="arc-sep">/</span><span class="arc-cur">المستندات</span>');
        else bc.push('<span class="arc-cur">' + NUM(Number(y)) + '</span>');
      }
    }
    h += '<nav class="arc-bc" aria-label="مسار الأرشيف">' + bc.join('') + '</nav>';
    const folder = (act, attrs, ico, name, n, extra, cls) => '<div class="arc-folder ' + (cls || '') + '" role="button" tabindex="0" data-arc="' + act + '" ' + attrs + ' aria-label="' + esc(name) + '، ' + n + ' مستند"><span class="arc-ico" aria-hidden="true">' + ico + '</span><span class="arc-name">' + esc(name) + '</span><span class="arc-cnt">' + NUM(n) + ' مستند</span>' + (extra || '') + '</div>';
    const fdel = (attrs, label) => (s.selecting && canSel) ? '<button type="button" class="arc-fdel" data-arc="del-folder" ' + attrs + ' aria-label="حذف ' + esc(label) + '">🗑️</button>' : '';
    if (searching) h += docsHtml(g.sorted, s, opts);
    else if (mk === 'undated') h += docsHtml(g.undated, s, opts);
    else if (mk) h += docsHtml(g.years.get(y).get(mk), s, opts);
    else if (y) {
      h += '<div class="arc-grid">' + [...g.years.get(y).keys()].sort().reverse().map(k => folder('month', 'data-m="' + k + '"', '🗂️', archiveMonthNames[Number(k.slice(5)) - 1], g.years.get(y).get(k).length, fdel('data-scope="month" data-m="' + k + '"', monthLabel(y, k.slice(5)))) ).join('') + '</div>';
    } else {
      h += '<div class="arc-grid">' + [...g.years.keys()].sort().reverse().map(k => folder('year', 'data-y="' + k + '"', '📁', NUM(Number(k)), yearCount(g.years.get(k)), fdel('data-scope="year" data-y="' + k + '"', 'سنة ' + NUM(Number(k))))).join('') +
        (g.undated.length ? folder('undated', '', '📂', 'بلا تاريخ', g.undated.length, fdel('data-scope="undated"', 'المستندات بلا تاريخ'), 'arc-undated') : '') + '</div>';
    }
    if (s.selecting && canSel) h += selBarHtml(s);
    body.innerHTML = h;
    afterRender(body, s);
  }
  function docsHtml(list, s, opts) {
    return list.map(r => {
      const id = String(r.id), on = s.sel.has(id);
      return '<div class="dep-card arc-doc' + (on ? ' arc-sel' : '') + '" role="button" tabindex="0" data-arc="doc" data-id="' + esc(id) + '"' + (s.selecting ? ' aria-pressed="' + on + '"' : '') + '>' +
        (s.selecting ? '<span class="arc-chk" aria-hidden="true">' + (on ? '☑️' : '⬜') + '</span>' : '') + '<div class="arc-doc-in">' + opts.card(r) + '</div></div>';
    }).join('');
  }
  function deletableIds(s) { const o = s.opts; return [...s.sel].filter(id => { const r = s.idx.byId.get(id); return r && !(typeof docqIsLocal === 'function' && docqIsLocal(id)) && !(o.canDelete && o.canDelete(r) === false); }); }
  function selBarHtml(s) {
    const n = s.sel.size, d = deletableIds(s).length;
    return '<div class="arc-selbar" role="region" aria-label="إجراءات التحديد"><div class="arc-selinfo" aria-live="polite">المحدد: <b>' + NUM(n) + '</b> — القابل للحذف: <b>' + NUM(d) + '</b>' + (n > d ? ' (غير المؤكَّد بالخادم لا يُحذف من هنا)' : '') + '</div>' +
      '<button type="button" class="arc-danger" data-arc="del-sel"' + (d ? '' : ' disabled') + '>🗑️ حذف المحدد</button><button type="button" data-arc="desel"' + (n ? '' : ' disabled') + '>إلغاء التحديد</button></div>';
  }
  function refreshSelBar(body) {
    const s = S(body), old = body.querySelector('.arc-selbar');
    if (!s.selecting) { if (old) old.remove(); return; }
    const tmp = document.createElement('div'); tmp.innerHTML = selBarHtml(s);
    if (old) old.replaceWith(tmp.firstChild); else body.appendChild(tmp.firstChild);
  }
  function afterRender(body, s) {
    const key = levelKey(body);
    const doScroll = () => {
      if (s.restoreScroll != null) { window.scrollTo(0, s.restoreScroll); s.restoreScroll = null; }
      else if (s.scrolls[key] != null) { window.scrollTo(0, s.scrolls[key]); }
      else { const r = body.getBoundingClientRect(); if (r.top < 0) window.scrollBy(0, r.top - 60); }
    };
    doScroll();
    if (s.focusKey) {
      let el = null; try { el = body.querySelector(s.focusKey); } catch (e) {}
      s.focusKey = null; try { if (el) el.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  /* ---------- زر الرجوع العلوي العام (goBackFromOperation) ----------
     مستند/معاينة ← مستندات الشهر ← الأشهر ← السنوات ← الصفحة الأم: ضغطة واحدة لكل طبقة. المعاينة طبقة نافذة (dlgBack) تُغلق أولاً دون مسّ حالة الأرشيف.
     كل مستوى أعمق من الجذر يملك مدخلاً واحداً في levelStack (دالة رجوع واحدة لكل أرشيف) يُضاف/يُزال بحسب العمق الحالي. الصعود يستعمل go() نفسه كمسار النقر على المسار:
     يحفظ تمرير المستوى الحالي ويستعيد تمرير الأب والتركيز، ولا يلمس حقل البحث ولا المسودات (خارج جسم الأرشيف). */
  function upOne(body) {
    // غير ظاهر (أُخفي بعرض آخر) أو عند الجذر أو غير متصل: مدخل قديم، لا نبتلع الضغطة
    if (!body.isConnected || !body.getClientRects().length || !(body.dataset.archiveYear || body.dataset.archiveMonth)) { if (typeof goBackFromOperation === 'function') goBackFromOperation(); return; }   // مدخل قديم لأرشيف لم يعد معروضاً: لا نبتلع الضغطة
    const m = body.dataset.archiveMonth, y = body.dataset.archiveYear || (m || '').slice(0, 4);
    if (m === 'undated') return go(body, '', '', '[data-arc="undated"]');
    if (m) return go(body, y, '', '[data-arc="month"][data-m="' + m + '"]');
    return go(body, '', '', '[data-arc="year"][data-y="' + y + '"]');
  }
  function syncBack(body, s) {
    if (typeof levelStack === 'undefined' || !Array.isArray(levelStack)) return;
    const fn = s.backFn || (s.backFn = () => upOne(body));
    const deep = body.isConnected && !(s.opts && s.opts.searching) && !!(body.dataset.archiveYear || body.dataset.archiveMonth);
    const i = levelStack.lastIndexOf(fn);
    if (deep && i < 0) levelStack.push(fn); else if (!deep && i >= 0) levelStack.splice(i, 1);
  }
  ARC.levelDepth = body => (body.dataset.archiveMonth ? 2 : (body.dataset.archiveYear ? 1 : 0));

  /* ---------- أحداث ---------- */
  function go(body, y, m, focusSel) {
    const s = S(body);
    s.scrolls[levelKey(body)] = window.scrollY;
    if (y) body.dataset.archiveYear = y; else delete body.dataset.archiveYear;
    if (m) body.dataset.archiveMonth = m; else delete body.dataset.archiveMonth;
    s.focusKey = focusSel || null;
    if (!focusSel) delete s.scrolls[levelKey(body)];   // دخول جديد لمجلد يبدأ من أعلاه؛ الرجوع (focusSel) يستعيد موضع المجلد الأب
    render(body, s.rows, s.opts);
  }
  function bind(body) {
    const act = (e) => {
      const t = e.target.closest ? e.target.closest('[data-arc]') : null;
      if (!t || !body.contains(t)) return;
      const a = t.getAttribute('data-arc'), s = S(body), o = s.opts;
      if (a === 'del-folder') { e.stopPropagation(); e.preventDefault(); return folderDelete(body, t); }
      if (a === 'year') return go(body, t.dataset.y, '', '');
      if (a === 'month') return go(body, body.dataset.archiveYear, t.dataset.m, '');
      if (a === 'undated') return go(body, '', 'undated', '');
      if (a === 'bc-root') { const y = body.dataset.archiveYear || (body.dataset.archiveMonth || '').slice(0, 4), m = body.dataset.archiveMonth; return go(body, '', '', m === 'undated' ? '[data-arc="undated"]' : '[data-arc="year"][data-y="' + y + '"]'); }
      if (a === 'bc-year') { const m = body.dataset.archiveMonth; return go(body, body.dataset.archiveYear, '', '[data-arc="month"][data-m="' + m + '"]'); }
      if (a === 'toggle-sel') { s.selecting = !s.selecting; if (!s.selecting) s.sel.clear(); const y = window.scrollY; render(body, s.rows, s.opts); window.scrollTo(0, y); return; }
      if (a === 'sel-all') { const y = body.dataset.archiveYear, m = body.dataset.archiveMonth; const list = o.searching ? [...s.idx.byId.values()] : (m === 'undated' ? s.idx.undated : s.idx.years.get(y).get(m)); list.forEach(r => s.sel.add(String(r.id))); const sy = window.scrollY; render(body, s.rows, s.opts); window.scrollTo(0, sy); return; }
      if (a === 'desel') { s.sel.clear(); const sy = window.scrollY; render(body, s.rows, s.opts); window.scrollTo(0, sy); return; }
      if (a === 'del-sel') return selectedDelete(body);
      if (a === 'doc') {
        const id = t.dataset.id;
        if (s.selecting) { if (s.sel.has(id)) s.sel.delete(id); else s.sel.add(id); const on = s.sel.has(id); t.classList.toggle('arc-sel', on); t.setAttribute('aria-pressed', String(on)); const c = t.querySelector('.arc-chk'); if (c) c.textContent = on ? '☑️' : '⬜'; refreshSelBar(body); return; }
        if (e.target.closest && e.target.closest('button,a,input,select,textarea') && e.target.closest('button,a,input,select,textarea') !== t) return;   // أزرار داخل البطاقة تتصرف بنفسها
        if (typeof o.onOpen === 'function') o.onOpen(id, s.idx.byId.get(id), t);
      }
    };
    body.addEventListener('click', act);
    body.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && /^(doc|year|month|undated)$/.test(e.target.getAttribute('data-arc') || '')) { e.preventDefault(); act(e); } });
  }

  /* ---------- لقطة الموضع للعودة بعد فتح المحرر (التعديل الصريح) ---------- */
  ARC.snapshot = (body, extra) => ({ y: body.dataset.archiveYear || '', m: body.dataset.archiveMonth || '', scroll: window.scrollY, focusId: (document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-id')) || '', extra: extra || null });
  ARC.restore = (body, snap) => { if (!snap) return; if (snap.y) body.dataset.archiveYear = snap.y; else delete body.dataset.archiveYear; if (snap.m) body.dataset.archiveMonth = snap.m; else delete body.dataset.archiveMonth; const s = S(body); s.restoreScroll = snap.scroll; if (snap.focusId) s.focusKey = '[data-id="' + String(snap.focusId).replace(/"/g, '') + '"]'; };
  ARC.isSelecting = body => !!(body._arc && body._arc.selecting);

  /* ---------- حارس الطلبات المتأخرة (تبديل حساب / رجوع أثناء التحميل) ---------- */
  let guardSeq = 0;
  ARC.guard = () => { const my = ++guardSeq, sc = scopeKey(); return () => my === guardSeq && !!sc && sc === scopeKey(); };
  ARC.invalidate = () => { guardSeq++; };

  /* ---------- طبقة المعاينة (للقراءة فقط) ---------- */
  function ovTop(ov) { const h = document.getElementById('appHeader'); ov.style.setProperty('--arc-top', Math.max(0, Math.round(h ? h.getBoundingClientRect().bottom : 0)) + 'px'); }
  const resizers = new Map();
  function unmount(ov) {
    if (!ov) return; const fn = resizers.get(ov); if (fn) { window.removeEventListener('resize', fn); resizers.delete(ov); }
    if (ov.isConnected) ov.remove(); if (typeof dlgSync === 'function') dlgSync();
  }
  function mount(ov) { ov.className = 'modal-bg show'; ovTop(ov); const fn = () => ovTop(ov); window.addEventListener('resize', fn); resizers.set(ov, fn); document.body.appendChild(ov); if (typeof dlgScan === 'function') dlgScan(); }
  window.arcUiClosePv = function () { const o = ARC._pv; ARC._pv = null; if (o && o.onClose) { try { o.onClose(); } catch (e) {} } unmount(document.getElementById('arcPv')); };
  window.arcUiCloseDlg = function () { const o = document.getElementById('arcDlg'); if (o && o._cancel) o._cancel(); unmount(document.getElementById('arcDlg')); };
  try { DLG_CLOSERS.arcPv = 'arcUiClosePv'; DLG_CLOSERS.arcDlg = 'arcUiCloseDlg'; } catch (e) {}
  /* spec: { title, buttons:[{id,label,cls,fn,disabled}], onClose } → { setBody(html|node), setTitle, btn(id), close, el } */
  ARC.openPreview = function (spec) {
    const old = document.getElementById('arcPv'); if (old) { ARC._pv = null; unmount(old); }
    const ov = document.createElement('div'); ov.id = 'arcPv'; if (spec.raw) ov.setAttribute('data-line-raw', '');   /* N25R56 Plan2b: معاينة وثيقة أرشيفية = تُعرض كما حُفظت (المفتاح القديم) */ ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', spec.title || 'معاينة');
    const bar = document.createElement('div'); bar.className = 'pv-bar';
    const mk = (b) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = b.label; if (b.cls) x.className = b.cls; x.disabled = !!b.disabled; x.dataset.btn = b.id; x.onclick = () => b.fn && b.fn(); return x; };
    const back = mk({ id: 'back', label: '→ رجوع', fn: () => window.arcUiClosePv() }); bar.appendChild(back);
    (spec.buttons || []).forEach(b => bar.appendChild(mk(b)));
    const ttl = document.createElement('div'); ttl.className = 'pv-ttl'; ttl.textContent = spec.title || ''; bar.appendChild(ttl);
    const body = document.createElement('div'); body.className = 'pv-body'; body.innerHTML = '<div class="pv-msg">⏳ جاري التحميل…</div>';
    ov.append(bar, body); ARC._pv = { onClose: spec.onClose }; mount(ov);
    return {
      el: ov, close: () => window.arcUiClosePv(),
      setBody: (x) => { body.innerHTML = ''; if (typeof x === 'string') body.innerHTML = x; else body.appendChild(x); },
      setTitle: (t) => { ttl.textContent = t; },
      btn: (id) => bar.querySelector('[data-btn="' + id + '"]'),
      alive: () => ov.isConnected
    };
  };

  /* ---------- حذف: مساعدات ---------- */
  const CODE_MSG = {
    forbidden: 'الحذف النهائي للمدير فقط', invalid_session: 'انتهت الجلسة — سجّل الدخول من جديد', session_changed: 'تغيّر الحساب أثناء العملية — لم يُحذف شيء', revoked: 'انتهت الجلسة', expired: 'انتهت الجلسة', inactive: 'الحساب معطّل',
    bad_scope: 'نطاق الحذف غير صالح', bad_kind: 'نوع الأرشيف غير مدعوم للحذف', too_many: 'العدد كبير جداً في عملية واحدة (الحد 5000) — قسّم الحذف',
    scope_changed: 'تغيّرت البيانات منذ المعاينة — لم يُحذف شيء. حدّث الأرشيف ثم أعد المحاولة', op_conflict: 'معرّف العملية مستعمل بنطاق مختلف — لم يُحذف شيء', busy: 'الخادم مشغول بتعديل على نفس المستندات — لم يُحذف شيء، أعد المحاولة بعد قليل', memo_delete_not_ready: 'حذف المذكرات متوقف: حماية الترقيم الرسمي (SQL87) غير مثبّتة على الخادم — لم يُحذف شيء', no_actor: 'تعذّر تحديد المستخدم — لم يُحذف شيء', unauthorized: 'غير مصرّح — لم يُحذف شيء', number_retired: 'هذا الرقم سُحب بعد حذف مذكرة سابقة ولا يُعاد استعماله',
    count_mismatch: 'اختلف العدد الفعلي عن المتوقع — أُلغيت العملية كاملة ولم يُحذف شيء', server_error: 'فشل الخادم — لم يُحذف شيء (العملية ذرّية)', bad_request: 'طلب غير صالح'
  };
  const missingFn = r => !!r && !r.net && (r.http === 404 || r.code === 'http_404' || r.code === 'PGRST202');
  function failMsg(r) {
    if (!r) return 'تعذّر الاتصال بالخادم';
    if (r.net) return 'تعذّر الاتصال بالخادم — لم يُحذف شيء';
    if (missingFn(r)) return 'ميزة الحذف الآمن غير مفعّلة على الخادم بعد (يلزم تنفيذ SQL86 بعد مراجعته) — لم يُحذف شيء';
    return CODE_MSG[r.code] || ('تعذّرت العملية (' + (r.code || 'خطأ') + ') — لم يُحذف شيء');
  }
  function dialog(build) {   // يعيد وعداً بنتيجة اختيار المستخدم
    return new Promise(resolve => {
      const old = document.getElementById('arcDlg'); if (old) { old._cancel = null; unmount(old); }
      const ov = document.createElement('div'); ov.id = 'arcDlg'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true');
      const panel = document.createElement('div'); panel.className = 'arc-panel'; ov.appendChild(panel);
      let done = false; const fin = (v) => { if (done) return; done = true; ov._cancel = null; unmount(ov); resolve(v); };
      ov._cancel = () => fin(null);
      build(panel, fin, ov); mount(ov);
      const f = panel.querySelector('[data-first]') || panel.querySelector('button'); if (f) try { f.focus(); } catch (e) {}
    });
  }
  const dateRange = (a, b) => (a && b) ? (a === b ? a : a + ' ← ' + b) : (a || b || '—');

  /* يؤكد ثم ينفّذ. o: { kind, scope, periodLabel, extra } → { ok, n, res } | { ok:false, message, refresh } */
  ARC.deleteFlow = async function (o) {
    const K = KINDS[o.kind]; const me = scopeKey();
    if (!K || !isAdmin()) { showToast('⛔ الحذف النهائي للمدير فقط', 'error'); return { ok: false }; }
    if (navigator.onLine === false) { showToast('⛔ الحذف النهائي يتطلب اتصالاً بالإنترنت', 'error'); return { ok: false }; }
    const pv = await csCall('app_archive_delete_preview', { p_kind: o.kind, p_scope: o.scope }, { timeout: 60000 });
    if (scopeKey() !== me) return { ok: false };
    if (!pv || pv.ok !== true) { showToast('❌ ' + failMsg(pv), 'error'); return { ok: false, refresh: !!(pv && pv.code === 'scope_changed') }; }
    if (pv.n < 1) { showToast('ℹ️ لا توجد مستندات مطابقة للحذف' + ((pv.info && pv.info.missing) ? ' (حُذفت أو تغيّرت مسبقاً) — سيُحدَّث الأرشيف' : ''), 'error'); return { ok: false, refresh: true }; }
    const folder = o.scope.mode !== 'ids';
    const needType = folder;   // كتابة «حذف» إلزامية لحذف شهر/سنة/بلا تاريخ فقط؛ الحذف الفردي/المتعدد المحدد بتأكيد واضح بلا كتابة
    if (o.kind === 'memo' && !(pv.info && pv.info.memo_delete_ready === true)) { showToast('⛔ ' + CODE_MSG.memo_delete_not_ready, 'error'); return { ok: false }; }
    const retiredNums = (o.kind === 'memo' && pv.info && Array.isArray(pv.info.numbers_retired_on_delete)) ? pv.info.numbers_retired_on_delete.filter(x => x != null && x !== '') : [];
    const choice = await dialog((panel, fin) => {
      const miss = pv.info && pv.info.missing ? '<div class="arc-kv">⚠️ ' + NUM(pv.info.missing) + ' من المحدد لم يعد موجوداً بالخادم ولن يُحتسب.</div>' : '';
      panel.innerHTML = '<h3>🗑️ حذف نهائي — ' + esc(K.name) + '</h3>' +
        '<div class="arc-kv">النطاق: <b>' + esc(o.periodLabel || (pv.n === 1 ? 'مستند واحد' : 'مستندات محددة')) + '</b><br>العدد المؤكَّد من الخادم: <b>' + NUM(pv.n) + '</b><br>الفترة: ' + esc(dateRange(pv.date_min, pv.date_max)) + '</div>' + miss +
        '<div class="arc-warn">الحذف نهائي ولا يمكن التراجع عنه. لا يمسّ حالة الأبراج ولا الكشوف أو المعالجات. النسخ المصدَّرة أو المرسلة خارج التطبيق (واتساب/ملفات/نسخ احتياطية) لا يمكن محوها، والأجهزة غير المتصلة تُحدَّث عند اتصالها.</div>' +
        (retiredNums.length ? '<div class="arc-kv">🔢 أرقام المذكرات المحذوفة (' + esc(retiredNums.slice(0, 12).join('، ')) + (retiredNums.length > 12 ? '…' : '') + ') <b>تُسحب نهائياً ولا يُعاد استعمالها</b> في الترقيم الرسمي.</div>' : '') +
        (needType ? '<div class="arc-kv">للتأكيد اكتب كلمة <b>حذف</b> :</div><input type="text" id="arcType" autocomplete="off" inputmode="text" aria-label="اكتب كلمة حذف للتأكيد" data-no-digits>' : '') +
        '<div class="arc-act"><button type="button" id="arcOk" class="arc-danger" disabled>حذف نهائي (' + NUM(pv.n) + ')</button><button type="button" id="arcNo" data-first>إلغاء</button></div>';
      const ok = panel.querySelector('#arcOk'), ty = panel.querySelector('#arcType');
      const upd = () => { ok.disabled = !(!ty || ty.value.trim() === 'حذف'); };
      if (ty) ty.addEventListener('input', upd); upd();
      ok.onclick = () => fin({ ok: true }); panel.querySelector('#arcNo').onclick = () => fin(null);
    });
    if (!choice) return { ok: false, cancelled: true };
    if (scopeKey() !== me) return { ok: false };
    const op = genUUID();
    const unknownOut = x => !!x && x.ok !== true && (x.net || x.code === 'bad_response' || /^http_5\d\d$/.test(x.code || '') || x.code === 'http_408');   // لا ندري هل نفّذ الخادم الحذف قبل ضياع الردّ
    const args = { p_kind: o.kind, p_scope: o.scope, p_expect_n: pv.n, p_expect_hash: pv.ids_hash, p_op: op };
    let r = await csCall('app_archive_delete_apply', args, { timeout: 120000 });
    if (unknownOut(r) && navigator.onLine !== false && scopeKey() === me) r = await csCall('app_archive_delete_apply', args, { timeout: 120000 });   // نفس معرّف العملية: إعادة آمنة (الخادم يعيد النتيجة السابقة ولا يحذف مرتين)
    if (scopeKey() !== me) return { ok: false };
    if (!r || r.ok !== true) {
      const unknown = unknownOut(r) || !r;
      showToast((unknown ? '⚠️ لم يصل تأكيد الخادم — قد يكون الحذف تمّ؛ سيُحدَّث الأرشيف للتحقق' : '❌ ' + failMsg(r)), 'error');
      return { ok: false, refresh: unknown || (r && r.code === 'scope_changed') };
    }
    if (r.n_deleted !== pv.n) showToast('⚠️ العدد المحذوف فعلاً (' + NUM(r.n_deleted) + ') يختلف عن المتوقع (' + NUM(pv.n) + ')', 'error');
    const pg = await ARC.purgeLocal(o.kind, r.deleted_ids || [], r.deleted_client_uuids || []);
    if (pg && pg.ok === false) showToast('⚠️ حُذفت من الخادم، لكن تعذّر تنظيف نسخة هذا الجهاز بالكامل (' + pg.issues.join('، ') + ') — ستُصحَّح عند التحديث التالي ولا تعتمد على هذه النسخة قبله', 'error');
    return { ok: true, n: r.n_deleted, res: r, local: pg };
  };

  /* إزالة نسخ المستندات المحذوفة (المؤكَّدة من الخادم فقط) من كاش الأرشيف ونسخة الجهاز؛ لا تمسّ أي طابور معلّق ولا أي جدول آخر */
  ARC.purgeLocal = async function (kind, ids, cus) {
    const K = KINDS[kind]; const issues = [];
    if (!K) return { ok: true, issues };
    const idl = (ids || []).map(String), cul = (cus || []).map(String);
    try { if (typeof docqPurgeIds === 'function') { const r = docqPurgeIds(K.table, idl, cul); if (r && r.ok === false) issues.push('كاش الأرشيف'); } } catch (e) { issues.push('كاش الأرشيف'); }
    try {
      if (window.LCopy && LCopy.removeRows) {
        const r = await LCopy.removeRows(K.table, idl);
        if (r && r.ok === false && r.reason === 'idb') issues.push('النسخة المحلية للجهاز');     // reason='na' = لا نسخة محلية لهذا الجدول: ليس فشلاً
      }
    } catch (e) { issues.push('النسخة المحلية للجهاز'); }
    return { ok: issues.length === 0, issues };
  };

  /* ---------- حذف من الواجهة ---------- */
  async function finishDelete(body, out) {
    const s = S(body), o = s.opts;
    if (out.ok) {
      s.sel.clear();
      showToast('✅ تم حذف ' + NUM(out.n) + ' ' + (out.n === 1 ? KINDS[o.kind].one : 'مستند') + ' نهائياً');
    } else if (!out.refresh) return;
    if (typeof o.reload === 'function') await o.reload();      // يعيد الجلب من الخادم ويرسم؛ العودة للمجلد الأب تتم في render عند اختفاء الشهر/السنة
  }
  async function selectedDelete(body) {
    const s = S(body), o = s.opts; const ids = deletableIds(s);
    if (!ids.length) { showToast('ℹ️ لا يوجد مستند قابل للحذف في التحديد', 'error'); return; }
    const btn = body.querySelector('[data-arc="del-sel"]'); if (btn) btn.disabled = true;
    try { const out = await ARC.deleteFlow({ kind: o.kind, scope: { mode: 'ids', ids }, periodLabel: ids.length === 1 ? 'مستند واحد' : NUM(ids.length) + ' مستنداً محدداً' }); await finishDelete(body, out); }
    finally { const b2 = body.querySelector('[data-arc="del-sel"]'); if (b2) b2.disabled = false; }
  }
  async function folderDelete(body, t) {
    const s = S(body), o = s.opts, sc = t.dataset.scope; let scope, label;
    if (sc === 'month') { scope = { mode: 'month', ym: t.dataset.m }; label = monthLabel(t.dataset.m.slice(0, 4), t.dataset.m.slice(5)); }
    else if (sc === 'year') { scope = { mode: 'year', year: t.dataset.y }; label = 'سنة ' + NUM(Number(t.dataset.y)) + ' كاملة'; }
    else { scope = { mode: 'undated' }; label = 'المستندات بلا تاريخ'; }
    const out = await ARC.deleteFlow({ kind: o.kind, scope, periodLabel: label });
    await finishDelete(body, out);
  }

  /* ---------- مساعدات معاينة مشتركة ---------- */
  ARC.esc = esc;
  ARC.dialog = dialog;
  ARC.render = render;
})();
