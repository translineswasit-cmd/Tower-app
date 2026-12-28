const CACHE_NAME = 'tower-app-v335-C6r146-N25R59c';
// N23: خطوط المذكرة في كاش مستقل غير مرتبط برقم الإصدار (≈1.9MB): لا تُعاد تنزيلها مع كل إصدار، وتُخزَّن عند أول استخدام للمذكرة (دون إبطاء بدء التطبيق).
const FONT_CACHE = 'tower-memo-fonts-v2';
// N25R53b: مكتبة Word المثبّتة للمذكرة في كاش مستقل يبقى عبر التحديثات؛ تُنقل إليه نسخ الإصدارات السابقة (من tower-memo-fonts-v1/v2) قبل حذف القديم
const DOCX_CACHE = 'tower-memo-docx-v1';
const DOCX_PINS = { 'docx-9.7.1.iife.js': 'd5ec4f5a8b99740845974f5f6f020d6e5b1b6c27026195befc67eb37035c84c7' };
// بصمة SHA-256 والطول الأصلي لكل خط (يجب أن تطابق FONT_PINS في memo-doc.js)
const FONT_PINS = {
  'SimplifiedArabic-Regular.ttf': { size: 83892, sha: '682209d26fc322197678da5a8039adbdbf2ab4d5ac591d209786b1a5d5dec15a' },
  'SimplifiedArabic-Bold.ttf': { size: 84244, sha: '124038ee2670231cea36e138ba237a639995f8864259da1ad20498631dcb6377' },
  'TimesNewRoman-Regular.ttf': { size: 775544, sha: '20ba51330e47aeea0326c299710eb30ee30db1dacbcbfaf2bbc770a37347eefa' },
  'TimesNewRoman-Bold.ttf': { size: 781564, sha: '6087cb2c39fb83b0567e80e08b832aaa7a106a9bf3725fae2c59b2c6e0d35456' },
  'TraditionalArabic-Regular.ttf': { size: 121128, sha: '288280cda237bc3bed37a5734b1156df216fff12b1fc156fbfa8d7569c25d3f6' },
  'PTBoldHeading.ttf': { size: 106092, sha: '99ec1dce2576eb1412ee0da32346d52e4e409ddf0f153ffd822ea6c77b24c631' }
};
async function pinnedOk(resp, pin) {   // 200 + الطول + SHA-256 يطابق البصمة المثبّتة
  try {
    if (!resp || resp.status !== 200 || !pin) return false;
    const b = await resp.clone().arrayBuffer(); if (pin.size && b.byteLength !== pin.size) return false;
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b)); let h = ''; for (let k = 0; k < d.length; k++) h += (d[k] < 16 ? '0' : '') + d[k].toString(16);
    return h === pin.sha;
  } catch (e) { return false; }
}
async function safePut(c, req, resp) { await c.put(req, resp); }
// قبل حذف أي كاش قديم: انقل مكتبة docx السليمة إلى DOCX_CACHE وتحقق من بصمتها هناك؛ لا يُحذف الأصل (ولا الكاش الذي يحويه) إلا بعد نجاح النقل
// والمطابقة. وجود نسخة تالفة في الوجهة لا يمنع النقل (تُستبدل بالسليمة)، وفشل النقل يُبقي الأصل السليم كما هو. يعيد مجموعة أسماء الكاشات التي يجب ألا تُحذف.
async function migrateMemoCaches() {
  const keep = new Set();
  try {
    const keys = await caches.keys(), dc = await caches.open(DOCX_CACHE);
    for (const k of keys) {
      if (k !== 'tower-memo-fonts-v1' && k !== FONT_CACHE) continue;
      let c; try { c = await caches.open(k); } catch (e) { keep.add(k); continue; }
      for (const req of await c.keys()) {
        const name = req.url.split('?')[0].split('/').pop();
        if (DOCX_PINS[name]) {
          const pin = { sha: DOCX_PINS[name] }, src = await c.match(req);
          if (!(await pinnedOk(src, pin))) continue;                      // الأصل نفسه تالف: لا شيء يُحفظ
          let done = false;
          try {
            if (await pinnedOk(await dc.match(req), pin)) done = true;    // الوجهة سليمة أصلاً
            else { await safePut(dc, req, src.clone()); done = await pinnedOk(await dc.match(req), pin); }   // وجهة ناقصة/تالفة: انقل ثم تحقق من البصمة
          } catch (e) { done = false; }
          if (!done) { keep.add(k); continue; }                           // فشل النقل: يبقى الأصل
          if (k === FONT_CACHE) { try { await c.delete(req); } catch (e) {} }   // حُفظت نسخة موثّقة في الوجهة؛ يُحذف من كاش الخطوط
        } else if (k === FONT_CACHE && FONT_PINS[name] && !(await pinnedOk(await c.match(req), FONT_PINS[name]))) { try { await c.delete(req); } catch (e) {} }
      }
    }
  } catch (e) { for (const k of ['tower-memo-fonts-v1', FONT_CACHE]) keep.add(k); }
  return keep;
}
// v335-C6r28 (P03-C4): مكتبات التصدير المحلية (jsPDF/XLSX/ExcelJS) في كاش مستقل غير مرتبط برقم إصدار التطبيق (≈2.2MB): لا تُعاد تنزيلها مع كل إصدار.
// لا تدخل CRITICAL_ASSETS فلا تؤخّر التثبيت ولا بدء التطبيق؛ تُخزَّن (أ) بعد خمول الصفحة بإنترنت عبر رسالة 'precache-export-libs' من الصفحة،
// و(ب) عند أول جلب فعلي. لا تُخزَّن أي استجابة إلا إن طابقت الحجم وبصمة SHA-256 المثبّتين (يحمي من صفحة تسجيل دخول واي فاي مقيِّد أو تنزيل ناقص).
// عند تغيير أي ملف مكتبة: عدّل LIB_PINS وارفع لاحقة LIB_CACHE (v1→v2) ليحذف التنشيط الكاش القديم.
const LIB_CACHE = 'tower-export-libs-v1';
const LIB_PINS = {
  'jspdf.umd.min.js': { bytes: 364463, sha256: '98ccf17aa10c20bb1301762618fcc9b6ab3a4e7f26b6071d64d0b41154df3875' },
  'xlsx.full.min.js': { bytes: 881727, sha256: 'c9506197caf809a075b6dee1da0d36fb19da7158ffe8a88e7b0c96c5d8623c99' },
  'exceljs.min.js': { bytes: 947702, sha256: '7e49da68588e250dbb8bba190d2caa8ab3787cc0284bda1d8b2f805c4df742c9' }
};
const LIB_RE = /\/vendor\/(jspdf\.umd\.min\.js|xlsx\.full\.min\.js|exceljs\.min\.js)$/;
async function libStoreIfPinned(cache, url, response) {
  try {
    const name = url.split('/').pop(), pin = LIB_PINS[name];
    if (!pin || !response || !response.ok || response.status !== 200) return false;
    const buf = await response.clone().arrayBuffer();
    if (buf.byteLength !== pin.bytes) return false;
    const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map(x => x.toString(16).padStart(2, '0')).join('');
    if (h !== pin.sha256) return false;
    await cache.put(url, response);
    return true;
  } catch (e) { return false; }
}
async function precacheExportLibs() {
  try {
    const c = await caches.open(LIB_CACHE);
    for (const name of Object.keys(LIB_PINS)) {
      const url = new URL('./vendor/' + name, self.registration.scope).href;
      if (await c.match(url)) continue;
      try { const r = await fetch(url, { cache: 'reload' }); await libStoreIfPinned(c, url, r); } catch (e) {}
    }
  } catch (e) {}
}
self.addEventListener('message', (event) => {
  if (event.data === 'precache-export-libs') event.waitUntil(precacheExportLibs());
  // N25R48: زر «تحديث البرنامج» يسأل العامل الفعّال عن رقم نسخته (الدليل الوحيد على أن التثبيت اكتمل؛ وجود الكاش وحده لا يكفي لأن تثبيتاً فاشلاً قد يترك كاشاً ناقصاً)
  if (event.data === 'build?' && event.ports && event.ports[0]) event.ports[0].postMessage({ build: CACHE_NAME });
});

