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
    account: 'الحساب', homeCustom: 'تخصيص الرئيسية', settings: 'الإعدادات', gpsx: 'GPS', other: 'أخرى' };
  var wn = function (k) { return WIN[k] || k; };
  var fmtB = function (b) { b = Number(b) || 0; if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; if (b < 1073741824) return (b / 1048576).toFixed(2) + ' MB'; return (b / 1073741824).toFixed(2) + ' GB'; };
  var fmtN = function (n) { return (Number(n) || 0).toLocaleString('en-US'); };
  var fmtMs = function (ms) { return ms == null ? '—' : (ms >= 1000 ? (ms / 1000).toFixed(2) + ' ث' : ms + ' م.ث'); };
  var fmtDate = function (ts) { try { return new Date(ts).toLocaleString('ar-IQ-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(ts); } };
  var med = function (a) { return root.TPerf ? root.TPerf.median(a) : null; };
  var view = 'menu', usagePeriod = 'today', srv = { sum: null, st: null, gh: null, err: null, at: null, busy: false };

  function body() { return $('setBody'); }
  function title(t) { var e = $('setTitle'); if (e) e.textContent = t; }
  function item(ic, name, sub, fn, off) { return '<div class="set-item' + (off ? ' off' : '') + '" ' + (off ? '' : 'onclick="' + fn + '"') + '><span class="set-ic">' + ic + '</span><div><b>' + name + '</b><small>' + sub + '</small></div></div>'; }

  /* ---------- القائمة الرئيسية: أربعة خيارات فقط ---------- */
  function menu() {
    view = 'menu'; title('⚙️ الإعدادات');
    var adm = isAdmin();
    body().innerHTML = '<div class="set-list">' +
      item('👥', 'إعدادات الحسابات', adm ? 'إدارة الأعضاء والصلاحيات' : 'بيانات حسابك وكلمة المرور', 'setOpenAccounts()') +
      item('⚡', 'أداء التطبيق', 'زمن فتح النوافذ ومقترحات التحسين', 'setOpenView(\'perf\')') +
      item('💽', 'الذاكرة والاستخدام', 'حجم البيانات واستهلاك Supabase', 'setOpenView(\'usage\')') +
      item('💾', 'النسخ الاحتياطي', adm ? 'تنزيل واستعادة نسخة احتياطية' : 'للمدير فقط', 'setOpenBackup()', !adm) + '</div>';
  }
  function sub(v) { return function () { menu(); }; }
  function enterSub(name, ttl) {
    if (typeof levelStack !== 'undefined') levelStack.push(function () { menu(); });   // زر «رجوع» بالشريط العلوي يعيد للقائمة
    view = name; title(ttl);
  }
  root.setOpenAccounts = function () { if (isAdmin()) showPage('admin'); else { showPage('account'); loadAccountPage(); } };
  root.setOpenBackup = function () { if (isAdmin()) openBackupFeature(); };
  root.setOpenView = function (v) { if (v === 'perf') { enterSub('perf', '⚡ أداء التطبيق'); perfPaint(); } else { enterSub('usage', '💽 الذاكرة والاستخدام'); usagePaint(); usageLoadServer(false); } window.scrollTo(0, 0); };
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

  /* ---------- الذاكرة والاستخدام ---------- */
  var PERIODS = { today: ['اليوم', 1], d7: ['7 أيام', 7], d30: ['30 يوماً', 30] };
  function bagDay(ts) { return new Date(ts + 3 * 3600e3).toISOString().slice(0, 10); }
  function localPeriod(days) {
    var L = root.TMeter.local(), from = bagDay(Date.now() - (days - 1) * 86400e3), tot = { n: 0, b: 0, be: 0, bu: 0, e: 0, ms: 0 }, sec = {}, route = {}, tbl = {};
    Object.keys(L.agg).forEach(function (d) {
      if (d < from) return; var k = (L.agg[d] || {}).k || {};
      Object.keys(k).forEach(function (key) {
        var o = k[key], p = key.split('|');
        ['n', 'b', 'be', 'bu', 'e', 'ms'].forEach(function (f) { tot[f] += o[f] || 0; });
        [[sec, p[0]], [route, p[1]], [tbl, p[2]]].forEach(function (x) { if (!x[1]) return; var t = x[0][x[1]] || (x[0][x[1]] = { n: 0, b: 0 }); t.n += o.n; t.b += o.b; });
      });
    });
    var top = function (m, lim) { return Object.keys(m).map(function (k) { return { k: k, n: m[k].n, b: m[k].b }; }).sort(function (a, b) { return b.b - a.b || b.n - a.n; }).slice(0, lim); };
    return { tot: tot, sec: top(sec, 8), route: top(route, 8), tbl: top(tbl, 8), since: L.since, dropped: L.dropped };
  }
  function listTbl(rows, nameFn, headK) {
    if (!rows || !rows.length) return '<p class="set-note">لا بيانات.</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.b) || 0; })) || 1;
    return '<table class="set-tbl"><tr><th>' + headK + '</th><th class="n">طلبات</th><th class="n">تنزيل</th></tr>' + rows.map(function (r) {
      return '<tr><td>' + nameFn(r.k) + '<div class="set-bar"><i style="width:' + Math.max(2, Math.round((Number(r.b) || 0) / max * 100)) + '%"></i></div></td><td class="n">' + fmtN(r.n) + '</td><td class="n">' + fmtB(r.b) + '</td></tr>'; }).join('') + '</table>';
  }
  var secName = function (k) { return wn(k); }, code = function (k) { return '<span dir="ltr">' + esc(k) + '</span>'; };
  function usagePaint() {
    var h = '<div class="set-tabs">' + Object.keys(PERIODS).map(function (k) { return '<button class="' + (usagePeriod === k ? 'on' : '') + '" onclick="setUsagePeriod(\'' + k + '\')">' + PERIODS[k][0] + '</button>'; }).join('') + '</div>';
    var lp = localPeriod(PERIODS[usagePeriod][1]), t = lp.tot;
    h += '<div class="set-sec"><h3>📱 هذا الجهاز <span class="set-tag">مقيس فعلاً</span></h3>' +
      '<div class="set-kv"><span>بدأ القياس المحلي</span><b>' + (lp.since ? fmtDate(lp.since) : '—') + '</b></div>' +
      '<div class="set-kv"><span>طلبات Supabase</span><b>' + fmtN(t.n) + '</b></div>' +
      '<div class="set-kv"><span>المُنزَّل (' + PERIODS[usagePeriod][0] + ')</span><b>' + fmtB(t.b) + (t.be ? ' <span class="set-tag est">منه ' + fmtB(t.be) + ' تقدير</span>' : '') + '</b></div>' +
      '<div class="set-kv"><span>طلبات فاشلة</span><b>' + fmtN(t.e) + '</b></div>' +
      '<div class="set-kv"><span>متوسط زمن الطلب</span><b>' + (t.n ? fmtMs(Math.round(t.ms / t.n)) : '—') + '</b></div>' +
      (t.bu ? '<div class="set-kv"><span>طلبات بلا حجم معروف</span><b>' + fmtN(t.bu) + '</b></div>' : '') +
      '<p class="set-note">يشمل ما نزّله هذا الجهاز عبر طلبات Supabase فقط (التنزيل لا الرفع). حجم الرد الفعلي المنقول عند توفره، وإلا يُقدَّر من النص ويُعلَّم «تقدير».' + (lp.dropped ? ' (فُقد عدّ ' + fmtN(lp.dropped) + ' طلب من الرفع المركزي لامتلاء الطابور.)' : '') + '</p></div>';
    h += '<div class="set-sec"><h3>حسب القسم</h3>' + listTbl(lp.sec, secName, 'القسم') + '</div>';
    h += '<div class="set-sec"><h3>حسب الـRPC</h3>' + listTbl(lp.route, code, 'المسار') + '</div>';
    h += '<div class="set-sec"><h3>حسب الجدول</h3>' + listTbl(lp.tbl, code, 'الجدول') + '</div>';
    h += adminBlock();
    h += '<div class="set-sec"><h3>ℹ️ استهلاك Supabase الرسمي <span class="set-tag na">غير متاح هنا</span></h3><p class="set-note">أرقام الفوترة الرسمية (Egress/Database/Storage كما تحسبها Supabase) لا تُقرأ من داخل التطبيق: تتطلب مفتاح إدارة (Management API) ولا يجوز وضعه في تطبيق يعمل على أجهزة الفنيين، ولم يُربط تكامل معتمد بعد. ما يظهر أعلاه هو <b>تقدير التطبيق</b> لما تنزّله أجهزته عبر RPC فقط، ولا يشمل الدخول/Auth ولا Storage ولا أي مصدر آخر ولا الأجهزة التي لم ترفع قياساتها. للرقم الرسمي: لوحة Supabase ← Reports / Usage.</p></div>';
    body().innerHTML = h;
  }
  root.setUsagePeriod = function (k) { usagePeriod = k; usagePaint(); };

  function adminBlock() {
    if (!isAdmin()) return '<div class="set-sec"><h3>🧮 مجموع كل الحسابات والأجهزة</h3><p class="set-note">يظهر للمدير فقط.</p></div>';
    var h = '<div class="set-sec"><h3>🧮 مجموع كل الحسابات والأجهزة <span class="set-tag">المدير</span></h3>';
    if (srv.busy && !srv.sum) h += '<p class="set-note">⏳ جارٍ القراءة من الخادم…</p>';
    else if (srv.err && !srv.sum) h += '<p class="set-note">⚠️ تعذّرت القراءة: ' + esc(srv.err) + '</p>';
    else if (srv.sum) {
      var p = srv.sum[usagePeriod], dev = p.devices;
      h += '<div class="set-kv"><span>طلبات Supabase (كل الأجهزة)</span><b>' + fmtN(p.requests) + '</b></div>' +
        '<div class="set-kv"><span>المُنزَّل</span><b>' + fmtB(p.bytes) + (p.bytes_est ? ' <span class="set-tag est">منه ' + fmtB(p.bytes_est) + ' تقدير</span>' : '') + '</b></div>' +
        '<div class="set-kv"><span>حسابات / أجهزة رفعت قياسها</span><b>' + fmtN(p.accounts) + ' / ' + fmtN(dev) + '</b></div>' +
        '<div class="set-kv"><span>طلبات فاشلة</span><b>' + fmtN(p.errors) + '</b></div>' +
        '<div class="set-kv"><span>آخر تحديث من الخادم</span><b>' + (srv.at ? fmtDate(srv.at) : '—') + '</b></div>';
      h += '<h3 style="margin-top:12px">حسب القسم</h3>' + listTbl(p.by_section, secName, 'القسم') + '<h3 style="margin-top:12px">حسب الـRPC</h3>' + listTbl(p.by_route, code, 'المسار') +
        '<h3 style="margin-top:12px">حسب الجدول</h3>' + listTbl(p.by_table, code, 'الجدول') + '<h3 style="margin-top:12px">حسب الحساب</h3>' + listTbl(p.by_account, function (k) { return esc(k); }, 'الحساب');
      if (srv.sum.first_day) h += '<p class="set-note">أقدم قياس مركزي: ' + esc(srv.sum.first_day) + '. ما قبله غير مشمول. كل جهاز يرفع قياسه كل ≥5 دقائق أو عند ذهاب التطبيق للخلفية، فقد يتأخر ظهور جهاز نشط قليلاً.</p>';
    }
    h += '<div class="upd-acts" style="margin-top:10px"><button class="btn btn-primary" id="setUsageRefresh" onclick="setUsageRefresh()">🔄 رفع قياس جهازي وتحديث المجموع</button></div>';
    h += storageBlock() + '</div>';
    return h;
  }
  function storageBlock() {
    var h = '<h3 style="margin-top:14px">💽 مساحة التخزين <span class="set-tag">المدير</span></h3>', st = srv.st;
    if (!st) return h + '<p class="set-note">' + (srv.busy ? '⏳ جارٍ القراءة…' : 'لم تُقرأ بعد.') + '</p>';
    if (st.error) h += '<p class="set-note">⚠️ قاعدة البيانات: تعذّرت القراءة (' + esc(st.error) + ')</p>';
    else {
      h += '<div class="set-kv"><span>حجم قاعدة بيانات Supabase</span><b>' + fmtB(st.db_bytes) + '</b></div>';
      h += '<table class="set-tbl"><tr><th>أكبر الجداول</th><th class="n">حجم</th><th class="n">صفوف</th></tr>' + (st.tables || []).map(function (t) {
        return '<tr><td dir="ltr">' + esc(t.name) + '</td><td class="n">' + fmtB(t.bytes) + '</td><td class="n">' + fmtN(t.rows) + (t.rows_exact ? '' : ' <span class="set-tag est">تقدير</span>') + '</td></tr>'; }).join('') + '</table>';
      h += '<div class="set-kv"><span>ملفات Supabase Storage</span><b>' + (st.storage && st.storage.available ? fmtN(st.storage.objects) + ' ملف · ' + fmtB(st.storage.bytes) : '<span class="set-tag na">غير مستخدم / غير متاح</span>') + '</b></div>';
    }
    var g = srv.gh;
    h += '<div class="set-kv"><span>حجم مستودع GitHub</span><b>' + (g && g.kb != null ? fmtB(g.kb * 1024) + ' <span class="set-tag">من واجهة GitHub العامة</span>' : '<span class="set-tag na">غير متاح</span>' + (g && g.err ? ' ' + esc(g.err) : '')) + '</b></div>';
    h += '<p class="set-note">أعداد الصفوف: دقيقة للجداول الصغيرة وتقديرية (مُعلَّمة) للكبيرة. حجم GitHub هو حجم مستودع Git كما تُرجعه واجهة GitHub (قد يتأخر تحديثه) وليس حجم الصفحات المنشورة؛ يتعذّر إن كان المستودع خاصاً أو بلا إنترنت.</p>';
    return h;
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
  function ghInfo() { var pr = parseRepo(location.hostname, location.pathname); return pr ? ghFetch(pr.owner, pr.repo) : Promise.resolve({ err: 'التطبيق لا يعمل من github.io' }); }
  root.__setParseRepo = parseRepo; root.__setGhFetch = ghFetch;   // للاختبارات
  async function usageLoadServer(force) {
    if (!isAdmin() || srv.busy) return; srv.busy = true; srv.err = null;
    if (view === 'usage') usagePaint();
    try {
      if (force) await root.TMeter.drain();
      var r = await Promise.all([csCall('app_usage_summary'), csCall('app_storage_overview'), ghInfo()]);
      if (r[0].stale) return;
      if (r[0].ok === true) { srv.sum = r[0]; srv.at = Date.now(); } else srv.err = accountRpcMessage(r[0].code) + ' (' + (r[0].code || '?') + ')';
      srv.st = r[1].ok === true ? r[1] : { error: r[1].code || 'failed' };
      srv.gh = r[2];
    } catch (e) { srv.err = 'خطأ غير متوقع'; }
    finally { srv.busy = false; if (view === 'usage') usagePaint(); }
  }
  root.setUsageRefresh = function () { usageLoadServer(true); };
  (root.__featModules = root.__featModules || {}).set = true;
})(window);
