/* settings.js — N25R48: صفحة «الإعدادات» بأربعة خيارات + شاشتا «أداء التطبيق» و«الذاكرة والاستخدام».
   يُحمَّل عند الطلب فقط (featLoadModule 'set'). شاشتا الحسابات والنسخ الاحتياطي هما الموجودتان أصلاً بصلاحياتهما الحالية (لا تُنسخان ولا تُعدَّلان).
   كل رقم هنا إما مقيس فعلاً على هذا الجهاز، أو مقروء من الخادم بصلاحية المدير، وكل ما هو تقدير أو غير متاح يُكتب صراحةً. */
(function (root) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var isAdmin = function () { try { return !!currentUser && currentUser.role === 'admin'; } catch (e) { return false; } };
  var WIN = { home: 'الرئيسية', services: 'الخدمات', form: 'إضافة كشف', records: 'السجلات', departures: 'المغادرات', pendingSync: 'المعلّقة', thermal: 'الكشف الحراري', lines: 'الخطوط', inventory: 'المخزن',
    admin: 'الإدارة', backup: 'النسخ الاحتياطي', recordsHub: 'التقارير', staffStats: 'إحصائيات الموظفين', dailyReport: 'التقرير اليومي', forms: 'النماذج الرسمية', workOrders: 'أوامر العمل', memo: 'المذكرات',
    account: 'الحساب', homeCustom: 'تخصيص الرئيسية', settings: 'الإعدادات', account: 'إعدادات حسابي', gpsx: 'GPS', other: 'أخرى' };
  var wn = function (k) { return WIN[k] || k; };
  var fmtB = function (b) { b = Number(b) || 0; if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; if (b < 1073741824) return (b / 1048576).toFixed(2) + ' MB'; return (b / 1073741824).toFixed(2) + ' GB'; };
  var fmtN = function (n) { return (Number(n) || 0).toLocaleString('en-US'); };
  var fmtMs = function (ms) { return ms == null ? '—' : (ms >= 1000 ? (ms / 1000).toFixed(2) + ' ث' : ms + ' م.ث'); };
  var fmtDate = function (ts) { try { return new Date(ts).toLocaleString('ar-IQ-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(ts); } };
  var med = function (a) { return root.TPerf ? root.TPerf.median(a) : null; };
  var view = 'menu', usagePeriod = 'today';

  function body() { return $('setBody'); }
  function title(t) { var e = $('setTitle'); if (e) e.textContent = t; }
  function item(ic, name, sub, fn, off) { return '<div class="set-item' + (off ? ' off' : '') + '" ' + (off ? '' : 'onclick="' + fn + '"') + '><span class="set-ic">' + ic + '</span><div><b>' + name + '</b><small>' + sub + '</small></div></div>'; }

  /* ---------- القائمة الرئيسية: أربعة خيارات فقط ---------- */
  function menu() {
    view = 'menu'; title('⚙️ الإعدادات');
    var adm = isAdmin();
    body().innerHTML = '<div class="set-list" id="setMenu">' +
      item('👤', 'إعدادات حسابي', 'بيانات حسابك وكلمة المرور', 'setOpenAccounts()') +
      (adm ? item('👥', 'إدارة المستخدمين والصلاحيات', 'إضافة وحذف وتعطيل وإعادة تعيين كلمة المرور', 'setOpenUsers()') : '') +
      item('⚡', 'أداء التطبيق', 'زمن فتح النوافذ ومقترحات التحسين', 'setOpenView(\'perf\')') +
      item('📲', 'تحميل البيانات محلياً', 'نسخة محلية للعمل بلا إنترنت وتحديثها', 'setOpenView(\'lcopy\')') +
      item('💽', 'الذاكرة والاستخدام', 'حجم البيانات والحصص والتنزيل', 'setOpenView(\'usage\')') +
      item('💾', 'النسخ الاحتياطي', adm ? 'تنزيل واستعادة نسخة احتياطية' : 'للمدير فقط', 'setOpenBackup()', !adm) + '</div>';
  }
  function sub(v) { return function () { menu(); }; }
  function enterSub(name, ttl) {
    if (typeof levelStack !== 'undefined') levelStack.push(function () { menu(); });   // زر «رجوع» بالشريط العلوي يعيد للقائمة
    view = name; title(ttl);
  }
  // الخيار الأول يفتح حساب المستخدم نفسه؛ «إدارة المستخدمين والصلاحيات» بطاقة مستقلة للمدير تحته مباشرة
  root.setOpenAccounts = function () { showPage('account'); loadAccountPage(); };
  root.setOpenUsers = function () { if (!isAdmin()) { showToast('⚠️ ما عندك صلاحية لهذي الوظيفة', 'error'); return; } showPage('admin'); };   // لوحة الأعضاء الحالية (إضافة/حذف/تعطيل/إعادة تعيين كلمة المرور)
  root.setOpenBackup = function () { if (isAdmin()) openBackupFeature(); };
  root.openSettingsRouteImpl = function (r) {
    showPage('settings'); menu();
    if (r === 'account') root.setOpenAccounts();
    else if (r === 'users') root.setOpenUsers();
    else if (r === 'backup') { if (!isAdmin()) { showToast('⚠️ ما عندك صلاحية لهذي الوظيفة', 'error'); return; } root.setOpenBackup(); }
  };
  root.setOpenView = function (v) { if (v === 'lcopy') { enterSub('lcopy', '📲 تحميل البيانات محلياً'); body().innerHTML = '<div id="lcHost"></div>'; if (root.LCopy) root.LCopy.mountUI($('lcHost')); return; } if (v === 'perf') { enterSub('perf', '⚡ أداء التطبيق'); perfPaint(); } else { enterSub('usage', '💽 الذاكرة والاستخدام'); usagePaint(); usageLoadServer(false); } window.scrollTo(0, 0); };
  root.openSettingsImpl = function () { showPage('settings'); menu(); window.scrollTo(0, 0); };

  /* ---------- أداء التطبيق ---------- */
  function perfStats() {
    var S = root.TPerf ? root.TPerf.samples() : [], by = {};
    S.forEach(function (s) { var o = by[s.p] || (by[s.p] = { p: s.p, c: [], n: [] }); (s.k === 'n' ? o.n : o.c).push(s); });
    var rows = Object.keys(by).map(function (p) {
      var o = by[p], all = o.c.concat(o.n);
      var cu = o.c.map(function (s) { return s.u; }), nu = o.n.map(function (s) { return s.u; });
      var nc = o.n.filter(function (s) { return s.c != null; }).map(function (s) { return s.c; });
      var cc = o.c.filter(function (s) { return s.c != null; }).map(function (s) { return s.c; });
      var allDone = all.filter(function (s) { return s.c != null; }).map(function (s) { return s.c; });
      return { p: p, count: all.length, cCount: o.c.length, nCount: o.n.length, cU: med(cu), nU: med(nu), nC: med(nc), cC: med(cc), full: med(allDone.length ? allDone : all.map(function (s) { return s.u; })),
        nBytes: o.n.length ? Math.round(o.n.reduce(function (a, s) { return a + (s.b || 0); }, 0) / o.n.length) : 0, topR: (o.n.slice().sort(function (a, b) { return (b.rm || 0) - (a.rm || 0); })[0] || {}) };
    });
    return { S: S, rows: rows };
  }
  function perfTips(st) {
    var tips = [], rows = st.rows.filter(function (r) { return r.count >= 1; });
    if (!rows.length) return ['لا توجد قياسات بعد. تنقّل بين نوافذ التطبيق قليلاً ثم عُد هنا لتظهر المقترحات المبنية على قياساتك الفعلية.'];
    rows.sort(function (a, b) { return (b.full || 0) - (a.full || 0); });
    var slow = rows[0];
    if (slow.nC != null && slow.nU != null && slow.nC - slow.nU > 1000 && slow.topR.r)
      tips.push('نافذة «' + wn(slow.p) + '»: تصبح جاهزة بعد ' + fmtMs(slow.nU) + ' لكن اكتمال بياناتها يحتاج ' + fmtMs(slow.nC) + '، وأبطأ طلب مسجَّل فيها «' + slow.topR.r + '» (' + fmtMs(slow.topR.rm) + '). الأولى عرض آخر نسخة محفوظة على الجهاز فوراً وتحديثها بالخلفية، أو تقليل ما يعيده هذا الطلب.');
    rows.forEach(function (r) { if (r.nBytes > 300 * 1024 && tips.length < 5) tips.push('نافذة «' + wn(r.p) + '» تنزّل في المتوسط ' + fmtB(r.nBytes) + ' عند كل فتح بالشبكة؛ التحميل المقسَّم أو طلب الأعمدة اللازمة فقط يخفّف الزمن والاستهلاك.'); });
    rows.forEach(function (r) { if (r.cU != null && r.cU > 400 && tips.length < 5) tips.push('نافذة «' + wn(r.p) + '» تستغرق ' + fmtMs(r.cU) + ' حتى تجهز حتى بلا شبكة (من الجهاز)؛ البطء هنا محلي (بناء واجهة كبيرة أو معالجة بيانات) وليس من الاتصال.'); });
    rows.forEach(function (r) { if (r.cU != null && r.nU != null && r.nU > 2 * r.cU && r.nU - r.cU > 300 && tips.length < 5) tips.push('نافذة «' + wn(r.p) + '»: ' + fmtMs(r.nU) + ' مع الشبكة مقابل ' + fmtMs(r.cU) + ' بدونها؛ الفرق أن الواجهة تنتظر الشبكة قبل أن تجهز.'); });
    var mods = root.TPerf.modules(), mb = {};
    mods.forEach(function (m) { if (m.k === 'n') (mb[m.m] = mb[m.m] || []).push(m.ms); });
    Object.keys(mb).forEach(function (k) { var m = med(mb[k]); if (m > 800 && tips.length < 5) tips.push('الوحدة «' + k + '» تُحمَّل من الشبكة في ' + fmtMs(m) + ' (' + mb[k].length + ' مرة)؛ تحميلها المسبق وقت الخمول يلغي هذا الانتظار.'); });
    if (!tips.length) tips.push('لا يوجد بطء ملحوظ في القياسات الحالية (أبطأ نافذة «' + wn(slow.p) + '» بوسيط ' + fmtMs(slow.full) + ').');
    return tips.slice(0, 5);
  }
  function perfPaint() {
    var st = perfStats(), S = st.S, h = '';
    h += '<div class="set-sec"><h3>📊 ملخص القياس</h3>';
    if (!S.length) h += '<p class="set-note">لا توجد قياسات بعد على هذا الجهاز. القياس تلقائي: يُسجَّل زمن كل فتح نافذة من الآن.</p>';
    else {
      var c = S.filter(function (s) { return s.k !== 'n'; }).length, n = S.length - c;
      h += '<div class="set-kv"><span>عدد العيّنات</span><b>' + fmtN(S.length) + '</b></div><div class="set-kv"><span>من الجهاز (بلا شبكة)</span><b>' + fmtN(c) + '</b></div><div class="set-kv"><span>مع طلبات الشبكة</span><b>' + fmtN(n) + '</b></div>' +
        '<div class="set-kv"><span>أقدم / أحدث عيّنة</span><b>' + fmtDate(S[0].t) + ' ← ' + fmtDate(S[S.length - 1].t) + '</b></div>';
      var ranked = st.rows.filter(function (r) { return r.full != null; }).sort(function (a, b) { return a.full - b.full; });
      if (ranked.length) {
        var f = ranked[0], sl = ranked[ranked.length - 1];
        h += '<div class="set-kv"><span>⚡ أسرع نافذة (وسيط الاكتمال)</span><b>' + wn(f.p) + ' — ' + fmtMs(f.full) + '</b></div>';
        h += '<div class="set-kv"><span>🐢 أبطأ نافذة</span><b>' + wn(sl.p) + ' — ' + fmtMs(sl.full) + '</b></div>';
      }
    }
    h += '<p class="set-note">«الجاهزية» = من لحظة الضغط حتى ظهور النافذة وقابليتها للاستخدام. «اكتمال البيانات» = حتى انتهاء آخر طلب بيانات بدأ أثناء فتحها (يساوي الجاهزية إن لم يكن هناك طلب). الزمن يبدأ عند استدعاء فتح النافذة؛ تحميل وحدتها الكسولة يُقاس منفصلاً أدناه.</p></div>';
    var withNet = st.rows.filter(function (r) { return r.nCount; }).sort(function (a, b) { return (b.nC || b.nU || 0) - (a.nC || a.nU || 0); });
    var local = st.rows.filter(function (r) { return r.cCount; }).sort(function (a, b) { return (b.cU || 0) - (a.cU || 0); });
    h += '<div class="set-sec"><h3>🌐 النتائج مع الشبكة</h3>' + (withNet.length ? '<table class="set-tbl"><tr><th>النافذة</th><th class="n">عيّنات</th><th class="n">جاهزية</th><th class="n">اكتمال</th><th class="n">حجم</th></tr>' +
      withNet.map(function (r) { return '<tr><td>' + wn(r.p) + '</td><td class="n">' + r.nCount + '</td><td class="n">' + fmtMs(r.nU) + '</td><td class="n">' + fmtMs(r.nC) + '</td><td class="n">' + fmtB(r.nBytes) + '</td></tr>'; }).join('') + '</table>' : '<p class="set-note">لا عيّنات بعد.</p>') + '</div>';
    h += '<div class="set-sec"><h3>📱 النتائج من الجهاز (بلا شبكة)</h3>' + (local.length ? '<table class="set-tbl"><tr><th>النافذة</th><th class="n">عيّنات</th><th class="n">جاهزية</th></tr>' +
      local.map(function (r) { return '<tr><td>' + wn(r.p) + '</td><td class="n">' + r.cCount + '</td><td class="n">' + fmtMs(r.cU) + '</td></tr>'; }).join('') + '</table>' : '<p class="set-note">لا عيّنات بعد.</p>') + '</div>';
    var mods = root.TPerf ? root.TPerf.modules() : [], mm = {};
    mods.forEach(function (m) { var o = mm[m.m] || (mm[m.m] = { c: [], n: [] }); (m.k === 'c' ? o.c : o.n).push(m.ms); });
    var mk = Object.keys(mm);
    h += '<div class="set-sec"><h3>🧩 تحميل الوحدات (الأجزاء الكسولة)</h3>' + (mk.length ? '<table class="set-tbl"><tr><th>الوحدة</th><th class="n">من الجهاز</th><th class="n">من الشبكة</th></tr>' +
      mk.map(function (k) { var o = mm[k]; return '<tr><td dir="ltr">' + esc(k) + '</td><td class="n">' + (o.c.length ? o.c.length + '× ' + fmtMs(med(o.c)) : '—') + '</td><td class="n">' + (o.n.length ? o.n.length + '× ' + fmtMs(med(o.n)) : '—') + '</td></tr>'; }).join('') + '</table>' : '<p class="set-note">لم تُحمَّل وحدة كسولة منذ بدء القياس.</p>') + '</div>';
    h += '<div class="set-sec"><h3>💡 مقترحات مبنية على قياساتك</h3>' + perfTips(st).map(function (t) { return '<div class="set-tip">' + t + '</div>'; }).join('') + '</div>';
    h += '<div class="upd-acts"><button class="btn btn-secondary" onclick="setPerfRefresh()">🔄 تحديث العرض</button><button class="btn btn-secondary" onclick="setPerfClear()">🗑️ مسح القياسات</button></div>';
    body().innerHTML = h;
  }
  root.setPerfRefresh = perfPaint;
  root.setPerfClear = function () { if (confirm('مسح كل قياسات الأداء المحفوظة على هذا الجهاز؟')) { root.TPerf.clear(); perfPaint(); } };

  var fmtBh = function (b) { return '<bdi dir="ltr">' + fmtB(b) + '</bdi>'; };   // الأرقام والوحدات اتجاهها ثابت داخل نص عربي
  /* ---------- الذاكرة والاستخدام (شاشة المراقب) ----------
     ملخص التنزيل لكل الحسابات للمدير، ثم أحجام قاعدة البيانات والملفات والمستودع وقراءة الحصة الرسمية، ثم تفاصيل التنزيل. */
  var K_MON = 'tower_usage_monitor_v2', K_MON_OLD = 'tower_usage_monitor_v1';
  var PERIODS = { today: ['اليوم', 1], d7: ['آخر 7 أيام', 7], d30: ['آخر 30 يوماً', 30] };
  var isOffline = function () { return navigator.onLine === false; };
  function bagDay(ts) { return new Date(ts + 3 * 3600e3).toISOString().slice(0, 10); }
  /* التخزين المحلي للأوفلاين: ملخّص الأحجام والحدود ووقت القراءة فقط. لا أسماء حسابات ولا تفاصيلها (لا مجموع الحسابات، لا جداول، لا uid):
     القائمة بيضاء، وتُربط بمعرّف مُجزَّأ لحساب المدير حتى لا يقرأها غيره على الجهاز نفسه. */
  function uhash() { var t = String((root.CS_AUTH && root.CS_AUTH.uid) || (typeof CS_AUTH !== 'undefined' && CS_AUTH && CS_AUTH.uid) || ''), h = 5381; for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return t ? 'u' + (h >>> 0).toString(36) : ''; }
  var nn = function (v) { var x = Number(v); return v == null || !isFinite(x) ? null : x; };
  var sPrev = function (p) { return p && nn(p.bytes) != null ? { at: p.at ? String(p.at).slice(0, 40) : null, bytes: nn(p.bytes) } : null; };
  var sLim = function (L) { L = L || {}; return { plan_bytes: nn(L.plan_bytes), plan_source: L.plan_source ? String(L.plan_source).slice(0, 120) : null, watch_bytes: nn(L.watch_bytes) }; };
  function slimMon(m) {
    var st = m.storage || {};
    return {
      db: { bytes: nn(m.db.bytes), prev: sPrev(m.db.prev), limits: sLim(m.db.limits) },
      storage: st.available ? { available: true, objects: nn(st.objects), bytes: nn(st.bytes), prev: sPrev(st.prev), limits: sLim(st.limits) } : { available: false, reason: String(st.reason || '').slice(0, 40), limits: sLim(st.limits) },
      github: { prev: sPrev(m.github && m.github.prev), limits: sLim(m.github && m.github.limits) },
      egress: { has_data: !!m.egress.has_data, d30_bytes: nn(m.egress.d30_bytes), d30_prev_bytes: nn(m.egress.d30_prev_bytes), d7_bytes: nn(m.egress.d7_bytes), d7_prev_bytes: nn(m.egress.d7_prev_bytes), limits: sLim(m.egress.limits), source: String(m.egress.source || '').slice(0, 80) }
    };
  }
  function slimOff(d) {
    if (!d || !d.resources) return null;
    var o = { source: String(d.source || '').slice(0, 140), fetched_at: String(d.fetched_at || '').slice(0, 40), plan: d.plan ? String(d.plan).slice(0, 12) : null, resources: {} };
    ['database', 'storage', 'egress'].forEach(function (k) {
      var r = d.resources[k]; if (!r) return;
      o.resources[k] = { name: String(r.name || '').slice(0, 60), meter: String(r.meter || '').slice(0, 40), matched: r.matched === true, reasons: (r.reasons || []).slice(0, 8).map(function (x) { return String(x).slice(0, 40); }),
        scope: r.scope === 'project' ? 'project' : 'organization', period: r.period === 'cycle' ? 'cycle' : 'point', variant: r.variant ? String(r.variant).slice(0, 20) : null, aggregation: r.aggregation ? String(r.aggregation).slice(0, 12) : null,
        used_bytes: nn(r.used_bytes), current_bytes: nn(r.current_bytes), used_gb_hrs: nn(r.used_gb_hrs), quota_gb_hrs: nn(r.quota_gb_hrs), quota_percent: nn(r.quota_percent), avg_bytes: nn(r.avg_bytes), basis_label: r.basis_label ? String(r.basis_label).slice(0, 90) : null, quantity: nn(r.quantity), quota_bytes: nn(r.quota_bytes), quota_source: r.quota_source ? String(r.quota_source).slice(0, 140) : null, error: r.error ? String(r.error).slice(0, 40) : null,
        catalog: r.catalog ? { unit: String(r.catalog.unit || '').slice(0, 12), kind: String(r.catalog.kind || '').slice(0, 16) } : null };
    });
    return o;
  }
  function loadCache() {
    try { localStorage.removeItem(K_MON_OLD); } catch (e) {}   // نسخة تجريبية سابقة كانت تحفظ تفاصيل الحسابات
    try {
      var c = JSON.parse(localStorage.getItem(K_MON) || 'null');
      if (!c || c.v !== 2 || !c.u || c.u !== uhash() || !c.mon || !c.mon.db || !c.mon.egress || !isAdmin()) { if (c) localStorage.removeItem(K_MON); return null; }
      return c;
    } catch (e) { try { localStorage.removeItem(K_MON); } catch (e2) {} return null; }
  }
  function saveCache(mon, gh, off) { try { localStorage.setItem(K_MON, JSON.stringify({ v: 2, u: uhash(), at: Date.now(), mon: slimMon(mon), gh: gh && gh.kb != null ? { kb: nn(gh.kb) } : null, off: slimOff(off) })); } catch (e) {} }
  function localPeriod(days) {
    var L = root.TMeter.local(), from = bagDay(Date.now() - (days - 1) * 86400e3), tot = { n: 0, b: 0, be: 0, bu: 0, e: 0, ms: 0 }, sec = {}, route = {}, tbl = {}, byDay = {}, anyDay = Object.keys(L.agg).length > 0;
    Object.keys(L.agg).forEach(function (d) {
      if (d < from) return; var k = (L.agg[d] || {}).k || {};
      Object.keys(k).forEach(function (key) {
        var o = k[key], p = key.split('|');
        ['n', 'b', 'be', 'bu', 'e', 'ms'].forEach(function (f) { tot[f] += o[f] || 0; });
        [[sec, p[0]], [route, p[1]], [tbl, p[2]]].forEach(function (x) { if (!x[1]) return; var t = x[0][x[1]] || (x[0][x[1]] = { n: 0, b: 0 }); t.n += o.n; t.b += o.b; });
        var bd = byDay[d] || (byDay[d] = { d: d, n: 0, b: 0 }); bd.n += o.n; bd.b += o.b;
      });
    });
    var top = function (m, lim) { return Object.keys(m).map(function (k) { return { k: k, n: m[k].n, b: m[k].b }; }).sort(function (a, b) { return b.b - a.b || b.n - a.n; }).slice(0, lim); };
    return { tot: tot, sec: top(sec, 8), route: top(route, 8), tbl: top(tbl, 8), days: Object.keys(byDay).sort().reverse().map(function (d) { return byDay[d]; }), since: L.since, dropped: L.dropped, anyDay: anyDay };
  }
  function listTbl(rows, nameFn, headK) {
    if (!rows || !rows.length) return '<p class="set-note">لا بيانات في هذه الفترة.</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.b) || 0; })) || 1;
    return '<table class="set-tbl"><tr><th>' + headK + '</th><th class="n">طلبات</th><th class="n">تنزيل</th></tr>' + rows.map(function (r) {
      return '<tr><td>' + nameFn(r.k) + '<div class="set-bar"><i style="width:' + Math.max(2, Math.round((Number(r.b) || 0) / max * 100)) + '%"></i></div></td><td class="n">' + fmtN(r.n) + '</td><td class="n">' + fmtBh(r.b) + '</td></tr>'; }).join('') + '</table>';
  }
  var secName = function (k) { return wn(k); }, code = function (k) { return '<span dir="ltr">' + esc(k) + '</span>'; };

  /* ---- حالة قراءة الخادم ---- */
  var srv = { mon: null, sum: null, sumError: null, gh: null, off: null, offSaved: null, at: null, status: 'idle', err: null, fromCache: false, editing: null, uh: null, generation: null, refreshing: false };
  /* تبدّل الجلسة (خروج/دخول بحساب آخر في التبويب نفسه): كل ما في ذاكرة الصفحة من بيانات المراقب (مجموع الحسابات، التفاصيل، الأحجام، الحدود) يُمسح
     قبل أي عرض أو قراءة؛ والمخزن المحلي لا يُقرأ إلا لنفس الحساب (loadCache). */
  function syncSession() {
    var h = uhash(), generation = _csAuthGen;
    if (srv.uh === h && srv.generation === generation) return;
    Object.assign(srv, { mon: null, sum: null, sumError: null, gh: null, off: null, offSaved: null, at: null,
      status: 'idle', err: null, fromCache: false, editing: null, uh: h, generation: generation, refreshing: false });
  }
  function pctLevel(p) { return p >= 100 ? 'over' : p >= 90 ? 'danger' : p >= 75 ? 'warn' : 'ok'; }
  var LV_TXT = { over: '⛔ تجاوز الحد', danger: '🔴 قريب جداً من الحد', warn: '🟠 يقترب من الحد', ok: '🟢 ضمن الحد' };
  /* قاعدة المقارنة: «حد المراقبة» يقارَن دائماً بالحجم المقيس. «حد الخطة» لا يُستعمل إلا مع قياس رسمي مطابق في المصدر والوحدة والفترة والنطاق:
       قاعدة/Storage: قراءة رسمية من دالة الخادم (database_size / storage_size) بوحدة bytes مؤكدة وتجميع «آخر قيمة» (حجم لحظي، نطاق المشروع) — وتُقارَن هذه القراءة الرسمية لا القياس المحلي.
       GitHub: قياس GitHub API نفسه (حجم المستودع، bytes، لحظي، المستودع نفسه).
       تنزيل التطبيق: لا يطابق أبداً (قياس التطبيق لـRPC فقط، آخر 30 يوماً متحركة، ليس دورة الفوترة الرسمية) فلا يُقارَن بحد الخطة. */
  /* الحصص: «حصة الخطة» تُعرض فقط حين تُرجع دالة الخادم قياساً رسمياً مطابقاً للحصة (العدّاد/الوحدة/التجميع/النطاق/الفترة/المتغيّر مُتحقَّق منها
     بكتالوج Supabase). GitHub: حجم مستودع المصدر مقابل 1 GB «الحد الموصى به لمستودعات مصدر GitHub Pages» (توثيق GitHub). «حد المراقبة» اختياري ولا يُحتسب حصة. */
  var FREE_DB_REFERENCE_BYTES = 500 * 1048576, GH_LIMIT = 1073741824;
  var REASON = { unit_not_byte: 'وحدة العدّاد في الكتالوج ليست بايت', kind_not_level: 'العدّاد ليس حجماً لحظياً', display_aggregation_not_level: 'تجميع العرض في الكتالوج ليس «آخر/أقصى قيمة»', kind_not_counter: 'العدّاد ليس تراكمياً', cycle_aggregation_not_sum: 'تجميع الدورة في الكتالوج ليس مجموعاً',
    variant_missing: 'متغيّر «غير المخزَّن مؤقتاً» غير موجود في الكتالوج', meter_not_in_catalog: 'العدّاد غير موجود في كتالوج Supabase', meter_deprecated: 'العدّاد مُهمَل في الكتالوج', cycle_day_not_set: 'لم يُضبط يوم بدء دورة الفوترة (BILLING_CYCLE_DAY) فالفترة غير معروفة', plan_not_set: 'لم تُضبط الخطة (PLAN) في أسرار الدالة',
    granularity_not_daily: 'الرد ليس بتجميع يومي فلا يمكن بناء متوسط الحجم اليومي', gb_hours_not_derivable: 'لا يمكن اشتقاق GB-Hrs من رد العدّاد', cycle_unit_not_gb_hours: 'وحدة الدورة في الكتالوج ليست GB-Hrs',
    quota_not_on_this_meter: 'حصة هذه الخطة معرَّفة على مقياس آخر (حجم القرص) لا على هذا العدّاد', response_aggregation_mismatch: 'تجميع رد الواجهة لا يوافق نوع الحصة' };
  var reasonTxt = function (c) { return REASON[c] || c; };
  function offData() { return srv.off && srv.off.st === 'ok' ? srv.off.data : (srv.fromCache ? srv.offSaved : null); }
  function offRes(key) { var d = offData(); return d && d.resources ? d.resources[key] || null : null; }
  var SCOPE_T = { project: 'نطاق المشروع', organization: 'نطاق المنظمة' }, PERIOD_T = { point: 'قيمة لحظية (آخر 24 ساعة)', cycle: 'من بداية دورة الفوترة' };
  function quotaWhy(key) {
    var r = offRes(key);
    if (r) return r.error ? 'تعذّرت قراءة حصة العدّاد الرسمي (' + r.error + ') — الحجم الحالي ظاهر' : (r.reasons || []).map(reasonTxt).join('؛ ') || 'القياس الرسمي غير مطابق للحصة';
    if (srv.off && srv.off.st === 'not_linked') return 'المصدر الرسمي غير مربوط';
    if (srv.off && srv.off.st === 'needs_setup') return 'المصدر الرسمي يحتاج تهيئة';
    if (srv.off && srv.off.st === 'offline') return 'أوفلاين ولا قراءة رسمية محفوظة';
    if (srv.off && srv.off.st === 'denied') return 'رفض Supabase الوصول (403)';
    if (srv.off && srv.off.st === 'error') return 'تعذّرت قراءة المصدر الرسمي';
    return 'لا قراءة رسمية متاحة';
  }
  function cmpBlock(limit, label, used, src, kind, usedTag) {
    var pct = used / limit * 100, lv = pctLevel(pct), rem = limit - used;
    return '<div class="mon-lim ' + lv + '" data-cmp="' + kind + '"><div class="mon-row"><span>' + label + '</span><b>' + fmtBh(limit) + '</b></div>' +
      '<div class="mon-row"><span>المستخدم' + (usedTag || '') + '</span><b>' + fmtBh(used) + ' (' + (kind === 'reference' || pct < 10 ? pct.toFixed(1) : Math.round(pct)) + '٪)</b></div>' +
      '<div class="mon-row"><span>المتبقي</span><b>' + (rem >= 0 ? fmtBh(rem) : 'تجاوز بمقدار ' + fmtBh(-rem)) + '</b></div>' +
      '<div class="mon-bar"><i class="' + lv + '" style="width:' + (kind === 'reference' ? Math.min(100, pct) : Math.min(100, Math.max(1, Math.round(pct)))) + '%"></i></div><div class="mon-lv">' + LV_TXT[lv] + '</div><div class="set-note">' + esc(src) + '</div></div>';
  }
  function quotaBlockOf(r, cached) {
    return cmpBlock(r.quota_bytes, 'حصة الخطة (رسمية)', r.used_bytes, 'المصدر: ' + (r.quota_source || '—') + ' · الأساس: ' + (r.basis_label || '—') + ' · القياس: عدّاد Supabase «' + r.meter + '» (' + (SCOPE_T[r.scope] || '') + '، ' + (PERIOD_T[r.period] || '') + (r.variant ? '، ' + r.variant : '') + ')' + (cached ? ' · محفوظ' : ''), 'plan', ' (رسمي)');
  }
  function gbhBlock(r, cached) {   // حصة Storage الرسمية بوحدة GB-Hrs: المستهلك ÷ حصة الدورة (Free = 744)
    var pct = r.used_gb_hrs / r.quota_gb_hrs * 100, lv = pctLevel(pct), rem = r.quota_gb_hrs - r.used_gb_hrs, f = function (v) { return '<bdi dir="ltr">' + (Math.round(v * 10) / 10) + ' GB-Hrs</bdi>'; };
    return '<div class="mon-lim ' + lv + '" data-cmp="plan" data-gbh="1"><div class="mon-row"><span>حصة الخطة (رسمية) — GB-Hrs</span><b>' + f(r.quota_gb_hrs) + '</b></div>' +
      '<div class="mon-row"><span>المستهلك (رسمي)</span><b>' + f(r.used_gb_hrs) + ' (' + (pct < 10 ? pct.toFixed(1) : Math.round(pct)) + '٪)</b></div>' +
      '<div class="mon-row"><span>المتبقي</span><b>' + (rem >= 0 ? f(rem) : 'تجاوز بمقدار ' + f(-rem)) + '</b></div>' +
      '<div class="mon-bar"><i class="' + lv + '" style="width:' + Math.min(100, Math.max(1, Math.round(pct))) + '%"></i></div><div class="mon-lv">' + LV_TXT[lv] + '</div><div class="set-note">' + esc('المصدر: ' + (r.quota_source || '—') + ' · الأساس: ' + (r.basis_label || '—') + ' · القياس: عدّاد «' + r.meter + '» (نطاق المنظمة، من بداية دورة الفوترة)' + (cached ? ' · محفوظ' : '')) + '</div></div>';
  }
  function limitBlock(metric, used, L) {
    var h = '', r = metric === 'storage' ? offRes('storage') : null;
    if (metric === 'github') h += cmpBlock(GH_LIMIT, 'الحد الموصى به لـ GitHub Pages', used, 'المصدر: توثيق GitHub Pages — «لمستودعات المصدر حد موصى به 1 GB» · القياس: حجم المستودع من GitHub API (مستودع المصدر)', 'doc');
    else if (metric === 'db') h += cmpBlock(FREE_DB_REFERENCE_BYTES, 'مرجع الخطة المجانية', used, 'الحجم الحالي لهذا المشروع من Postgres. استهلاك دورة الفوترة يظهر في بطاقة Supabase الرسمية.', 'reference');
    else if (metric === 'storage') {
      if (r && r.matched && typeof r.avg_bytes === 'number') h += '<div class="mon-row" data-avg-storage="1"><span>متوسط Storage حتى الآن (الدورة)</span><b>' + fmtBh(r.avg_bytes) + '</b></div>';
      if (r && r.matched) h += (typeof r.used_gb_hrs === 'number' && r.quota_gb_hrs ? gbhBlock(r, !(srv.off && srv.off.st === 'ok')) : quotaBlockOf(r, !(srv.off && srv.off.st === 'ok')));
      else h += '<div class="set-note" data-plan-skipped="1">⚠️ حصة الخطة الرسمية غير معروضة: ' + esc(quotaWhy('storage')) + '.</div>';
    } else h += '<div class="set-note" data-plan-skipped="1">ℹ️ هذا قياس يجريه التطبيق (RPC فقط، آخر 30 يوماً متحركة) ولا يُقارَن بحصة Egress الرسمية؛ المقارنة هنا بحد المراقبة فقط.</div>';
    if (metric !== 'github' && L && L.watch_bytes) h += cmpBlock(Number(L.watch_bytes), 'حد المراقبة', used, 'حدّده المدير للتنبيه (ليس حدّ Supabase)', 'watch');
    else if (metric !== 'github' && !(r && r.matched) && (!L || !L.watch_bytes) && metric === 'storage') h += '<div class="set-note">لا حدّ مراقبة مضبوط.</div>';
    return h;
  }
  function editBlock(metric) {
    if (metric === 'github') return '';
    if (srv.editing !== metric) return '<button class="btn btn-secondary mon-edit" data-edit="' + metric + '" onclick="setLimitEdit(\'' + metric + '\')">🎯 ضبط حد المراقبة</button>';
    return '<div class="mon-form" id="monForm_' + metric + '"><div class="set-note">«حد المراقبة» تنبيه اختياري تحدّده أنت، وليس حصة Supabase.</div>' +
      '<label>الحد<span class="mon-in"><input type="number" id="monVal" min="0" step="any" inputmode="decimal" placeholder="مثال: 400"><select id="monUnit"><option value="1048576">MB</option><option value="1073741824">GB</option></select></span></label>' +
      '<div class="upd-acts"><button class="btn btn-primary" onclick="setLimitSave(\'' + metric + '\')">حفظ</button><button class="btn btn-secondary" onclick="setLimitClear(\'' + metric + '\')">إزالة الحد</button><button class="btn btn-secondary" onclick="setLimitEdit(null)">إلغاء</button></div></div>';
  }
  function riseHtml(bytes, prev) {
    if (!prev || prev.bytes == null) return '<div class="set-note">لا قراءة سابقة للمقارنة بعد.</div>';
    var d = bytes - Number(prev.bytes), when = fmtDate(prev.at);
    return '<div class="set-note">' + (d > 0 ? '▲ ارتفع ' + fmtBh(d) : d < 0 ? '▼ انخفض ' + fmtBh(-d) : '＝ بلا تغيير') + ' عن القراءة السابقة (' + when + ': ' + fmtBh(prev.bytes) + ')</div>';
  }
  function card(o) {
    var h = '<div class="mon-card" data-metric="' + o.metric + '" data-state="' + o.state + '"><div class="mon-head"><span class="mon-ic">' + o.icon + '</span><b>' + o.title + '</b></div>';
    if (o.state === 'value') {
      h += '<div class="mon-val">' + fmtBh(o.bytes) + (o.valNote ? '<small>' + o.valNote + '</small>' : '') + '</div>' + (o.extra || '') + riseHtml(o.bytes, o.prev) + limitBlock(o.metric, o.bytes, o.limits);
      h += '<div class="set-note">آخر قراءة: ' + (o.readAt ? fmtDate(o.readAt) : '—') + (o.cached ? ' <span class="set-tag est">محفوظة (ليست حيّة)</span>' : '') + ' · المصدر: ' + esc(o.source) + '</div>';
      if (o.metric === 'db') h += adminTables();
      if (isAdmin()) h += editBlock(o.metric);
    } else h += '<div class="mon-state ' + o.state + '">' + o.msg + '</div>' + (o.extra || '') + (o.state === 'nomeasure' || o.state === 'unavailable' ? '<div class="set-note">المصدر: ' + esc(o.source || '—') + '</div>' : '');
    return h + '</div>';
  }
  function stateMsg(status, err, cachedAt) {
    if (status === 'offline') return { state: 'offline', msg: '📴 أوفلاين — لا يمكن قراءة هذا البند الآن' + (cachedAt ? '. آخر قراءة محفوظة: ' + fmtDate(cachedAt) : '. ولا توجد قراءة محفوظة على هذا الجهاز.') };
    if (status === 'error') return { state: 'error', msg: '⚠️ تعذّرت القراءة: ' + esc(err || 'سبب غير معروف') + (cachedAt ? '. آخر قراءة محفوظة: ' + fmtDate(cachedAt) : '') };
    return { state: 'loading', msg: '⏳ جارٍ القراءة…' };
  }
  function monitorCards() {
    var m = srv.mon, gh = srv.gh, h = '';
    var fail = srv.status === 'offline' || srv.status === 'error' || srv.status === 'loading' && !m;
    var cachedAt = m ? (srv.fromCache ? srv.at : null) : (loadCache() || {}).at;
    var base = function (metric, icon, title) { return { metric: metric, icon: icon, title: title }; };
    var list = [];
    if (!m || (fail && !srv.fromCache)) {
      var sm = stateMsg(srv.status, srv.err, cachedAt);
      ['db:🗄️:قاعدة بيانات Supabase', 'storage:🗂️:ملفات Supabase Storage', 'github:🐙:مستودع GitHub', 'egress:🌐:الشبكة — تنزيل يقيسه التطبيق'].forEach(function (x) { var p = x.split(':'); list.push(Object.assign(base(p[0], p[1], p[2]), sm)); });
    } else {
      var rd = srv.at, cached = srv.fromCache;
      list.push(Object.assign(base('db', '🗄️', 'قاعدة بيانات Supabase'), { state: 'value', bytes: m.db.bytes, prev: m.db.prev, limits: m.db.limits, readAt: rd, cached: cached, source: 'Postgres: pg_database_size() — قياس الخادم' }));
      var st = m.storage;
      if (st.available) list.push(Object.assign(base('storage', '🗂️', 'ملفات Supabase Storage'), { state: 'value', bytes: Number(st.bytes), prev: st.prev, limits: st.limits, readAt: rd, cached: cached, source: 'جدول storage.objects — قياس الخادم', valNote: ' · ' + fmtN(st.objects) + ' ملف' }));
      else list.push(Object.assign(base('storage', '🗂️', 'ملفات Supabase Storage'), { state: 'unavailable', msg: st.reason === 'no_storage_schema' ? 'ℹ️ لا يُستخدم Storage في هذا المشروع (لا يوجد مخطط storage) — ليس صفراً مقيساً بل غير مستخدم.' : '⚠️ تعذّرت القراءة: ليس للخادم صلاحية قراءة storage.objects', source: 'storage.objects', extra: (offRes('storage') && offRes('storage').matched) ? quotaBlockOf(offRes('storage'), !(srv.off && srv.off.st === 'ok')) : '<div class="set-note" data-plan-skipped="1">⚠️ حصة الخطة الرسمية غير معروضة: ' + esc(quotaWhy('storage')) + '.</div>' }));
      if (gh && gh.kb != null) list.push(Object.assign(base('github', '🐙', 'مستودع GitHub'), { state: 'value', bytes: gh.kb * 1024, prev: m.github.prev, limits: m.github.limits, readAt: rd, cached: cached, source: 'واجهة GitHub العامة (حجم مستودع Git، ليس الصفحات المنشورة)' }));
      else if (isOffline()) list.push(Object.assign(base('github', '🐙', 'مستودع GitHub'), stateMsg('offline', null, null)));
      else list.push(Object.assign(base('github', '🐙', 'مستودع GitHub'), { state: 'error', msg: '⚠️ تعذّرت القراءة: ' + esc((gh && gh.err) || 'سبب غير معروف'), source: 'GitHub API' }));
      var e = m.egress;
      if (!e.has_data) list.push(Object.assign(base('egress', '🌐', 'الشبكة — تنزيل يقيسه التطبيق'), { state: 'nomeasure', msg: '📭 لا قياسات بعد — لم يرفع أي جهاز قياساته للخادم. (هذا ليس صفراً.)', source: e.source }));
      else {
        var up = e.d7_bytes - e.d7_prev_bytes, ex = '<div class="set-note">آخر 7 أيام: <b>' + fmtBh(e.d7_bytes) + '</b> · ' + (e.d7_prev_bytes ? 'قبلها 7 أيام: ' + fmtBh(e.d7_prev_bytes) + ' (' + (up > 0 ? '▲ ارتفاع ' : up < 0 ? '▼ انخفاض ' : '＝ ') + fmtBh(Math.abs(up)) + ')' : 'لا قياس للأسبوع الذي قبله للمقارنة') + '</div>';
        list.push(Object.assign(base('egress', '🌐', 'الشبكة — تنزيل يقيسه التطبيق'), { state: 'value', bytes: e.d30_bytes, prev: e.d30_prev_bytes ? { at: null, bytes: e.d30_prev_bytes } : null, limits: e.limits, readAt: rd, cached: cached, source: e.source + ' — كل الأجهزة التي رفعت قياسها', valNote: ' · آخر 30 يوماً (ليس دورة الفوترة)', extra: ex }));
        if (e.d30_bytes === 0) list[list.length - 1].valNote += ' · صفر مقيس: لا تنزيل مسجَّل';
      }
    }
    return { db: card(list[0]), space: card(list[1]) + card(list[2]), egress: card(list[3]) };
  }
  /* ---- المصدر الرسمي (بطاقة مستقلة) ---- */
  function officialCard() {
    var o = srv.off, st = o ? o.st : 'loading', h = '<div class="mon-card" data-metric="official" data-state="' + st + '"><div class="mon-head"><span class="mon-ic">🏛️</span><b>استهلاك Supabase الرسمي</b></div>';
    h += '<div class="set-note">أرقام Supabase نفسها (من دالة على خادمك)، منفصلة تماماً عن قياس التنزيل في التطبيق.</div>';
    if (!o) h += '<div class="mon-state loading">' + (isOffline() ? '📴 أوفلاين — لا يمكن قراءة المصدر الرسمي' : '⏳ جارٍ القراءة…') + '</div>';
    else if (o.st === 'offline') h += '<div class="mon-state offline">📴 أوفلاين — لا يمكن قراءة المصدر الرسمي الآن.</div>';
    else if (o.st === 'not_linked') h += '<div class="mon-state unavailable">🔌 المصدر الرسمي غير مربوط: دالة الخادم <span dir="ltr">official-usage</span> غير منشورة. يحتاج تهيئة من المالك (انظر SETUP_AR.md).</div>';
    else if (o.st === 'needs_setup') h += '<div class="mon-state unavailable">🔧 الدالة منشورة لكنها تحتاج تهيئة: ينقص ' + esc((o.missing || []).join('، ')) + '. المفتاح يُحفظ سراً على الخادم ولا يدخل التطبيق.</div>';
    else if (o.st === 'denied') h += '<div class="mon-state error">رفض Supabase قراءة الحصة الرسمية (403). راجع صلاحية قراءة الفوترة للرمز في Supabase.</div>';
    else if (o.st === 'error') h += '<div class="mon-state error">⚠️ تعذّرت القراءة: ' + esc(o.why) + '</div>';
    else if (o.st === 'ok') {
      var d = o.data;
      ['database', 'storage', 'egress'].forEach(function (k) {
        var r = d.resources && d.resources[k]; if (!r) return;
        var sz = typeof r.current_bytes === 'number' ? fmtBh(r.current_bytes) + ' <span class="set-tag est">الحجم الحالي</span>' : typeof r.used_bytes === 'number' ? fmtBh(r.used_bytes) : '<span class="set-tag na">غير متاح</span>';
        h += '<div class="off-res" data-res="' + k + '" data-matched="' + (r.matched ? '1' : '0') + '"><div class="set-kv"><span>' + esc(r.name) + '</span><b>' + sz + '</b></div>';
        if (r.matched) h += (k === 'storage' && typeof r.avg_bytes === 'number' ? '<div class="set-kv" data-avg-storage="1"><span>متوسط Storage حتى الآن (الدورة)</span><b>' + fmtBh(r.avg_bytes) + '</b></div>' : '') + (typeof r.used_gb_hrs === 'number' && r.quota_gb_hrs ? gbhBlock(r, false) : quotaBlockOf(r, false));
        else if (r.error) h += '<div class="set-note" data-quota-error="1">⚠️ تعذّرت قراءة الحصة (' + esc(r.error) + ') — الحجم أعلاه لم يتأثر.</div>';
        else h += '<div class="set-note" data-no-pct="1">لا نسبة رسمية: ' + esc((r.reasons || []).map(reasonTxt).join('؛ ') || 'القياس غير مطابق للحصة') + '.</div>';
        if (r.catalog) h += '<div class="set-note">الكتالوج: وحدة «' + esc(r.catalog.unit) + '» · نوع «' + esc(r.catalog.kind) + '» · تجميع الرد «' + esc(r.aggregation || '—') + '»</div>';
        h += '</div>';
      });
      h += '<div class="set-note">المصدر: ' + esc(d.source) + ' · آخر قراءة: ' + fmtDate(d.fetched_at) + (d.plan ? ' · الخطة المعلنة: ' + esc(d.plan) : '') + '. الكتالوج لا يحوي حصصاً؛ الحصص من صفحة أسعار Supabase المنشورة وتُعرض نسبتها فقط عند تطابق القياس.</div>';
    }
    return h + '</div>';
  }
  async function officialFetch() {
    if (isOffline()) return { st: 'offline' };
    var tok = null; try { tok = root.TMeter ? root.TMeter.beginRest('functions_official_usage') : null; } catch (e) {}
    var controller = new AbortController(), timeout = setTimeout(function () { controller.abort(); }, 15000);
    try {
      var r = await fetch(SUPABASE_URL + '/functions/v1/official-usage', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + SUPABASE_KEY }, body: JSON.stringify({ token: CS_AUTH.token }), signal: controller.signal });
      var txt = await r.text(); try { root.TMeter.end(tok, r, txt, false); } catch (e) {}
      var j = null; try { j = JSON.parse(txt); } catch (e) {}
      if (r.status === 404 || !j) return { st: 'not_linked' };
      if (j.ok === true) return { st: 'ok', data: j };
      if (j.code === 'not_configured') return { st: 'needs_setup', missing: j.missing };
      if (j.code === 'upstream_failed' && Object.values(j.errors || {}).includes('upstream_denied_403')) return { st: 'denied' };
      return { st: 'error', why: (j.code || 'http_' + r.status) + (j.why ? ' (' + j.why + ')' : '') + (j.errors ? ' — ' + Object.keys(j.errors).map(function (k) { return k + ':' + j.errors[k]; }).join('، ') : '') };
    } catch (e) { try { root.TMeter.end(tok, null, null, true); } catch (e2) {} return { st: isOffline() ? 'offline' : 'error', why: 'تعذّر الاتصال بالخادم' }; }
    finally { clearTimeout(timeout); }
  }
  function adminTables() {
    var m = srv.mon; if (!m || !m.tables) return '';
    var open = $('usageLargestTables') && $('usageLargestTables').open;
    return '<details id="usageLargestTables"' + (open ? ' open' : '') + '><summary>أكبر الجداول</summary><table class="set-tbl"><tr><th>الجدول</th><th class="n">حجم</th><th class="n">صفوف</th></tr>' + m.tables.map(function (t) {
      return '<tr><td dir="ltr">' + esc(t.name) + '</td><td class="n">' + fmtBh(t.bytes) + '</td><td class="n">' + fmtN(t.rows) + (t.rows_exact ? '' : ' <span class="set-tag est">تقدير</span>') + '</td></tr>'; }).join('') + '</table><p class="set-note">أعداد الصفوف التقديرية مبيّنة في الجدول.</p></details>';
  }
  function dayTable(rows, emptyMsg) {
    if (!rows.length) return '<p class="set-note">' + emptyMsg + '</p>';
    return '<table class="set-tbl"><tr><th>اليوم</th><th class="n">طلبات</th><th class="n">تنزيل</th></tr>' + rows.map(function (r) { return '<tr><td dir="ltr">' + esc(r.d) + '</td><td class="n">' + fmtN(r.n) + '</td><td class="n">' + fmtBh(r.b) + '</td></tr>'; }).join('') + '</table>';
  }
  function centralUsage() {
    var sum = srv.sum;
    var h = '<div class="set-sec" id="allBlock"><h3>تنزيل Supabase لكل الحسابات والأجهزة</h3>';
    if (sum && sum.first_day) {
      h += Object.keys(PERIODS).map(function (key) {
        return '<div class="set-kv" data-total-period="' + key + '"><span>' + PERIODS[key][0] + '</span><b>' + fmtBh(sum[key].bytes) + '</b></div>';
      }).join('');
    } else {
      var message = sum ? 'لا قياسات مركزية بعد.' : srv.sumError ||
        (isOffline() ? 'أوفلاين — تعذّرت قراءة المجموع.' : srv.refreshing ? 'جارٍ قراءة المجموع…' : 'لم يُقرأ المجموع بعد.');
      h += '<p class="set-note">' + esc(message) + '</p>';
    }
    return h + '<p class="set-note">من الطلبات التي سجّلها التطبيق ورفعتها الأجهزة. بعض الأحجام تقديرية. الفترات بتوقيت بغداد.</p></div>';
  }
  function usagePaint() {
    syncSession();
    var adm = isAdmin(), h = '';
    h += '<div class="mon-top"><span>' + (srv.refreshing ? '⏳ جارٍ التحديث…' : srv.at ? 'آخر تحديث: ' + fmtDate(srv.at) + (srv.fromCache ? ' (محفوظ)' : '') : adm ? 'لم تُقرأ بعد' : '') + '</span>' + (adm ? '<button class="btn btn-primary" id="setUsageRefresh" onclick="setUsageRefresh()">🔄 تحديث</button>' : '') + '</div>';
    var mc = adm ? monitorCards() : null;
    if (adm) h += '<div id="monCards">' + mc.db + centralUsage() + mc.space + officialCard() + '</div>';
    else h += '<div class="set-sec"><h3>🗄️ الحجم والحدود</h3><p class="set-note">أحجام قاعدة البيانات والملفات والمستودع وحدودها تظهر للمدير فقط.</p></div>';
    h += '<h3 class="mon-sec" id="dlHead">تفاصيل التنزيل</h3>' + (adm ? '<div id="dlCards">' + mc.egress + '</div>' : '');
    h += '<div class="set-tabs">' + Object.keys(PERIODS).map(function (k) { return '<button class="' + (usagePeriod === k ? 'on' : '') + '" onclick="setUsagePeriod(\'' + k + '\')">' + PERIODS[k][0] + '</button>'; }).join('') + '</div>';
    var lp = localPeriod(PERIODS[usagePeriod][1]), t = lp.tot;
    h += '<div class="set-sec" id="devBlock"><h3>📱 تنزيل هذا الجهاز <span class="set-tag">يقيسه التطبيق</span></h3>' +
      '<div class="set-kv"><span>بدأ القياس المحلي</span><b>' + (lp.since ? fmtDate(lp.since) : '—') + '</b></div>' +
      (lp.anyDay ? '<div class="set-kv"><span>طلبات Supabase (' + PERIODS[usagePeriod][0] + ')</span><b>' + fmtN(t.n) + '</b></div><div class="set-kv"><span>المُنزَّل</span><b>' + (t.n === 0 ? '0 B — لا طلبات مسجَّلة في هذه الفترة' : fmtBh(t.b)) + (t.be ? ' <span class="set-tag est">منه ' + fmtBh(t.be) + ' تقدير</span>' : '') + '</b></div>' +
        '<div class="set-kv"><span>طلبات فاشلة</span><b>' + fmtN(t.e) + '</b></div><div class="set-kv"><span>متوسط زمن الطلب</span><b>' + (t.n ? fmtMs(Math.round(t.ms / t.n)) : '—') + '</b></div>' + (t.bu ? '<div class="set-kv"><span>طلبات بلا حجم معروف</span><b>' + fmtN(t.bu) + '</b></div>' : '')
        : '<p class="set-note">📭 لا قياسات بعد على هذا الجهاز (لم يُسجَّل أي طلب منذ بدء القياس).</p>') +
      '<p class="set-note">التنزيل فقط عبر طلبات Supabase (لا الرفع، ولا Auth/Storage). حجم الرد الفعلي المنقول عند توفره وإلا يُقدَّر ويُعلَّم «تقدير». هذا ليس استهلاك Supabase الرسمي.' + (lp.dropped ? ' فُقد عدّ ' + fmtN(lp.dropped) + ' طلب من الرفع المركزي لامتلاء الطابور.' : '') + '</p></div>';
    if (adm) {
      var sm = srv.sum, p = sm && sm[usagePeriod];
      if (p && sm.first_day) {
        h += '<div class="set-sec"><h3>كل الحسابات والأجهزة — ' + PERIODS[usagePeriod][0] + '</h3>' +
          '<div class="set-kv"><span>طلبات Supabase</span><b>' + fmtN(p.requests) + '</b></div>' +
          '<div class="set-kv"><span>المُنزَّل</span><b>' + fmtBh(p.bytes) + (p.bytes_est ? ' <span class="set-tag est">منه ' + fmtBh(p.bytes_est) + ' تقدير</span>' : '') + '</b></div>' +
          '<div class="set-kv"><span>حسابات / أجهزة رفعت قياسها</span><b>' + fmtN(p.accounts) + ' / ' + fmtN(p.devices) + '</b></div>' +
          '<div class="set-kv"><span>طلبات فاشلة</span><b>' + fmtN(p.errors) + '</b></div></div>';
        h += '<div class="set-sec"><h3>حسب القسم</h3>' + listTbl(p.by_section, secName, 'القسم') + '</div><div class="set-sec"><h3>حسب الـRPC</h3>' + listTbl(p.by_route, code, 'المسار') + '</div>' +
          '<div class="set-sec"><h3>حسب الجدول</h3>' + listTbl(p.by_table, code, 'الجدول') + '</div><div class="set-sec"><h3>حسب الحساب</h3>' + listTbl(p.by_account, function (k) { return esc(k); }, 'الحساب') + '</div>' +
          '<div class="set-sec" id="dailyBlock"><h3>📅 التفاصيل اليومية — ' + PERIODS[usagePeriod][0] + '</h3>' + dayTable((p.by_day || []).slice().reverse(), 'لا نشاط مرفوع في هذه الفترة.') + '</div>';
      }
    } else {
      h += '<div class="set-sec"><h3>حسب القسم</h3>' + listTbl(lp.sec, secName, 'القسم') + '</div><div class="set-sec"><h3>حسب الـRPC</h3>' + listTbl(lp.route, code, 'المسار') + '</div><div class="set-sec"><h3>حسب الجدول</h3>' + listTbl(lp.tbl, code, 'الجدول') + '</div>' +
        '<div class="set-sec" id="dailyBlock"><h3>📅 التفاصيل اليومية لهذا الجهاز</h3>' + dayTable(lp.days, 'لا طلبات مسجَّلة في هذه الفترة.') + '</div>' +
        '<div class="set-sec"><h3>🧮 مجموع كل الحسابات والأجهزة</h3><p class="set-note">يظهر للمدير فقط.</p></div>';
    }
    body().innerHTML = h;
  }
  root.setUsagePeriod = function (k) { usagePeriod = k; usagePaint(); };
  root.setLimitEdit = function (m) { srv.editing = m; usagePaint(); if (m) { var k = $('monKind'); if (k) k.onchange = function () { $('monSrcRow').style.display = k.value === 'plan' ? '' : 'none'; }; } };
  function limitCall(metric, bytes) {
    var kind = 'watch', src = '';
    return csCall('app_usage_limit_set', { p_metric: metric, p_kind: kind, p_bytes: bytes, p_source: null }).then(function (r) {
      if (r && r.ok === true) { srv.editing = null; showToast('✅ حُفظ', 'success'); return usageLoadServer(false); }
      showToast('❌ ' + (r && r.code === 'source_required' ? 'اكتب مصدر حد الخطة' : (r && r.code) || 'فشل الحفظ'), 'error');
    });
  }
  root.setLimitSave = function (metric) {
    var v = parseFloat(($('monVal') || {}).value), u = parseFloat(($('monUnit') || {}).value);
    if (!(v > 0)) { showToast('⚠️ اكتب رقماً أكبر من صفر', 'error'); return; }
    return limitCall(metric, Math.round(v * u));
  };
  root.setLimitClear = function (metric) { return limitCall(metric, null); };

  async function usageLoadServer(force) {
    syncSession();
    if (!isAdmin() || srv.refreshing) return;
    var generation = srv.generation, cache = loadCache();
    var current = function () { return generation === _csAuthGen && isAdmin(); };
    var paint = function () { if (view === 'usage' && !srv.editing) usagePaint(); };
    srv.sum = null; srv.sumError = null; srv.err = null;
    if (isOffline()) {
      if (cache) {
        srv.mon = cache.mon; srv.gh = cache.gh; srv.at = cache.at; srv.offSaved = cache.off; srv.fromCache = true;
      } else if (srv.mon) srv.fromCache = true;
      srv.off = { st: 'offline' }; srv.status = 'offline';
      paint(); return;
    }
    srv.refreshing = true; srv.status = 'loading'; srv.off = null;
    paint();
    if (force) {
      try { await root.TMeter.drain(); } catch (e) { /* Read the already reported totals. */ }
    }
    if (!current()) return;

    var summary = csCall('app_usage_summary').then(function (r) {
      if (!current()) return;
      if (r && r.ok === true) srv.sum = r;
      else srv.sumError = r && r.net ? 'أوفلاين — تعذّرت قراءة المجموع.' : 'تعذّرت قراءة مجموع التنزيل. جرّب التحديث.';
      paint();
    }).catch(function () {
      if (!current()) return;
      srv.sumError = 'تعذّرت قراءة مجموع التنزيل. جرّب التحديث.';
      paint();
    });

    var monitor = ghInfo().then(async function (gh) {
      if (!current()) return;
      var r = await csCall('app_usage_monitor', { p_github_bytes: gh && gh.kb != null ? gh.kb * 1024 : null });
      if (!current()) return;
      if (!r || r.ok !== true) {
        srv.status = r && r.net ? 'offline' : 'error';
        srv.err = accountRpcMessage(r && r.code);
        if (cache) {
          srv.mon = cache.mon; srv.gh = cache.gh; srv.at = cache.at; srv.offSaved = cache.off; srv.fromCache = true;
        }
      } else {
        srv.mon = r; srv.gh = gh; srv.at = Date.now(); srv.fromCache = false; srv.status = 'ok'; srv.offSaved = null;
        saveCache(r, gh, srv.off && srv.off.st === 'ok' ? srv.off.data : null);
      }
      paint();
    }).catch(function () {
      if (!current()) return;
      srv.status = 'error'; srv.err = 'خطأ غير متوقع';
      paint();
    });

    var official = officialFetch().then(function (r) {
      if (!current()) return;
      srv.off = r;
      if (r.st === 'ok' && srv.status === 'ok') saveCache(srv.mon, srv.gh, r.data);
      paint();
    });
    await Promise.all([summary, monitor, official]);
    if (!current()) return;
    srv.refreshing = false;
    paint();
  }
  // المالك/المستودع من عنوان الصفحة نفسها (owner.github.io/repo/) — لا قيمة ثابتة داخل الشيفرة
  function parseRepo(hostname, pathname) {
    var m = /^([a-z0-9-]+)\.github\.io$/i.exec(String(hostname || '')), r = String(pathname || '').split('/')[1];
    return m && r && /^[A-Za-z0-9._-]+$/.test(r) && r.indexOf('.') < 0 ? { owner: m[1], repo: r } : null;
  }
  function ghFetch(owner, repo) {
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 10000);
    return fetch('https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo), { signal: ctrl.signal, headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { clearTimeout(t); if (!r.ok) return { err: 'GitHub ردّ ' + r.status }; return r.json().then(function (j) { return typeof j.size === 'number' ? { kb: j.size } : { err: 'لا حقل حجم' }; }); })
      .catch(function () { clearTimeout(t); return { err: 'تعذّر الاتصال' }; });
  }
  function ghInfo() { var L = root.__ghLoc || location, pr = parseRepo(L.hostname, L.pathname); return pr ? ghFetch(pr.owner, pr.repo) : Promise.resolve({ err: 'التطبيق لا يعمل من github.io' }); }
  root.__setParseRepo = parseRepo; root.__setGhFetch = ghFetch;   // للاختبارات

  root.__setParseRepo = parseRepo; root.__setGhFetch = ghFetch;
  root.setUsageRefresh = function () { usageLoadServer(true); };
  root.setOpenView = (function (orig) { return function (v) { orig(v); }; })(root.setOpenView);
  root.__setMonSrv = srv;   // للاختبارات
  (root.__featModules = root.__featModules || {}).set = true;
})(window);