// الأساسيات الحرجة فقط: بدونها التطبيق لا يعمل offline إطلاقاً
const CRITICAL_ASSETS = [
  './',
  './index.html',
  './lines-data.js',
  './stamp.png',
  './work-orders.js',
  './backup.js',
  './memo.js',
  './memo-doc.js',
  './memo-editor.js',
  './period-summary.js',
  './daily-report.js',
  './annual-plan.js',   // N25R56: المنهاج السنوي (يُنفَّذ عند أول دخول فقط)
  './archive-ui.js',   // N25R55: واجهة الأرشيف الموحّدة (تُنفَّذ عند أول عرض أرشيف فقط)
  './inventory.js',
  './records-reports.js',
  './period-stats.js',   // v335-C6r17 (N22): إحصائيات الفترة (تخزين مسبق للعمل بدون إنترنت؛ لا يُنفَّذ إلا عند فتح الصفحة)
  // v335-C5r6: وحدات الكشف الحراري (تُخزَّن للعمل بدون إنترنت؛ التخزين المسبق ليس تنفيذاً — تُنفَّذ عند الطلب فقط)
  './thermal-inspection.js',
  './thermal-archive.js',
  './thermal-archive-print.js',
  './official-form.js',
  './official-form-archive.js',
  './official-form-export.js',
  // v335-C5r7: وحدات إحصائيات الموظفين/كادر القسم (تخزين مسبق للعمل بدون إنترنت؛ لا تُنفَّذ إلا عند الطلب)
  './staff-stats.js',
  './staff-activity.js',
  './staff-roster.js',
  './staff-roster-print.js',
  // v335-C5r8: وحدات الكشف البصري/المغادرات/المعالجة/التصدير (تخزين مسبق للعمل بدون إنترنت؛ لا تُنفَّذ إلا عند الطلب)
  './inspection-editor.js',
  './tower-svg.js',
  './departures-list.js',
  './treatment-editor.js',
  './treatment-history.js',
  './tower-history.js',
  './treatment-log-export.js',
  './departures-export.js',
  './records-export.js',
  './offline-map.js',   // N25-R42: محرّك خريطة واسط المحلية (تخزين مسبق؛ لا يُنفَّذ إلا عند الطلب)
  './gps-section.js',   // N25-R46: قسم GPS المستقل (تجريبي؛ تخزين مسبق للعمل بدون إنترنت، لا يُنفَّذ إلا عند الطلب)
  './tower-map.js',   // N25-R34: خريطة الأبراج + التقاط موقع البرج (تخزين مسبق؛ لا يُنفَّذ إلا عند الطلب)
  // v335-C5r9: وحدات بيانات الخطوط/الحسابات/المغادرات الطارئة/برقية العمل (تخزين مسبق للعمل بدون إنترنت؛ لا تُنفَّذ إلا عند الطلب)
  './lines-pages.js',
  './lines-admin.js',
  './topology-admin.js',   // N25-R6
  './lines-print.js',
  './accounts.js',
  './emergency-departures.js',
  './work-telegram.js',
  './digits-norm.js',   // N25R54: توحيد الأرقام
  './app-meter.js',   // N25R48: عدّاد الاستخدام وقياس الأداء (يُحمَّل مباشرة من الصفحة)
  './app-update.js',   // N25R48: زر «تحديث البرنامج»
  './resume.js',   // N25R59: استعادة الشاشة والمسودات
  './local-copy.js',   // N25R50: النسخة المحلية (تُحمَّل مباشرة من الصفحة)
  './settings.js'   // N25R48: الإعدادات (تخزين مسبق؛ لا يُنفَّذ إلا عند الفتح)
];

