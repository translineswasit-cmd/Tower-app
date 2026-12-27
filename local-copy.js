/* local-copy.js — N25R50: «النسخة المحلية» — نسخة دائمة من بيانات الحساب على الجهاز (مثل واتساب): تُنزَّل مرة واحدة حسب صلاحية الحساب،
   ثم تُقرأ منها الشاشات والتصدير حتى مع وجود الإنترنت (بلا انتظار الخادم)، وتتحدّث يدوياً أو تلقائياً مرة باليوم (بتوقيت بغداد).
   • مصدر القراءة الوحيد هو نفس مسارات التطبيق الموجودة: app_data_read (الجداول) + بعض دوال RPC للقراءة + حزم الخطوط + GPS. لا مسار حفظ جديد.
   • الصلاحية يقرّرها الخادم (رفض 403 = القسم غير مصرّح للحساب فلا يُنزَّل). النسخة مفتاحها رقم الحساب: لا تختلط بين الحسابات.
   • رفع العمل المعلّق لا يمرّ من هنا إطلاقاً: يبقى على طوابير التطبيق الحالية (syncAllQueues).
   كل ما يظهر في الواجهة مقيس فعلاً من هذا الجهاز؛ ما لا يُدعَم يُكتب صراحةً. */
(function (root) {
  'use strict';
  var DB_NAME = 'tower_local_copy', DB_V = 2, SEP = '\u0001';
  var BUILD = 'tower-app-v335-C6r130-N25R55archive3a2', PAGE = 1000, FEED_PAGE = 500, FEED_OVERLAP = 0, OVERLAP_MS = 0, FULL_VERIFY_MS = 7 * 86400e3, RETRY_MS = 30 * 60e3;
  var SECTIONS = [
    { id: 'lines', label: 'الخطوط والأبراج (حالة الأبراج)', kind: 'packs' },
    { id: 'visual', label: 'أرشيف الكشوف البصرية وبيانات الخطوط', kind: 'tables', tables: ['inspections', 'latest_inspections', 'line_towers_custom', 'lines_info'] },
    { id: 'thermal', label: 'الكشف الحراري والاستمارات', kind: 'tables', tables: ['thermal_inspections', 'line_entry_thermal', 'thermal_official_forms'] },
    { id: 'treat', label: 'المعالجات', kind: 'tables', tables: ['treatments'] },
    { id: 'dep', label: 'المغادرات الطارئة', kind: 'tables', tables: ['emergency_departures'] },
    { id: 'memo', label: 'المذكرات', kind: 'tables', tables: ['memos'] },
    { id: 'daily', label: 'التقارير اليومية', kind: 'tables', tables: ['daily_reports'] },
    { id: 'work', label: 'أوامر العمل والبرقيات', kind: 'tables', tables: ['work_orders', 'work_order_drivers', 'work_telegrams'] },
    { id: 'inv', label: 'المخزن', kind: 'tables', tables: ['inventory_tools', 'inventory_materials', 'inventory_borrowed'] },
    { id: 'staff', label: 'كادر الموظفين', kind: 'tables', tables: ['staff_roster_members', 'staff_roster_columns'] },
    { id: 'index', label: 'فهارس الأرشيف والمواقع', kind: 'rpc' },
    { id: 'gps', label: 'GPS وخريطة الأساس', kind: 'gps' }
  ];
  var PK_CANDIDATES = ['id', 'key', 'line_name', 'idx'];
  // دوال RPC للقراءة فقط: تُسجَّل ويُقرأ منها محلياً. tol: أقصى فرق أيام مقبول في p_from
  var RPC_READS = { app_lines_info_read: {}, app_line_names: {}, app_home_layout_get: {}, app_gps_reference_points: {}, app_tower_locations: {}, app_tower_directory: {}, app_line_identity: {},
    app_op_marks: {}, app_departure_index: {}, app_visual_archive_index: { tol: 3 }, app_line_card_summary: {}, app_line_summary: {} };
  var RPC_WRITE_RE = /(_save|_apply|_replace|_create|_delete|_set|_update|_correct|_import|_return|_borrow|_cancel|_recover|_migrate|_restore|_backfill|_publish|_clear|_write|_change|_reset|_replace)/;

  var S = { db: null, uid: null, meta: {}, running: null, cancel: false, listeners: [], mem: new Map(), dirty: {}, lastWriteAt: 0, panel: null, msg: '', prog: null, lastRun: null, authTried: 0 };

  /* ---------- أدوات ---------- */
  function bootUid() { try { var o = JSON.parse(localStorage.getItem('tower_session') || 'null'); return o && o.id != null && localStorage.getItem('tower_auth_token') ? String(o.id) : null; } catch (e) { return null; } }
  function uidNow() { try { if (typeof currentUser !== 'undefined' && currentUser && currentUser.id != null) return String(currentUser.id); } catch (e) {} return S.booting ? S.booting : null; }   // قبل أن يُحضَّر currentUser (أول التشغيل) نعتمد جلسة هذا الجهاز المخزّنة
  function baghdadDay(ts) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts == null ? Date.now() : ts)); } catch (e) { return new Date((ts == null ? Date.now() : ts) + 3 * 3600e3).toISOString().slice(0, 10); } }
  function fmtTime(ts) { try { return new Date(ts).toLocaleString('ar-IQ-u-nu-latn', { timeZone: 'Asia/Baghdad', dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(ts); } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function stable(o) { if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']'; if (o && typeof o === 'object') return '{' + Object.keys(o).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(o[k]); }).join(',') + '}'; return JSON.stringify(o === undefined ? null : o); }
  // سجل الطلبات الفاشلة أثناء التشغيل (بلا بيانات ولا رموز): القسم، الدالة، الجدول/الخط، الصفحة، HTTP، مرحلة الفشل، الزمن، الحجم
  var REQ_KEYS = ['sec', 'fn', 't', 'line', 'lim', 'off', 'code', 'http', 'stage', 'why', 'ms', 'bytes', 'bg', 'at', 'n'];   // حقول تقنية فقط
  function safeCode(c) { return typeof c === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(c) ? c : (c == null ? null : 'server_error'); }   // رمز الخادم رمز لا نصاً حراً
  function rpcFail(name, args, out) {
    if (!S.running || RPC_WRITE_RE.test(name) && !RPC_READS[name]) return;
    var a = args || {}, ln = a.p_line_name || (a.p_line_names && a.p_line_names.length === 1 ? a.p_line_names[0] : (a.p_line_names ? a.p_line_names.length + ' خطاً' : null));
    var e = { sec: S.curSec || null, fn: name, t: a.p_table || null, line: ln || null, lim: a.p_limit != null ? a.p_limit : null, off: a.p_offset != null ? a.p_offset : null, code: safeCode(out.code), http: out.http || null, stage: out.stage || null, why: safeCode(out.why) || null, ms: out.ms || null, bytes: out.bytes != null ? out.bytes : null, bg: !!(S.bgAt && S.running && S.bgAt >= S.running.startedAt), at: Date.now(), n: 1 };
    var d = S.runDiag = S.runDiag || [], k = [e.sec, e.fn, e.t, e.line, e.code, e.http, e.stage, e.why].join('|');
    for (var i = d.length - 1; i >= 0; i--) if (d[i].k === k) { d[i].n++; d[i].ms = e.ms; d[i].bytes = e.bytes; d[i].lim = e.lim; d[i].off = e.off; d[i].at = e.at; return; }
    e.k = k; d.push(e); if (d.length > 80) d.shift();
  }
  function bump() { S.lastWriteAt = Date.now(); try { if (S.uid) localStorage.setItem('lcopy_lw_' + S.uid, String(S.lastWriteAt)); } catch (e) {} }
  function loadBump(uid) { try { S.lastWriteAt = Number(localStorage.getItem('lcopy_lw_' + uid)) || 0; } catch (e) { S.lastWriteAt = 0; } }
  function emit() { S.listeners.slice().forEach(function (f) { try { f(); } catch (e) {} }); paintPanel(); }

  /* ---------- IndexedDB ---------- */
  function open() {
    if (S.db) return Promise.resolve(S.db);
    if (S.opening) return S.opening;
    S.opening = new Promise(function (res) {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) return res(null);
        var rq = indexedDB.open(DB_NAME, DB_V);
        rq.onupgradeneeded = function () { var d = rq.result; ['rows', 'meta', 'rpc', 'stg'].forEach(function (n) { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); }); };
        rq.onsuccess = function () { S.db = rq.result; S.db.onversionchange = function () { try { S.db.close(); } catch (e) {} S.db = null; S.opening = null; }; res(S.db); };
        rq.onerror = function () { res(null); }; rq.onblocked = function () { res(null); };
      } catch (e) { res(null); }
    });
    return S.opening;
  }
  function tx(stores, mode, fn) {   // لا يرمي أبداً: { ok, value }
    return open().then(function (db) {
      if (!db) return { ok: false, value: null };
      return new Promise(function (res) {
        var out, t;
        try { t = db.transaction(stores, mode); out = fn(t); } catch (e) { return res({ ok: false, value: null, err: e }); }
        t.oncomplete = function () { res({ ok: true, value: out && out.result !== undefined ? out.result : out }); };
        t.onerror = t.onabort = function () { res({ ok: false, value: null, err: t.error }); };
      });
    });
  }
  function rangeOf(prefix) { return IDBKeyRange.bound(prefix, prefix + '\uffff'); }
  function getOne(store, key) { return tx([store], 'readonly', function (t) { return t.objectStore(store).get(key); }).then(function (r) { return r.ok ? r.value : undefined; }); }
  function putOne(store, key, val) { return tx([store], 'readwrite', function (t) { t.objectStore(store).put(val, key); return null; }); }
  function delRange(store, prefix) { return tx([store], 'readwrite', function (t) { t.objectStore(store).delete(rangeOf(prefix)); return null; }); }
  function getAllByPrefix(store, prefix) {
    return open().then(function (db) {
      if (!db) return null;
      return new Promise(function (res) {
        var out = [];
        try {
          var rq = db.transaction([store], 'readonly').objectStore(store).openCursor(rangeOf(prefix));
          rq.onsuccess = function () { var c = rq.result; if (c) { out.push({ k: c.key, v: c.value }); c.continue(); } else res(out); };
          rq.onerror = function () { res(null); };
        } catch (e) { res(null); }
      });
    });
  }
  function keyRow(uid, table, pk) { return uid + SEP + table + SEP + pk; }

  /* ---------- الميتا ---------- */
  function metaKey(uid, table) { return uid + SEP + table; }
  function loadMeta(uid) {
    return getAllByPrefix('meta', uid + SEP).then(function (list) {
      var m = {}; (list || []).forEach(function (e) { m[e.k.slice(uid.length + 1)] = e.v; });
      if (uidNow() === uid || !S.uid) { S.uid = uid; S.meta = m; loadBump(uid); }
      return m;
    });
  }
  function saveMeta(name, v) { return putOne('meta', metaKey(S.uid, name), v).then(function (r) { if (r.ok) S.meta[name] = v; return r; }); }   // الذاكرة لا تتقدّم قبل نجاح الكتابة الفعلية
  function getSel() { try { var o = JSON.parse(localStorage.getItem('lcopy_sel_' + S.uid) || 'null'); if (o && typeof o === 'object') return o; } catch (e) {} return null; }
  function setSel(o) { try { localStorage.setItem('lcopy_sel_' + S.uid, JSON.stringify(o)); } catch (e) {} }
  function selected(id) { var o = getSel(); return !o || o[id] !== false; }
  function autoOn() { try { return localStorage.getItem('lcopy_auto_' + S.uid) !== '0'; } catch (e) { return true; } }
  function setAuto(v) { try { localStorage.setItem('lcopy_auto_' + S.uid, v ? '1' : '0'); } catch (e) {} }

  /* ---------- مُقيِّم الاستعلامات المحلي (نفس مجموعة المشغّلات التي يرسلها التطبيق للخادم فقط) ---------- */
  var ISO_TS = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/;
  function tsNum(s) { var t = Date.parse(String(s).replace(' ', 'T')); return isNaN(t) ? null : t; }
  function cmpVals(x, y) {   // x قيمة الصف، y قيمة المرشح (نص). يرجع -1/0/1 أو null إن لم يمكن المقارنة بأمان
    if (typeof x === 'number') { var n = Number(y); if (y === '' || isNaN(n)) return null; return x < n ? -1 : x > n ? 1 : 0; }
    if (typeof x === 'boolean') { var b = y === 'true' ? true : y === 'false' ? false : null; if (b === null) return null; return x === b ? 0 : (x ? 1 : -1); }
    if (typeof x === 'string') {
      if (ISO_TS.test(x)) { var a = tsNum(x), c = tsNum(y); if (a == null || c == null) return null; return a < c ? -1 : a > c ? 1 : 0; }
      return x < y ? -1 : x > y ? 1 : 0;
    }
    return null;
  }
  function ilikeRe(p) { return new RegExp('^' + String(p).replace(/\*/g, '%').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i'); }
  function rowMatches(row, f) {
    if (!(f.c in row)) return undefined;
    var x = row[f.c];
    if (x === null) return false;
    if (f.o === 'ilike') return typeof x === 'string' ? ilikeRe(f.v).test(x) : undefined;
    var c = cmpVals(x, f.v); if (c === null) return undefined;
    switch (f.o) { case 'eq': return c === 0; case 'neq': return c !== 0; case 'gt': return c > 0; case 'gte': return c >= 0; case 'lt': return c < 0; case 'lte': return c <= 0; }
    return undefined;
  }
  function sortCmp(order) {
    return function (a, b) {
      for (var i = 0; i < order.length; i++) {
        var o = order[i], x = a[o.c], y = b[o.c], d = o.d === 'desc' ? -1 : 1;
        if (x == null && y == null) continue;
        if (x == null) return d === 1 ? 1 : -1;   // PostgreSQL: NULL أخيراً في asc وأولاً في desc
        if (y == null) return d === 1 ? -1 : 1;
        var c;
        if (typeof x === 'number' && typeof y === 'number') c = x < y ? -1 : x > y ? 1 : 0;
        else if (typeof x === 'string' && typeof y === 'string' && ISO_TS.test(x) && ISO_TS.test(y)) { var p = tsNum(x), q = tsNum(y); c = p < q ? -1 : p > q ? 1 : 0; }
        else { x = String(x); y = String(y); c = x < y ? -1 : x > y ? 1 : 0; }
        if (c) return c * d;
      }
      return 0;
    };
  }
  // يرجع مصفوفة الصفوف أو null (= لا يمكن الإجابة محلياً بأمان ⇒ مسار الشبكة)
  function evalQuery(rows, q, tie) {
    var out = rows, i;
    if (q.filters && q.filters.length) {
      for (i = 0; i < q.filters.length; i++) { if (rows.length && !(q.filters[i].c in rows[0])) return null; }
      var bad = false;
      out = rows.filter(function (r) { for (var j = 0; j < q.filters.length; j++) { var m = rowMatches(r, q.filters[j]); if (m === undefined) { bad = true; return false; } if (!m) return false; } return true; });
      if (bad) return null;
    } else out = rows.slice();
    var order = (q.order && q.order.length) ? q.order.slice() : [];
    if (tie && !order.some(function (o) { return o.c === tie; })) order.push({ c: tie, d: 'asc' });   // الخادم يضيف عمود التعادل دائماً
    for (i = 0; i < order.length; i++) { if (rows.length && !(order[i].c in rows[0])) return null; if (order[i].d !== 'asc' && order[i].d !== 'desc') return null; }
    if (order.length) out.sort(sortCmp(order));
    var off = q.offset || 0; if (off) out = out.slice(off);
    if (q.limit != null) out = out.slice(0, q.limit);
    if (q.select && q.select.length) {
      for (i = 0; i < q.select.length; i++) { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(q.select[i])) return null; if (rows.length && !(q.select[i] in rows[0])) return null; }
      out = out.map(function (r) { var o = {}; q.select.forEach(function (c) { o[c] = r[c]; }); return o; });
    }
    return out;
  }

  /* ---------- خصائص الجداول (من سجل الخادم app_data_read: الأعمدة المسموح ترتيبها/ترشيحها). since = عمود وقت يُرشَّح به؛ ver = عمود نسخة يكشف التعديل ---------- */
  var TI = {
    inspections: { pk: 'id', ks: true, tie: 'id', order: 'created_at', since: 'created_at', ver: 'updated_at', verSure: true, big: true },
    treatments: { pk: 'id', ks: true, tie: 'id', order: 'created_at', since: 'created_at', big: true },
    thermal_inspections: { pk: 'id', ks: true, tie: 'id', order: 'created_at', since: 'created_at', big: true },
    line_entry_thermal: { pk: 'id', tie: 'created_at', order: 'created_at', since: 'created_at' },
    emergency_departures: { pk: 'id', ks: true, tie: 'id', order: 'created_at', since: 'created_at' },
    work_telegrams: { pk: 'id', ks: true, tie: 'id', order: 'created_at', since: 'created_at' },
    memos: { pk: 'id', ks: true, tie: 'id', order: 'created_at', byId: true, big: true },
    daily_reports: { pk: 'id', ks: true, tie: 'id', order: 'created_at', byId: true },
    thermal_official_forms: { pk: 'id', ks: true, tie: 'id', order: 'id', byId: true },
    work_orders: { pk: 'id', ks: true, tie: 'id', order: 'id', ver: 'updated_at', byId: true },
    work_order_drivers: { pk: 'id', tie: 'id', order: 'id' },
    inventory_tools: { pk: 'id', ks: true, tie: 'id', order: 'id', byId: true },
    inventory_materials: { pk: 'id', ks: true, tie: 'id', order: 'id', byId: true },
    inventory_borrowed: { pk: 'id', ks: true, tie: 'id', order: 'id', byId: true },
    staff_roster_members: { pk: 'id', ks: true, tie: 'id', order: 'id', byId: true },
    staff_roster_columns: { pk: 'id', tie: 'id', order: 'sort_order', byId: true },
    lines_info: { pk: 'idx', ks: true, tie: 'idx', order: 'idx', byId: true },
    line_towers_custom: { pk: 'line_name', ks: true, tie: 'line_name', order: 'line_name', byId: true },
    latest_inspections: { derived: 'inspections', pk: 'id', tie: 'id' }   // = DISTINCT ON (line_name, tower_number) من inspections بترتيب inspection_date ثم created_at تنازلياً (تعريف العرض على الخادم)؛ تُتحقق مطابقتها عند التنزيل
  };
  var SMALL_FULL = 1500;   // جدول صغير بلا عمود وقت: التحديث اليومي يعيد قراءته كاملاً (أقل من هذا العدد)

  /* ---------- قراءة الجداول محلياً ---------- */
  function tableMeta(t) { var m = S.meta['t:' + t]; if (!m || !m.complete) return null; if (TI[t] && TI[t].derived) return m.derivedOk && tableMeta(TI[t].derived) ? m : null; return m; }
  function deriveLatest(rows) {
    var best = new Map();
    rows.forEach(function (r) {
      var k = String(r.line_name) + '\u0002' + String(r.tower_number), b = best.get(k);
      if (!b) { best.set(k, r); return; }
      var c = (r.inspection_date < b.inspection_date) ? -1 : (r.inspection_date > b.inspection_date ? 1 : 0);
      if (c === 0) { var x = tsNum(r.created_at), y = tsNum(b.created_at); c = x < y ? -1 : x > y ? 1 : 0; }
      if (c > 0) best.set(k, r);
    });
    return Array.from(best.values());
  }
  function loadTableRows(t) {
    var uid = S.uid, base = TI[t] && TI[t].derived ? TI[t].derived : t, mk = uid + SEP + t, m = S.meta['t:' + base] || {};
    var hit = S.mem.get(mk);
    if (hit && hit.ver === m.ver) return Promise.resolve(hit.rows);
    return getAllByPrefix('rows', uid + SEP + base + SEP).then(function (list) {
      if (!list) return null;
      var rows = list.map(function (e) { return e.v.r; });
      if (base !== t) { rows = deriveLatest(rows); var dc = (S.meta['t:' + t] || {}).cols; if (dc && dc.length) rows = rows.map(function (r) { var o = {}; dc.forEach(function (c) { o[c] = r[c] === undefined ? null : r[c]; }); return o; }); }
      S.mem.set(mk, { ver: m.ver, rows: rows });
      if (S.mem.size > 3) S.mem.delete(S.mem.keys().next().value);
      return rows;
    });
  }
  // يُستدعى من dataApiFetch قبل الشبكة. يرجع Response أو null.
  function read(q) { return (S.loading || Promise.resolve()).then(function () { return read2(q); }, function () { return null; }); }
  function read2(q) {
    try {
      if (!S.uid || S.uid !== uidNow() || S.purging || q.bad || S.writing) return Promise.resolve(null);
      var m = tableMeta(q.table);
      if (!m || !selected(sectionOfTable(q.table))) return Promise.resolve(null);
      var base = TI[q.table] && TI[q.table].derived ? TI[q.table].derived : q.table;
      if ((S.dirty[q.table] || S.dirty[base]) && navigator.onLine !== false) return Promise.resolve(null);   // كتابة حديثة لهذا الجدول: الشبكة أولاً حتى يلحق التحديث
      var uid = S.uid, tie = (TI[q.table] || {}).tie || null;
      return loadTableRows(q.table).then(function (rows) {
        if (!rows || uid !== uidNow()) return null;
        var out = evalQuery(rows, q, tie);
        if (!out) return null;
        return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Local-Copy': '1' } });
      }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function sectionOfTable(t) { for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].tables && SECTIONS[i].tables.indexOf(t) >= 0) return SECTIONS[i].id; return null; }

  /* ---------- الكتابة: لا نخمّن صفاً من الطلب (قد يضيف الخادم id/created_at)؛ نسحب فرقاً من الخادم فور نجاحها ---------- */
  var touchTimers = {};
  function idOfFilters(q) { var f = (q.filters || []).filter(function (x) { return x.o === 'eq'; }); for (var i = 0; i < f.length; i++) if (f[i].c === 'id' || f[i].c === 'key' || f[i].c === 'idx') return { c: f[i].c, v: f[i].v }; return null; }
  function afterWrite(q, method) {
    try {
      bump();
      var base = TI[q.table] && TI[q.table].derived ? TI[q.table].derived : q.table;
      if (!S.uid || !tableMeta(base)) return;
      S.dirty[base] = true;
      if (method === 'DELETE') { var d = idOfFilters(q); if (d && TI[base] && TI[base].pk === d.c) { S.writing = false; tx(['rows', 'stg'], 'readwrite', function (t) { t.objectStore('rows').delete(keyRow(S.uid, base, d.v)); t.objectStore('stg').delete(keyRow(S.uid, base, d.v)); return null; }).then(function () { S.mem.delete(S.uid + SEP + base); S.mem.delete(S.uid + SEP + 'latest_inspections'); var mm = S.meta['t:' + base]; if (mm) mm.ver = (mm.ver || 0) + 1; }); } }
      clearTimeout(touchTimers[base]);
      touchTimers[base] = setTimeout(function () { touch(base, method === 'PATCH' ? idOfFilters(q) : null); }, 1500);
    } catch (e) {}
  }
  /* N25R55: إزالة صفوف مستندات حُذفت نهائياً (بتأكيد الخادم) من النسخة المحلية فوراً؛ ثم مزامنة خفيفة تؤكد الحالة. لا تمسّ جدولاً آخر. */
  function removeRows(table, ids) {
    try {
      var base = TI[table] && TI[table].derived ? TI[table].derived : table;
      if (!S.uid || S.uid !== uidNow() || !tableMeta(base) || !ids || !ids.length) return Promise.resolve({ ok: false, reason: 'na' });
      var uid = S.uid; bump(); S.dirty[base] = true;
      return tx(['rows', 'stg'], 'readwrite', function (t) { ids.forEach(function (id) { t.objectStore('rows').delete(keyRow(uid, base, id)); t.objectStore('stg').delete(keyRow(uid, base, id)); }); return null; }).then(function () {
        S.mem.delete(uid + SEP + base); S.mem.delete(uid + SEP + 'latest_inspections'); var mm = S.meta['t:' + base]; if (mm) mm.ver = (mm.ver || 0) + 1;
        clearTimeout(touchTimers[base]); touchTimers[base] = setTimeout(function () { touch(base, null); }, 1500);
        return { ok: true };
      }, function () { return { ok: false, reason: 'idb' }; });
    } catch (e) { return Promise.resolve({ ok: false, reason: 'idb' }); }
  }
  function touch(t, one) {
    if (S.running) { touchTimers[t] = setTimeout(function () { touch(t, one); }, 4000); return; }
    if (navigator.onLine === false) return;
    var uid = S.uid; if (!uid || uid !== uidNow()) return;
    var p = one ? refetchOne(uid, t, one) : syncTable(t, 'light', { uid: uid, touch: true });
    p.then(function (r) { if (r && r.ok) { S.dirty[t] = false; emit(); } else { setTimeout(function () { if (navigator.onLine !== false) touch(t, one); }, 20000); } }, function () {});
  }
  async function refetchOne(uid, t, one) {
    var pg = await readPage(uid, t, null, [{ c: one.c, o: 'eq', v: String(one.v) }], [], 1, 0);
    if (!pg || pg.ok !== true) return { ok: false };
    var m = S.meta['t:' + t]; if (!m) return { ok: false };
    if (pg.rows.length) await writeRows(uid, t, m.pk, pg.rows, 'delta');
    else await tx(['rows'], 'readwrite', function (tr) { tr.objectStore('rows').delete(keyRow(uid, t, one.v)); return null; });
    await tx(['stg'], 'readwrite', function (tr) { tr.objectStore('stg').delete(keyRow(uid, t, one.v)); return null; });   // نسخة أقدم مجهّزة لنفس السجل لا تطغى لاحقاً
    m.ver = (m.ver || 0) + 1; S.mem.delete(uid + SEP + t); S.mem.delete(uid + SEP + 'latest_inspections');
    return { ok: true };
  }

  /* ---------- مزامنة جدول ---------- */
  // قراءة صفحة: إعادة المحاولة عند فشل عابر (ردّ مقطوع/مهلة/5xx) مع تصغير حجم الصفحة تدريجياً؛ r.eff = الحجم المستعمل فعلاً (الاكتمال = عدد الصفوف < eff)
  var TRANSIENT = /^(bad_response|network|server_error|timeout|http_(408|425|429|500|502|503|504|522|524))$/;
  function transient(r) { return !!(r && !r.stale && r.ok !== true && TRANSIENT.test(r.code || '') && navigator.onLine !== false); }
  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  async function csCallR(name, args, opt) {   // استدعاء مع إعادة محاولة عابرة (مرتان) — للتغذية والفهارس
    var r = null;
    for (var a = 0; a < 3; a++) { r = await csCall(name, args, opt); if (!transient(r) || S.cancel) return r; await sleep(1200 * (a + 1)); }
    return r;
  }
  function limOf(t) { return (S.plim && S.plim[t]) || PAGE; }
  async function readPage(uid, t, select, filters, order, limit, offset) {
    var lim = limit, r = null;
    for (var a = 0; a < 4; a++) {
      r = await csCall('app_data_read', { p_table: t, p_select: select, p_filters: filters, p_order: order, p_limit: lim, p_offset: offset }, { timeout: 60000 });
      if (r && r.stale) return { ok: false, stale: true };
      if (uid !== uidNow()) return { ok: false, stale: true };
      if (r && r.ok === true) { r.eff = lim; if (lim < limit && limit > 100) { S.plim = S.plim || {}; S.plim[t] = lim; } return r; }
      if (S.cancel || !transient(r)) break;
      if (a < 3) { if (lim > 100) lim = Math.max(100, Math.floor(lim / 2)); await sleep(1200 * (a + 1)); }
    }
    r = r || { ok: false, code: 'error' }; r.eff = lim; return r;
  }
  function maxStr(a, b) { if (a == null) return b; if (b == null) return a; var x = tsNum(a), y = tsNum(b); if (x != null && y != null) return x >= y ? a : b; return a >= b ? a : b; }
  function stopped(r) { return !r || r.stale || r.net || S.cancel; }
  function whyStop(r) { return r && r.stale ? 'session' : (S.cancel ? 'cancel' : (r && r.net ? 'network' : (r && r.code) || 'error')); }
  /* ---------- التجهيز المنفصل: التحديث الجاري يُكتب في stg ولا يظهر للقراءة حتى يكتمل الجدول، ثم يُطبَّق دفعة واحدة ذرّياً ---------- */
  function stgPut(uid, t, pk, rows) { return tx(['stg'], 'readwrite', function (tr) { var st = tr.objectStore('stg'); rows.forEach(function (r) { st.put({ r: r }, keyRow(uid, t, String(r[pk]))); }); return null; }); }
  function stgDel(uid, t, ids) { return tx(['stg'], 'readwrite', function (tr) { var st = tr.objectStore('stg'); ids.forEach(function (id) { st.put({ del: 1 }, keyRow(uid, t, String(id))); }); return null; }); }
  function stgClear(uid, t) { return delRange('stg', uid + SEP + t + SEP); }
  function commitTable(uid, t, full, nm) {   // يطبّق stg على rows ويحدّث الميتا في معاملة واحدة: إمّا كله أو لا شيء
    return open().then(function (db) {
      if (!db) return false;
      return new Promise(function (res) {
        try {
          var tr = db.transaction(['rows', 'stg', 'meta'], 'readwrite'), rs = tr.objectStore('rows'), ss = tr.objectStore('stg'), ms = tr.objectStore('meta'), pre = uid + SEP + t + SEP, keep = full ? new Set() : null;
          var fin = function () { ss.delete(rangeOf(pre)); ms.put(nm, metaKey(uid, 't:' + t)); };
          var rq = ss.openCursor(rangeOf(pre));
          rq.onsuccess = function () {
            var c = rq.result;
            if (c) { if (c.value.del) rs.delete(c.key); else { rs.put({ r: c.value.r, p: 'c' }, c.key); if (keep) keep.add(c.key); } c.continue(); return; }
            if (keep) { var r2 = rs.openCursor(rangeOf(pre)); r2.onsuccess = function () { var d = r2.result; if (d) { if (!keep.has(d.key)) d.delete(); d.continue(); } else fin(); }; } else fin();
          };
          tr.oncomplete = function () { S.meta['t:' + t] = nm; S.mem.delete(uid + SEP + t); S.mem.delete(uid + SEP + 'latest_inspections'); res(true); };
          tr.onerror = tr.onabort = function () { res(false); };
        } catch (e) { res(false); }
      });
    });
  }
  // رأس سجل التغييرات (SQL84) قبل بدء القراءة؛ undefined إن لم تتوفر التغذية
  async function feedHead(uid, t) {
    if (S.feedNo) return undefined;
    var r = await csCallR('app_change_feed', { p_table: t, p_after: -1, p_limit: 1 });
    if (r && r.ok === true && typeof r.head === 'number') return r.head;
    if (r && !r.net && !r.stale && r.code !== 'forbidden') S.feedNo = true;
    return undefined;
  }
  function writeRows(uid, t, pk, rows, passId) {
    return tx(['rows'], 'readwrite', function (tr) { var st = tr.objectStore('rows'); rows.forEach(function (r) { st.put({ r: r, p: passId }, keyRow(uid, t, String(r[pk]))); }); return null; });
  }
  function clearOld(uid, t, passId) {
    return open().then(function (db) {
      if (!db) return false;
      return new Promise(function (res) {
        try {
          var tr = db.transaction(['rows'], 'readwrite'), st = tr.objectStore('rows'), rq = st.openCursor(rangeOf(uid + SEP + t + SEP));
          rq.onsuccess = function () { var c = rq.result; if (c) { if (c.value.p !== passId) c.delete(); c.continue(); } };
          tr.oncomplete = function () { res(true); }; tr.onerror = tr.onabort = function () { res(false); };
        } catch (e) { res(false); }
      });
    });
  }

  // mode: 'download' (تمرير كامل) | 'update' (يدوي: تحقق كامل بالفهرس) | 'light' (يومي تلقائي: الأخف)
  function syncTable(t, mode, ctx) {
    var uid = ctx.uid, info = TI[t];
    if (!info) return Promise.resolve({ ok: false, code: 'no_info' });
    if (info.derived) return syncDerived(t, mode, ctx);
    var m = S.meta['t:' + t] || {};
    var p;
    if (mode === 'download' || !m.complete || (m.job && m.job.kind === 'full')) p = fullPass(uid, t, m, ctx);
    else p = deltaPass(uid, t, m, ctx, mode);
    return p.then(function (r) { return r; }, function (e) { return { ok: false, code: 'exception', err: String(e && e.message || e) }; });
  }

  // ترقيم صفحات بمفتاح ثابت (keyset): ORDER BY pk + pk > آخر مفتاح. لا يتأثر بحذف/إضافة سجلات بين الصفحات (الـ offset كان يزيح الصفوف فيتخطى سجلاً سليماً).
  // جداول لا تسمح خوادمها بترتيب/ترشيح مفتاحها (line_entry_thermal, staff_roster_columns, work_order_drivers) تبقى بالموضع؛ وهي صغيرة (صفحة واحدة بطلب واحد = لقطة واحدة).
  function newPager(info, saved) { saved = saved || {}; return { mode: saved.mode || (saved.off ? 'off' : (info.ks ? 'key' : 'off')), last: saved.last == null ? null : saved.last, off: saved.off || 0 }; }
  async function pagePull(uid, t, info, select, st) {
    var pk = info.pk, pg;
    if (st.mode === 'key') {
      pg = await readPage(uid, t, select, st.last == null ? [] : [{ c: pk, o: 'gt', v: String(st.last) }], [{ c: pk, d: 'asc' }], limOf(t), 0);
      if (st.last == null && !stopped(pg) && pg.ok !== true && pg.code !== 'forbidden' && !transient(pg)) { st.mode = 'off'; pg = await readPage(uid, t, select, [], [{ c: info.order, d: 'asc' }], limOf(t), 0); }   // الخادم لا يسمح بترتيب/ترشيح المفتاح هنا: رجوع للموضع (مع التحقق بالمعرّف)
    } else pg = await readPage(uid, t, select, [], [{ c: info.order, d: 'asc' }], limOf(t), st.off);
    if (pg && pg.ok === true && Array.isArray(pg.rows)) { st.off += pg.rows.length; if (pg.rows.length) { var lk = pg.rows[pg.rows.length - 1][pk]; if (lk === undefined) return { ok: false, code: 'no_key' }; st.last = String(lk); } }
    return pg;
  }
  async function fullPass(uid, t, m0, ctx) {
    var info = TI[t], name = 't:' + t, pk = info.pk, passId = Date.now().toString(36), count = 0, maxTs = null, st;
    var job = m0.job && m0.job.kind === 'full' ? m0.job : null, staged = job ? !!job.stage : true, seq0, attempt = 0;   // كل تنزيل (حتى الأول) يُجهَّز في stg ثم يُتحقق منه قبل الاعتماد
    if (job) { passId = job.passId; st = newPager(info, job); count = job.count || 0; maxTs = job.maxTs || null; seq0 = job.seq0; }
    else { st = newPager(info); if (staged) await stgClear(uid, t); seq0 = await feedHead(uid, t); }
    var base = Object.assign({}, m0, { job: null });
    pass: for (;;) {
    for (;;) {
      var pg = await pagePull(uid, t, info, null, st);
      if (stopped(pg)) return { ok: false, code: whyStop(pg), resumable: true };
      if (pg.ok !== true || !Array.isArray(pg.rows)) return { ok: false, code: pg.code || 'error', forbidden: pg.code === 'forbidden' };
      var rows = pg.rows;
      if (rows.length && !(pk in rows[0])) return { ok: false, code: 'no_key' };
      if (rows.length) {
        var w = staged ? await stgPut(uid, t, pk, rows) : await writeRows(uid, t, pk, rows, passId); if (!w.ok) return { ok: false, code: 'storage' };
        rows.forEach(function (r) { if (info.since && r[info.since] != null) maxTs = maxStr(maxTs, r[info.since]); });
        count += rows.length;
        var sv = await saveMeta(name, Object.assign({}, base, { job: { kind: 'full', passId: passId, mode: st.mode, last: st.last, off: st.off, count: count, maxTs: maxTs, stage: staged, seq0: seq0 } })); if (!sv.ok) return { ok: false, code: 'storage' };   // يبقى موضع الاستئناف حتى لو أُغلق التطبيق
        ctx.onRows && ctx.onRows(t, count);
      }
      if (rows.length < (pg.eff || PAGE)) break;
    }
    // التحقق قبل الاعتماد: الترقيم بالموضع (offset) قد يتخطّى سجلاً سليماً أو يكرّر عند حذف/إضافة بين الدفعات أو أثناء الاستئناف.
    // نقارن معرّفات الخادم (+ عمود النسخة إن وُجد) بما جُهّز، ونُصلح الفروق بالمعرّف، ونكرّر حتى التطابق التام؛ وإلا إعادة التمرير مرة واحدة ثم فشل صريح.
    if (staged) {
      var clean = false, needRestart = false, streak = 0;   // لا اعتماد إلا بعد فحصين متتاليين متطابقين تماماً (سجل ظهر في فحص ثم حُذف لا يبقى شبحاً)
      for (var round = 0; round < 6 && !clean && !needRestart; round++) {
        var cmp = await manifestCompare(uid, t, info, true);
        if (cmp.stop) return { ok: false, code: whyStop(cmp.stop), resumable: true }; if (cmp.err) return { ok: false, code: cmp.err.code || 'error' };
        if (!cmp.gone.length && !cmp.need.length) { if (++streak >= 2) clean = true; continue; }
        streak = 0;
        ctx.msg && ctx.msg('تحقق من التطابق · ' + t);
        var sd = await stageDiff(uid, t, info, cmp);
        if (sd.stop) return { ok: false, code: whyStop(sd.stop), resumable: true }; if (sd.storage) return { ok: false, code: 'storage' };
        if (sd.fullVerify) needRestart = true;
      }
      if (!clean) {
        if (attempt < 1) { attempt++; await stgClear(uid, t); st = newPager(info); count = 0; maxTs = null; seq0 = await feedHead(uid, t); var sv3 = await saveMeta(name, Object.assign({}, base, { job: { kind: 'full', passId: passId, mode: st.mode, last: null, off: 0, count: 0, maxTs: null, stage: true, seq0: seq0 } })); if (!sv3.ok) return { ok: false, code: 'storage' }; continue pass; }
        return { ok: false, code: 'changed_during' };   // السجلات تتغير أثناء التنزيل بلا استقرار: لا اعتماد ولا ادّعاء اكتمال
      }
    }
    break;
    }
    var nm = { complete: true, pk: pk, count: count, lastOk: Date.now(), lastFull: Date.now(), lastManifest: Date.now(), cursor: maxTs, seq: seq0, ver: (m0.ver || 0) + 1, job: null };
    if (staged) { var fin0 = await getAllByPrefix('stg', uid + SEP + t + SEP); if (fin0) nm.count = count = fin0.filter(function (e) { return !e.v.del; }).length; if (!(await commitTable(uid, t, true, nm))) return { ok: false, code: 'storage' }; }
    else { await clearOld(uid, t, passId); var sv2 = await saveMeta(name, nm); if (!sv2.ok) return { ok: false, code: 'storage' }; S.mem.delete(uid + SEP + t); S.mem.delete(uid + SEP + 'latest_inspections'); }
    return { ok: true, rows: count, full: true };
  }

  async function manifest(uid, t, info) {   // [pk(, ver)] لكل صفوف الجدول: بضع بايتات للصف
    var cols = [info.pk].concat(info.ver ? [info.ver] : []), out = new Map(), st = newPager(info);
    for (;;) {
      var pg = await pagePull(uid, t, info, cols, st);
      if (stopped(pg)) return { stop: pg };
      if (pg.ok !== true || !Array.isArray(pg.rows)) return { err: pg };
      pg.rows.forEach(function (r) { out.set(String(r[info.pk]), info.ver ? String(r[info.ver]) : ''); });
      if (pg.rows.length < (pg.eff || PAGE)) break;
    }
    return { map: out };
  }

  // مقارنة الفهرس بما على الجهاز (rows + المُجهَّز في stg)
  async function manifestCompare(uid, t, info, stagedOnly) {   // stagedOnly: تمرير كامل — المقارنة بما جُهّز فقط (لا بالنسخة القديمة المعروضة)
    var pk = info.pk, mf = await manifest(uid, t, info);
    if (mf.stop) return { stop: mf.stop }; if (mf.err) return { err: mf.err };
    var local = await getAllByPrefix('rows', uid + SEP + t + SEP), st = await getAllByPrefix('stg', uid + SEP + t + SEP);
    if (!local || !st) return { err: { code: 'storage' } };
    var have = new Map(); if (!stagedOnly) local.forEach(function (e) { have.set(String(e.v.r[pk]), info.ver ? String(e.v.r[info.ver]) : ''); });
    st.forEach(function (e) { var id = e.k.slice((uid + SEP + t + SEP).length); if (e.v.del) have.delete(id); else have.set(id, info.ver ? String(e.v.r[info.ver]) : ''); });
    var gone = [], need = [];
    have.forEach(function (v, id) { if (!mf.map.has(id)) gone.push(id); });
    mf.map.forEach(function (v, id) { if (!have.has(id) || (info.ver && have.get(id) !== v)) need.push(id); });
    return { gone: gone, need: need };
  }
  // يُجهّز الفروق (حذف + إعادة جلب بالمعرّف) في stg. يرجع { fullVerify } إن لزم تمرير كامل
  async function stageDiff(uid, t, info, cmp) {
    var pk = info.pk, changed = 0, removed = 0, fullVerify = false;
    var gone = cmp.gone;
    if (gone.length) {   // لا نحذف بناءً على الفهرس وحده (قد يتخطى الترقيمُ صفاً سليماً): نؤكّد بالمعرّف
      if (gone.length > 40) return { changed: 0, removed: 0, fullVerify: true };
      var really = [];
      for (var gi = 0; gi < gone.length; gi++) {
        var chk1 = await readPage(uid, t, null, [{ c: pk, o: 'eq', v: gone[gi] }], [], 1, 0);
        if (stopped(chk1)) return { stop: chk1 };
        if (chk1.ok !== true) return { changed: 0, removed: 0, fullVerify: true };
        if (chk1.rows.length) { var wk = await stgPut(uid, t, pk, chk1.rows); if (!wk.ok) return { storage: true }; changed++; } else really.push(gone[gi]);
      }
      if (really.length) { removed = really.length; var wd = await stgDel(uid, t, really); if (!wd.ok) return { storage: true }; }
    }
    if (cmp.need.length) {
      if (cmp.need.length <= 40) {
        for (var i = 0; i < cmp.need.length && !fullVerify; i++) {
          var one = await readPage(uid, t, null, [{ c: pk, o: 'eq', v: cmp.need[i] }], [], 1, 0);
          if (stopped(one)) return { stop: one };
          if (one.ok === true) { if (one.rows.length) { var wp = await stgPut(uid, t, pk, one.rows); if (!wp.ok) return { storage: true }; changed++; } }
          else fullVerify = true;   // الجدول لا يقبل الترشيح بالمعرّف: تمرير كامل
        }
      } else fullVerify = true;
    }
    return { changed: changed, removed: removed, fullVerify: fullVerify };
  }

  // تغذية التغييرات من الخادم (SQL84): إضافة/تعديل/حذف بدقة، بلا مسح للفهرس
  async function feedPass(uid, t, m, ctx, mode) {
    var info = TI[t], name = 't:' + t, pk = info.pk, changed = 0, removed = 0, delKeys = [];
    var job = m.job && m.job.kind === 'feed' ? m.job : null, after = job ? job.after : Math.max(0, m.seq - FEED_OVERLAP), head = m.seq;
    if (job) { changed = job.changed || 0; removed = job.removed || 0; } else await stgClear(uid, t);
    var base = Object.assign({}, m, { job: null });
    for (;;) {
      var r = await csCallR('app_change_feed', { p_table: t, p_after: after, p_limit: FEED_PAGE });
      if (stopped(r)) return { ok: false, code: whyStop(r) };
      if (r.ok !== true) return { fallback: true, code: r.code };
      if (r.reset) { S.mem.delete(uid + SEP + t); return fullPass(uid, t, Object.assign({}, m, { job: null }), ctx); }
      if (r.upserts && r.upserts.length) { var w1 = await stgPut(uid, t, pk, r.upserts); if (!w1.ok) return { ok: false, code: 'storage' }; changed += r.upserts.length; }
      if (r.deletes && r.deletes.length) { var w2 = await stgDel(uid, t, r.deletes); if (!w2.ok) return { ok: false, code: 'storage' }; removed += r.deletes.length; try { r.deletes.forEach(function (d) { delKeys.push(String(d && typeof d === 'object' ? (d.id != null ? d.id : d.pk) : d)); }); } catch (e) {} }
      head = r.max_seq != null ? r.max_seq : head;
      if (!r.has_more) break;
      after = r.max_seq;
      var sv = await saveMeta(name, Object.assign({}, base, { job: { kind: 'feed', after: after, changed: changed, removed: removed } })); if (!sv.ok) return { ok: false, code: 'storage' };
    }
    var nm = Object.assign({}, base, { lastOk: Date.now(), seq: head, ver: (m.ver || 0) + 1, job: null });
    if ((Date.now() - (m.lastManifest || 0)) > FULL_VERIFY_MS) {   // شبكة أمان أسبوعية: فهرس المعرّفات فقط
      var cmp = await manifestCompare(uid, t, info);
      if (cmp.stop) return { ok: false, code: whyStop(cmp.stop) }; if (cmp.err) return { ok: false, code: cmp.err.code || 'error' };
      var sd = await stageDiff(uid, t, info, cmp);
      if (sd.stop) return { ok: false, code: whyStop(sd.stop) }; if (sd.storage) return { ok: false, code: 'storage' };
      if (sd.fullVerify) return fullPass(uid, t, Object.assign({}, m, { job: null }), ctx);
      changed += sd.changed; removed += sd.removed; nm.lastManifest = Date.now();
    }
    var after2 = await getAllByPrefix('rows', uid + SEP + t + SEP); nm.count = after2 ? after2.length : m.count;   // تقريبي قبل التطبيق؛ يُصحَّح بعده
    if (!(await commitTable(uid, t, false, nm))) return { ok: false, code: 'storage' };
    var fin = await getAllByPrefix('rows', uid + SEP + t + SEP); if (fin) { nm.count = fin.length; await saveMeta(name, nm); }
    if (delKeys.length) { try { if (typeof window.docqPurgeIds === 'function') window.docqPurgeIds(t, delKeys, []); } catch (e) {} }   // كاش الأرشيف (مذكرات/استمارات) مستقل عن النسخة المحلية: يُنظَّف مما وصل من حذف الخادم
    return { ok: true, rows: nm.count, changed: changed, removed: removed, feed: true };
  }

  async function deltaPass(uid, t, m, ctx, mode) {
    var info = TI[t], name = 't:' + t, pk = info.pk, changed = 0, removed = 0, cursor = m.cursor, adoptSeq;
    // (0) تغذية التغييرات إن وُجدت
    if (!S.feedNo) {
      if (m.seq != null) { var fr = await feedPass(uid, t, m, ctx, mode); if (!fr.fallback) return fr; S.feedNo = true; }
      else {
        var h = await feedHead(uid, t);
        if (h !== undefined) { if (!info.ver) return fullPass(uid, t, Object.assign({}, m, { job: null }), ctx); adoptSeq = h; }   // نسخة سابقة بلا خط أساس: جدول بلا updated_at يُعاد مرة واحدة ليبدأ من خط أساس صحيح
      }
    }
    var manual = mode === 'update', manifestDue = true;   // بلا تغذية: فهرس المعرّفات يُفحص كل مرة (يومياً أيضاً) لاكتشاف الحذف والإضافة
    var smallFull = !info.since && !info.byId;   // بلا مرشّح معرّف ولا وقت: يُقرأ كاملاً
    if (smallFull || (!info.since && !info.ver && !info.big && (m.count || 0) <= SMALL_FULL)) return fullPass(uid, t, Object.assign({}, m, { job: null }), ctx);
    await stgClear(uid, t);
    // (1) الجديد بعمود الوقت
    if (info.since && cursor != null) {
      var off = 0, maxTs = cursor;
      for (;;) {
        var pg = await readPage(uid, t, null, [{ c: info.since, o: 'gte', v: String(cursor) }], [{ c: info.since, d: 'asc' }], limOf(t), off);
        if (stopped(pg)) return { ok: false, code: whyStop(pg) };
        if (pg.ok !== true || !Array.isArray(pg.rows)) return { ok: false, code: pg.code || 'error' };
        if (pg.rows.length) { var w = await stgPut(uid, t, pk, pg.rows); if (!w.ok) return { ok: false, code: 'storage' }; changed += pg.rows.length; pg.rows.forEach(function (r) { if (r[info.since] != null) maxTs = maxStr(maxTs, r[info.since]); }); }
        if (pg.rows.length < (pg.eff || PAGE)) break; off += pg.rows.length;
      }
      cursor = maxTs;
    }
    // (2) الفهرس: المحذوف + المعدَّل (بعمود نسخة) + الجديد
    var cmp = await manifestCompare(uid, t, info);
    if (cmp.stop) return { ok: false, code: whyStop(cmp.stop) }; if (cmp.err) return { ok: false, code: cmp.err.code || 'error' };
    var sd = await stageDiff(uid, t, info, cmp);
    if (sd.stop) return { ok: false, code: whyStop(sd.stop) }; if (sd.storage) return { ok: false, code: 'storage' };
    var fullVerify = sd.fullVerify; changed += sd.changed; removed += sd.removed;
    if (!info.ver && manual && (Date.now() - (m.lastFull || 0)) > FULL_VERIFY_MS) fullVerify = true;   // لا عمود نسخة ولا تغذية: تعديل السجل القديم لا يظهر إلا بتمرير كامل (يدوياً كل 7 أيام)
    if (fullVerify) return fullPass(uid, t, Object.assign({}, m, { job: null }), ctx);
    var nm = Object.assign({}, m, { lastOk: Date.now(), cursor: cursor, ver: (m.ver || 0) + 1, job: null, lastManifest: Date.now() }); if (adoptSeq !== undefined) nm.seq = adoptSeq;
    if (!(await commitTable(uid, t, false, nm))) return { ok: false, code: 'storage' };
    var after = await getAllByPrefix('rows', uid + SEP + t + SEP); nm.count = after ? after.length : m.count; await saveMeta(name, nm);
    return { ok: true, rows: nm.count, changed: changed, removed: removed };
  }

  // العرض latest_inspections: يُشتق محلياً من inspections؛ نتحقق من مطابقة الاشتقاق لمعرّفات العرض الحقيقي (عمود واحد) قبل اعتماده
  async function syncDerived(t, mode, ctx) {
    var uid = ctx.uid, base = TI[t].derived, bm = S.meta['t:' + base];
    if (!bm || !bm.complete) return { ok: false, code: 'needs_base' };
    var rows = await getAllByPrefix('rows', uid + SEP + base + SEP); if (!rows) return { ok: false, code: 'storage' };
    var der = deriveLatest(rows.map(function (e) { return e.v.r; })), ids = new Set(der.map(function (r) { return String(r.id); }));
    var real = new Set(), off = 0;
    for (;;) {
      var pg = await readPage(uid, t, ['id'], [], [{ c: 'created_at', d: 'asc' }], limOf(t), off);
      if (stopped(pg)) return { ok: false, code: whyStop(pg) };
      if (pg.ok !== true) return { ok: false, code: pg.code || 'error', forbidden: pg.code === 'forbidden' };
      pg.rows.forEach(function (r) { real.add(String(r.id)); });
      if (pg.rows.length < (pg.eff || PAGE)) break; off += pg.rows.length;
    }
    var one = await readPage(uid, t, null, [], [{ c: 'created_at', d: 'asc' }], 1, 0), vcols = (one.ok === true && one.rows && one.rows[0]) ? Object.keys(one.rows[0]) : ((S.meta['t:' + t] || {}).cols || null);
    var same = real.size === ids.size; if (same) real.forEach(function (id) { if (!ids.has(id)) same = false; });
    var svd = await saveMeta('t:' + t, { complete: true, derived: true, derivedOk: same, cols: vcols, count: der.length, serverCount: real.size, pk: 'id', lastOk: Date.now(), ver: ((S.meta['t:' + t] || {}).ver || 0) + 1 });
    S.mem.delete(uid + SEP + t);
    if (!svd.ok) return { ok: false, code: 'storage' };
    return same ? { ok: true, rows: der.length } : { ok: false, code: 'view_mismatch' };
  }

  /* ---------- RPC: تسجيل وقراءة ---------- */
  function rpcKey(uid, name, args) {
    var a = Object.assign({}, args || {}); delete a.p_token;
    var spec = RPC_READS[name]; if (spec && spec.tol) delete a.p_from;
    var s = stable(a); return uid + SEP + name + SEP + (s.length > 120 ? 'h' + hash(s) + s.length : s);
  }
  function dayDiff(a, b) { var x = Date.parse(a), y = Date.parse(b); return isNaN(x) || isNaN(y) ? 1e9 : Math.abs(x - y) / 86400e3; }
  // قبل الشبكة: يرجع كائن ردّ مخزّن أو null
  function rpcFirst(name, args, withMeta) { return (S.loading || Promise.resolve()).then(function () { return rpcFirst2(name, args, withMeta); }, function () { return null; }); }
  /* فهارس يحتاجها قسم بعينه: تُنزَّل مع القسم نفسه، فيعمل أرشيف الكشوف (تصفّح خط ← تاريخ) بلا اختيار قسم «الفهارس» */
  var RPC_OWNER = { app_visual_archive_index: 'visual', app_line_names: 'visual', app_op_marks: 'visual', app_lines_info_read: 'visual', app_departure_index: 'dep' };
  function rpcSelected(name) { var o = RPC_OWNER[name]; return selected('index') || (name === 'app_tower_locations' && selected('gps')) || !!(o && selected(o)); }
  var NUMBERING_RPC = { app_tower_directory: 1, app_line_identity: 1 };
  function packRunning() { try { return typeof _lpkRun !== 'undefined' && !!_lpkRun; } catch (e) { return false; } }
  function rpcFirst2(name, args, withMeta) {
    if (NUMBERING_RPC[name] && packRunning()) return Promise.resolve(null);   // تنزيل حزمة خط: الترقيم والهوية من الخادم مباشرة، لا من كاش قد يكون قديماً
    var spec = RPC_READS[name]; if (!spec || !S.uid || S.uid !== uidNow() || S.purging || !S.meta['ready'] || !rpcSelected(name)) return Promise.resolve(null);
    var key = rpcKey(S.uid, name, args);
    return getOne('rpc', key).then(function (e) {
      if (!e || !e.r) return null;
      if (e.at < S.lastWriteAt) return null;             // كتابة بعد التخزين ⇒ الشبكة أولاً
      if (spec.tol && args && args.p_from && dayDiff(e.pf, args.p_from) > spec.tol) return null;
      return withMeta ? { response: e.r, at: e.at } : e.r;
    });
  }
  function rpcSave(name, args, json) {
    var spec = RPC_READS[name]; if (!spec || !S.uid || S.uid !== uidNow() || !json || json.ok !== true) return;
    if (!S.meta['ready'] && !S.running) return;
    var key = rpcKey(S.uid, name, args), a = Object.assign({}, args || {}); delete a.p_token;
    putOne('rpc', key, { r: json, at: Date.now(), a: a, n: name, pf: a.p_from || null });
  }
  function rpcFallback(name, args) {   // الشبكة فشلت: آخر ردّ محفوظ لنفس الدالة والوسائط (أو الأقرب في p_from)
    if (NUMBERING_RPC[name] && packRunning()) return Promise.resolve(null);
    var spec = RPC_READS[name]; if (!spec || !S.uid || S.uid !== uidNow() || !S.meta['ready']) return Promise.resolve(null);
    return getOne('rpc', rpcKey(S.uid, name, args)).then(function (e) { return e && e.r ? e.r : null; });
  }
  function rpcWrote(name) { if (RPC_WRITE_RE.test(name) && !RPC_READS[name]) bump(); }

  async function syncRpc(ctx, owner) {   // owner: قسم بعينه (visual/dep) ينزّل فهارسه فقط؛ بدونه: قسم الفهارس ينزّل الباقي ويترك ما يملكه قسم مختار
    var uid = ctx.uid, list = (await getAllByPrefix('rpc', uid + SEP)) || [], done = 0, fail = 0;
    var seeds = [['app_lines_info_read', {}], ['app_line_names', {}], ['app_home_layout_get', {}], ['app_gps_reference_points', {}], ['app_op_marks', { p_line_name: null }], ['app_departure_index', {}]];
    var d = new Date(Date.now() - 0); d.setMonth(d.getMonth() - 6); seeds.push(['app_visual_archive_index', { p_from: d.toISOString().split('T')[0] }]);
    var names = []; try { names = (typeof lineCatalogNames === 'function' ? lineCatalogNames() : []).filter(function (l) { return typeof getLineTowers !== 'function' || getLineTowers(l).length > 0; }); } catch (e) {}
    names.forEach(function (l) { seeds.push(['app_tower_directory', { p_line_name: l }]); seeds.push(['app_line_identity', { p_line_name: l }]); seeds.push(['app_tower_locations', { p_line_names: [l] }]); });
    if (names.length) seeds.push(['app_tower_locations', { p_line_names: names }]);
    seeds.push(['app_tower_locations', { p_line_names: null }]);
    var all = new Map(); list.forEach(function (e) { if (e.v && e.v.n && e.v.a) all.set(rpcKey(uid, e.v.n, e.v.a), [e.v.n, e.v.a]); });
    seeds.forEach(function (s) { all.set(rpcKey(uid, s[0], s[1]), s); });
    function mine(name) { var o = RPC_OWNER[name]; return owner ? o === owner : !(o && selected(o)); }
    Array.from(all.keys()).forEach(function (k) { if (!mine(all.get(k)[0])) all.delete(k); });
    var items = Array.from(all.values()), i = 0, failedNames = [], netStreak = 0;
    for (; i < items.length; i++) {
      if (S.cancel || uid !== uidNow()) return { ok: false, code: S.cancel ? 'cancel' : 'session', done: done };
      ctx.onRows && ctx.onRows('rpc', i + 1, items.length);
      var r = await csCallR(items[i][0], items[i][1], { timeout: 40000, __lc: 1 });
      if (r && r.stale) return { ok: false, code: 'session' };
      if (r && r.net) { if (navigator.onLine === false || ++netStreak >= 3) return { ok: false, code: 'network', done: done }; fail++; failedNames.push(items[i][0]); continue; }   // فهرس واحد منقطع لا يوقف بقية الفهارس
      netStreak = 0;
      if (r && r.ok === true) done++; else if (r && r.code === 'forbidden') done++; else { fail++; failedNames.push(items[i][0]); }
    }
    return fail ? { ok: false, code: 'index_partial', done: done, failed: fail, failedNames: failedNames, total: items.length } : { ok: true, done: done, failed: 0 };
  }

  /* ---------- الأقسام ---------- */
  async function runSection(sec, mode, ctx) {
    var uid = ctx.uid;
    if (sec.kind === 'tables') {
      var res = { tables: {}, ok: true, forbidden: 0, failed: [] };
      for (var i = 0; i < sec.tables.length; i++) {
        if (S.cancel) { res.ok = false; res.code = 'cancel'; return res; }
        var t = sec.tables[i]; ctx.msg(sec.label + ' · ' + t);
        var r = await syncTable(t, mode, ctx);
        res.tables[t] = r;
        if (r.ok) continue;
        if (r.forbidden) { res.forbidden++; dropForbidden([t]); continue; }
        if (res.ok) res.code = r.code; res.ok = false; res.failed.push(t);   // يُحفظ سبب أول فشل
        if (r.code === 'network' || r.code === 'session' || r.code === 'cancel' || r.code === 'storage') return res;   // فشل التخزين: لا نتابع (ولا نشتق عرضاً من نسخة قديمة)
      }
      if (res.forbidden === sec.tables.length) { res.ok = true; res.allForbidden = true; }
      if (res.ok && !res.allForbidden && Object.keys(RPC_OWNER).some(function (n) { return RPC_OWNER[n] === sec.id; })) {   // فهارس هذا القسم (أرشيف الكشوف/المغادرات)
        ctx.msg(sec.label + ' · الفهارس'); var rr = await syncRpc(ctx, sec.id);
        if (!rr.ok) { res.ok = false; res.code = rr.code; res.failed = (rr.failedNames || []).slice(); res.rpc = rr; }
      }
      return res;
    }
    if (sec.kind === 'rpc') { ctx.msg(sec.label); var r2 = await syncRpc(ctx); return r2; }
    if (sec.kind === 'packs') return runPacks(mode, ctx);
    if (sec.kind === 'gps') return runGps(ctx);
    return { ok: false, code: 'unknown' };
  }
  async function packOnce(line) {   // حزمة خط واحد: ننتظر انتهاء حزمة تعمل من شاشة أخرى، ونعيد المحاولة مرة عند فشل عابر
    var r = null;
    for (var a = 0; a < 2; a++) {
      for (var w = 0; w < 30 && !S.cancel; w++) { var busy = false; try { busy = typeof _lpkRun !== 'undefined' && !!_lpkRun; } catch (e) {} if (!busy) break; await sleep(2000); }
      r = await lpkDownload(line);
      if (r && r.ok) return r;
      if (!r || S.cancel || navigator.onLine === false || ['read', 'network', 'verify', 'busy', 'numbering_unavailable'].indexOf(r.code) < 0) return r;
      await sleep(2500);
    }
    return r;
  }
  /* ---------- تشخيص دليل الأبراج (قراءة فقط): خادم مباشر مقابل الكاش مقابل تكوين التطبيق ---------- */
  function sameSet(a, b) { if (a.length !== b.length) return false; var x = {}; a.forEach(function (k) { x[k] = 1; }); return b.every(function (k) { return x[k]; }); }
  function sumDir(r) {
    if (!r || r.ok !== true || !Array.isArray(r.towers)) return { ok: false, code: safeCode(r && r.code) || 'bad_response' };
    var ret = 0, noId = 0, noNum = 0, act = {};
    r.towers.forEach(function (t) { if (!t) return; if (t.retired) ret++; if (!t.tower_id) noId++; if (t.number == null) noNum++; if (t.tower_id && !t.retired && t.number != null) act[String(t.number)] = 1; });
    return { ok: true, rev: Number(r.topology_rev) || 0, total: r.towers.length, retired: ret, noId: noId, noNum: noNum, nums: Object.keys(act) };
  }
  function sumIdent(r) { if (!r || r.ok !== true || !r.towers || typeof r.towers !== 'object') return { ok: false, code: safeCode(r && r.code) || 'bad_response' }; return { ok: true, rev: Number(r.topology_rev) || 0, nums: Object.keys(r.towers).map(String) }; }
  async function diagLine(line) {
    var uid = S.uid, args = { p_line_name: line }, cfg = []; try { cfg = (getLineTowers(line) || []).map(function (t) { return String(t.num); }); } catch (e) {}
    var cd = await getOne('rpc', rpcKey(uid, 'app_tower_directory', args)), ci = await getOne('rpc', rpcKey(uid, 'app_line_identity', args));
    var cached = cd && cd.r ? { dir: sumDir(cd.r), ident: ci && ci.r ? sumIdent(ci.r) : null, at: cd.at } : null;
    var ld = await csCall('app_tower_directory', args, { __lc: 1, __nosave: 1, timeout: 40000 }), li = await csCall('app_line_identity', args, { __lc: 1, __nosave: 1, timeout: 40000 });
    var L = sumDir(ld), I = sumIdent(li), out = { line: line, cfg: cfg.length, at: Date.now(), cached: cached ? { total: cached.dir.total, active: (cached.dir.nums || []).length, ident: cached.ident && cached.ident.nums ? cached.ident.nums.length : null, rev: cached.dir.rev, at: cached.at } : null };
    if (!L.ok || !I.ok) { out.verdict = 'live_read_failed'; out.live = { dirCode: L.ok ? null : L.code, identCode: I.ok ? null : I.code }; return out; }
    var miss = cfg.filter(function (n) { return L.nums.indexOf(n) < 0; }), extra = L.nums.filter(function (n) { return cfg.indexOf(n) < 0; });
    out.live = { total: L.total, active: L.nums.length, retired: L.retired, noId: L.noId, noNum: L.noNum, ident: I.nums.length, revDir: L.rev, revIdent: I.rev, identMatchesDir: sameSet(L.nums, I.nums) };
    out.missingInLive = miss.length; out.missingSample = miss.slice(0, 12); out.extraInLive = extra.length; out.extraSample = extra.slice(0, 12);
    var liveComplete = !miss.length && !extra.length && out.live.identMatchesDir && L.rev === I.rev;
    var cacheDiffers = !!(cached && !sameSet(cached.dir.nums || [], L.nums));
    out.cacheDiffers = cacheDiffers;
    out.verdict = liveComplete ? (cacheDiffers ? 'stale_cache' : 'live_matches') : 'server_partial';
    return out;
  }
  async function diagLines(lines) {
    var res = [], rd = S.meta['ready'] || {};
    for (var i = 0; i < lines.length && !S.cancel; i++) { try { res.push(await diagLine(lines[i])); } catch (e) { res.push({ line: lines[i], verdict: 'error' }); } if (S.cancel) break; }
    rd = S.meta['ready'] || {}; rd.diagLines = res; rd.diagAt = Date.now(); await saveMeta('ready', rd); emit(); return res;
  }
  function tableFails(tabs) { var o = []; Object.keys(tabs || {}).forEach(function (t) { var r = tabs[t]; if (r && !r.ok && !r.forbidden) o.push({ t: t, code: safeCode(r.code || 'error') }); }); return o; }
  async function runPacks(mode, ctx) {
    var uid = ctx.uid;
    try { await featLoadModule('lpg'); } catch (e) { return { ok: false, code: 'read' }; }
    if (!ctx.lineConfigOk) return { ok: false, code: 'line_config' };
    var names = []; try { names = lineCatalogNames().filter(function (l) { return getLineTowers(l).length > 0; }); } catch (e) {}
    if (!names.length) return { ok: false, code: 'no_lines' };
    var packsMeta = { at: {} }, failed = [], done = 0, pdet = [], packNet = 0;
    for (var i = 0; i < names.length; i++) {
      if (S.cancel || uid !== uidNow()) return { ok: false, code: S.cancel ? 'cancel' : 'session', done: done };
      var line = names[i];
      ctx.msg('حالة الأبراج ' + (i + 1) + ' من ' + names.length + ' · ' + line);
      var r = await packOnce(line);
      if (r && r.ok && r.pack && !r.pack.stale) { packsMeta.at[line] = Date.now(); done++; }
      else {
        if (r && r.code === 'network' && (navigator.onLine === false || ++packNet >= 3)) return { ok: false, code: 'network', done: done };
        failed.push(line); var fl = (typeof _lpkFail === 'object' && _lpkFail && _lpkFail[line]) || {}, cd = (r && r.code) || fl.code || 'unknown';
        pdet.push({ line: line, code: cd, label: (typeof LPK_ERR === 'object' && LPK_ERR && LPK_ERR[cd]) || null, why: fl.why || null });
      }
    }
    await saveMeta('packs', packsMeta);
    return { ok: !failed.length, done: done, failed: failed, total: names.length, code: failed.length ? 'partial' : undefined, packFail: pdet };
  }
  async function runGps(ctx) {
    if (!selected('index')) {
      var loc = await csCallR('app_tower_locations', { p_line_names: null }, { timeout: 40000, __lc: 1 });
      if (!(loc && loc.ok && loc.complete)) return { ok: false, code: loc && loc.code || 'index_partial', message: 'تعذّر تنزيل مواقع الأبراج المسجّلة' };
    }
    try { await Promise.all([featLoadModule('gpsx'), featLoadModule('omap')]); } catch (e) {}
    if (typeof root.gpsxPrepareOffline !== 'function') return { ok: false, code: 'gps_missing' };
    var g = await root.gpsxPrepareOffline(function (m) { ctx.msg('GPS · ' + m); });
    if (!(g && g.ok)) return { ok: false, code: g && g.code || 'gps', stage: g && g.stage || null, message: g && g.message, detail: g && g.detail || null };
    if (!g.basemap || g.mapIssue) return { ok: false, code: 'map_missing', stage: 'basemap', files: g.files, points: g.points, message: g.mapIssue || 'خريطة الأساس غير محمّلة', detail: g.mapDetail || null };   // النقاط نُزّلت لكن بلا خلفية الخريطة: نقص ظاهر وليس اكتمالاً
    return { ok: true, files: g.files, points: g.points, basemap: g.basemap };
  }

  /* ---------- التشغيل (تنزيل / تحديث) مع الاستئناف ---------- */
  async function run(mode, opts) {
    opts = opts || {};
    var uid = uidNow(); if (!uid || typeof csLiveEnabled !== 'function' || !csLiveEnabled()) return { ok: false, code: 'no_session' };
    if (S.running) return { ok: false, code: 'busy' };
    if (navigator.onLine === false) { S.msg = 'اتصل بالإنترنت حتى يبدأ التنزيل.'; emit(); return { ok: false, code: 'offline' }; }
    if (S.uid !== uid) await loadMeta(uid);
    S.running = { mode: mode, uid: uid, startedAt: Date.now() }; S.cancel = false; S.feedNo = false; S.msg = ''; S.runDiag = []; S.plim = {}; S.curSec = null; S.bgAt = null; emit();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    var ctx = { uid: uid, msg: function (m) { S.msg = m; emit(); }, onRows: function (t, n, tot) { S.prog = { t: t, n: n, tot: tot || null }; emit(); } };
    var summary = { mode: mode, startedAt: Date.now(), sections: {}, ok: true };
    var configChange = lineChangeMark(uid);
    var secs = SECTIONS.filter(function (s) { return selected(s.id); });
    try {
      ctx.lineConfigOk = await refreshLineConfiguration();
      if (!ctx.lineConfigOk) { summary.ok = false; summary.configFailed = true; }
      for (var i = 0; i < secs.length; i++) {
        if (S.cancel || uid !== uidNow()) { summary.ok = false; summary.cancelled = true; break; }
        var sec = secs[i], m = opts.auto && mode === 'update' ? 'light' : mode;
        if (m !== 'download' && sec.kind === 'tables' && !sec.tables.some(function (t) { return S.meta['t:' + t] && S.meta['t:' + t].complete; })) m = 'download';   // قسم لم يُنزَّل بعد: تنزيل كامل
        S.curSec = sec.id;
        var r = await runSection(sec, m, ctx);
        var reqs = r.ok ? null : (S.runDiag || []).filter(function (x) { return x.sec === sec.id; }).slice(-8).map(function (x) { var o = {}; REQ_KEYS.forEach(function (k) { if (x[k] != null) o[k] = x[k]; }); return o; });
        summary.sections[sec.id] = { ok: !!r.ok, code: safeCode(r.code || null), forbidden: !!r.allForbidden, failed: r.failed || r.failedNames || null, msg: r.message || null, stage: r.stage || null, det: r.packFail || r.detail || (r.tables ? tableFails(r.tables) : null), reqs: reqs, at: Date.now() };
        if (!r.ok) { summary.ok = false; if (r.code === 'network' || r.code === 'session') break; }
      }
    } catch (e) { summary.ok = false; summary.err = String(e && e.message || e); }
    var okAll = summary.ok && !S.cancel && uid === uidNow();
    if (uid === uidNow()) {
      var prev = S.meta['ready'] || {};
      var anyOk = Object.keys(summary.sections).some(function (k) { return summary.sections[k].ok && !summary.sections[k].forbidden; });
      var rd = Object.assign({}, prev, { at: prev.at || (anyOk ? Date.now() : null), lastTry: Date.now(), sections: Object.assign({}, prev.sections || {}) });
      Object.keys(summary.sections).forEach(function (k) { var s = summary.sections[k]; rd.sections[k] = Object.assign({}, rd.sections[k], { lastTry: s.at, ok: s.ok, code: s.code, forbidden: s.forbidden, failed: s.failed, lastOk: s.ok ? s.at : (rd.sections[k] && rd.sections[k].lastOk) || null }); });
      rd.limits = Object.keys(TI).filter(function (t) { var m = S.meta['t:' + t]; return m && m.complete && !TI[t].derived && !TI[t].verSure && m.seq == null; });
      rd.details = Object.assign({}, prev.details || {}); Object.keys(summary.sections).forEach(function (k) { delete rd.details[k]; var x = summary.sections[k]; if (!x.ok) rd.details[k] = { code: x.code, msg: x.msg, stage: x.stage, det: x.det, reqs: x.reqs, failed: x.failed }; });
      rd.lastTry = Date.now(); rd.partial = !okAll && !!(rd.at || anyOk); if (anyOk) rd.lastAnyOk = Date.now();
      if (okAll) { rd.okAt = Date.now(); rd.okDay = baghdadDay(); rd.gaps = []; rd.lineChange = configChange; }
      else {
        rd.gaps = Object.keys(summary.sections).filter(function (k) { return !summary.sections[k].ok; });
        if (summary.configFailed && rd.gaps.indexOf('lines') < 0) rd.gaps.push('line_config');
      }
      var svr = await saveMeta('ready', rd); if (!svr.ok) { okAll = false; summary.ok = false; summary.storageFail = true; }
      if (Object.keys(summary.sections).some(function (k) { return summary.sections[k].code === 'storage'; })) summary.storageFail = true;   // لا نجاح بلا سجل نجاح محفوظ فعلاً
      Object.keys(S.dirty).forEach(function (t) { if (okAll) S.dirty[t] = false; });
    }
    try { if (navigator.storage && navigator.storage.estimate && uid === uidNow()) { var est = await navigator.storage.estimate(); var rd2 = S.meta['ready']; if (rd2) { rd2.storage = { usage: est.usage || 0, quota: est.quota || 0 }; await saveMeta('ready', rd2); } } } catch (e) {}
    S.running = null; S.prog = null; S.curSec = null; S.lastRun = summary;
    S.msg = summary.storageFail ? 'تعذّر الحفظ على الجهاز (مساحة أو تخزين المتصفح). لم يُسجَّل نجاح؛ آخر نسخة سليمة ما زالت تعمل.' : S.cancel ? 'توقف التنزيل. ما حُفظ يبقى على الجهاز ويُكمل من موضعه.' : okAll ? (mode === 'download' ? 'اكتمل التنزيل. صارت البيانات على الجهاز.' : 'اكتمل تحديث النسخة المحلية.') : summary.configFailed ? 'تعذّر تحديث قائمة الخطوط والأبراج من الخادم. يمكنك إعادة المحاولة.' : 'لم يكتمل بالكامل — راجع الأقسام الناقصة. يُستأنف من موضع التوقف.';
    emit();
    return { ok: okAll, summary: summary };
  }

  /* ---------- التحديث اليومي ---------- */
  function lineChangeMark(uid) {
    try { return localStorage.getItem('lcopy_line_change_' + uid) || ''; } catch (e) { return ''; }
  }
  function lineConfigChanged() {
    var uid = uidNow(); if (!uid) return;
    try { localStorage.setItem('lcopy_line_change_' + uid, String(Date.now())); } catch (e) {}
    maybeAuto();
  }
  function dueToday() {
    var rd = S.meta['ready']; if (!rd || !rd.at || !autoOn()) return false;
    if (rd.okDay === baghdadDay() && (rd.lineChange || '') === lineChangeMark(S.uid)) return false;
    if (rd.lastTry && Date.now() - rd.lastTry < RETRY_MS && rd.gaps && rd.gaps.length) return false;
    return true;
  }
  var autoTimer = null;
  function maybeAuto(why) {
    try {
      if (S.running || !uidNow() || navigator.onLine === false || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
      if (!dueToday()) return;
      clearTimeout(autoTimer);
      autoTimer = setTimeout(function () { if (!S.running && dueToday() && navigator.onLine !== false) run('update', { auto: true }); }, 4000);   // خلفية: المستخدم يتصفح النسخة المحلية أثناءها
    } catch (e) {}
  }

  /* ---------- الجلسة والعزل ---------- */
  function onLogin(uid) {   // دخول/استعادة جلسة: احذف نسخ الحسابات الأخرى؛ نسخة الحساب نفسه تبقى
    uid = String(uid); S.booting = null;
    if (S.uid && S.uid !== uid) { S.meta = {}; S.mem.clear(); S.dirty = {}; }
    S.uid = uid;
    S.loading = open().then(function (db) {
      if (!db) return null;
      return sweep(uid);
    }).then(function () { return loadMeta(uid); }).then(function () { S.uid = uid; S.mem.clear(); S.dirty = {}; S.loading = null; emit(); maybeAuto('login'); });
    return S.loading;
  }
  function sweep(keepUid) {
    return tx(['rows', 'meta', 'rpc', 'stg'], 'readwrite', function (t) {
      ['rows', 'meta', 'rpc', 'stg'].forEach(function (n) {
        var st = t.objectStore(n), rq = st.openKeyCursor();
        rq.onsuccess = function () { var c = rq.result; if (c) { var k = String(c.key); if (!keepUid || k.slice(0, k.indexOf(SEP)) !== String(keepUid)) st.delete(c.key); c.continue(); } };
      });
      return null;
    });
  }
  function purgeAccount(uid) {   // حساب مُعطّل: تُحذف نسخته
    S.purging = true;
    return tx(['rows', 'meta', 'rpc', 'stg'], 'readwrite', function (t) { ['rows', 'meta', 'rpc', 'stg'].forEach(function (n) { t.objectStore(n).delete(rangeOf(String(uid) + SEP)); }); return null; })
      .then(function () { if (S.uid === String(uid)) { S.meta = {}; S.mem.clear(); } S.purging = false; try { localStorage.removeItem('lcopy_sel_' + uid); localStorage.removeItem('lcopy_auto_' + uid); } catch (e) {} });
  }
  function onLogout() { S.booting = null; S.cancel = true; S.mem.clear(); S.dirty = {}; S.uid = null; S.meta = {}; S.msg = ''; clearTimeout(autoTimer); }   // البيانات تبقى مخزّنة لحسابها ولا تُقرأ بلا جلسة نفس الحساب
  function dropForbidden(tables) { (tables || []).forEach(function (t) { delRange('rows', S.uid + SEP + t + SEP); delRange('stg', S.uid + SEP + t + SEP); delRange('meta', S.uid + SEP + 't:' + t); delete S.meta['t:' + t]; S.mem.delete(S.uid + SEP + t); }); }
  function onRoleChange() {
    var uid = S.uid; if (!uid) return Promise.resolve(); var had = S.meta['ready'] && S.meta['ready'].at;
    S.cancel = true;
    return purgeAccount(uid).then(function () { return loadMeta(uid); }).then(function () {
      S.uid = uid; S.cancel = false;
      if (!had) { emit(); return; }
      return saveMeta('ready', { at: had, okDay: null, gaps: [], note: 'role_changed' }).then(function () { emit(); maybeAuto('role'); });   // صلاحية مختلفة: تُحذف النسخة القديمة ويبدأ تنزيل بالصلاحية الجديدة تلقائياً
    });
  }

  /* ---------- الواجهة ---------- */
  function pendingJobs() { return Object.keys(S.meta).filter(function (k) { return k.indexOf('t:') === 0 && S.meta[k].job && S.meta[k].complete; }); }
  function counts() {
    var n = 0; Object.keys(S.meta).forEach(function (k) { if (k.indexOf('t:') === 0 && S.meta[k].complete) n += S.meta[k].count || 0; }); return n;
  }
  var CODE_AR = { busy: 'مشغول بعملية أخرى', partial: 'بعض الخطوط لم تُنزَّل حالتها', bad_response: 'ردّ الخادم لم يُقرأ كاملاً', index_partial: 'بعض الفهارس لم تُجلب', gps_index: 'فهرس GPS', gps_files: 'ملفات GPS', gps_verify: 'بصمات ملفات GPS', gps_empty: 'فهرس GPS فارغ', gps_download: 'GPS', map_missing: 'خريطة الأساس', line_config: 'تعذّر تحديث قائمة الخطوط والأبراج من الخادم', network: 'انقطاع الاتصال', storage: 'تعذّر الحفظ على الجهاز', changed_during: 'تغيّرت السجلات أثناء التنزيل', view_mismatch: 'عرض الخادم أحدث', needs_base: 'ينتظر الجدول الأساس', session: 'تغيّرت الجلسة', cancel: 'أُوقف', server_error: 'خطأ من الخادم' };
  var VERD_AR = { stale_cache: 'دليل مخزّن قديم (الخادم المباشر مكتمل ومطابق)', server_partial: 'الخادم المباشر نفسه ناقص أو غير مطابق (هويات مهيأة جزئياً)', live_matches: 'المباشر مطابق ولا فرق مع الكاش', live_read_failed: 'تعذّرت القراءة المباشرة', error: 'خطأ' };
  var STAGE_AR = { body: 'ردّ الخادم (HTTP 200) لكن انقطع/تأخر وصول جسم الردّ', parse: 'وصل جسم ليس JSON سليماً', shape: 'JSON بشكل غير متوقع', fetch: 'لم يصل ردّ (مهلة أو شبكة)', headers: 'لم تصل ترويسة الردّ' };
  var GPS_STAGE_AR = { index: 'فهرس GPS (gps-data/index.json)', files: 'ملفات الخطوط (KMZ/KML)', verify: 'التحقق من بصمات الملفات', empty: 'الفهرس المنشور بلا نقاط', basemap: 'خريطة الأساس (PMTiles)' };
  function reqText(x) {
    var what = x.fn + (x.t ? ' · ' + x.t : '') + (x.line ? ' · ' + x.line : '') + (x.lim ? ' · صفحة ' + x.lim + (x.off ? ' من ' + x.off : '') : '');
    var why = x.http && x.http >= 400 ? 'رفض الخادم HTTP ' + x.http : (x.why === 'timeout' ? 'انتهت المهلة' + (x.ms ? ' بعد ' + Math.round(x.ms / 1000) + ' ث' : '') : x.why === 'offline' ? 'لا اتصال' : (STAGE_AR[x.stage] || x.code || '') + (x.stage === 'body' || x.stage === 'parse' ? (x.bytes ? ' · وصل ' + x.bytes + ' حرفاً' : ' · لم يصل شيء') + (x.ms ? ' · ' + Math.round(x.ms / 1000) + ' ث' : '') : ''));
    return what + ' — ' + why + (x.bg ? ' · التطبيق كان في الخلفية' : '') + (x.n > 1 ? ' ×' + x.n : '');
  }
  function whyHtml(id) {   // تفصيل سبب نقص قسم: الطلب الفاشل وسببه
    var rd = S.meta['ready'] || {}, d = rd.details && rd.details[id]; if (!d) return '';
    var L = [];
    if (id === 'gps') {
      L.push('<b>موضع الفشل:</b> ' + esc(GPS_STAGE_AR[d.stage] || 'غير محدد'));
      if (d.msg) L.push(esc(d.msg));
      if (d.det) { var g = d.det; if (g.http && !/HTTP/.test(d.msg || '')) L.push('HTTP ' + esc(g.http)); if (g.failedFiles && g.failedFiles.length) L.push('ملفات فاشلة (' + g.failedFiles.length + (g.total ? ' من ' + g.total : '') + '): ' + g.failedFiles.slice(0, 4).map(esc).join(' | ')); }
    } else if (id === 'lines' && d.det && d.det.length) {
      L.push('<button class="btn btn-secondary" data-lc-dglines style="margin:4px 0">تشخيص دليل الأبراج (قراءة فقط)</button>');
      if (rd.diagLines && rd.diagLines.length) rd.diagLines.slice(0, 40).forEach(function (x) { var v = VERD_AR[x.verdict] || x.verdict; L.push('<span dir="rtl" style="display:block"><b>' + esc(x.line) + '</b>: ' + esc(v) + ' — تكوين التطبيق ' + x.cfg + (x.live ? ' / خادم مباشر ' + (x.live.active != null ? x.live.active : '؟') + ' (هويات ' + (x.live.ident != null ? x.live.ident : '؟') + (x.live.noId ? '، بلا معرّف ' + x.live.noId : '') + ')' : '') + (x.cached ? ' / كاش ' + x.cached.active : ' / لا كاش') + (x.missingInLive ? ' — ناقص بالخادم ' + x.missingInLive + ' (مثلاً ' + esc((x.missingSample || []).slice(0, 8).join('، ')) + ')' : '') + (x.extraInLive ? ' — زائد بالخادم ' + x.extraInLive : '') + '</span>'); });
      L.push('<b>خطوط لم تُنزَّل حالتها (' + d.det.length + '):</b>');
      d.det.slice(0, 6).forEach(function (x) { L.push(esc(x.line) + ' — ' + esc(x.label || x.code) + (x.why ? ' (' + esc(x.why) + ')' : '')); });
    } else if (d.det && d.det.length && d.det[0].t) {
      L.push('<b>جداول فاشلة:</b> ' + d.det.map(function (x) { return esc(x.t) + ' (' + esc(x.code) + ')'; }).join('، '));
    }
    if (d.reqs && d.reqs.some(function (x) { return x.bg; })) L.push('⚠️ خرج التطبيق للخلفية أثناء التنزيل: iOS يوقف الصفحة فتنقطع الطلبات الجارية. ابقَ في التطبيق حتى ينتهي التنزيل ثم أعد المحاولة (يُستأنف من موضعه).');
    if (d.reqs && d.reqs.length) { L.push('<b>الطلبات الفاشلة:</b>'); d.reqs.slice(-5).forEach(function (x) { L.push('<span dir="ltr" style="display:block;text-align:left;font-size:0.72rem;opacity:.9">' + esc(x.fn + (x.t ? ' ' + x.t : '') + (x.line ? ' [' + x.line + ']' : '') + (x.lim ? ' limit=' + x.lim : '') + (x.off ? ' off=' + x.off : '') + ' → ' + (x.http ? 'HTTP ' + x.http : x.code) + (x.stage ? ' stage=' + x.stage : '') + (x.why ? ' why=' + x.why : '') + (x.ms ? ' ' + x.ms + 'ms' : '') + (x.bytes != null ? ' ' + x.bytes + 'B' : '') + (x.bg ? ' bg=1' : '') + (x.n > 1 ? ' x' + x.n : '')) + '</span>'); }); }
    else if (!L.length) L.push('لم يُسجَّل طلب فاشل محدد (أُوقف التنزيل أو لم يبدأ هذا القسم).');
    return '<div class="set-note lc-why" data-lc-why="' + esc(id) + '" style="margin:2px 0 8px;line-height:1.8">' + L.join('<br>') + '</div>';
  }
  function diagReport() {   // تقرير تشخيص بلا بيانات ولا رموز: للمشاركة مع المطوّر
    var rd = S.meta['ready'] || {}, tabs = {};
    Object.keys(S.meta).forEach(function (k) { if (k.indexOf('t:') === 0) { var m = S.meta[k]; tabs[k.slice(2)] = { complete: !!m.complete, count: m.count || 0, job: m.job ? { kind: m.job.kind, mode: m.job.mode, count: m.job.count || 0 } : null, feed: m.seq != null }; } });
    var sec = {}; Object.keys(rd.sections || {}).forEach(function (k) { var x = rd.sections[k]; sec[k] = { ok: x.ok, code: x.code, lastOk: x.lastOk || null }; });
    return JSON.stringify({ build: BUILD, at: new Date().toISOString(), online: navigator.onLine, ua: String(navigator.userAgent || '').slice(0, 110), ready: { at: rd.at || null, okAt: rd.okAt || null, lastTry: rd.lastTry || null, lastAnyOk: rd.lastAnyOk || null, gaps: rd.gaps || [], partial: !!rd.partial }, sections: sec, details: rd.details || {}, tables: tabs, storage: rd.storage || null, diagLines: rd.diagLines || null }, null, 1);
  }
  function sectionState(sec) {
    var rd = S.meta['ready'] || {}, s = (rd.sections || {})[sec.id];
    if (S.running && S.running.uid === S.uid) return { cls: 'busy', t: 'جارٍ…' };
    if (!s) return { cls: 'na', t: 'لم يُنزَّل' };
    if (s.forbidden) return { cls: 'na', t: 'غير مصرّح لحسابك' };
    if (!s.ok) return { cls: 'bad', t: 'ناقص' + (s.code ? ': ' + esc(CODE_AR[s.code] || '') + ' <span dir="ltr">(' + esc(s.code) + ')</span>' : '') + (s.lastOk ? ' · آخر نجاح ' + fmtTime(s.lastOk) : '') };
    return { cls: 'ok', t: 'محدّث ' + fmtTime(s.lastOk) };
  }
  function paintPanel() {
    var p = S.panel; if (!p || !p.isConnected) return;
    var uid = uidNow(); if (!uid) { p.textContent = 'تحتاج جلسة حسابك لإدارة النسخة المحلية.'; return; }
    var rd = S.meta['ready'] || null, running = !!S.running, sel = getSel() || {};
    var h = '<div class="mon-card" data-lc="status"><div class="set-kv"><b>النسخة المحلية</b><span>' + (running ? 'جارٍ العمل…' : rd && rd.at ? (rd.gaps && rd.gaps.length ? 'جاهزة جزئياً' : 'جاهزة على هذا الجهاز') : 'غير محمّلة بعد') + '</span></div>' +
      '<div class="set-kv"><span>آخر تحديث ناجح كاملاً (توقيت بغداد)</span><b data-lc="okAt">' + (rd && rd.okAt ? esc(fmtTime(rd.okAt)) : 'لا يوجد بعد') + '</b></div>' +
      (rd && rd.gaps && rd.gaps.length && rd.lastAnyOk ? '<div class="set-kv"><span>آخر تحديث جزئي (أقسام نجحت)</span><b data-lc="partialAt">' + esc(fmtTime(rd.lastAnyOk)) + '</b></div>' : '') +
      '<div class="set-kv"><span>عدد السجلات المحفوظة</span><b>' + counts().toLocaleString('en-US') + '</b></div>' +
      (rd && rd.gaps && rd.gaps.length ? '<div class="set-note" data-lc="gaps">⚠️ أقسام ناقصة: ' + rd.gaps.map(function (g) { var s = SECTIONS.filter(function (x) { return x.id === g; })[0]; var dt = rd.details && rd.details[g]; var why = dt ? (dt.code === 'map_missing' ? ' — خريطة الأساس غير محمّلة' : dt.code === 'index_partial' ? ' — بعض الفهارس لم تُجلب' : dt.code === 'network' ? ' — انقطع الاتصال' : dt.code === 'storage' ? ' — تعذّر الحفظ على الجهاز (مساحة أو تخزين المتصفح)' : dt.code === 'changed_during' ? ' — السجلات تتغير على الخادم أثناء التنزيل؛ لم يُعتمد، أعد المحاولة' : dt.code === 'view_mismatch' ? ' — النسخة متأخرة عن الخادم الآن (تغيير لم يُعتمد بعد)؛ تكتمل في التحديث التالي' : '') : ''; return esc(s ? s.label : g) + esc(why); }).join('، ') + '. آخر نسخة سليمة منها ما زالت تعمل.</div>' : '') +
      (S.msg ? '<div class="set-note" role="status" data-lc="msg">' + esc(S.msg) + (S.prog ? ' · ' + (S.prog.tot ? S.prog.n + '/' + S.prog.tot : S.prog.n + ' سجل') : '') + '</div>' : '') +
      '<div class="upd-acts"><button class="btn btn-primary" data-lc-dl' + (running ? ' disabled' : '') + '>تحميل البيانات محلياً</button>' +
      '<button class="btn btn-secondary" data-lc-up' + (running || !(rd && rd.at) ? ' disabled' : '') + '>تحديث النسخة المحلية الآن</button>' +
      (running ? '<button class="btn btn-secondary" data-lc-cancel>إيقاف</button>' : '') + '</div>' +
      (pendingJobs().length && !running ? '<div class="set-note" data-lc="pending">⏳ تحديث غير مكتمل محفوظ جانباً (' + pendingJobs().length + ' جدول). المعروض والمقروء الآن هو آخر نسخة مكتملة، وسيُكمل التحديث من موضعه.</div>' : '') +
      (rd && rd.limits && rd.limits.length ? '<div class="set-note" data-lc="limits">ℹ️ بلا تغذية التغييرات (SQL84) لا يُكتشف تلقائياً تعديل السجلات القديمة في: ' + esc(rd.limits.join('، ')) + '. الإضافة والحذف يُكتشفان يومياً.</div>' : '') +
      (rd && rd.at && !running ? '<div class="upd-acts"><button class="btn btn-secondary" data-lc-del>حذف النسخة المحلية من هذا الجهاز</button></div>' : '') +
      '<label class="set-kv" style="cursor:pointer"><span>تحديث تلقائي مرة باليوم (توقيت بغداد)</span><input type="checkbox" data-lc-auto' + (autoOn() ? ' checked' : '') + '></label></div>' +
      '<div class="mon-card" data-lc="sections"><div class="set-kv"><b>الأقسام المراد تنزيلها</b><span>حسب صلاحية حسابك</span></div>' +
      SECTIONS.map(function (sec) { var st = sectionState(sec); return '<label class="set-kv" style="cursor:pointer" data-lc-sec="' + sec.id + '"><span><input type="checkbox" data-lc-sel="' + sec.id + '"' + (sel[sec.id] === false ? '' : ' checked') + (running ? ' disabled' : '') + '> ' + esc(sec.label) + '</span><b class="lc-' + st.cls + '">' + st.t + '</b></label>' + (st.cls === 'bad' && !running ? whyHtml(sec.id) : ''); }).join('') + '</div>' +
      (rd && rd.at && !running ? '<div class="mon-card" data-lc="diag"><details><summary>تقرير التشخيص (للمطوّر؛ بلا بيانات ولا رموز)</summary><textarea readonly dir="ltr" rows="9" style="width:100%;font-size:11px" data-lc-diagtxt>' + esc(diagReport()) + '</textarea><div class="upd-acts"><button class="btn btn-secondary" data-lc-diagcopy>نسخ التقرير</button></div></details></div>' : '') +
      '<p class="set-note">بعد التنزيل تُفتح الأقسام والتصدير من الجهاز دون انتظار الخادم. رفع ما تحفظه أنت من عمل جديد يتم تلقائياً فور توفر الاتصال ولا ينتظر موعد التحديث اليومي. التحديث اليومي يجلب الإضافات والتعديلات والمحذوفات؛ وتتجدد حزم حالة الأبراج في كل تحديث للنسخة المحلية.</p>';
    p.innerHTML = h;
    var q = function (s) { return p.querySelector(s); };
    q('[data-lc-dl]').onclick = function () { run('download'); };
    q('[data-lc-up]').onclick = function () { run('update'); };
    var dl = q('[data-lc-del]'); if (dl) dl.onclick = function () { if (confirm('تُحذف النسخة المحلية فقط (لا يُمسّ أي عمل معلّق ولا بيانات الخادم). متابعة؟')) { var u = uidNow(); S.cancel = true; purgeAccount(u).then(function () { return loadMeta(u); }).then(function () { S.cancel = false; S.msg = 'حُذفت النسخة المحلية. ما زال العمل المعلّق محفوظاً.'; emit(); }); } };
    var dg = q('[data-lc-dglines]'); if (dg) dg.onclick = function () { var rd0 = S.meta['ready'] || {}, ls = ((rd0.details || {}).lines || {}).det || []; dg.disabled = true; dg.textContent = 'جارٍ القراءة…'; diagLines(ls.map(function (x) { return x.line; })).then(function () { paintPanel(); }); };
    var dc = q('[data-lc-diagcopy]'); if (dc) dc.onclick = function () { var ta = q('[data-lc-diagtxt]'), txt = diagReport(); var done = function () { dc.textContent = 'تم النسخ ✓'; }; try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(done, function () { ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} }); return; } } catch (e) {} try { ta.select(); document.execCommand('copy'); done(); } catch (e) {} };
    var c = q('[data-lc-cancel]'); if (c) c.onclick = function () { S.cancel = true; S.msg = 'يتوقف بعد انتهاء الخطوة الجارية.'; emit(); };
    q('[data-lc-auto]').onchange = function (e) { setAuto(e.target.checked); };
    p.querySelectorAll('[data-lc-sel]').forEach(function (el) { el.onchange = function () { var o = getSel() || {}; o[el.getAttribute('data-lc-sel')] = el.checked; setSel(o); }; });
  }
  function mountUI(host) {
    S.panel = host; var uid = uidNow();
    if (!uid) { paintPanel(); return; }
    (S.uid === uid ? Promise.resolve() : loadMeta(uid)).then(function () { paintPanel(); });
    paintPanel();
  }

  /* ---------- أحداث ---------- */
  if (typeof window !== 'undefined') {
    window.addEventListener('online', function () { setTimeout(function () { maybeAuto('online'); }, 3000); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && S.running) S.bgAt = Date.now(); if (document.visibilityState === 'visible') maybeAuto('visible'); });   // خروج التطبيق للخلفية أثناء التنزيل يُسجَّل لتفسير الطلبات المقطوعة
  }

  root.LCopy = {
    SECTIONS: SECTIONS, lineConfigChanged: lineConfigChanged, read: read, afterWrite: afterWrite, removeRows: removeRows, rpcFirst: rpcFirst, rpcSave: rpcSave, rpcFallback: rpcFallback, rpcWrote: rpcWrote,
    run: run, diagLines: diagLines, rpcFail: rpcFail, diagReport: diagReport, onLogin: onLogin, onLogout: onLogout, purgeAccount: purgeAccount, mountUI: mountUI, maybeAuto: maybeAuto, dropForbidden: dropForbidden,
    onRoleChange: onRoleChange, isRpcRead: function (n) { return !!RPC_READS[n]; },
    canServe: function (t) { try { return !!(S.uid && S.uid === uidNow() && !S.purging && tableMeta(t) && selected(sectionOfTable(t))); } catch (e) { return false; } }, _evalQuery: evalQuery, _baghdadDay: baghdadDay, _state: S, _dueToday: dueToday, _tableMeta: tableMeta
  };
  // أول التشغيل: ابدأ تحميل ميتا نسخة هذا الجهاز فوراً (قبل أن يُنهي التطبيق استعادة الجلسة) حتى لا تذهب أولى القراءات إلى الشبكة
  try { var bu = bootUid(); if (bu) { S.booting = bu; S.uid = bu; S.loading = open().then(function () { return loadMeta(bu); }).then(function () { S.uid = bu; S.loading = null; emit(); }, function () { S.loading = null; }); } } catch (e) {}
})(window);
