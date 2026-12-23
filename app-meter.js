/* app-meter.js — N25R48 (قياس الاستخدام + قياس أداء النوافذ)
   يُحمَّل مباشرةً (ليس كسولاً) قبل السكربت الرئيسي. لا يغيّر سلوك أي طلب: يعدّ ويقيس فقط، وأي خطأ فيه صامت.
   ما يُقاس (فقط):  اسم مسار مصنَّف (اسم RPC أو اسم جدول من قائمة ثابتة) + اسم القسم (معرّف الصفحة) + عدد الطلبات + حجم الردّ المُنزَّل + الزمن + عدد الأخطاء.
   ما لا يُقاس ولا يُرسَل أبداً: محتوى الطلب، المعاملات، الرمز، كلمات المرور، أسماء المستخدمين، أي بيانات شخصية. كل اسم غير مطابق لـ ^[a-z0-9_]{1,48}$ يُسجَّل «other».
   الحجم: من ترويسة Content-Length (حجم النقل الفعلي) إن توفّرت، وإلا طول النص المُنزَّل بالبايت (تقدير يُعلَّم «تقديري»).
   التجميع المركزي: يُرسَل المتراكم بدفعات محدودة (≤250 صفاً، ≥5 دقائق بين الدفعات أو عند ذهاب التطبيق للخلفية) عبر app_usage_report؛ لكل دفعة معرّف يمنع العدّ المزدوج عند ضياع الردّ. */