// أصول مساندة: مرغوبة لكن فشلها يجب ألا يُسقط التثبيت بالكامل
const OPTIONAL_ASSETS = [
  './manifest.json',
  './icon-thermal.png',
  './icon-stats.png',
  './icon-lines.png',
  './icon192.png',
  './icon512.png',
  './icon-192.png',
  './icon-512.png'
];

const EXTRA_ASSETS = [
];

// Install: الأساسيات يجب أن تنجح، وكل ما عداها اختياري
// (سابقاً كان فشل أي أيقونة أو manifest يُفشل التثبيت كله ويعطّل العمل بدون إنترنت)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // cache:'reload' يفرض الجلب من الشبكة وتجاوز ذاكرة المتصفح
      try {
        await Promise.all(CRITICAL_ASSETS.map(url =>
          cache.add(new Request(url, { cache: 'reload' }))
        ));
      } catch (err) {
        // N25R48: تثبيت فاشل (ملف ناقص/انقطاع) لا يترك كاشاً ناقصاً؛ العامل القديم يبقى فعّالاً وكاشه سليم
        try { await caches.delete(CACHE_NAME); } catch (e2) {}
        throw err;
      }
      await Promise.all(OPTIONAL_ASSETS.map(url =>
        cache.add(new Request(url, { cache: 'reload' }))
          .catch(err => console.log('Optional asset missing (non-critical):', url, err))
      ));
      await Promise.all(EXTRA_ASSETS.map(url =>
        cache.add(new Request(url, { cache: 'reload' }))
          .catch(err => console.log('CDN asset failed (non-critical):', url, err))
      ));
    })
  );
  self.skipWaiting();
});

