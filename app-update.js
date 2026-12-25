/* app-update.js — N25R48 (زر «تحديث البرنامج»)
   يقارن رقم النسخة التي تعمل الآن (APP_BUILD) بأحدث نسخة منشورة (قراءة CACHE_NAME من service-worker.js على الخادم)، ثم ينزّلها عبر العامل الخدمي ويتحقق من اكتمالها قبل إعادة الفتح.
   • لا يلمس الجلسة ولا localStorage ولا الطوابير ولا IndexedDB: إعادة الفتح تحمّل الصفحة فقط، فتبقى كلها.
   • فشل الفحص أو التنزيل لا يغيّر شيئاً: النسخة العاملة تبقى صالحة (العامل الخدمي الجديد لا يحذف الكاش القديم إلا إن اكتمل تثبيته).
   • صفحة فيها حقول مكتوبة غير محفوظة (أو مزامنة جارية) ← لا تُعاد الفتح تلقائياً؛ يُطلب قرار المستخدم.
   ملاحظة صيانة: APP_BUILD يجب أن يساوي CACHE_NAME في service-worker.js حرفياً (يتحقق منه اختبار الحزمة). */
(function (root) {
  'use strict';
  var APP_BUILD = 'tower-app-v335-C6r119-N25R52monthlyarchive2';
  var SW_URL = 'service-worker.js', K_LAST = 'tower_update_last', K_CHK = 'tower_update_checked';
  var st = { phase: 'idle', cur: APP_BUILD, next: null, reason: '', busy: false };
  var $ = function (id) { return document.getElementById(id); };
  var short = function (n) { return String(n || '').replace(/^tower-app-/, ''); };
  var REASONS = {
    timeout: 'انتهت مهلة الاتصال', network: 'تعذّر الوصول إلى الخادم', no_version: 'الاستجابة ليست ملف النسخة (قد تكون صفحة دخول واي فاي)',
    install_failed: 'فشل تثبيت النسخة الجديدة (ملف ناقص أو انقطع الاتصال)', cache_incomplete: 'اكتمل التثبيت لكن الكاش غير مكتمل', no_sw: 'العامل الخدمي غير مسجّل على هذا الجهاز',
    sw_unsupported: 'المتصفح لا يدعم العامل الخدمي', no_update_found: 'لم يعثر المتصفح على نسخة جديدة للتثبيت', install_timeout: 'انتهت مهلة التنزيل'
  };
  function reasonText(r) { if (/^http_\d+$/.test(r)) return 'استجابة الخادم ' + r.slice(5) + (r === 'http_404' ? ' (الملف غير موجود)' : ''); return REASONS[r] || r || 'سبب غير معروف'; }

  async function fetchRemoteBuild() {
    if (navigator.onLine === false) return { st: 'offline' };
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 12000), url = SW_URL + '?chk=' + Date.now();
    try {
      var r = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      if (!r.ok) return { st: 'fail', reason: 'http_' + r.status };
      var txt = await r.text(), m = /CACHE_NAME\s*=\s*'([^']+)'/.exec(txt);
      if (!m) return { st: 'fail', reason: 'no_version' };
      cleanProbe(url);
      return { st: 'ok', build: m[1] };
    } catch (e) {
      if (e && e.name === 'AbortError') return { st: 'fail', reason: 'timeout' };
      return { st: 'offline' };
    } finally { clearTimeout(t); }
  }
  // عامل خدمي قديم قد يخزّن ردّ الفحص في كاشه؛ نحذفه (أفضل جهد)
  function cleanProbe(rel) { try { var href = new URL(rel, location.href).href; caches.keys().then(function (ks) { ks.forEach(function (k) { caches.open(k).then(function (c) { c.delete(href); }); }); }); } catch (e) {} }

  function withTimeout(p, ms, code) { return new Promise(function (res, rej) { var t = setTimeout(function () { rej(new Error(code)); }, ms); p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); }); }); }
  function watch(w) {
    return new Promise(function (res, rej) {
      var chk = function () { if (w.state === 'activated') res(); else if (w.state === 'redundant') rej(new Error('install_failed')); };
      chk(); w.addEventListener('statechange', chk);
    });
  }
  // يسأل العامل الفعّال عن رقم نسخته؛ عامل قديم لا يعرف السؤال فلا يردّ (null)
  function askBuild(w) {
    return new Promise(function (res) {
      try { var ch = new MessageChannel(), t = setTimeout(function () { res(null); }, 1500); ch.port1.onmessage = function (e) { clearTimeout(t); res(e.data && e.data.build || null); }; w.postMessage('build?', [ch.port2]); } catch (e) { res(null); }
    });
  }
  async function activeBuild(reg) { return reg && reg.active ? askBuild(reg.active) : null; }
  async function prepare(next) {
    if (!('serviceWorker' in navigator)) throw new Error('sw_unsupported');
    var reg = await navigator.serviceWorker.getRegistration();
    if (!reg) throw new Error('no_sw');
    var seen = '';
    if ((await activeBuild(reg)) !== next) {
      await withTimeout(reg.update(), 30000, 'install_timeout');
      var w = reg.installing || reg.waiting;
      if (w) { try { await withTimeout(watch(w), 150000, 'install_timeout'); } catch (e) { if (e.message === 'install_timeout') throw e; seen = 'install_failed'; } }
      // التفعيل ثم claim غير متزامنين: ننتظر حتى يردّ العامل الفعّال برقم النسخة الجديدة
      var ok = false;
      for (var k = 0; k < 12 && !ok; k++) { ok = (await activeBuild(reg)) === next; if (!ok) await new Promise(function (r) { setTimeout(r, 500); }); }
      if (!ok) throw new Error(seen || (w ? 'install_failed' : 'no_update_found'));
    }
    var c = (await caches.has(next)) ? await caches.open(next) : null, idx = c && await c.match('./index.html');
    if (!idx) throw new Error('cache_incomplete');
    return true;
  }

  function hasUnsaved() {
    try { if (typeof hasUnsavedInputs === 'function' && hasUnsavedInputs()) return 'form'; } catch (e) {}
    try { if (typeof syncInProgress !== 'undefined' && syncInProgress) return 'sync'; } catch (e) {}
    return '';
  }

  /* ---------- الواجهة ---------- */
  function setPhase(p, extra) { st.phase = p; if (extra) for (var k in extra) st[k] = extra[k]; paint(); }
  function btn(label, fn, cls) { return '<button class="btn ' + (cls || 'btn-secondary') + '" onclick="TUpdate.' + fn + '()">' + label + '</button>'; }
  function paint() {
    var box = $('updBody'); if (!box) return;
    var h = '<div class="upd-row"><span>النسخة الحالية</span><b dir="ltr">' + short(st.cur) + '</b></div>';
    if (st.next) h += '<div class="upd-row"><span>أحدث نسخة منشورة</span><b dir="ltr">' + short(st.next) + '</b></div>';
    var msg = '', acts = '', cls = '';
    switch (st.phase) {
      case 'checking': msg = '⏳ جارٍ فحص أحدث نسخة…'; break;
      case 'latest': msg = '✅ أحدث نسخة'; cls = 'ok'; acts = btn('إعادة الفحص', 'check'); break;
      case 'offline': msg = '📴 أوفلاين — تعذّر فحص التحديث. النسخة الحالية تعمل كالمعتاد.'; cls = 'warn'; acts = btn('إعادة الفحص', 'check'); break;
      case 'fail': msg = '⚠️ تعذّر الفحص: ' + reasonText(st.reason) + '. النسخة الحالية تعمل كالمعتاد.'; cls = 'bad'; acts = btn('إعادة المحاولة', 'check'); break;
      case 'avail': msg = '🆕 تتوفر نسخة أحدث'; cls = 'ok'; acts = btn('⬇️ تنزيل وإعادة الفتح', 'download', 'btn-primary'); break;
      case 'downloading': msg = '⏳ جارٍ تنزيل النسخة الجديدة وتجهيزها… النسخة الحالية تعمل ولا تُغلق إلا بعد اكتمال التنزيل.'; break;
      case 'dlfail': msg = '⚠️ فشل التنزيل: ' + reasonText(st.reason) + '. النسخة الحالية سليمة وتعمل، ولم يتغيّر شيء.'; cls = 'bad'; acts = btn('إعادة المحاولة', 'download', 'btn-primary'); break;
      case 'unsaved': msg = '⚠️ ' + (st.why === 'sync' ? 'مزامنة جارية الآن.' : 'في هذه الصفحة بيانات مكتوبة لم تُحفظ.') + ' النسخة الجديدة جاهزة؛ احفظ عملك أولاً ثم اضغط «إعادة الفتح». إعادة الفتح الآن قد تُضيّع غير المحفوظ.'; cls = 'warn';
        acts = btn('إعادة الفتح الآن', 'reopenNow', 'btn-primary') + btn('لاحقاً', 'close'); break;
      case 'reopening': msg = '🔄 جارٍ إعادة فتح التطبيق…'; cls = 'ok'; break;
      default: msg = '';
    }
    h += '<div class="upd-msg ' + cls + '" id="updMsg">' + msg + '</div>';
    h += '<div class="upd-acts">' + acts + '</div>';
    h += '<p class="upd-note">الجلسة وبيانات الجهاز والمعلّق للرفع لا تُمسّ بالتحديث.</p>';
    box.innerHTML = h;
    var dot = $('updDot'); if (dot) dot.style.display = (st.phase === 'avail' || st.phase === 'unsaved') ? 'inline-block' : 'none';
  }
  async function check() {
    if (st.busy) return; st.busy = true; setPhase('checking', { reason: '' });
    try {
      var r = await fetchRemoteBuild();
      try { localStorage.setItem(K_CHK, String(Date.now())); } catch (e) {}
      if (r.st === 'offline') return setPhase('offline', { next: null });
      if (r.st === 'fail') return setPhase('fail', { next: null, reason: r.reason });
      st.next = r.build;
      setPhase(r.build === APP_BUILD ? 'latest' : 'avail');
    } finally { st.busy = false; }
  }
  async function download() {
    if (st.busy || !st.next) return; st.busy = true; setPhase('downloading');
    try { await prepare(st.next); }
    catch (e) { st.busy = false; return setPhase('dlfail', { reason: (e && e.message) || 'failed' }); }
    st.busy = false;
    var why = hasUnsaved();
    if (why) return setPhase('unsaved', { why: why });
    reopen();
  }
  function reopen() {
    try { localStorage.setItem(K_LAST, JSON.stringify({ from: APP_BUILD, to: st.next, at: Date.now() })); } catch (e) {}
    setPhase('reopening');
    try { if (root.TMeter) root.TMeter.flushLocal(); } catch (e) {}
    setTimeout(function () { location.reload(); }, 400);
  }
  function open() {
    var p = $('updPanel'); if (!p) return; try { var h = $('appHeader').getBoundingClientRect(); p.style.top = Math.max(8, Math.round(h.bottom) + 6) + 'px'; } catch (e) {} p.classList.add('show'); paint(); check();
  }
  function close() { var p = $('updPanel'); if (p) p.classList.remove('show'); }

  /* بعد إعادة الفتح: تأكيد النتيجة مرة واحدة */
  function afterReload() {
    var last = null; try { last = JSON.parse(localStorage.getItem(K_LAST) || 'null'); localStorage.removeItem(K_LAST); } catch (e) {}
    if (!last) return;
    var show = function (m, t) { try { showToast(m, t); } catch (e) {} };
    if (last.to === APP_BUILD) show('✅ تم التحديث إلى ' + short(APP_BUILD), 'success');
    else show('⚠️ أُعيد الفتح لكن النسخة العاملة ' + short(APP_BUILD) + ' وليست ' + short(last.to) + ' — أعد المحاولة', 'error');
  }
  /* فحص هادئ خلفي (مرة كل 6 ساعات كحد أقصى، بالإنترنت فقط): يضيء نقطة على الزر فقط */
  function quietCheck() {
    try {
      var at = parseInt(localStorage.getItem(K_CHK) || '0', 10) || 0;
      if (navigator.onLine === false || Date.now() - at < 6 * 3600e3) return;
      fetchRemoteBuild().then(function (r) {
        try { localStorage.setItem(K_CHK, String(Date.now())); } catch (e) {}
        if (r.st === 'ok' && r.build !== APP_BUILD) { st.next = r.build; st.phase = 'avail'; paint(); }
      });
    } catch (e) {}
  }
  root.APP_BUILD = APP_BUILD;
  root.TUpdate = { open: open, close: close, check: check, download: download, reopenNow: reopen, state: function () { return JSON.parse(JSON.stringify(st)); }, _prepare: prepare, _fetchRemoteBuild: fetchRemoteBuild };
  window.addEventListener('load', function () { try { afterReload(); } catch (e) {} setTimeout(quietCheck, 25000); });
})(window);