(function (root) {
  'use strict';
  var K_AGG = 'tower_meter_v1', K_PEND = 'tower_meter_pend_v1', K_DEV = 'tower_device_id', K_BATCH = 'tower_meter_batch_v1', K_SINCE = 'tower_meter_since', K_PERF = 'tower_perf_v1', K_MOD = 'tower_perf_mod_v1';
  var NAME_OK = /^[a-z0-9_]{1,48}$/, SEC_OK = /^[A-Za-z][A-Za-z0-9]{0,31}$/;
  var MAX_DAYS = 40, MAX_PEND_KEYS = 600, BATCH_ROWS = 250, MIN_GAP_MS = 5 * 60 * 1000, PERF_MAX = 400;
  var lsGet = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  var lsSet = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  function cls(s) { s = typeof s === 'string' ? s : ''; return NAME_OK.test(s) ? s : (s ? 'other' : ''); }
  function baghdadDay(ts) { return new Date((ts || Date.now()) + 3 * 3600e3).toISOString().slice(0, 10); }   // العراق UTC+3 بلا توقيت صيفي (يطابق Asia/Baghdad في الخادم)

  /* ---------- قسم الطلب الحالي ---------- */
  var curSection = 'other';
  function sectionNow() {
    try { var p = document.querySelector('.page.active'); if (p && p.id) { var id = p.id.replace('page-', ''); if (SEC_OK.test(id)) return id; } } catch (e) {}
    return SEC_OK.test(curSection) ? curSection : 'other';
  }

  /* ---------- التجميع المحلي ---------- */
  var agg = lsGet(K_AGG) || {}, pend = lsGet(K_PEND) || {}, dirty = false, timer = null, dropped = 0;
  if (!lsGet(K_SINCE)) lsSet(K_SINCE, Date.now());
  function bump(map, key, n, b, be, ms, e, bu) {
    var o = map[key] || (map[key] = { n: 0, b: 0, be: 0, ms: 0, e: 0, bu: 0 });
    o.n += n; o.b += b; o.be += be; o.ms += ms; o.e += e; o.bu += bu;
  }
  function trimAgg() {
    var days = Object.keys(agg).sort();
    while (days.length > MAX_DAYS) delete agg[days.shift()];
  }
  function flushLocal() {
    if (!dirty) return; dirty = false; if (timer) { clearTimeout(timer); timer = null; }
    trimAgg();
    var ks = Object.keys(pend);
    if (ks.length > MAX_PEND_KEYS) { ks.sort(); while (ks.length > MAX_PEND_KEYS) { dropped += pend[ks[0]].n; delete pend[ks.shift()]; } }
    lsSet(K_AGG, agg); lsSet(K_PEND, pend);
  }
  function schedule() { dirty = true; if (!timer) timer = setTimeout(flushLocal, 1500); }
  function curUid() { try { return String((typeof CS_AUTH !== 'undefined' && CS_AUTH && CS_AUTH.uid) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40); } catch (e) { return ''; } }
  function record(sec, route, tbl, bytes, est, unknown, ms, err, uid) {
    var d = baghdadDay(), key = [d, sec, route, tbl, uid == null ? curUid() : uid].join('|');
    var b = unknown ? 0 : bytes, be = est ? bytes : 0, bu = unknown ? 1 : 0;
    var day = agg[d] || (agg[d] = { k: {} });
    bump(day.k, [sec, route, tbl].join('|'), 1, b, be, ms, err ? 1 : 0, bu);
    bump(pend, key, 1, b, be, ms, err ? 1 : 0, bu);
    schedule();
  }
  // البنية: agg[يوم] = { k: { 'قسم|مسار|جدول': {n,b,be,ms,e,bu} } }
  Object.keys(agg).forEach(function (d) { if (agg[d] && !agg[d].k) agg[d] = { k: {} }; });

  /* ---------- التتبّع الجاري (للأداء) ---------- */
  var inflight = 0, lastEndAt = 0, startedSinceMark = 0, recent = [];
  var Meter = {
    begin: function (name, args) {
      try {
        if (name === 'app_usage_report') return null;   // لا نعدّ تقرير الاستخدام نفسه (حجمه ضئيل وتجنّباً للحلقة)
        inflight++; startedSinceMark++;
        return { t0: performance.now(), route: cls(name) || 'other', tbl: args && typeof args.p_table === 'string' ? cls(args.p_table) : '', sec: sectionNow(), uid: curUid() };
      } catch (e) { return null; }
    },
    end: function (tok, res, txt, failed) {
      if (!tok) return;
      try {
        inflight = Math.max(0, inflight - 1);
        var ms = Math.round(performance.now() - tok.t0); lastEndAt = performance.now();
        var bytes = 0, est = false, unknown = false, cl = null;
        if (res && res.headers) { try { cl = parseInt(res.headers.get('content-length'), 10); } catch (e) {} }
        if (cl >= 0) bytes = cl;
        else if (typeof txt === 'string') { try { bytes = new TextEncoder().encode(txt).length; } catch (e) { bytes = txt.length; } est = true; }
        else unknown = true;
        var err = !!failed || !res || !res.ok;
        record(tok.sec, tok.route, tok.tbl, bytes, est, unknown, ms, err, tok.uid);   // الحساب عند بدء الطلب لا عند وصول الرد
        recent.push([tok.route, ms, bytes]); if (recent.length > 60) recent.shift();
      } catch (e) {}
    },
    /* طلب REST مباشر (مسار نادر): الحجم من الترويسة فقط */
    beginRest: function (path) { try { var t = String(path || '').split('?')[0]; return Meter.begin('rest', { p_table: t }); } catch (e) { return null; } },
    inflight: function () { return inflight; },
    lastEnd: function () { return lastEndAt; },
    recentFrom: function (mark) { return recent.slice(Math.max(0, recent.length - mark)); },
    startedCount: function () { return startedSinceMark; },
    section: sectionNow,
    setSection: function (s) { if (SEC_OK.test(s)) curSection = s; },
    flushLocal: flushLocal,
    local: function () { flushLocal(); return { agg: agg, since: lsGet(K_SINCE), dropped: dropped }; },
    device: function () {
      var d = lsGet(K_DEV);
      if (!(typeof d === 'string' && /^[a-z0-9]{12,40}$/.test(d))) {
        var a = new Uint8Array(12); try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 12; i++) a[i] = Math.floor(Math.random() * 256); }
        d = Array.prototype.map.call(a, function (x) { return (x % 36).toString(36); }).join('') + Date.now().toString(36).slice(-4); lsSet(K_DEV, d);
      }
      return d;
    }
  };

  /* ---------- الرفع المركزي (دفعات، idempotent) ---------- */
  var lastTry = 0, sending = false;
  function uuid() { try { return crypto.randomUUID(); } catch (e) { var s = ''; for (var i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16); return s.slice(0, 8) + '-' + s.slice(8, 12) + '-4' + s.slice(13, 16) + '-a' + s.slice(17, 20) + '-' + s.slice(20, 32); } }
  function canSend() { try { return navigator.onLine !== false && typeof CS_AUTH !== 'undefined' && CS_AUTH && CS_AUTH.token && typeof csCall === 'function'; } catch (e) { return false; } }
  function buildBatch() {
    // القياس يُنسب للحساب الذي أجراه (uid الجلسة وقت الطلب): لا يُرفع قياس حساب تحت جلسة حساب آخر على نفس الجهاز
    var uid = curUid(), all = lsGet(K_BATCH) || {}; if (all.id) all = {};   // صيغة قديمة
    var b = all[uid]; if (b && b.id && Array.isArray(b.rows) && b.rows.length) return b;   // دفعة سابقة لم يصلها إقرار: تُعاد بنفس المعرّف
    flushLocal();
    var ks = Object.keys(pend).filter(function (k) { var u = k.split('|')[4]; return u === uid || u === ''; }).sort().slice(0, BATCH_ROWS);   // طلبات ما قبل الدخول (uid فارغ: تسجيل الدخول نفسه) تُحسب على أول حساب يرفع بعدها
    if (!ks.length) return null;   // لا شيء للإرسال: لا استدعاء للخادم
    var rows = ks.map(function (k) { var p = k.split('|'), o = pend[k]; return { d: p[0], s: p[1], r: p[2], t: p[3] || '', n: o.n, b: o.b, be: o.be, ms: o.ms, e: o.e, bu: o.bu }; });
    ks.forEach(function (k) { delete pend[k]; });
    b = { id: uuid(), rows: rows }; all[uid] = b; lsSet(K_BATCH, all); lsSet(K_PEND, pend); return b;
  }
  function upload(force) {
    if (sending || !canSend()) return Promise.resolve({ skipped: 'cannot' });
    var now = Date.now(); if (!force && now - lastTry < MIN_GAP_MS) return Promise.resolve({ skipped: 'gap' });
    var batch = buildBatch(); if (!batch) return Promise.resolve({ skipped: 'empty' });
    sending = true; lastTry = now; var uid0 = curUid();
    return csCall('app_usage_report', { p_device: Meter.device(), p_batch: batch.id, p_rows: batch.rows }).then(function (r) {
      sending = false;
      var dropB = function () { try { var all = lsGet(K_BATCH) || {}; delete all[uid0]; lsSet(K_BATCH, all); } catch (e) {} };
      if (r && r.ok === true) { dropB(); return { ok: true, rows: batch.rows.length, dup: !!r.duplicate }; }
      if (r && (r.code === 'invalid' || r.code === 'too_many_rows')) dropB();   // دفعة مرفوضة بنيوياً: تُسقَط حتى لا تعلق
      return { ok: false, code: (r && r.code) || 'failed' };
    }, function () { sending = false; return { ok: false, code: 'network' }; });
  }
  Meter.upload = upload;
  // رفع كل المتراكم (للزر اليدوي): دفعة بعد أخرى مع انتظار حدّ الخادم (3 ث بين دفعتين لنفس الجهاز)، حتى 6 جولات
  Meter.drain = async function () {
    var last = null;
    for (var i = 0; i < 6; i++) {
      last = await upload(true);
      if (last && last.ok === false && last.code === 'rate_limited') { await new Promise(function (r) { setTimeout(r, 3300); }); continue; }
      if (!last || last.ok !== true || Meter.pendingRows() === 0) break;
      await new Promise(function (r) { setTimeout(r, 3300); });
    }
    return last;
  };
  Meter.pendingRows = function () { var uid = curUid(), b = (lsGet(K_BATCH) || {})[uid]; return Object.keys(pend).filter(function (k) { var u = k.split('|')[4]; return u === uid || u === ''; }).length + (b && b.rows ? b.rows.length : 0); };
  setInterval(function () { try { if (Meter.pendingRows() > 0) upload(false); } catch (e) {} }, 60000);
  document.addEventListener('visibilitychange', function () { try { if (document.visibilityState === 'hidden') { flushLocal(); upload(false); } } catch (e) {} });
  window.addEventListener('pagehide', function () { try { flushLocal(); } catch (e) {} });
  window.addEventListener('online', function () { try { setTimeout(function () { upload(false); }, 3000); } catch (e) {} });

  /* ---------- قياس أداء النوافذ ---------- */
  var perf = lsGet(K_PERF) || [], mods = lsGet(K_MOD) || [], cur = null;
  function savePerf() { if (perf.length > PERF_MAX) perf = perf.slice(perf.length - PERF_MAX); lsSet(K_PERF, perf); }
  function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); }
  var Perf = {
    start: function (id) {
      if (!SEC_OK.test(id)) return;
      curSection = id;
      if (cur && !cur.done) { cur.done = true; clearTimeout(cur.timer); }   // تنقّل جديد قبل الاكتمال: العيّنة السابقة تُهمَل
      var c = cur = { p: id, t0: performance.now(), ts: Date.now(), started0: startedSinceMark, usable: null, done: false, off: navigator.onLine === false ? 1 : 0, timer: null, mark: recent.length };
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        if (c.done) return; c.usable = Math.round(performance.now() - c.t0); poll(c);
      }); });
    },
    samples: function () { return perf.slice(); },
    modules: function () { return mods.slice(); },
    clear: function () { perf = []; mods = []; lsSet(K_PERF, perf); lsSet(K_MOD, mods); },
    median: median,
    noteModule: function (name, ms, fromCache) {
      try { mods.push({ m: String(name).slice(0, 24), t: Date.now(), ms: Math.round(ms), k: fromCache ? 'c' : 'n' }); if (mods.length > 120) mods.shift(); lsSet(K_MOD, mods); } catch (e) {}
    }
  };
  function poll(c) {
    var waited = 0;
    (function tick() {
      if (c.done) return;
      var started = startedSinceMark - c.started0, now = performance.now();
      var quiet = inflight === 0 && (started === 0 ? (now - c.t0 > c.usable + 350) : (now - lastEndAt > 450));
      if (quiet || now - c.t0 > 15000) {
        c.done = true;
        var complete = started > 0 && inflight === 0 ? Math.max(c.usable, Math.round(lastEndAt - c.t0)) : (started > 0 ? null : c.usable);
        var reqs = started > 0 ? Meter.recentFrom(started) : [];
        var bytes = 0, top = null; reqs.forEach(function (r) { bytes += r[2]; if (!top || r[1] > top[1]) top = r; });
        perf.push({ p: c.p, t: c.ts, u: c.usable, c: complete, n: started, b: bytes, k: (started > 0 && !c.off) ? 'n' : 'c', o: c.off, x: complete === null ? 1 : 0, r: top ? top[0] : '', rm: top ? top[1] : 0 });
        savePerf(); return;
      }
      c.timer = setTimeout(tick, 120);
    })();
  }
  root.TMeter = Meter; root.TPerf = Perf;
})(window);