// Activate: لا نحذف الكاش القديم إلا بعد التأكد أن النسخة الجديدة تحتوي صفحة رئيسية صالحة
self.addEventListener('activate', (event) => {
  event.waitUntil(
    migrateMemoCaches().then(async (keepMemo) => { const newCache = await caches.open(CACHE_NAME); return [newCache, keepMemo]; }).then(async ([newCache, keepMemo]) => {
      const hasValidIndex = await newCache.match('./index.html');
      if (hasValidIndex) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter(key => key !== CACHE_NAME && key !== FONT_CACHE && key !== DOCX_CACHE && key !== LIB_CACHE && !keepMemo.has(key)).map(key => caches.delete(key))
        );
        // كاش المكتبات: يبقى؛ وتُحذف منه أي مادة خارج القائمة الحالية
        if (keys.includes(LIB_CACHE)) {
          const lc = await caches.open(LIB_CACHE);
          for (const r of await lc.keys()) if (!LIB_PINS[r.url.split('/').pop()]) await lc.delete(r);
        }
        return;
      }
      console.log('New cache incomplete (offline during update?) — keeping old cache as fallback');
    })
  );
  self.clients.claim();
});

// Fetch:
// - طلبات Supabase: دائماً من الشبكة (لا تُخزَّن أبداً)
// - هيكل التطبيق: cache-first ليعمل بدون إنترنت
self.addEventListener('fetch', (event) => {
  const url = event.request.url;

  // N25-R42: حزمة خريطة واسط (PMTiles ≈ عشرات الميغابايت) وملف بيانها: لا تُعترض ولا تدخل كاش التطبيق؛ تُخزَّن فقط في IndexedDB عبر «تنزيل خريطة واسط»
  if (/\/maps\/[^/?]+(\?.*)?$/.test(url)) return;

  // N25-R47: ملفات GPS المشتركة (فهرس/طبقة/KMZ): لا تُعترض ولا تدخل كاش التطبيق — يقرؤها GPS من الشبكة بلا كاش وسيط ويحفظها في IndexedDB (تبقى عبر التحديثات)
  if (/\/gps-data\/[^?]+(\?.*)?$/.test(url)) return;

  // N25R48: فحص رقم أحدث نسخة (service-worker.js?chk=…) وواجهة GitHub العامة لحجم المستودع: دائماً من الشبكة، لا تُخزَّن ولا يُجاب عنها من الكاش
  if (/\/service-worker\.js(\?|$)/.test(url) || url.indexOf('https://api.github.com/') === 0) return;

  // طلبات Supabase: لا تُعترض إطلاقاً — تذهب للشبكة مباشرة ليصل فشلها للتطبيق فيحفظ أوف لاين
  if (url.includes('supabase.co')) return;

  // N25-R34: بلاطات خلفية الخريطة (خارجية، كثيرة): لا تُعترض ولا تُخزَّن بكاش التطبيق؛ تعذّرها لا يمنع عرض الأبراج
  if (/^https:\/\/[a-c]?\.?tile\.openstreetmap\.org\//.test(url)) return;

  // أي طلب غير GET (POST/PATCH/DELETE): لا يُعترض ولا يُخزَّن — التخزين المؤقت للقراءة فقط
  if (event.request.method !== 'GET') return;

  // N25R53b: خطوط TTF: لا تُخزَّن ولا تُقدَّم إلا إذا طابقت الطول والبصمة المثبّتين؛ الشبكة أولاً (تُصلح كاشاً تالفاً) ثم النسخة المخزّنة السليمة.
  if (/\/fonts\/[^/]+\.ttf$/.test(url)) {
    event.respondWith((async () => {
      const fc = await caches.open(FONT_CACHE), pin = FONT_PINS[url.split('?')[0].split('/').pop()];
      let net = null;
      try { net = await fetch(event.request); } catch (e) { net = null; }
      if (net && pin && await pinnedOk(net, pin)) { try { await fc.put(event.request, net.clone()); } catch (e) {} return net; }
      const hit = await fc.match(event.request);
      if (hit && pin && await pinnedOk(hit, pin)) return hit;
      if (hit) { try { await fc.delete(event.request); } catch (e) {} }   // نسخة الكاش لا تطابق البصمة: تُحذف ولا تُقدَّم أبداً
      if (net && !pin) return net;
      return net && net.status !== 200 ? net : Response.error();
    })());
    return;
  }
  // مكتبة docx المثبّتة للمذكرة: كاش مستقل يبقى عبر التحديثات، cache-first؛ لا تُخزَّن إلا إذا طابقت البصمة المثبّتة
  if (/\/vendor\/docx-[^/]+\.js$/.test(url)) {
    event.respondWith(caches.open(DOCX_CACHE).then(async (dc) => {
      const name = url.split('?')[0].split('/').pop(), sha = DOCX_PINS[name];
      let hit = await dc.match(event.request);
      if (hit && !(sha && await pinnedOk(hit, { sha }))) hit = null;     // نسخة الكاش لا تطابق البصمة: لا تُقدَّم
      if (!hit) { for (const k of ['tower-memo-fonts-v2', 'tower-memo-fonts-v1']) { try { const o = await caches.open(k); const h = await o.match(event.request); if (h && sha && await pinnedOk(h, { sha })) { hit = h; try { await dc.put(event.request, h.clone()); } catch (e) {} break; } } catch (e) {} } }
      if (hit) return hit;
      const net = await fetch(event.request);
      if (net.ok && sha && await pinnedOk(net, { sha })) { try { await dc.put(event.request, net.clone()); } catch (e) {} }
      return net;
    }));
    return;
  }
  // مكتبات التصدير المحلية: cache-first من كاش المكتبات (لا ينشئ كاشاً فارغاً)، وإلا الشبكة مع تخزين مشروط بالبصمة
  if (LIB_RE.test(url)) {
    event.respondWith((async () => {
      const hit = await caches.match(url, { cacheName: LIB_CACHE });
      if (hit) return hit;
      try {
        const net = await fetch(event.request);
        if (net.ok) { const copy = net.clone(); event.waitUntil((async () => { await libStoreIfPinned(await caches.open(LIB_CACHE), url, copy); })()); }   // النسخة تُؤخذ قبل أي await وقبل أن تستهلك الصفحة الجسم
        return net;
      } catch (e) { return new Response('', { status: 504, statusText: 'Offline' }); }
    })());
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then((networkResponse) => {
        if (networkResponse.ok) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      }).catch(async () => {
        // صفحة الاحتياط تُقدَّم فقط لطلبات فتح صفحة (تنقّل)، لا لصورة أو سكربت
        // (سابقاً كانت تُرجَع index.html مكان أي ملف فاشل، فتظهر أخطاء غريبة بدل فشل نظيف)
        if (event.request.mode === 'navigate') {
          const fallback = await caches.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});
