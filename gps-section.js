/* gps-section.js — قسم «GPS» الأساسي (N25-R47). يُحمَّل عند الطلب فقط (featRun ['gpsx','omap']). لا قراءة ولا كتابة لقاعدة الأبراج التشغيلية، لا RPC، لا SQL80.
   • البيانات المشتركة: ملفات KMZ + فهرس `gps-data/index.json` + طبقة تعديلات المالك `gps-data/overlay.json` تُنشر في مستودع التطبيق (الإحداثيات لا تُشحن داخل ZIP التسليم).
   • الجهاز: يجلب الفهرس ثم ملفات الخط المطلوب، يتحقق من SHA-256، يحلّلها محلياً ويخزّنها في IndexedDB (gpsx_v2) — تبقى عبر تحديثات التطبيق وتعمل أوفلاين.
   • كل حساب يختار الخط (يُتذكَّر لكل حساب على الجهاز) فتظهر نقاطه وتفاصيله.
   • المالك (دور admin): إضافة ملف KMZ (خط أو عدة خطوط)، إدارة الخطوط، إضافة/تعديل/حذف الأبراج واحداً واحداً، ثم «تصدير ملفات التحديث» (ZIP) يرفعه إلى المستودع لينتشر للجميع. الحماية الفعلية للنشر هي صلاحية الرفع على المستودع؛ واجهة المالك هنا حماية واجهة فقط.
   • معرّف النقطة GP-… ثابت ومستقل (مشتق من الخط/الاسم/الإحداثي الأصلي، أو عشوائي للنقاط المضافة) ولا يتغير بالتعديل. «موقعي»: بالذاكرة فقط. */
(function () {
'use strict';
const DB_NAME = 'gpsx_v2', DATA_DIR = 'gps-data/', TS = 256, MINZ = 3, MAXZ = 19, LABEL_Z = 14;
const LAT_MIN = 29, LAT_MAX = 37.5, LON_MIN = 38.7, LON_MAX = 48.9;   // نطاق العراق (نفس حدود SQL74)
const DOC_MAP = {"واسط الحرارية - الدبوني .kmz": "واسط الحرارية - الدبوني 132 ك.ف", "واسط الحرارية - العزيزية 132ك.ف.kmz": "واسط الحرارية - عزيزية (1+2) 132 ك.ف", "واسط الحرارية - جنوب بغداد.kmz": "واسط الحرارية - جنوب بغداد 400 ك.ف", "واسط الحرارية - النعمانية .kmz": "واسط الحرارية - نعمانية 132 ك.ف", "الصويرة - شمال صويرة.kmz": "شمال الصويرة - الصويرة 132 ك.ف", "الكوت القديمة - جنوب الكوت.kmz": "الكوت القديمة - جنوب الكوت 132 ك.ف", "الكوت القديمة - شيخ سعد.kmz": "الكوت القديمة - شيخ سعد 132 ك.ف", "جنوب الكوت - دجيلي .kmz": "جنوب الكوت - الدجيلي 132 ك.ف", "حي - رفاعي.kmz": "الحي - رفاعي 132 ك.ف", "دبوني - جصان .kmz": "دبوني - جصان (1+2) 132 ك.ف", "دجيلي- حي .kmz": "الدجيلي - الحي 132 ك.ف", "شمال الكوت - جنوب الكوت.kmz": "شمال الكوت - جنوب الكوت (1+2) 132 ك.ف", "شمال الكوت - شيخ سعد .kmz": "شمال الكوت - شيخ سعد 132 ك.ف", "شمال غرب الكوت - الحي .kmz": "شمال غرب الكوت - الحي (1+2) 132 ك.ف", "عزيزية - شمال صويرة.kmz": "عزيزية - شمال الصويرة 132 ك.ف", "عزيزية - صويرة.kmz": "عزيزية - صويرة 132 ك.ف", "واسط - الاحدب النفطي.kmz": "واسط - حقل الاحدب 132 ك.ف", "واسط - الدبوني": "واسط - دبوني 132 ك.ف", "واسط -الكوت القديمة.kmz": "واسط - الكوت القديمة 132 ك.ف", "واسط - شطرة 400": "واسط - شطرة 400 ك.ف", "واسط - شمال الكوت 3 .kmz": "واسط - شمال الكوت رقم 3 132 ك.ف", "واسط - شمال الكوت.kmz": "واسط - شمال الكوت (1+2) 132 ك.ف", "واسط - شمال غرب ىالكوت.kmz": "واسط - شمال غرب الكوت (1+2) 132 ك.ف", "واسط - شيخ سعد.kmz": "واسط - شيخ سعد 132 ك.ف", "واسط -مركز الكوت .kmz": "واسط - مركز الكوت 132 ك.ف", "واسط - ميسان.kmz": "واسط - ميسان 400 ك.ف", "واسط - نعمانية (1+2)": "واسط - نعمانية (1+2) 132 ك.ف", "واسط - نعمانية 3": "واسط - نعمانية رقم 3 132 ك.ف", "واسط - واسط الحرارية رقم 1": "واسط - واسط الحرارية رقم 1 400 ك.ف", "واسط - واسط الحرارية رقم 2 .kmz": "واسط - واسط الحرارية رقم 2 400 ك.ف", "واسط الحرارية - الامين رقم 1 400 ك . ف.kmz": "واسط الحرارية - الامين رقم 1 400 ك.ف", "واسط الحرارية - الامين رقم 2 لغاية ج بغداد 173.kmz": "واسط الحرارية - الامين رقم 2 400 ك.ف"};
const DOC_EXCLUDED = ["مجمع عشتار السكني.kmz"];
const DOC_REF = ["جديد صويرة جنوب بغداد.kmz"];
const SUBREF = "المقطع المحور على خط ميسان الموفقية.kmz";

const REF_LINES = {
  ref_swaira_south_baghdad: { name: 'الصويرة–جنوب بغداد (مرجع)', scope: 'outside_team', scopeAr: 'خارج تبعية الفريق حالياً' },
  ref_maysan_muwaffaqiya_seg: { name: 'مقطع ميسان–الموفقية (مرجع)', scope: 'team_not_started', scopeAr: 'تابع للفريق — لم يدخل العمل بعد' }
};
const TYPES = {
  S: { n: 'تعليق', c: '#2b6cb0', sh: 'circle' }, T: { n: 'شد', c: '#2f9e44', sh: 'square' }, R: { n: 'عبور', c: '#d62828', sh: 'diamond' },
  E: { n: 'نهائي', c: '#f2c200', sh: 'triangle' }, SP: { n: 'خاص', c: '#7d3c98', sh: 'hex' }, K: { n: 'عبور أسفل الخط', c: '#ffffff', sh: 'ring' }
};
const UNK_C = '#a0aec0', RED = '#c53030', ORANGE = '#dd6b20';
const OV_COLORS = ['#c0392b', '#1a5276', '#1e8449', '#b9770e', '#7d3c98', '#117a65', '#a04000', '#2e4057', '#c2185b', '#455a64'];
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const el = id => document.getElementById(id);
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const toLat = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const lonToX = (lon, z) => (lon + 180) / 360 * TS * Math.pow(2, z);
const latToY = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * TS * Math.pow(2, z); };
const xToLon = (x, z) => x / (TS * Math.pow(2, z)) * 360 - 180;
const yToLat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / (TS * Math.pow(2, z)); return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
function haversine(a1, o1, a2, o2) { const R = 6371008.8, p = Math.PI / 180, dA = (a2 - a1) * p, dO = (o2 - o1) * p; const a = Math.sin(dA / 2) ** 2 + Math.cos(a1 * p) * Math.cos(a2 * p) * Math.sin(dO / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))); }
const fmtDist = m => m < 1000 ? Math.round(m) + ' م' : (m / 1000).toFixed(2) + ' كم';
const pad2 = n => String(n).padStart(2, '0');
function fmtTime(ts) { const d = new Date(ts); if (!ts || isNaN(d)) return '—'; return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function cyrb53(str, seed) { let h1 = 0xdeadbeef ^ (seed || 0), h2 = 0x41c6ce57 ^ (seed || 0); for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return 4294967296 * (2097151 & h2) + (h1 >>> 0); }
const hid = s => cyrb53(s).toString(16).padStart(14, '0');


// ---------- state ----------
const EMPTY_OV = () => ({ format: 'tower-gps-overlay', version: 1, rev: 0, edits: {}, adds: {}, deletes: {}, lines: {} });
const S = { open: false, base: [], pts: [], lines: [], allLines: [], lineByKey: new Map(), byLine: new Map(), byId: new Map(), tracks: new Map(), files: new Map(), index: null, pubMeta: null, pub: null, draft: null, pendSpecs: [], conflict: false, sync: { state: 'idle', note: '' }, dev: null,
  sel: '', filter: 'all', view: { lat: 32.5, lon: 45.8, z: 8 }, W: 0, H: 0, dpr: 1, tiles: new Map(), drawn: [], pick: null, editing: null, user: null, locMsg: '', msg: null, busy: false, ro: null, raf: 0, shown: 0, panel: '', addKmz: null, omMsg: '', omBusy: false };
const isOwner = () => { try { return typeof currentUser !== 'undefined' && !!currentUser && currentUser.role === 'admin' && !window.__gpsOnly; } catch (e) { return false; } };
const accountKey = () => { try { return (typeof currentUser !== 'undefined' && currentUser && currentUser.id != null) ? String(currentUser.id) : 'device'; } catch (e) { return 'device'; } };
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const OV = () => S.draft || S.pub || EMPTY_OV();

// ---------- IndexedDB (gpsx_v2) ----------
function dbOpen(name) { return new Promise((res, rej) => { const q = indexedDB.open(name || DB_NAME, 1); q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('kv', { keyPath: 'k' }); d.createObjectStore('files', { keyPath: 'file' }); d.createObjectStore('lines', { keyPath: 'key' }); const p = d.createObjectStore('points', { keyPath: 'id' }); p.createIndex('file', 'file'); d.createObjectStore('tracks', { keyPath: 'key' }); d.createObjectStore('pending', { keyPath: 'file' }); }; q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); q.onblocked = () => rej(new Error('db_blocked')); }); }
// N25R58b: المخزن المشترك (gpsx_v2) للمنشور فقط (الفهرس/الطبقة/ملفات الخطوط المنشورة/حالة الجهاز). كل ما هو خاص (المسودة، ملفات KMZ المعلّقة وبياناتها) في مخزن IndexedDB منفصل لكل UID مدير (gpsx_v2_p_<uid>).
let _db = null; const db = () => _db ? Promise.resolve(_db) : dbOpen().then(d => (_db = d, d.onclose = () => { _db = null; }, d));
const _pdbs = new Map(); const privName = u => DB_NAME + '_p_' + String(u).replace(/[^A-Za-z0-9_-]/g, '_');
let CTXG = 0;   // عدّاد رتيب: يزداد عند فتح/إغلاق القسم والخروج؛ لا يُعاد تصفيره أبداً
const ctxNow = () => ({ g: CTXG, uid: accountKey(), own: isOwner() });
const ctxWrite = c => c.own && c.uid !== 'device' && accountKey() === c.uid && isOwner();            // كتابة الخاص: نفس الحساب وما زال مديراً
const ctxLive = c => ctxWrite(c) && c.g === CTXG;                                                      // نشر الحالة: + لم يُغلَق/يُعَد فتح القسم
const bumpCtx = () => { CTXG++; };
function pdb(c) { if (!ctxWrite(c)) return Promise.reject(new Error('not_owner')); const u = c.uid; return _pdbs.has(u) ? Promise.resolve(_pdbs.get(u)) : dbOpen(privName(u)).then(d => { d.onclose = () => { _pdbs.delete(u); }; _pdbs.set(u, d); return d; }); }
const txDone = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const PRIV_KV = k => k === 'draft' || k === 'pendSpecs';
async function kvPut(k, v, c0) {
  if (PRIV_KV(k)) { const c = c0 || ctxNow(); const d = await pdb(c); if (!ctxWrite(c)) throw new Error('not_owner'); const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ k, v }); await txDone(tx); return; }
  const d = await db(); const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ k, v }); await txDone(tx);
}
async function kvDel(k, c0) {
  if (PRIV_KV(k)) { const c = c0 || ctxNow(); const d = await pdb(c); if (!ctxWrite(c)) throw new Error('not_owner'); const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); await txDone(tx); return; }
  const d = await db(); const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); await txDone(tx);
}
const readAll = async (d) => { const tx = d.transaction(['kv', 'files', 'lines', 'points', 'tracks'], 'readonly'); const [kv, files, lines, pts, trk] = await Promise.all(['kv', 'files', 'lines', 'points', 'tracks'].map(n => reqP(tx.objectStore(n).getAll()))); return { kv, files, lines, pts, trk }; };
async function loadAll() {
  const c = ctxNow(); const sh = await readAll(await db()); let pv = null; if (c.own && c.uid !== 'device') { try { pv = await readAll(await pdb(c)); } catch (e) { pv = null; } }
  if (c.g !== CTXG || accountKey() !== c.uid || isOwner() !== c.own) return false;   // تبدّل الحساب/الدور أو إغلاق/إعادة فتح القسم أثناء القراءة: لا يُنشر شيء
  const g = (x, k) => (x.kv.find(y => y.k === k) || {}).v || null;
  // المشترك: المنشور فقط. أي سجل «معلّق» قديم (قبل العزل) يبقى محفوظاً ومخفياً ولا يُعرض لأحد حتى التبنّي الصريح
  const legacyHide = new Set(sh.files.filter(f => f.pending).map(f => f.file)); const pubFiles = sh.files.filter(f => !f.pending);
  S.legacy = { draft: !!g(sh, 'draft'), pend: (g(sh, 'pendSpecs') || []).length > 0 || legacyHide.size > 0, claimed: g(sh, 'legacy_claimed') }; S.hiddenPending = legacyHide.size;
  S.index = g(sh, 'index'); S.pubMeta = g(sh, 'pubMeta'); S.pub = g(sh, 'pub'); S.dev = g(sh, 'device');
  const lineFile = new Map(sh.lines.map(l => [l.key, l.file]));
  S.sfiles = new Map(pubFiles.map(f => [f.file, f]));
  let files = pubFiles.slice(), base = sh.pts.filter(p => !legacyHide.has(p.file)), trk = sh.trk.filter(t => !legacyHide.has(lineFile.get(t.key)));
  S.draft = null; S.pendSpecs = [];
  if (pv) {   // الخاص لهذا المدير فقط؛ يتقدّم على المنشور بالاسم نفسه (كما كان سلوك المسودة)
    S.draft = g(pv, 'draft'); S.pendSpecs = g(pv, 'pendSpecs') || [];
    const pf = pv.files.filter(f => f.pending), pn = new Set(pf.map(f => f.file)), plf = new Map(pv.lines.map(l => [l.key, l.file]));
    files = files.filter(f => !pn.has(f.file)).concat(pf); base = base.filter(p => !pn.has(p.file)).concat(pv.pts.filter(p => pn.has(p.file)));
    const pk = new Set(pv.trk.filter(t => pn.has(plf.get(t.key))).map(t => t.key)); trk = trk.filter(t => !pn.has(lineFile.get(t.key)) && !pk.has(t.key)).concat(pv.trk.filter(t => pk.has(t.key)));
  }
  S.files = new Map(files.map(f => [f.file, f])); S.base = base; S.tracks = new Map(trk.map(t => [t.key, t.segs])); return true;
}
// يحفظ نتيجة تحليل ملف واحد (استبدال كامل لبيانات ذلك الملف) في معاينة واحدة: المعلّق ← مخزن الحساب الخاص، والمنشور ← المشترك
async function saveFile(file, meta, r, pendingBuf, c0) {
  const priv = !!meta.pending; const c = c0 || ctxNow(); const d = priv ? await pdb(c) : await db();
  const old = (await reqP(d.transaction('points').objectStore('points').index('file').getAllKeys(IDBKeyRange.only(file)))) || [];
  const oldLines = ((await reqP(d.transaction('lines').objectStore('lines').getAll())) || []).filter(l => l.file === file).map(l => l.key);
  if (priv && !ctxWrite(c)) throw new Error('not_owner');
  const tx = d.transaction(['files', 'lines', 'points', 'tracks', 'pending'], 'readwrite');
  old.forEach(k => tx.objectStore('points').delete(k)); oldLines.forEach(k => { tx.objectStore('lines').delete(k); tx.objectStore('tracks').delete(k); });
  r.pts.forEach(p => tx.objectStore('points').put(p)); r.trk.forEach((segs, key) => tx.objectStore('tracks').put({ key, segs })); r.lines.forEach(l => tx.objectStore('lines').put({ key: l.key, file }));
  tx.objectStore('files').put(meta); if (pendingBuf) tx.objectStore('pending').put({ file, buf: pendingBuf }); await txDone(tx);
}
async function dropFile(file, alsoPending, priv, c0) {
  const c = c0 || ctxNow(); const d = priv ? await pdb(c) : await db(); const keys = (await reqP(d.transaction('points').objectStore('points').index('file').getAllKeys(IDBKeyRange.only(file)))) || [];
  const lk = ((await reqP(d.transaction('lines').objectStore('lines').getAll())) || []).filter(l => l.file === file).map(l => l.key);
  if (priv && !ctxWrite(c)) throw new Error('not_owner');
  const tx = d.transaction(['files', 'lines', 'points', 'tracks', 'pending'], 'readwrite'); keys.forEach(k => tx.objectStore('points').delete(k)); lk.forEach(k => { tx.objectStore('lines').delete(k); tx.objectStore('tracks').delete(k); });
  tx.objectStore('files').delete(file); if (alsoPending) tx.objectStore('pending').delete(file); await txDone(tx);
}
// ---------- KMZ ----------
const u8s = (u8) => new TextDecoder('utf-8').decode(u8);
async function inflateRaw(data) { if (typeof DecompressionStream === 'undefined') throw new Error('no_inflate'); const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return new Uint8Array(await new Response(s).arrayBuffer()); }
async function readKml(buf) {
  const u8 = new Uint8Array(buf);
  if (u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b) {
    const dv = new DataView(buf); let e = u8.length - 22; for (; e >= Math.max(0, u8.length - 65557); e--) if (dv.getUint32(e, true) === 0x06054b50) break;
    if (e < 0) throw new Error('not_zip');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const ents = [];
    for (let i = 0; i < n; i++) { if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad_zip'); const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      ents.push({ name: u8s(u8.subarray(p + 46, p + 46 + nl)), method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), lho: dv.getUint32(p + 42, true) }); p += 46 + nl + xl + cl; }
    const ent = ents.find(x => /(^|\/)doc\.kml$/i.test(x.name)) || ents.find(x => /\.kml$/i.test(x.name)); if (!ent) throw new Error('no_kml');
    const nl2 = dv.getUint16(ent.lho + 26, true), xl2 = dv.getUint16(ent.lho + 28, true), st = ent.lho + 30 + nl2 + xl2, data = u8.subarray(st, st + ent.csize);
    return ent.method === 0 ? u8s(data) : ent.method === 8 ? u8s(await inflateRaw(data)) : (() => { throw new Error('zip_method'); })();
  }
  return u8s(u8);
}
const nameOf = n => { for (const c of n.children) if (c.localName === 'name') return c.textContent || ''; return ''; };
function parseName(raw) {
  const s = norm(toLat(raw)); const o = { num: null, hint: '', note: s };
  if (!s) return o;
  let m = /^\d[A-Za-z]\d$/.exec(s); if (m) { o.hint = s.replace(/\d/g, '').toUpperCase(); return o; }
  m = /^(?:([A-Za-z]{1,8})\s*)?(\d{1,4})(?!\d)\s*(.*)$/.exec(s);
  if (m) { o.num = Number(m[2]); o.note = m[3] || ''; const pre = (m[1] || '').toUpperCase(); const t = /^\d?(SP|TAB|[A-Za-z]{1,2})\d?(?:\s|$)/i.exec(m[3] || ''); o.hint = pre || (t ? t[1].toUpperCase() : ''); }
  return o;
}
function lineCfg(name) { try { const a = typeof getLineTowers === 'function' ? getLineTowers(name) : (typeof LINES_DATA !== 'undefined' ? LINES_DATA[name] : null); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
const typeKeyOfText = t => { t = norm(t); if (/^برج عبور اسفل|^برج عبور أسفل/.test(t)) return 'K'; return ({ 'برج تعليق': 'S', 'برج شد': 'T', 'برج عبور': 'R', 'برج نهائي': 'E', 'برج خاص': 'SP' })[t] || null; };
function numbering(line, pts) {   // التحقق من توافق ترقيم KMZ مع تكوين الخط قبل ادعاء «نوع موثّق»
  const cfg = lineCfg(line.name), n = cfg.length; const nums = pts.map(p => p.num).filter(x => x != null);
  const outside = nums.filter(x => !(x >= 1 && x <= n)).length, dup = nums.length - new Set(nums).size;
  const ok = n > 0 && outside <= 2 && dup <= 2;
  return { cfg: n, outside, dup, ok, reason: !n ? 'لا تكوين لهذا الخط' : ok ? '' : 'ترقيم KMZ لا يطابق تكوين الخط (' + outside + ' رقم خارج المدى، ' + dup + ' مكرر)' };
}
async function sha256Hex(buf) {
  try { if (crypto && crypto.subtle) { const h = await crypto.subtle.digest('SHA-256', buf); return Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join(''); } } catch (e) {}
  try { const o = window.OfflineMap; if (o && o._sha256) return o._sha256(new Uint8Array(buf)); } catch (e) {}
  return '';
}
async function kmlDoc(buf) { const text = await readKml(buf); const doc = new DOMParser().parseFromString(text, 'text/xml'); if (doc.getElementsByTagName('parsererror').length) throw new Error('bad_xml'); return doc; }
// يمشي على المجلدات ويستدعي cb(placemarkEl, path[]) لكل Placemark (path = أسماء المجلدات من الجذر)
function walkKml(doc, cb) { const walk = (node, path) => { for (const c of node.children) { const t = c.localName; if (t === 'Folder' || t === 'Document') walk(c, path.concat([nameOf(c)])); else if (t === 'Placemark') cb(c, path); } }; walk(doc.documentElement, []); }
const ptOf = c => { const pt = c.getElementsByTagName('Point')[0]; if (!pt) return null; const ce = pt.getElementsByTagName('coordinates')[0]; const q = ce ? norm(ce.textContent).split(',') : []; const lon = Number(q[0]), lat = Number(q[1]); return (isFinite(lat) && isFinite(lon) && lat >= LAT_MIN && lat <= LAT_MAX && lon >= LON_MIN && lon <= LON_MAX) ? { lat, lon } : { bad: true }; };
const segsOf = c => { const out = []; for (const l of c.getElementsByTagName('LineString')) { const ce = l.getElementsByTagName('coordinates')[0]; if (!ce) continue; const seg = []; norm(ce.textContent).split(' ').forEach(tk => { const a = tk.split(','); const lo = Number(a[0]), la = Number(a[1]); if (isFinite(la) && isFinite(lo)) seg.push([la, lo]); }); if (seg.length >= 2) out.push(seg); } return out; };
const mapKeyOfDoc = (path) => { const docKey = norm(path[1] || ''), sub = path.slice(2).join(' / '); if (sub.indexOf(SUBREF) >= 0) return { key: 'R:ref_maysan_muwaffaqiya_seg', docKey }; if (DOC_EXCLUDED.indexOf(docKey) >= 0) return { hold: 'x', docKey }; if (DOC_REF.indexOf(docKey) >= 0) return { key: 'R:ref_swaira_south_baghdad', docKey }; if (DOC_MAP[docKey]) return { key: 'L:' + DOC_MAP[docKey], docKey }; return { docKey }; };
// فحص ملف قبل الإضافة: هل هو «الملف الشامل» المعروف (جدول مطابقة المجلدات) أم ملف خط/عدة خطوط؟ + مجموعات النقاط بحسب أول مجلد
async function inspectKmz(buf) {
  const doc = await kmlDoc(buf); let total = 0, known = 0; const groups = new Map();
  walkKml(doc, (c, path) => { const p = ptOf(c); if (!p || p.bad) return; total++; const m = mapKeyOfDoc(path); if ((m.key || m.hold) && path.length >= 2) known++; const g = norm(path.length >= 2 ? path[1] : ''); groups.set(g, (groups.get(g) || 0) + 1); });
  return { total, comprehensive: total > 0 && known / total >= 0.8, groups: Array.from(groups.entries()).map(([name, n]) => ({ name, n })) };
}
function numberingOK(L, pts) { return numbering(L, pts); }
// spec: { file, comprehensive, lines:[{key,name,kind,folder?,scopeAr?}] } — يرجع النقاط + المسارات + قائمة الخطوط المشتقة
async function parseKmz(buf, spec) {
  const doc = await kmlDoc(buf); const rep = { excluded: 0, unmapped: {}, dups: 0, bad: 0 }; const raw = [], trk = new Map(), seen = new Set();
  const byFolder = new Map(); (spec.lines || []).forEach(l => { if (l.folder != null && l.folder !== '') byFolder.set(norm(l.folder), l.key); }); const single = (!spec.comprehensive && spec.lines && spec.lines.length === 1 && !spec.lines[0].folder) ? spec.lines[0].key : null;
  walkKml(doc, (c, path) => {
    let key = null, docKey = norm(path[1] || ''), hold = null;
    if (spec.comprehensive) { if (path.length < 2) return; const m = mapKeyOfDoc(path); key = m.key || null; hold = m.hold || null; docKey = m.docKey; }
    else if (single) key = single; else { for (let i = 1; i < path.length && !key; i++) key = byFolder.get(norm(path[i])) || null; }
    const pt = ptOf(c);
    if (!key) { if (pt && !pt.bad) { if (hold === 'x') rep.excluded++; else rep.unmapped[docKey || '—'] = (rep.unmapped[docKey || '—'] || 0) + 1; } return; }
    if (pt) { if (pt.bad) { rep.bad++; } else { const nm = nameOf(c), sk = key + '|' + norm(nm) + '|' + pt.lat.toFixed(6) + '|' + pt.lon.toFixed(6); if (seen.has(sk)) rep.dups++; else { seen.add(sk); raw.push({ key, doc: docKey, raw: norm(nm), lat: pt.lat, lon: pt.lon, sk }); } } }
    segsOf(c).forEach(seg => { let a = trk.get(key); if (!a) trk.set(key, a = []); a.push(seg); });
  });
  const ids = new Set(), pts = [];
  raw.forEach(r => { let id = 'GP-' + hid(r.sk), k = 1; while (ids.has(id)) id = 'GP-' + hid(r.sk + '#' + (++k)); ids.add(id); const pn = parseName(r.raw); pts.push({ id, file: spec.file, line: r.key, doc: r.doc, raw: r.raw, lat: r.lat, lon: r.lon, num: pn.num, hint: pn.hint, note: pn.note }); });
  const cnt = new Map(); pts.forEach(p => cnt.set(p.line, (cnt.get(p.line) || 0) + 1));
  let lines;
  if (spec.comprehensive) lines = Array.from(cnt.keys()).map(key => { const isRef = key.startsWith('R:'), rk = key.slice(2); return { key, name: isRef ? REF_LINES[rk].name : key.slice(2), kind: isRef ? 'ref' : 'line', scopeAr: isRef ? REF_LINES[rk].scopeAr : '', n: cnt.get(key) }; });
  else lines = spec.lines.map(l => Object.assign({}, l, { n: cnt.get(l.key) || 0 }));
  return { pts, trk, lines, rep };
}

// ---------- overlay validation (يُستعمل لما يُجلب من المستودع ولما يُستورد من ملف) ----------
const ID_RE = /^GP-[0-9a-f]{14}$/, NUM_RE = /^[0-9A-Za-z\-\/]{0,12}$/;
const inIraq = (la, lo) => typeof la === 'number' && typeof lo === 'number' && isFinite(la) && isFinite(lo) && la >= LAT_MIN && la <= LAT_MAX && lo >= LON_MIN && lo <= LON_MAX;
const str = (v, n) => String(v == null ? '' : v).slice(0, n || 200);
function cleanOverlay(o) {
  if (!o || o.format !== 'tower-gps-overlay' || o.version !== 1 || typeof o !== 'object') return { err: 'الملف ليس طبقة تعديلات GPS صالحة (format/version)' };
  const out = EMPTY_OV(); out.rev = Number.isInteger(o.rev) && o.rev >= 0 ? o.rev : 0; out.updatedAt = str(o.updatedAt, 40); let bad = 0;
  const meta = (r, s) => { r.at = typeof s.at === 'number' ? s.at : 0; r.by = str(s.by, 60); return r; };
  Object.entries(o.edits || {}).forEach(([id, e]) => { if (!ID_RE.test(id) || !e || typeof e !== 'object') { bad++; return; } const r = {};
    if (e.number !== undefined) { if (!NUM_RE.test(String(e.number))) { bad++; return; } r.number = String(e.number); }
    if (e.type !== undefined) { if (e.type !== '' && !TYPES[e.type]) { bad++; return; } r.type = e.type; }
    if (e.lat !== undefined || e.lon !== undefined) { if (!inIraq(e.lat, e.lon)) { bad++; return; } r.lat = e.lat; r.lon = e.lon; }
    if (e.note !== undefined) r.note = str(e.note); out.edits[id] = meta(r, e); });
  Object.entries(o.adds || {}).forEach(([id, a]) => { if (!ID_RE.test(id) || !a || typeof a.line !== 'string' || !a.line || !inIraq(a.lat, a.lon) || !NUM_RE.test(String(a.number == null ? '' : a.number)) || (a.type && !TYPES[a.type])) { bad++; return; } out.adds[id] = meta({ line: str(a.line, 200), number: String(a.number == null ? '' : a.number), type: a.type || '', lat: a.lat, lon: a.lon, note: str(a.note) }, a); });
  Object.entries(o.deletes || {}).forEach(([id, d]) => { if (!ID_RE.test(id)) { bad++; return; } out.deletes[id] = meta({}, d || {}); });
  Object.entries(o.lines || {}).forEach(([k, l]) => { if (!/^L:.{1,200}$/.test(k) && !/^R:[a-z_]+$/.test(k)) { bad++; return; } if (!l || typeof l !== 'object') { bad++; return; } const r = {}; if (l.name !== undefined) { const nm = norm(l.name); if (!nm || nm.length > 120) { bad++; return; } r.name = nm; } if (l.deleted) r.deleted = true; if (l.added) r.added = true; out.lines[k] = meta(r, l); });
  return { ov: out, bad };
}
function validIndex(o) {
  if (!o || o.format !== 'tower-gps-index' || o.version !== 1 || !Array.isArray(o.files)) return 'الفهرس ليس بصيغة GPS صالحة';
  for (const f of o.files) { if (!okFileName(f && f.file) || !/^[0-9a-f]{64}$/.test(f.sha256 || '') || !Array.isArray(f.lines)) return 'مدخل ملف غير صالح في الفهرس'; for (const l of f.lines) if (!l || typeof l.key !== 'string' || typeof l.name !== 'string') return 'مدخل خط غير صالح في الفهرس'; }
  if (o.overlay && (!/^[\w.\-]{1,80}\.json$/.test(o.overlay.file || '') || !/^[0-9a-f]{64}$/.test(o.overlay.sha256 || ''))) return 'مدخل طبقة التعديلات غير صالح';
  if (o.basemap && typeof o.basemap.manifest !== 'string') return 'مدخل خريطة الأساس غير صالح';
  return '';
}
const okFileName = f => typeof f === 'string' && f.length > 0 && f.length <= 200 && !/[\/\\]|\.\./.test(f) && /\.(kmz|kml)$/i.test(f);

// ---------- effective catalog / points (base + published overlay [+ owner draft]) ----------
const specsEffective = () => { const pend = new Map(S.pendSpecs.map(s => [s.file, s])); const out = []; ((S.index && S.index.idx && S.index.idx.files) || []).forEach(s => { if (!pend.has(s.file)) out.push(Object.assign({ pending: false }, s)); }); S.pendSpecs.forEach(s => out.push(Object.assign({ pending: true }, s))); return out; };
function eff(p) {
  const O = OV(), e = O.edits[p.id], a = O.adds[p.id], L = S.lineByKey.get(p.line); let num = p.num != null ? String(p.num) : null, numSrc = p.num != null ? 'kmz' : 'none', lat = p.lat, lon = p.lon, locSrc = 'kmz', tk = null, tSrc = 'none', tWhy = '';
  if (a) { num = a.number !== '' ? a.number : null; numSrc = num == null ? 'none' : 'user'; tk = a.type || null; tSrc = tk ? 'user' : 'none'; tWhy = tk ? '' : 'نوع غير محدد'; return { p, id: p.id, line: p.line, num, numSrc, lat, lon, locSrc: 'user', tk, tSrc, tWhy, edited: false, added: true, note: a.note || '' }; }
  if (L && L.num && L.num.ok && p.num != null) { const ent = lineCfg(L.cfgName).find(t => Number(t.num) === p.num); if (ent) { tk = typeKeyOfText(ent.type); if (tk) tSrc = 'doc'; else tWhy = 'نوع التكوين غير معروف'; } else tWhy = 'الرقم خارج تكوين الخط'; }
  else if (L && L.num && !L.num.ok) tWhy = L.num.reason; else if (p.num == null) tWhy = 'رقم النقطة غير معروف';
  if (e) { if (e.number !== undefined) { num = e.number === '' ? null : String(e.number); numSrc = num == null ? 'none' : 'user'; } if (e.type !== undefined) { tk = e.type === '' ? null : e.type; tSrc = tk ? 'user' : 'none'; tWhy = tk ? '' : 'نوع مجهول بتصحيح المالك'; } if (e.lat !== undefined) { lat = e.lat; lon = e.lon; locSrc = 'user'; } }
  return { p, id: p.id, line: p.line, num, numSrc, lat, lon, locSrc, tk, tSrc, tWhy, edited: !!e, added: false, note: e && e.note || '' };
}
let EFF = new Map();
function rebuildEff() {
  const O = OV(); const cat = [];
  specsEffective().forEach(spec => spec.lines.forEach(ln => { const o = O.lines[ln.key] || {}; cat.push({ key: ln.key, name: o.name || ln.name, baseName: ln.name, cfgName: ln.key.startsWith('L:') ? ln.key.slice(2) : '', file: spec.file, kind: ln.kind || 'line', scopeAr: ln.scopeAr || '', nIdx: ln.n || 0, deleted: !!o.deleted, pending: !!spec.pending, added: false }); }));
  Object.entries(O.lines).forEach(([k, o]) => { if (o.added && !cat.some(c => c.key === k)) cat.push({ key: k, name: o.name || k.slice(2), baseName: k.slice(2), cfgName: k.slice(2), file: null, kind: 'line', scopeAr: '', nIdx: 0, deleted: !!o.deleted, pending: false, added: true }); });
  S.allLines = cat.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar')); S.lines = S.allLines.filter(l => !l.deleted); S.lineByKey = new Map(S.allLines.map(l => [l.key, l]));
  const pts = []; S.byId = new Map(); S.base.forEach(p => { S.byId.set(p.id, p); if (!O.deletes[p.id] && S.lineByKey.has(p.line) && !S.lineByKey.get(p.line).deleted) pts.push(p); });
  Object.entries(O.adds).forEach(([id, a]) => { const L = S.lineByKey.get(a.line); if (!L || L.deleted) return; const p = { id, file: '', line: a.line, doc: '', raw: '', lat: a.lat, lon: a.lon, num: /^\d+$/.test(a.number) ? Number(a.number) : null, hint: '', note: a.note || '', added: true }; S.byId.set(id, p); pts.push(p); });
  S.pts = pts; S.byLine = new Map(); pts.forEach(p => { let a = S.byLine.get(p.line); if (!a) S.byLine.set(p.line, a = []); a.push(p); });
  S.allLines.forEach(L => { const arr = (S.byLine.get(L.key) || []).filter(p => !p.added); const all = S.byLine.get(L.key) || []; L.local = !L.file || S.files.has(L.file); L.n = L.local ? all.length : L.nIdx; L.voltage = /400\s*ك\.ف/.test(L.name) ? 400 : /132\s*ك\.ف/.test(L.name) ? 132 : 0;
    L.num = L.kind === 'ref' ? { cfg: 0, outside: 0, dup: 0, ok: false, reason: 'خط مرجعي بلا تكوين: الأنواع غير موثّقة' } : (L.cfgName ? numbering({ name: L.cfgName }, arr) : { cfg: 0, outside: 0, dup: 0, ok: false, reason: 'لا تكوين لهذا الخط' });
    if (all.length) { let a0 = 90, a1 = -90, o0 = 180, o1 = -180; all.forEach(p => { a0 = Math.min(a0, p.lat); a1 = Math.max(a1, p.lat); o0 = Math.min(o0, p.lon); o1 = Math.max(o1, p.lon); }); L.bounds = [a0, o0, a1, o1]; } else L.bounds = null; });
  EFF = new Map(); S.pts.forEach(p => EFF.set(p.id, eff(p)));
}
function lineStats(key) { const a = (S.byLine.get(key) || []).map(p => EFF.get(p.id)); return { n: a.length, noNum: a.filter(x => x.num == null).length, noType: a.filter(x => !x.tk).length, edited: a.filter(x => x.edited || x.added).length }; }
function visibleList() {
  if (!S.sel) return []; const a = (S.byLine.get(S.sel) || []).map(p => EFF.get(p.id)); const f = S.filter;
  return f === 'nonum' ? a.filter(x => x.num == null) : f === 'notype' ? a.filter(x => !x.tk) : f === 'edited' ? a.filter(x => x.edited || x.added) : a;
}
const diffCount = () => { if (!S.draft) return 0; const p = S.pub || EMPTY_OV(); let n = 0; ['edits', 'adds', 'deletes', 'lines'].forEach(m => { const ks = new Set(Object.keys(S.draft[m]).concat(Object.keys(p[m] || {}))); ks.forEach(k => { const a = S.draft[m][k], b = (p[m] || {})[k]; const strip = o => o ? JSON.stringify(Object.assign({}, o, { at: 0, by: '' })) : ''; if (strip(a) !== strip(b)) n++; }); }); return n + (S.pendSpecs.length ? S.pendSpecs.length : 0); };

// ---------- sync with the repository (read-only HTTP GETs of static files; no RPC) ----------
const dataUrl = f => DATA_DIR + encodeURIComponent(f);
async function getBuf(url, ms) { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms || 20000); try { const r = await fetch(url, { cache: 'no-store', signal: ac.signal }); if (!r.ok) return { status: r.status }; return { buf: await r.arrayBuffer() }; } catch (e) { return { net: true }; } finally { clearTimeout(t); } }
const setSync = (state, note) => { S.sync = { state, note: note || '', at: Date.now() }; paintData(); };
async function syncIndex() {
  if (navigator.onLine === false) return { offline: true };
  const r = await getBuf(DATA_DIR + 'index.json?t=' + Date.now(), 15000);
  if (r.net) return { net: true }; if (r.status === 404) return { none: true }; if (r.status) return { http: r.status };
  const text = new TextDecoder().decode(r.buf); let o; try { o = JSON.parse(text); } catch (e) { return { bad: 'JSON' }; } const er = validIndex(o); if (er) return { bad: er };
  const sha = await sha256Hex(r.buf); S.index = { rev: o.rev || 0, sha, idx: o, at: Date.now() }; await kvPut('index', S.index);
  // ملفات معلّقة صارت منشورة (نفس البصمة): تُسقَط حالة «معلّق» وتبقى بياناتها
  const still = [], c = ctxNow();   // ملفات معلّقة صارت منشورة (نفس البصمة): تُسقَط نسختها الخاصة وتُجلب المنشورة في المشترك
  for (const ps of S.pendSpecs) { const pub = o.files.find(f => f.file === ps.file); if (pub && pub.sha256 === ps.sha256) { await dropFile(ps.file, true, true, c); } else still.push(ps); }
  if (still.length !== S.pendSpecs.length) { S.pendSpecs = still; await kvPut('pendSpecs', still, c); }
  const names = new Set(o.files.map(f => f.file));
  for (const f of Array.from((S.sfiles || new Map()).keys())) if (!names.has(f)) await dropFile(f, true, false);
  if (o.overlay) {
    if (!S.pubMeta || S.pubMeta.sha !== o.overlay.sha256) {
      const r2 = await getBuf(DATA_DIR + encodeURIComponent(o.overlay.file) + '?t=' + Date.now(), 20000); if (!r2.buf) return { bad: 'تعذّر جلب طبقة التعديلات' };
      if ((await sha256Hex(r2.buf)) !== o.overlay.sha256) return { bad: 'بصمة طبقة التعديلات لا تطابق الفهرس (لم تُطبَّق)' };
      let j; try { j = JSON.parse(new TextDecoder().decode(r2.buf)); } catch (e) { return { bad: 'طبقة التعديلات ليست JSON' }; } const c = cleanOverlay(j); if (c.err) return { bad: c.err };
      S.pub = c.ov; S.pubMeta = { sha: o.overlay.sha256, rev: c.ov.rev, at: Date.now(), bad: c.bad || 0 }; await kvPut('pub', S.pub); await kvPut('pubMeta', S.pubMeta);
    }
  } else if (S.pub) { S.pub = null; S.pubMeta = null; await kvDel('pub'); await kvDel('pubMeta'); }
  if (S.draft) { if (S.draft.exported && S.pubMeta && S.draft.exported.sha === S.pubMeta.sha) { S.draft = null; S.conflict = false; await kvDel('draft'); } else S.conflict = !!(S.pub && S.draft.baseRev < S.pub.rev); }
  return { ok: true, rev: o.rev || 0, files: o.files.length };
}
async function syncFiles(list, prog) {
  const out = { got: 0, same: 0, err: [] }; const specs = new Map(((S.index && S.index.idx && S.index.idx.files) || []).map(s => [s.file, s])); const pend = new Set(S.pendSpecs.map(s => s.file)); let i = 0;
  for (const f of list) {
    i++; const spec = specs.get(f); if (!spec || pend.has(f)) continue; const fm = (S.sfiles || S.files).get(f); if (fm && fm.sha256 === spec.sha256) { out.same++; if (prog) prog(i, list.length, f); continue; }
    if (navigator.onLine === false) { out.err.push(f + ': غير متصل'); continue; }
    const r = await getBuf(dataUrl(f) + '?t=' + Date.now(), 90000); if (!r.buf) { out.err.push(f + ': تعذّر التنزيل' + (r.status ? ' (' + r.status + ')' : '')); continue; }
    const sha = await sha256Hex(r.buf); if (!sha || sha !== spec.sha256) { out.err.push(f + ': البصمة لا تطابق الفهرس — رُفض الملف'); continue; }
    try { const pr = await parseKmz(r.buf, spec); await saveFile(f, { file: f, sha256: sha, bytes: r.buf.byteLength, at: Date.now(), pending: false, points: pr.pts.length }, pr); out.got++; } catch (e) { out.err.push(f + ': ' + (e && e.message || e)); }
    if (prog) prog(i, list.length, f);
  }
  await loadAll(); rebuildEff(); return out;
}
// ---------- UI ----------
const CSS = `#gxRoot{direction:rtl;font-size:14px}#gxRoot .gxc{background:#fff;border-radius:12px;padding:12px;margin-bottom:10px;box-shadow:0 2px 8px rgba(0,0,0,.06)}
#gxRoot .gxr{display:flex;gap:8px;flex-wrap:wrap;align-items:center}#gxRoot select,#gxRoot input[type=text],#gxRoot input[type=number],#gxRoot textarea{width:100%;box-sizing:border-box;padding:9px;border:1px solid #cbd5e0;border-radius:8px;font:inherit;font-size:16px;background:#fff}
#gxRoot .gxchip{padding:6px 10px;border-radius:16px;background:#edf2f7;border:1px solid #cbd5e0;font-size:12px;cursor:pointer}#gxRoot .gxchip.on{background:#2E4057;color:#fff;border-color:#2E4057}
#gxRoot .gxm{color:#4a5568;font-size:12px;line-height:1.7}#gxRoot .gxw{color:#744210}#gxRoot .gxe{color:#c0392b}#gxRoot .gxok{color:#276749}
#gxWrap{position:relative;height:60vh;min-height:340px;border-radius:12px;overflow:hidden;background:#e9eef3;touch-action:none;-webkit-user-select:none;user-select:none}#gxCv{width:100%;height:100%;display:block;touch-action:none}
#gxCtl{position:absolute;top:8px;left:8px;display:flex;flex-direction:column;gap:6px}#gxCtl button{width:42px;height:42px;border-radius:10px;border:none;background:rgba(255,255,255,.95);box-shadow:0 1px 5px rgba(0,0,0,.3);font-size:20px;cursor:pointer}
#gxRoot .gxk{display:inline-flex;align-items:center;gap:4px;margin-left:10px;font-size:12px}#gxRoot .gxrow{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid #edf2f7;font-size:13px}`;
function legendHtml() {
  const sw = (t) => { const m = TYPES[t], b = t === 'K' ? 'border:3px solid #1a202c' : 'border:1px solid #718096'; const shp = { circle: 'border-radius:50%', square: 'border-radius:2px', diamond: 'border-radius:2px;transform:rotate(45deg) scale(.8)', triangle: 'clip-path:polygon(50% 0,100% 100%,0 100%)', hex: 'clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)', ring: 'border-radius:50%' }[m.sh]; return '<span class="gxk"><i style="width:13px;height:13px;display:inline-block;background:' + m.c + ';' + (m.sh === 'triangle' || m.sh === 'hex' ? '' : b + ';') + shp + '"></i>' + m.n + '</span>'; };
  return '<div class="gxm"><b>المفتاح:</b> ' + Object.keys(TYPES).map(sw).join('') +
    '<span class="gxk"><i style="width:13px;height:13px;border-radius:50%;display:inline-block;background:' + UNK_C + ';border:1px solid #718096"></i>نوع غير موثّق</span>' +
    '<span class="gxk"><i style="width:15px;height:15px;border-radius:50%;display:inline-block;border:2px dashed ' + RED + ';background:#fff"></i>رقم غير معروف</span>' +
    '<span class="gxk"><i style="width:9px;height:9px;border-radius:50%;display:inline-block;background:' + ORANGE + ';border:1px solid #fff;box-shadow:0 0 0 1px #718096"></i>معدّلة</span></div>';
}
const CSS2 = `#gxRoot .gxbtn{padding:9px 12px;border-radius:10px;border:none;background:#2E4057;color:#fff;font:inherit;font-size:13px;cursor:pointer}#gxRoot .gxbtn.sec{background:#edf2f7;color:#2d3748;border:1px solid #cbd5e0}#gxRoot .gxbtn.red{background:#c53030}#gxRoot .gxbtn[disabled]{opacity:.5}
#gxRoot .gxbar{height:8px;background:#e2e8f0;border-radius:6px;overflow:hidden;margin-top:6px}#gxRoot .gxbar>i{display:block;height:100%;background:#2f855a;width:0}#gxRoot .gxown{border:1px dashed #b7791f;background:#fffaf0}
#gxRoot .gxlr{display:flex;gap:6px;align-items:center;padding:5px 0;border-bottom:1px solid #edf2f7;font-size:13px}#gxRoot .gxlr b{flex:1}`;
const cssAll = () => CSS + CSS2;
function build(root) {
  const own = isOwner();
  root.innerHTML = '<style>' + cssAll() + '</style><div id="gxRoot">' +
    '<div class="page-title" style="margin-bottom:8px">🧭 GPS — بيانات الأبراج الخاصة</div>' + (window.__gpsOnly ? '' : '<div class="gxc"><button class="gxbtn" id="gxToMap">🗺️ العودة إلى «GPS وخريطة الأبراج» (الخريطة التشغيلية)</button></div>') +
    '<div class="gxc"><div id="gxData" class="gxm"></div><div class="gxr" style="margin-top:8px"><button class="gxbtn" id="gxOffBtn">⬇️ تحميل الخريطة أوفلاين</button><button class="gxbtn sec" id="gxSyncBtn">🔄 تحديث البيانات</button></div>' +
    '<div class="gxbar" id="gxBar" style="display:none"><i id="gxBarI"></i></div><div id="gxOffMsg" class="gxm" style="margin-top:6px"></div><div id="gxMsg" class="gxm" style="margin-top:6px"></div></div>' +
    (own ? '<div class="gxc gxown"><b>🛠️ إدارة المالك</b> <span class="gxm">— التعديلات مسودة على هذا الجهاز حتى تصدّر ملفات التحديث وترفعها للمستودع</span><div id="gxDraft" class="gxm" style="margin-top:4px"></div>' +
      '<div class="gxr" style="margin-top:6px"><button class="gxbtn" id="gxAddKmz">📥 إضافة ملف KMZ</button><button class="gxbtn sec" id="gxNewLine">➕ خط جديد</button><button class="gxbtn sec" id="gxLines">🗂️ إدارة الخطوط</button><button class="gxbtn" id="gxB1">⬆️ استيراد مواقع التشغيل (آمن)</button></div>' +
      '<div class="gxr" style="margin-top:6px"><button class="gxbtn" id="gxExpUpd">📦 تصدير ملفات التحديث</button><button class="gxbtn sec" id="gxImpOv">📂 استيراد مسودة</button><button class="gxbtn red" id="gxDropDraft">🗑️ تجاهل المسودة</button></div>' +
      '<input type="file" id="gxFileKmz" style="display:none"><input type="file" id="gxFileOv" style="display:none"><div id="gxPanel" style="margin-top:8px"></div></div>' : '') +
    '<div class="gxc"><label class="gxm" for="gxLine"><b>الخط</b></label><select id="gxLine"></select><div id="gxLineInfo" class="gxm" style="margin-top:6px"></div>' +
    '<div class="gxr" id="gxChips" style="margin-top:6px"></div></div>' +
    '<div id="gxWrap"><canvas id="gxCv"></canvas><div id="gxCtl"><button id="gxZin" aria-label="تكبير">＋</button><button id="gxZout" aria-label="تصغير">－</button><button id="gxFit" aria-label="ملاءمة">⤢</button><button id="gxLoc" aria-label="موقعي">📍</button></div>' +
    '<div id="gxAttr" style="position:absolute;bottom:2px;right:6px;font-size:10px;color:#4a5568;background:rgba(255,255,255,.7);padding:0 4px;border-radius:4px"></div></div>' +
    '<div class="gxc" style="margin-top:10px"><div id="gxLocBox" class="gxm"></div><div id="gxNear"></div></div>' +
    '<div class="gxc" id="gxSheet" style="display:none"></div><div class="gxc">' + legendHtml() + '</div>' +
    (window.__gpsOnly ? '<div class="gxc"><button class="gxbtn sec" id="gxLeaveOnly">⬅️ العودة إلى شاشة الدخول</button></div>' : '') + '</div>';
  el('gxLine').onchange = ev => selectLine(ev.target.value); el('gxOffBtn').onclick = downloadOffline; el('gxSyncBtn').onclick = () => doSync(true);
  el('gxZin').onclick = () => zoomAt(S.W / 2, S.H / 2, 1); el('gxZout').onclick = () => zoomAt(S.W / 2, S.H / 2, -1); el('gxFit').onclick = () => fit(); el('gxLoc').onclick = () => locate();
  { const tm = el('gxToMap'); if (tm) tm.onclick = () => { try { if (typeof openGpsFeature === 'function') openGpsFeature(); } catch (e) {} }; }
  const lo = el('gxLeaveOnly'); if (lo) lo.onclick = () => { try { gpsxExitOnly(); } catch (e) {} };
  if (own) {
    el('gxAddKmz').onclick = () => el('gxFileKmz').click(); el('gxFileKmz').onchange = ev => { const f = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (f) pickKmz(f); };
    el('gxB1').onclick = () => panelImport(); el('gxNewLine').onclick = () => panelNewLine(); el('gxLines').onclick = () => panelLines(); el('gxExpUpd').onclick = exportUpdate; el('gxDropDraft').onclick = dropDraft;
    el('gxImpOv').onclick = () => el('gxFileOv').click(); el('gxFileOv').onchange = ev => { const f = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (f) importOverlayFile(f); };
  }
  bindMap(el('gxCv'));
}
function msg(t, cls) { S.msg = t ? { t, cls } : null; const m = el('gxMsg'); if (m) m.innerHTML = t ? '<span class="' + (cls || '') + '">' + esc(t) + '</span>' : ''; }
function paintData() {
  const d = el('gxData'); if (!d) return; const files = specsEffective(), nLocal = files.filter(f => S.files.has(f.file)).length, nLines = S.lines.length, idx = S.index;
  const sy = S.sync.state === 'busy' ? '⏳ ' + esc(S.sync.note) : S.sync.state === 'ok' ? '<span class="gxok">✅ ' + esc(S.sync.note) + '</span>' : S.sync.state === 'off' ? '<span class="gxw">📴 ' + esc(S.sync.note) + '</span>' : S.sync.state === 'err' ? '<span class="gxe">⚠️ ' + esc(S.sync.note) + '</span>' : '';
  const om = window.OfflineMap && OM() && OM().ready() ? OM().state().cur : null;
  d.innerHTML = (idx ? '<b>' + nLines + ' خطاً</b> في الفهرس (إصدار ' + idx.rev + ') · ملفات محمّلة على الجهاز: <b>' + nLocal + ' من ' + files.length + '</b> · نقاط محمّلة: <b>' + S.pts.length + '</b>' : (files.length ? '<b>' + nLines + ' خطاً</b> (مسودة المالك — غير منشورة)' : '<b>لا يوجد فهرس منشور بعد.</b> ' + (isOwner() ? 'أضف ملف KMZ ثم صدّر ملفات التحديث وارفعها إلى مجلد gps-data في المستودع.' : 'اطلب من المالك نشر ملفات الخطوط.'))) +
    (S.pub ? ' · طبقة المالك: إصدار ' + S.pub.rev : '') + '<br>' + (sy || '') + '<br>' + (om ? '🗺️ خريطة الأساس المحلية: ' + esc(om.title || om.version || 'مثبّتة') : '🗺️ خريطة الأساس المحلية: غير مثبّتة') +
    (S.dev ? ' · الجهاز مهيّأ لفتح GPS أوفلاين (' + fmtTime(S.dev.at) + ')' : '');
  const dr = el('gxDraft'); if (dr) { const n = diffCount(); dr.innerHTML = n ? '✏️ <b>' + n + '</b> تغيير غير منشور (مسودة)' + (S.conflict ? ' · <span class="gxe">⚠️ نُشر إصدار أحدث (' + (S.pub ? S.pub.rev : '') + ') بعد أساس مسودتك؛ التصدير سيتجاوزه — راجع قبل الرفع</span>' : '') : 'لا تغييرات غير منشورة.'; }
}
function paintLineSelect() {
  const s = el('gxLine'); if (!s) return;
  s.innerHTML = '<option value="">— كل الخطوط المحمّلة (عرض عام) —</option>';
  const groups = new Map();
  const voltageOf = line => lineVoltageForOrder(line.cfgName || line.name) || lineVoltageForOrder(line.name);
  sortLineRows(S.lines, l => l.name, voltageOf).forEach(line => {
    const voltage = voltageOf(line);
    if (!groups.has(voltage)) {
      const group = document.createElement('optgroup');
      group.label = voltage ? voltage + ' ك.ف' : 'جهد غير محدد';
      groups.set(voltage, group); s.appendChild(group);
    }
    const option = document.createElement('option');
    option.value = line.key;
    option.textContent = line.name + ' (' + line.n + ')' + (line.kind === 'ref' ? ' — مرجع' : '') + (line.local ? '' : ' ⬇');
    groups.get(voltage).appendChild(option);
  });
  s.value = S.sel || '';
}
function paintLineInfo() {
  const b = el('gxLineInfo'), c = el('gxChips'); if (!b || !c) return;
  if (!S.sel) { b.innerHTML = S.lines.length ? 'عرض عام: كل نقاط الخطوط المحمّلة كنقاط صغيرة. اختر خطاً لعرض نقاطه فقط برموز الأنواع. (⬇ = ملف الخط غير محمّل بعد؛ يُنزَّل عند اختياره.)' : ''; c.innerHTML = ''; return; }
  const L = S.lineByKey.get(S.sel); if (!L) { b.innerHTML = ''; c.innerHTML = ''; return; } const st = lineStats(S.sel);
  b.innerHTML = '<b>' + esc(L.name) + '</b>' + (L.scopeAr ? ' — <span class="gxw">' + esc(L.scopeAr) + '</span>' : '') + (L.pending ? ' — <span class="gxw">ملف غير منشور بعد</span>' : '') + '<br>' + (L.local ? st.n + ' نقطة · مجهولة الرقم: <b class="' + (st.noNum ? 'gxe' : '') + '">' + st.noNum + '</b> · مجهولة النوع: <b>' + st.noType + '</b> · معدّلة/مضافة: <b>' + st.edited + '</b>' : '<span class="gxw">ملف هذا الخط غير محمّل على الجهاز (' + L.nIdx + ' نقطة في الفهرس).</span>') +
    (L.local && L.num && L.num.reason ? '<br><span class="gxw">⚠️ ' + esc(L.num.reason) + '</span>' : (L.local && L.kind === 'line' && L.num && L.num.ok ? '<br><span class="gxok">ترقيم KMZ يطابق تكوين الخط (' + L.num.cfg + ' برجاً): الأنواع موثّقة بحسب التكوين.</span>' : '')) +
    (isOwner() && L.local ? '<div class="gxr" style="margin-top:6px"><button class="gxbtn sec" id="gxAddPt">➕ إضافة برج</button></div>' : '');
  const chips = [['all', 'الكل'], ['nonum', 'مجهولة الرقم'], ['notype', 'مجهولة النوع'], ['edited', 'معدّلة']];
  c.innerHTML = chips.map(x => '<span class="gxchip' + (S.filter === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + x[1] + '</span>').join(''); c.querySelectorAll('.gxchip').forEach(n => n.onclick = () => { S.filter = n.dataset.f; paintLineInfo(); requestDraw(); });
  const ap = el('gxAddPt'); if (ap) ap.onclick = () => startAdd();
}
async function selectLine(key) {
  S.sel = key || ''; S.filter = 'all'; S.pick = null; S.editing = null; lsSet('gpsx_sel_' + accountKey(), S.sel); if (S.sel) lsSet('gpsx_last', S.sel);
  paintSheet(); paintLineInfo(); paintNear(); const s = el('gxLine'); if (s && s.value !== S.sel) s.value = S.sel;
  if (S.sel) { const L = S.lineByKey.get(S.sel); if (L && !L.local) await ensureLine(L); fit(); } else fitAll(); requestDraw();
}
async function ensureLine(L) {
  if (L.local) return true; if (S.omBusy) return false; if (navigator.onLine === false) { msg('ملف هذا الخط غير محمّل؛ اتصل بالإنترنت ثم اخترْه، أو استعمل «تحميل الخريطة أوفلاين» وأنت متصل.', 'gxw'); return false; }
  msg('⏳ جاري تنزيل ملف الخط…'); const o = await syncFiles([L.file]);
  if (o.err.length) { msg('❌ ' + o.err.join(' · '), 'gxe'); return false; } msg(''); paintAll(); return true;
}
registerLineSelector('gps', () => { if (S.shown) { rebuildEff(); paintAll(); } });
function paintAll() { paintData(); paintLineSelect(); paintLineInfo(); paintSheet(); paintNear(); requestDraw(); }
async function doSync(manual) {
  if (S.syncing || S.omBusy) return; S.syncing = true; setSync('busy', 'جاري فحص المستودع…');
  try {
    const r = await syncIndex();
    if (r.offline || r.net) setSync('off', 'غير متصل بالمستودع — تُعرض البيانات المحفوظة على الجهاز');
    else if (r.none) setSync('off', 'لا يوجد ملف فهرس منشور في المستودع (gps-data/index.json)');
    else if (r.http) setSync('err', 'المستودع ردّ بـ HTTP ' + r.http + ' — تُعرض البيانات المحفوظة');
    else if (r.bad) setSync('err', 'ملف منشور غير صالح: ' + r.bad + ' — لم يُطبَّق، تُعرض البيانات المحفوظة');
    else {
      await loadAll(); rebuildEff(); const need = []; const L = S.sel && S.lineByKey.get(S.sel); if (L && L.file) need.push(L.file);
      const o = need.length ? await syncFiles(need) : { err: [] }; setSync(o.err.length ? 'err' : 'ok', o.err.length ? o.err.join(' · ') : 'محدَّث من المستودع — إصدار ' + r.rev + ' (' + fmtTime(Date.now()) + ')');
    }
  } catch (x) { setSync('err', 'تعذّر التحديث: ' + (x && x.message || x)); }
  finally { S.syncing = false; }
  rebuildEff(); paintAll(); if (manual && S.sel) fit();
}
// ---------- map ----------
function resize() { const w = el('gxWrap'), cv = el('gxCv'); if (!w || !cv) return; const r = w.getBoundingClientRect(); if (!r.width) return; S.dpr = window.devicePixelRatio || 1; S.W = Math.round(r.width); S.H = Math.round(r.height); cv.width = Math.round(S.W * S.dpr); cv.height = Math.round(S.H * S.dpr); requestDraw(); }
function requestDraw() { if (S.raf) return; S.raf = requestAnimationFrame(() => { S.raf = 0; draw(); }); }
function toScreen(lat, lon) { const z = S.view.z; return { x: S.W / 2 + lonToX(lon, z) - lonToX(S.view.lon, z), y: S.H / 2 + latToY(lat, z) - latToY(S.view.lat, z) }; }
function fromScreen(x, y) { const z = S.view.z; return { lat: yToLat(latToY(S.view.lat, z) + (y - S.H / 2), z), lon: xToLon(lonToX(S.view.lon, z) + (x - S.W / 2), z) }; }
function zoomAt(x, y, d) { const z0 = S.view.z, z1 = Math.max(MINZ, Math.min(MAXZ, z0 + d)); if (z1 === z0) return; const f = fromScreen(x, y); S.view.z = z1; const q = toScreen(f.lat, f.lon); const cx = lonToX(S.view.lon, z1) + (q.x - x), cy = latToY(S.view.lat, z1) + (q.y - y); S.view.lon = xToLon(cx, z1); S.view.lat = yToLat(cy, z1); requestDraw(); }
function fitBounds(b, pad) { if (!S.W) return; const dz = 40; const lat0 = b[0], lon0 = b[1], lat1 = b[2], lon1 = b[3]; let z = MAXZ; for (; z > MINZ; z--) { const w = Math.abs(lonToX(lon1, z) - lonToX(lon0, z)), h = Math.abs(latToY(lat0, z) - latToY(lat1, z)); if (w <= S.W - (pad || dz) * 2 && h <= S.H - (pad || dz) * 2) break; } S.view = { lat: (lat0 + lat1) / 2, lon: (lon0 + lon1) / 2, z: Math.min(z, 17) }; requestDraw(); }
function fit() { if (S.sel) { const L = S.lineByKey.get(S.sel); if (L && L.bounds) fitBounds(L.bounds); } else fitAll(); }
function fitAll() { if (!S.lines.some(l => l.bounds)) return; let a0 = 90, a1 = -90, o0 = 180, o1 = -180; S.lines.forEach(l => { if (!l.bounds) return; a0 = Math.min(a0, l.bounds[0]); o0 = Math.min(o0, l.bounds[1]); a1 = Math.max(a1, l.bounds[2]); o1 = Math.max(o1, l.bounds[3]); }); fitBounds([a0, o0, a1, o1]); }
const OM = () => window.OfflineMap || null;
function tileImg(z, x, y) { if (navigator.onLine === false) return null; const k = z + '/' + x + '/' + y; let t = S.tiles.get(k); if (t) return t.ok ? t.img : null; const img = new Image(); t = { img, ok: false }; S.tiles.set(k, t); img.onload = () => { t.ok = true; requestDraw(); }; img.onerror = () => { t.err = true; }; img.src = 'https://tile.openstreetmap.org/' + k + '.png'; if (S.tiles.size > 260) S.tiles.delete(S.tiles.keys().next().value); return null; }
function drawLocal(ctx, W, H, z) {
  const o = OM(); if (!o || !o.ready()) return false; const cur = o.state().cur; if (!cur) return false;
  const tz = Math.max(cur.minzoom, Math.min(cur.maxzoom, Math.round(z))), sc = Math.pow(2, z - tz), n = Math.pow(2, tz), size = TS * sc, cx = lonToX(S.view.lon, tz), cy = latToY(S.view.lat, tz);
  const tx0 = Math.floor((cx - W / 2 / sc) / TS), tx1 = Math.floor((cx + W / 2 / sc) / TS), ty0 = Math.floor((cy - H / 2 / sc) / TS), ty1 = Math.floor((cy + H / 2 / sc) / TS);
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 80) return false; const labels = [], inside = [];
  for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) { if (ty < 0 || ty >= n) continue; const wx = ((tx % n) + n) % n; if (!o.tileInside(tz, wx, ty)) continue; inside.push({ tx: wx, ty, ox: W / 2 + (tx * TS - cx) * sc, oy: H / 2 + (ty * TS - cy) * sc }); }
  if (!inside.length) return false; inside.forEach(t => { ctx.fillStyle = '#f3f0ea'; ctx.fillRect(t.ox, t.oy, size + 0.6, size + 0.6); });
  inside.forEach(t => { const L = o.tileGet(tz, t.tx, t.ty, requestDraw); if (L === undefined || L === null) return; try { o.drawTile(ctx, L, t.ox, t.oy, size, z, labels); } catch (e) {} }); try { o.drawLabels(ctx, labels, W, H, z); } catch (e) {} return true;
}
function shape(ctx, sh, x, y, r) {
  ctx.beginPath();
  if (sh === 'square') ctx.rect(x - r * .85, y - r * .85, r * 1.7, r * 1.7);
  else if (sh === 'diamond') { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.2, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r * 1.2, y); ctx.closePath(); }
  else if (sh === 'triangle') { ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 1.1, y + r * .85); ctx.lineTo(x - r * 1.1, y + r * .85); ctx.closePath(); }
  else if (sh === 'hex') { for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i; const px = x + r * 1.1 * Math.cos(a), py = y + r * 1.1 * Math.sin(a); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath(); }
  else ctx.arc(x, y, r, 0, 7);
}
function symbol(ctx, x, y, e, r, sel) {
  const t = e.tk ? TYPES[e.tk] : null;
  if (e.num == null) { ctx.save(); ctx.beginPath(); ctx.arc(x, y, r + 4.5, 0, 7); ctx.setLineDash([3, 3]); ctx.lineWidth = 2; ctx.strokeStyle = RED; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fill(); ctx.stroke(); ctx.restore(); }
  shape(ctx, t ? t.sh : 'circle', x, y, r); ctx.fillStyle = t ? t.c : UNK_C; ctx.fill();
  if (t && t.sh === 'ring') { ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#1a202c'; ctx.stroke(); } else if (t && t.sh === 'triangle') { ctx.lineWidth = 2; ctx.strokeStyle = '#1a202c'; ctx.stroke(); } else { ctx.lineWidth = 1.8; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(26,32,44,.55)'; ctx.stroke(); }
  if (e.edited) { ctx.beginPath(); ctx.arc(x + r + 1, y - r - 1, 3.6, 0, 7); ctx.fillStyle = ORANGE; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke(); }
  if (sel) { ctx.beginPath(); ctx.arc(x, y, r + 9, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#ecc94b'; ctx.stroke(); }
}
function draw() {
  const cv = el('gxCv'); if (!cv || !S.W) return; const ctx = cv.getContext('2d'), W = S.W, H = S.H, z = S.view.z; ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); ctx.fillStyle = '#e9eef3'; ctx.fillRect(0, 0, W, H);
  let local = false; try { local = drawLocal(ctx, W, H, z); } catch (e) { local = false; }
  if (!local) {
    const tz = Math.max(0, Math.min(19, Math.round(z))), sc = Math.pow(2, z - tz), cx = lonToX(S.view.lon, tz), cy = latToY(S.view.lat, tz), n = Math.pow(2, tz); let any = false;
    const x0 = Math.floor((cx - W / 2 / sc) / TS), x1 = Math.floor((cx + W / 2 / sc) / TS), y0 = Math.floor((cy - H / 2 / sc) / TS), y1 = Math.floor((cy + H / 2 / sc) / TS);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 36 && navigator.onLine !== false) for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) { if (ty < 0 || ty >= n) continue; const im = tileImg(tz, ((tx % n) + n) % n, ty); if (im) { any = true; ctx.drawImage(im, W / 2 + (tx * TS - cx) * sc, H / 2 + (ty * TS - cy) * sc, TS * sc + .5, TS * sc + .5); } }
    if (!any) { ctx.strokeStyle = '#d5dde5'; ctx.lineWidth = 1; for (let gx = 0; gx < W; gx += 80) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); } for (let gy = 0; gy < H; gy += 80) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); } }
  }
  const at = el('gxAttr'); if (at) at.textContent = local ? '© مساهمو OpenStreetMap (خريطة واسط المحلية)' : navigator.onLine !== false ? '© مساهمو OpenStreetMap' : 'بلا خلفية (غير متصل)';
  const cxw = lonToX(S.view.lon, z), cyw = latToY(S.view.lat, z); S.drawn = []; S.shown = 0;
  const sx = lon => W / 2 + lonToX(lon, z) - cxw, sy = lat => H / 2 + latToY(lat, z) - cyw;
  if (!S.sel) {   // عرض عام: نقاط صغيرة لكل الخطوط، اللمس يختار الخط
    S.lines.forEach((L, i) => { ctx.fillStyle = OV_COLORS[i % OV_COLORS.length]; (S.byLine.get(L.key) || []).forEach(p => { const e = EFF.get(p.id), x = sx(e.lon), y = sy(e.lat); if (x < -8 || x > W + 8 || y < -8 || y > H + 8) return; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill(); S.shown++; S.drawn.push({ x, y, id: p.id, ov: true }); }); });
  } else {
    const segs = S.tracks.get(S.sel) || []; ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(45,55,72,.45)'; segs.forEach(sg => { ctx.beginPath(); sg.forEach((q, i) => { const x = sx(q[1]), y = sy(q[0]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); });
    const list = visibleList(); const vis = [];
    list.forEach(e => { const x = sx(e.lon), y = sy(e.lat); if (x < -20 || x > W + 20 || y < -20 || y > H + 20) return; vis.push({ e, x, y }); });
    const r = z >= 15 ? 9 : z >= 12 ? 7 : 5.5;
    vis.forEach(v => { symbol(ctx, v.x, v.y, v.e, r, S.pick === v.e.id); S.drawn.push({ x: v.x, y: v.y, id: v.e.id, r: r + 6 }); S.shown++; });
    if (z >= LABEL_Z) { ctx.font = '700 12px sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const boxes = []; vis.forEach(v => { const txt = v.e.num != null ? v.e.num : '؟'; const w = ctx.measureText(txt).width + 6; for (const [ox, oy] of [[r + 5, -r - 6], [r + 5, r], [-r - 5 - w, -r - 6], [-r - 5 - w, r]]) { const lx = v.x + ox, ly = v.y + oy; if (lx < 0 || lx + w > W || ly < 0 || ly + 14 > H) continue; if (boxes.some(b => lx < b.x + b.w && lx + w > b.x && ly < b.y + 14 && ly + 14 > b.y)) continue; boxes.push({ x: lx, y: ly, w }); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(lx, ly, w, 14); ctx.fillStyle = v.e.num != null ? '#1a202c' : RED; ctx.fillText(txt, lx + 3, ly + 7.5); break; } }); }
  }
  if (S.editing && S.editing.pend) { const q = S.editing.pend, x = sx(q.lon), y = sy(q.lat); ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#2f855a'; ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fillStyle = '#2f855a'; ctx.fill(); }
  if (S.editing) { ctx.strokeStyle = 'rgba(26,32,44,.8)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(W / 2 - 14, H / 2); ctx.lineTo(W / 2 + 14, H / 2); ctx.moveTo(W / 2, H / 2 - 14); ctx.lineTo(W / 2, H / 2 + 14); ctx.stroke(); }
  if (S.user) { const x = sx(S.user.lon), y = sy(S.user.lat); const mpp = 156543.03 * Math.cos(S.user.lat * Math.PI / 180) / Math.pow(2, z), ar = Math.max(6, (S.user.acc || 0) / mpp); ctx.beginPath(); ctx.arc(x, y, Math.min(ar, 400), 0, 7); ctx.fillStyle = 'rgba(66,153,225,.18)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(66,153,225,.7)'; ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fillStyle = '#3182ce'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); }
}
function bindMap(cv) {
  const P = new Map(); let g = null;
  const pos = ev => { const r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  cv.addEventListener('pointerdown', ev => { cv.setPointerCapture && cv.setPointerCapture(ev.pointerId); P.set(ev.pointerId, pos(ev)); if (P.size === 1) g = { moved: 0, x0: pos(ev).x, y0: pos(ev).y }; else if (P.size === 2) { const a = Array.from(P.values()); g = { pinch: true, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), moved: 99 }; } });
  cv.addEventListener('pointermove', ev => { if (!P.has(ev.pointerId)) return; const p = pos(ev), o = P.get(ev.pointerId); P.set(ev.pointerId, p);
    if (P.size === 1 && g) { const dx = p.x - o.x, dy = p.y - o.y; g.moved += Math.abs(dx) + Math.abs(dy); if (g.moved > 8) { const z = S.view.z; S.view.lon = xToLon(lonToX(S.view.lon, z) - dx, z); S.view.lat = yToLat(latToY(S.view.lat, z) - dy, z); requestDraw(); if (S.editing) pendFromCenter(true); } }
    else if (P.size === 2 && g && g.pinch) { const a = Array.from(P.values()), d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); if (d > 0 && g.d > 0) { const f = Math.log2(d / g.d); if (Math.abs(f) > 0.08) { zoomAt((a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2, f > 0 ? 1 : -1); g.d = d; } } } });
  const up = ev => { const had = P.has(ev.pointerId); const p = pos(ev); P.delete(ev.pointerId); if (had && g && !g.pinch && g.moved <= 8 && P.size === 0) tap(p.x, p.y); if (P.size === 0) g = null; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', ev => { P.delete(ev.pointerId); if (!P.size) g = null; });
  cv.addEventListener('wheel', ev => { ev.preventDefault(); const p = pos(ev); zoomAt(p.x, p.y, ev.deltaY < 0 ? 1 : -1); }, { passive: false });
}
function tap(x, y) {
  let best = null, bd = 1e9; S.drawn.forEach(d => { const dd = Math.hypot(d.x - x, d.y - y); const lim = d.ov ? 12 : Math.max(14, d.r || 14); if (dd <= lim && dd < bd) { bd = dd; best = d; } });
  if (!best) return;
  if (best.ov) { const p = S.byId.get(best.id); selectLine(p.line); return; }
  if (S.editing) { msg('أنهِ التعديل الحالي أولاً (حفظ أو إلغاء).', 'gxw'); return; }
  S.pick = best.id; paintSheet(); requestDraw();
}


// ---------- point sheet + owner edit ----------
const typeOpts = (cur) => '<option value="">غير معروف / غير موثّق</option>' + Object.keys(TYPES).map(k => '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + TYPES[k].n + ' (' + k + ')</option>').join('');
const SRC = { kmz: 'من KMZ', user: 'تصحيح المالك', none: 'غير معروف', doc: 'موثّق بتكوين الخط' };
const who = () => { try { return (typeof currentUser !== 'undefined' && currentUser && currentUser.username) || ''; } catch (e) { return ''; } };
function randHex14() { const a = new Uint8Array(7); crypto.getRandomValues(a); return Array.from(a).map(x => x.toString(16).padStart(2, '0')).join(''); }
function paintSheet() {
  const b = el('gxSheet'); if (!b) return;
  if (S.editing && S.editing.add) { b.style.display = ''; paintEdit(b, null, S.lineByKey.get(S.sel)); return; }
  const e = S.pick ? EFF.get(S.pick) : null; if (!e) { b.style.display = 'none'; b.innerHTML = ''; return; }
  const p = e.p, L = S.lineByKey.get(e.line); b.style.display = '';
  const dist = S.user ? fmtDist(haversine(S.user.lat, S.user.lon, e.lat, e.lon)) : null; const t = e.tk ? TYPES[e.tk] : null;
  if (S.editing && S.editing.id === e.id) { paintEdit(b, e, L); return; }
  const own = isOwner();
  b.innerHTML = '<div style="font-weight:700;font-size:15px">' + (e.num != null ? 'برج رقم ' + esc(e.num) : '<span class="gxe">نقطة بلا رقم معروف</span>') + ' <span class="gxm">— ' + esc(L ? L.name : '') + '</span>' + (e.added ? ' <span class="gxw">(مضاف من المالك)</span>' : '') + '</div>' +
    '<div class="gxrow"><span>الرقم</span><span>' + (e.num != null ? esc(e.num) : '—') + ' <small class="gxm">(' + SRC[e.numSrc] + ')</small></span></div>' +
    '<div class="gxrow"><span>النوع</span><span>' + (t ? '<b>' + t.n + '</b> <small class="gxm">(' + SRC[e.tSrc] + ')</small>' : '<b class="gxw">غير موثّق</b> <small class="gxm">' + esc(e.tWhy) + '</small>') + '</span></div>' +
    (p.raw ? '<div class="gxrow"><span>اسم النقطة في KMZ</span><span dir="auto">' + esc(p.raw) + '</span></div>' : '') + (p.hint ? '<div class="gxrow"><span>تلميح من الاسم</span><span>' + esc(p.hint) + ' <small class="gxm">(غير موثّق، للاستئناس فقط)</small></span></div>' : '') +
    '<div class="gxrow"><span>الإحداثيات</span><span dir="ltr">' + e.lat.toFixed(6) + ', ' + e.lon.toFixed(6) + ' <small class="gxm">(' + (e.locSrc === 'user' ? 'معدّل' : 'KMZ') + ')</small></span></div>' +
    (dist ? '<div class="gxrow"><span>المسافة عنك</span><span>' + dist + '</span></div>' : '') + (e.note ? '<div class="gxrow"><span>ملاحظة</span><span>' + esc(e.note) + '</span></div>' : '') +
    '<div class="gxrow"><span>المعرّف الثابت</span><span dir="ltr" style="font-size:12px">' + esc(e.id) + '</span></div>' +
    '<div class="gxr" style="margin-top:8px">' + (own ? '<button class="gxbtn" id="gxEdit">✏️ تعديل</button><button class="gxbtn red" id="gxDel">🗑️ حذف</button>' + (e.edited ? '<button class="gxbtn sec" id="gxRevert">↩️ إرجاع الأصل</button>' : '') : '') + '<button class="gxbtn sec" id="gxClose">إغلاق</button></div>';
  el('gxClose').onclick = () => { S.pick = null; paintSheet(); requestDraw(); };
  if (own) { el('gxEdit').onclick = () => startEdit(e.id); el('gxDel').onclick = () => confirmDelete(e.id); const rv = el('gxRevert'); if (rv) rv.onclick = () => revertEdit(e.id); }
}
function startEdit(id) { if (!isOwner()) return; const e = EFF.get(id); S.editing = { id, pend: { lat: e.lat, lon: e.lon } }; S.view.lat = e.lat; S.view.lon = e.lon; if (S.view.z < 16) S.view.z = 17; paintSheet(); requestDraw(); }
function startAdd() { if (!isOwner() || !S.sel) return; S.pick = null; S.editing = { add: true, id: null, pend: { lat: S.view.lat, lon: S.view.lon } }; if (S.view.z < 16) S.view.z = 17; paintSheet(); requestDraw(); }
function paintEdit(b, e, L) {
  const isAdd = !e; const lineKey = isAdd ? S.sel : e.line; const cur = isAdd ? { num: null, tk: null, lat: S.view.lat, lon: S.view.lon, note: '', id: null } : e;
  const dupWarn = () => { const v = norm(el('gxNum').value); if (!v) return ''; const o = (S.byLine.get(lineKey) || []).map(p => EFF.get(p.id)).filter(x => x.id !== cur.id && x.num === v); return o.length ? '⚠️ الرقم ' + esc(v) + ' موجود في نقطة أخرى من هذا الخط (' + o.length + ').' : ''; };
  b.innerHTML = '<div style="font-weight:700">' + (isAdd ? '➕ إضافة برج إلى «' + esc(L ? L.name : '') + '»' : '✏️ تعديل النقطة <span class="gxm" dir="ltr">' + esc(e.id) + '</span>') + '</div>' +
    '<label class="gxm">رقم البرج (اتركه فارغاً = غير معروف)</label><input type="text" id="gxNum" inputmode="numeric" value="' + esc(cur.num == null ? '' : cur.num) + '"><div id="gxDup" class="gxw gxm"></div>' +
    '<label class="gxm">نوع البرج</label><select id="gxType">' + typeOpts(cur.tk) + '</select>' +
    '<label class="gxm">الموقع — حرّك الخريطة حتى يصير المركز (+) فوق الموقع الصحيح ثم «المركز»</label><div class="gxr"><button class="gxbtn sec" id="gxToCenter">🎯 نقل إلى مركز الخريطة</button><button class="gxbtn sec" id="gxToMe">📍 نقل إلى موقعي</button></div>' +
    '<div class="gxr" style="margin-top:6px" dir="ltr"><input type="number" step="0.000001" id="gxLat" style="flex:1" value="' + cur.lat.toFixed(6) + '"><input type="number" step="0.000001" id="gxLon" style="flex:1" value="' + cur.lon.toFixed(6) + '"></div>' +
    '<label class="gxm">ملاحظة (اختياري)</label><input type="text" id="gxNote" value="' + esc(cur.note) + '"><div id="gxEditErr" class="gxe gxm"></div>' +
    '<div class="gxr" style="margin-top:8px"><button class="gxbtn" id="gxSave">💾 حفظ في المسودة</button><button class="gxbtn sec" id="gxCancel">إلغاء</button></div>';
  const upd = () => { const la = Number(el('gxLat').value), lo = Number(el('gxLon').value); if (isFinite(la) && isFinite(lo)) { S.editing.pend = { lat: la, lon: lo }; requestDraw(); } el('gxDup').textContent = dupWarn(); };
  ['gxLat', 'gxLon', 'gxNum'].forEach(i => el(i).oninput = upd); upd();
  el('gxToCenter').onclick = () => pendFromCenter(false); el('gxToMe').onclick = () => { if (!S.user) { el('gxEditErr').textContent = 'اضغط 📍 على الخريطة أولاً لإظهار موقعك.'; return; } el('gxLat').value = S.user.lat.toFixed(6); el('gxLon').value = S.user.lon.toFixed(6); upd(); };
  el('gxCancel').onclick = () => { S.editing = null; paintSheet(); requestDraw(); }; el('gxSave').onclick = () => saveEdit(isAdd ? null : e.id);
}
function pendFromCenter(soft) { if (!S.editing) return; if (soft) return; const c = S.view; el('gxLat').value = c.lat.toFixed(6); el('gxLon').value = c.lon.toFixed(6); S.editing.pend = { lat: c.lat, lon: c.lon }; requestDraw(); }
function draftEnsure() { if (!S.draft) { const b = S.pub ? JSON.parse(JSON.stringify(S.pub)) : EMPTY_OV(); b.baseRev = S.pub ? S.pub.rev : 0; b.exported = null; S.draft = b; } else S.draft.exported = null; return S.draft; }
async function draftCommit() { const c = ctxNow(); await kvPut('draft', S.draft, c); const back = await (async () => { const d = await pdb(c); return reqP(d.transaction('kv').objectStore('kv').get('draft')); })(); if (!back || JSON.stringify(back.v) !== JSON.stringify(S.draft)) throw new Error('verify'); }
async function saveEdit(id) {
  if (!isOwner()) return; const err = el('gxEditErr'); const isAdd = id == null; const num = norm(toLat(el('gxNum').value)), tp = el('gxType').value, la = Number(el('gxLat').value), lo = Number(el('gxLon').value), note = norm(el('gxNote').value);
  if (num && !NUM_RE.test(num)) { err.textContent = 'الرقم غير صالح (حروف/أرقام لاتينية، حتى 12 خانة).'; return; }
  if (!(isFinite(la) && isFinite(lo) && inIraq(la, lo))) { err.textContent = 'الإحداثيات خارج نطاق العراق أو غير صالحة.'; return; }
  const D = draftEnsure(); const at = Date.now(), by = who(); let target = id;
  if (isAdd) { do { target = 'GP-' + randHex14(); } while (S.byId.has(target)); D.adds[target] = { line: S.sel, number: num, type: tp, lat: la, lon: lo, note, at, by }; }
  else { const e = EFF.get(id), p = e.p;
    if (p.added) D.adds[id] = Object.assign({}, D.adds[id], { number: num, type: tp, lat: la, lon: lo, note, at, by });
    else { const rec = { at, by }; const base = p.num != null ? String(p.num) : ''; const orig = { type: null }; { const L = S.lineByKey.get(p.line); if (L && L.num && L.num.ok && p.num != null) { const ent = lineCfg(L.cfgName).find(t => Number(t.num) === p.num); if (ent) orig.type = typeKeyOfText(ent.type); } }
      if (num !== base) rec.number = num; if ((tp || null) !== (orig.type || null)) rec.type = tp; if (Math.abs(la - p.lat) > 1e-9 || Math.abs(lo - p.lon) > 1e-9) { rec.lat = la; rec.lon = lo; } if (note) rec.note = note;
      if (rec.number !== undefined || rec.type !== undefined || rec.lat !== undefined || rec.note) D.edits[id] = rec; else delete D.edits[id]; } }
  try { await draftCommit(); } catch (x) { err.textContent = 'تعذّر الحفظ على الجهاز: ' + (x && x.message || x); return; }
  rebuildEff(); S.editing = null; S.pick = target; paintAll(); msg('✅ ' + (isAdd ? 'أُضيف البرج' : 'حُفظ التعديل') + ' في المسودة على هذا الجهاز. لنشره للجميع: «تصدير ملفات التحديث» ثم ارفعها للمستودع.', 'gxok');
}
async function revertEdit(id) { if (!isOwner() || !S.draft) return; const D = draftEnsure(); delete D.edits[id]; try { await draftCommit(); } catch (x) { msg('❌ ' + (x.message || x), 'gxe'); return; } rebuildEff(); paintAll(); msg('↩️ أُرجعت النقطة إلى الأصل (في المسودة).', 'gxok'); }
function confirmDelete(id) { const b = el('gxDel'); if (!b) return; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '⚠️ اضغط مرة ثانية للتأكيد'; setTimeout(() => { if (el('gxDel')) { el('gxDel').dataset.sure = ''; el('gxDel').textContent = '🗑️ حذف'; } }, 5000); return; } doDelete(id); }
async function doDelete(id) {
  if (!isOwner()) return; const e = EFF.get(id); if (!e) return; const D = draftEnsure();
  if (e.added) delete D.adds[id]; else { D.deletes[id] = { at: Date.now(), by: who() }; delete D.edits[id]; }
  try { await draftCommit(); } catch (x) { msg('❌ تعذّر الحفظ: ' + (x.message || x), 'gxe'); return; } S.pick = null; rebuildEff(); paintAll(); msg('🗑️ حُذف البرج في المسودة (يمكن استعادته من «إدارة الخطوط» قبل التصدير).', 'gxok');
}
async function restorePoint(id) { const D = draftEnsure(); delete D.deletes[id]; try { await draftCommit(); } catch (x) { msg('❌ ' + (x.message || x), 'gxe'); return; } rebuildEff(); paintAll(); panelLines(); }

// ---------- owner panels: add KMZ, lines, new line ----------
const panel = h => { const p = el('gxPanel'); if (p) p.innerHTML = h || ''; };
const stripExt = s => norm(String(s).replace(/\.(kmz|kml)$/i, ''));
async function pickKmz(file) {
  if (!isOwner() || S.busy) return; S.busy = true; msg('⏳ جاري فحص الملف…');
  try { const buf = await file.arrayBuffer(); const info = await inspectKmz(buf); if (!info.total) throw new Error('no_points'); S.addKmz = { name: file.name, buf, info }; msg(''); panelAddKmz(); }
  catch (x) { const c = String(x && x.message || x); msg('❌ تعذّر فحص الملف: ' + (c === 'no_inflate' ? 'هذا المتصفح لا يدعم فك الضغط (iOS 16.4+)' : c === 'no_points' ? 'لا نقاط صالحة داخل النطاق في الملف' : c), 'gxe'); }
  finally { S.busy = false; }
}
function panelAddKmz() {
  const a = S.addKmz; if (!a) return; const g = a.info.groups.filter(x => x.name || a.info.groups.length === 1);
  let h = '<div class="gxc"><b>إضافة ملف: ' + esc(a.name) + '</b><div class="gxm">' + a.info.total + ' نقطة صالحة</div>';
  if (a.info.comprehensive) h += '<div class="gxok gxm">الملف مطابق لهيكل «الملف الشامل» المعروف: تُنشأ الخطوط تلقائياً بجدول المطابقة المعتمد (عشتار مستبعدة، والمقاطع المرجعية بحسب تصنيفها).</div>';
  else if (g.length <= 1) h += '<label class="gxm">ملف خط واحد — اسم الخط (يفضَّل مطابقته لاسم الخط في التطبيق لتُوثَّق أنواع الأبراج)</label><input type="text" id="gxKName" value="' + esc(stripExt(a.name)) + '">';
  else { h += '<div class="gxm">الملف يحتوي ' + g.length + ' مجموعات (مجلدات). حدّد الخطوط وأسماءها:</div><div id="gxKGroups">' + g.map((x, i) => '<div class="gxlr"><input type="checkbox" class="gxKc" data-i="' + i + '" checked><input type="text" class="gxKn" data-i="' + i + '" value="' + esc(stripExt(x.name)) + '" style="flex:1"><span class="gxm">' + x.n + ' نقطة</span></div>').join('') + '</div>'; }
  h += '<div class="gxr" style="margin-top:8px"><button class="gxbtn" id="gxKOk">✔️ اعتماد في المسودة</button><button class="gxbtn sec" id="gxKNo">إلغاء</button></div><div id="gxKErr" class="gxe gxm"></div></div>'; panel(h);
  el('gxKNo').onclick = () => { S.addKmz = null; panel(''); }; el('gxKOk').onclick = confirmAddKmz;
}
async function confirmAddKmz() {
  const a = S.addKmz, err = el('gxKErr'); if (!a || S.busy) return; if (!isOwner()) return; const c = ctxNow(); S.busy = true;
  try {
    const file = a.name; if (!okFileName(file)) throw new Error('اسم الملف غير صالح (بلا / أو ..، وبامتداد .kmz أو .kml)');
    const spec = { file, title: stripExt(file), comprehensive: !!a.info.comprehensive, lines: [] };
    if (!spec.comprehensive) { const g = a.info.groups.filter(x => x.name || a.info.groups.length === 1);
      if (g.length <= 1) { const nm = norm(el('gxKName').value); if (!nm) throw new Error('اكتب اسم الخط'); spec.lines = [{ key: 'L:' + nm, name: nm, kind: 'line', folder: '' }]; }
      else { const cs = Array.from(document.querySelectorAll('.gxKc')), ns = Array.from(document.querySelectorAll('.gxKn')); cs.forEach((c, i) => { if (c.checked) { const nm = norm(ns[i].value); if (!nm) throw new Error('اسم خط فارغ'); spec.lines.push({ key: 'L:' + nm, name: nm, kind: 'line', folder: g[i].name }); } }); if (!spec.lines.length) throw new Error('لم تحدّد أي خط'); }
      const names = spec.lines.map(l => l.key); if (new Set(names).size !== names.length) throw new Error('اسمان متطابقان داخل الملف');
    }
    const r = await parseKmz(a.buf, spec); if (!r.pts.length) throw new Error('لا نقاط ضمن الخطوط المحددة'); spec.lines = r.lines.filter(l => l.n > 0);
    const other = new Set(); specsEffective().forEach(s => { if (s.file !== file) s.lines.forEach(l => other.add(l.key)); }); const clash = spec.lines.filter(l => other.has(l.key)).map(l => l.name); if (clash.length) throw new Error('الخط موجود في ملف آخر: ' + clash.join('، '));
    spec.sha256 = await sha256Hex(a.buf); if (!spec.sha256) throw new Error('تعذّر حساب البصمة'); spec.bytes = a.buf.byteLength;
    if (!ctxWrite(c)) throw new Error('تبدّل الحساب/الصلاحية أثناء المعالجة — لم يُحفظ شيء');
    await saveFile(file, { file, sha256: spec.sha256, bytes: spec.bytes, at: Date.now(), pending: true, owner: c.uid, points: r.pts.length }, r, a.buf, c);
    const np = S.pendSpecs.filter(s => s.file !== file).concat([spec]); await kvPut('pendSpecs', np, c); if (!ctxLive(c)) return; S.pendSpecs = np; await loadAll(); rebuildEff(); S.addKmz = null; panel(''); paintAll();
    msg('✅ أُضيف الملف إلى المسودة: ' + spec.lines.length + ' خطاً و' + r.pts.length + ' نقطة' + (r.rep.excluded ? ' (مستبعد ' + r.rep.excluded + ' نقاط عشتار)' : '') + (Object.keys(r.rep.unmapped).length ? ' — نقاط بلا خط: ' + Object.values(r.rep.unmapped).reduce((x, y) => x + y, 0) : '') + '. لنشره: «تصدير ملفات التحديث».', 'gxok');
  } catch (x) { if (err) err.textContent = String(x && x.message || x); }
  finally { S.busy = false; }
}
function panelNewLine() { panel('<div class="gxc"><b>➕ خط جديد (فارغ؛ تضيف أبراجه واحداً واحداً)</b><label class="gxm">اسم الخط (يفضَّل مطابقته لاسم الخط في التطبيق)</label><input type="text" id="gxNLName"><div class="gxr" style="margin-top:8px"><button class="gxbtn" id="gxNLOk">✔️ إنشاء</button><button class="gxbtn sec" id="gxNLNo">إلغاء</button></div><div id="gxNLErr" class="gxe gxm"></div></div>'); el('gxNLNo').onclick = () => panel(''); el('gxNLOk').onclick = async () => {
  const nm = norm(el('gxNLName').value), err = el('gxNLErr'); if (!nm) { err.textContent = 'اكتب اسم الخط'; return; } const key = 'L:' + nm; if (S.lineByKey.has(key)) { err.textContent = 'يوجد خط بهذا الاسم'; return; }
  const D = draftEnsure(); D.lines[key] = { name: nm, added: true, at: Date.now(), by: who() }; try { await draftCommit(); } catch (x) { err.textContent = String(x.message || x); return; } rebuildEff(); panel(''); paintAll(); await selectLine(key); msg('✅ أُنشئ الخط في المسودة. أضف أبراجه بزر «➕ إضافة برج».', 'gxok'); }; }
function panelLines() {
  const rows = S.allLines.map(l => '<div class="gxlr" data-k="' + esc(l.key) + '"><b>' + esc(l.name) + (l.deleted ? ' <span class="gxe">(محذوف)</span>' : '') + (l.pending ? ' <span class="gxw">(غير منشور)</span>' : '') + '</b><span class="gxm">' + l.n + '</span><button class="gxbtn sec gxRn">✏️</button><button class="gxbtn ' + (l.deleted ? 'sec' : 'red') + ' gxDl">' + (l.deleted ? '↩️ استعادة' : '🗑️') + '</button></div>').join('');
  const dels = Object.keys(OV().deletes).filter(id => S.byId.has(id)).map(id => { const p = S.byId.get(id), L = S.lineByKey.get(p.line); return '<div class="gxlr"><b>' + (p.num != null ? 'برج ' + p.num : 'نقطة بلا رقم') + ' — ' + esc(L ? L.name : '') + '</b><span class="gxm" dir="ltr">' + esc(id) + '</span><button class="gxbtn sec gxRs" data-id="' + esc(id) + '">↩️ استعادة</button></div>'; }).join('');
  panel('<div class="gxc"><b>🗂️ إدارة الخطوط</b><div class="gxm">إعادة التسمية تغيّر الاسم المعروض فقط (المعرّفات وتوثيق الأنواع لا تتأثر). حذف الخط يخفيه عن الجميع بعد النشر دون حذف ملف KMZ.</div>' + (rows || '<div class="gxm">لا خطوط.</div>') + (dels ? '<div class="gxm" style="margin-top:8px"><b>أبراج محذوفة (في المسودة/المنشور):</b></div>' + dels : '') + '<div class="gxr" style="margin-top:8px"><button class="gxbtn sec" id="gxPClose">إغلاق</button></div></div>');
  el('gxPClose').onclick = () => panel(''); document.querySelectorAll('.gxRs').forEach(b => b.onclick = () => restorePoint(b.dataset.id));
  document.querySelectorAll('#gxPanel .gxlr[data-k]').forEach(r => { const k = r.dataset.k; r.querySelector('.gxDl').onclick = async () => { const L = S.lineByKey.get(k); const D = draftEnsure(); const o = Object.assign({}, D.lines[k] || {}, { at: Date.now(), by: who() }); if (L.deleted) { delete o.deleted; } else o.deleted = true; if (!o.deleted && !o.added && !o.name) delete D.lines[k]; else D.lines[k] = o; try { await draftCommit(); } catch (x) { msg('❌ ' + x.message, 'gxe'); return; } if (S.sel === k && o.deleted) S.sel = ''; rebuildEff(); paintAll(); panelLines(); };
    r.querySelector('.gxRn').onclick = () => { const L = S.lineByKey.get(k); r.innerHTML = '<input type="text" class="gxRnI" value="' + esc(L.name) + '" style="flex:1"><button class="gxbtn gxRnOk">حفظ</button><button class="gxbtn sec gxRnNo">إلغاء</button>'; r.querySelector('.gxRnNo').onclick = () => panelLines(); r.querySelector('.gxRnOk').onclick = async () => { const n2 = norm(r.querySelector('.gxRnI').value); if (!n2) return; const D = draftEnsure(); const o = Object.assign({}, D.lines[k] || {}, { at: Date.now(), by: who() }); if (n2 === L.baseName && !o.added) delete o.name; else o.name = n2; if (!o.name && !o.deleted && !o.added) delete D.lines[k]; else D.lines[k] = o; try { await draftCommit(); } catch (x) { msg('❌ ' + x.message, 'gxe'); return; } rebuildEff(); paintAll(); panelLines(); }; }; });
}
// ---------- N25R58a-GPS-B1: استيراد آمن لمواقع التشغيل (مدير فقط) — مقيّد بخطة مصرّح بها على الخادم (app_gps_b1_plan) ----------
// لا اختيار حر لخط/أرقام: الخطة تحدّد الخط والأرقام ونوع كل عنصر (init/UUID)، والإحداثيات تُقرأ فقط من ملف KMZ الأصلي الذي يطابق sha256 الخطة (لا من نقاط معدّلة ولا مسودات).
// الخادم يرفض أي حمولة لا تطابق الخطة حرفياً حتى لو تُجوزت الواجهة. الدفعة المعلّقة تُخزَّن لكل حساب قبل الإرسال وتُستعاد بعد الإغلاق/الانقطاع.
const B1_LBL = { ok_existing: '✅ جاهز — هوية قائمة بلا موقع', ok_init: '✅ جاهز — تُنشأ هوية جديدة مع الموقع', location_exists: '⏭️ موقع محفوظ موجود (لا يُستبدل)', location_deleted: '⏭️ موقعه حُذف سابقاً (لا يُحيا)', identity_missing: '⚠️ لا هوية فعّالة لهذا الرقم', init_stale: '⚠️ للرقم هوية الآن — الخطة تغيّرت', init_blocked_history: '⛔ للرقم أثر هوية/تقاعد سابق', init_blocked_gate: '⛔ بوابة الطوبولوجيا مغلقة', num_not_in_config: '⛔ الرقم خارج تكوين الخط', identity_split: '⛔ أكثر من هوية لنفس الرقم', identity_mismatch: '⛔ هوية غير مطابقة' };
const B1_ERR = { forbidden: 'للمدير فقط', invalid_session: 'انتهت الجلسة — سجّل الدخول ثم أعد فتح الاستيراد', expired: 'انتهت الجلسة — سجّل الدخول', revoked: 'أُلغيت الجلسة — سجّل الدخول', session_changed: 'تبدّل الحساب أثناء الطلب', topology_busy: 'الخادم مشغول بتغيير ترقيم/تكوين — أعد بعد قليل', config_changed: 'تغيّر تكوين الخط عمّا اعتُمد في الخطة — توقّف وأعد الجرد (لا استبدال تلقائي)', topology_rev_changed: 'تغيّر ترقيم الخط عمّا اعتُمد في الخطة — توقّف وأعد الجرد', identity_group_changed: 'تغيّرت هويات الخط عمّا اعتُمد في الخطة — توقّف وأعد الجرد', stale_preview: 'تغيّر الوضع بعد المعاينة — أعد المعاينة', batch_not_clean: 'في الدفعة عناصر غير جاهزة — لا كتابة جزئية', name_ambiguous: 'اسم الخط ملتبس في الخادم — لا استيراد', config_unavailable: 'لا تكوين لهذا الخط', config_invalid: 'تكوين الخط غير صالح', retired_identity_under_line: 'للخط هوية متقاعدة — لا استيراد', batch_id_reused: 'معرّف الدفعة استُعمل لمحتوى/تأكيد/حساب آخر — لا كتابة', server_error: 'تعذّر التنفيذ على الخادم — لم يُكتب شيء (تراجع كامل)', invalid: 'دفعة غير صالحة', batch_id_required: 'معرّف الدفعة مطلوب', confirm_required: 'تأكيد المعاينة مطلوب', line_not_authorized: 'هذا الخط لا خطة مصرّحة له', plan_mismatch: 'الحمولة لا تطابق الخطة المصرّح بها حرفياً — رُفضت', plan_not_approved: 'الخطة لم تُعتمد بعد من المالك — المعاينة فقط', plan_not_available: 'الخطة غير متاحة (منفّذة/ملغاة)', source_hash_mismatch: 'ملف KMZ ليس المصدر المعتمد للخطة', source_hash_required: 'بصمة المصدر مفقودة من الطلب', pending_storage: 'تعذّر حفظ الدفعة على الجهاز (التخزين ممتلئ أو ممنوع) — لم يُرسل شيء', topology_blockers: 'عوائق طوبولوجيا على الخط في الخادم — لا استيراد', network: 'انقطع الاتصال قبل وصول الرد', http_404: 'دالة الاستيراد الآمن غير مركّبة على الخادم (SQL93)' };
const B1_AUTH = { invalid_session: 1, expired: 1, revoked: 1, locked: 1, inactive: 1, session_changed: 1, forbidden: 1 };   // الدور/الجلسة تغيّرا: لا يُعرف هل وصل الطلب ⇒ تبقى الدفعة معلّقة
// أخطاء قطعية فقط (الخادم رفض قبل أي كتابة)؛ كل ما عداها (server_error، network، رد غير مفهوم، رمز جديد) مبهم ⇒ تبقى الدفعة ويُعاد نفس الطلب أو يُستعلم عن حالته
const B1_DEF = new Set(['invalid', 'batch_id_required', 'confirm_required', 'source_hash_required', 'source_hash_mismatch', 'line_not_authorized', 'topology_busy', 'config_unavailable', 'config_invalid', 'name_ambiguous', 'retired_identity_under_line', 'plan_mismatch', 'plan_not_available', 'plan_not_approved', 'config_changed', 'topology_rev_changed', 'identity_group_changed', 'topology_blockers', 'batch_not_clean', 'stale_preview', 'batch_id_reused']);
const b1Lost = r => !r || r.code === 'network' || r.code === 'bad_response' || r.code === undefined || (/^http_/.test(String(r.code)) && r.code !== 'http_404');
const b1Uid = () => { try { return typeof currentUser !== 'undefined' && currentUser && currentUser.id != null ? String(currentUser.id) : ''; } catch (e) { return ''; } };
const b1Tok = () => { try { return (typeof CS_AUTH !== 'undefined' && CS_AUTH && CS_AUTH.token) || ''; } catch (e) { return ''; } };
const B1_PK = u => 'gpsb1_pending_' + u;   // لكل حساب
const b1PendGet = u => { try { const o = JSON.parse(localStorage.getItem(B1_PK(u)) || 'null'); return o && o.uid === u && o.request && o.request.p_batch && o.request.p_batch.batch_id ? o : null; } catch (e) { return null; } };
const b1PendBid = u => { const o = b1PendGet(u); return o ? o.request.p_batch.batch_id : null; };
function b1PendWrite(u, rec) {   // كتابة دائمة + قراءة راجعة مطابقة حرفياً؛ أي فشل (حصة/منع/تعارض) ⇒ false ولا إرسال
  try { const t = JSON.stringify(rec); localStorage.setItem(B1_PK(u), t); return localStorage.getItem(B1_PK(u)) === t; } catch (e) { return false; }
}
function b1PendClear(u, bid) { try { if (b1PendBid(u) !== bid) return false; localStorage.removeItem(B1_PK(u)); return localStorage.getItem(B1_PK(u)) === null; } catch (e) { return false; } }
function b1PendMark(u, bid, state) { try { const o = b1PendGet(u); if (!o || o.request.p_batch.batch_id !== bid) return false; return b1PendWrite(u, Object.assign({}, o, { state, at: Date.now() })); } catch (e) { return false; } }
let B1_FLY = false;   // طلب واحد في الطلق داخل هذا التبويب؛ بين التبويبات: Web Locks (أدناه) + مطابقة هوية الدفعة قبل أي مسح/تحديث
let B1_GEN = 0;       // عدّاد رتيب لا يُصفَّر أبداً: يُميّز كل فتح للوحة (حتى لنفس المستخدم)
const b1Genid = () => (typeof genUUID === 'function' ? genUUID() : (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()));
async function b1WithLock(uid, fn) { try { if (navigator.locks && navigator.locks.request) return await navigator.locks.request('gpsb1:' + uid, { ifAvailable: true }, async (lk) => lk ? await fn() : { tabBusy: true }); } catch (e) {} return await fn(); }
const xmlText = t => String(t || '').replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
function b1Extract(kml, plan) {   // إحداثيات عناصر الخطة فقط من مستند KMZ الأصلي (اسم المستند والعلامة من ref الخطة)؛ أي غموض = رفض
  const heads = []; const re = /<Document[\s>]/g; let m; while ((m = re.exec(kml))) heads.push(m.index);
  const docs = heads.map((h, i) => { const seg = kml.slice(h, i + 1 < heads.length ? heads[i + 1] : kml.length); const nm = /<name>([\s\S]*?)<\/name>/.exec(seg); return { name: nm ? xmlText(nm[1]) : '', seg }; });
  const items = [], errs = [];
  for (const it of plan.items) {
    const mm = /^kmz:([^#]+)#(.+)$/.exec(String(it.ref || '')); if (!mm) { errs.push(it.num + ': ref غير صالح'); continue; }
    const ds = docs.filter(d => d.name === mm[1]); if (ds.length !== 1) { errs.push(it.num + ': مستند «' + mm[1] + '» ' + (ds.length ? 'مكرر' : 'غير موجود') + ' في الملف'); continue; }
    const pms = (ds[0].seg.match(/<Placemark[\s\S]*?<\/Placemark>/g) || []).map(p => { const n = /<name>([\s\S]*?)<\/name>/.exec(p), c = /<Point>[\s\S]*?<coordinates>\s*([^<]*?)\s*<\/coordinates>/.exec(p); return { name: n ? xmlText(n[1]) : '', c: c ? c[1] : null }; }).filter(p => p.c && p.name === mm[2]);
    if (pms.length !== 1) { errs.push(it.num + ': علامة «' + mm[2] + '» ' + (pms.length ? 'مكررة' : 'غير موجودة كنقطة')); continue; }
    const q = pms[0].c.split(/[,\s]+/).map(Number); const lon = Number(q[0].toFixed(8)), lat = Number(q[1].toFixed(8));
    if (!(q.length >= 2) || !isFinite(lon) || !isFinite(lat) || !inIraq(lat, lon)) { errs.push(it.num + ': إحداثي غير صالح'); continue; }
    items.push({ num: String(it.num), lat, lon, init: !!it.init, ref: it.ref });
  }
  return { items, errs };
}
function b1Msg(t, cls) { const o = el('gxB1Msg'); if (o) o.innerHTML = t ? '<div class="' + (cls || 'gxm') + '">' + t + '</div>' : ''; }
const b1Live = (gen, uid, tok) => !!S.b1 && S.b1.gen === gen && S.b1.uid === uid && S.b1.tok === tok && b1Uid() === uid && b1Tok() === tok && isOwner();   // نفس الفتح + نفس الحساب + نفس الجلسة + ما زال مديراً
const b1Mine = () => !!S.b1 && b1Live(S.b1.gen, S.b1.uid, S.b1.tok);
async function panelImport() {
  if (!isOwner()) return; const uid = b1Uid(), tok = b1Tok(); if (!uid || !tok) return;
  const gen = ++B1_GEN; S.b1 = { uid, tok, gen, plan: null, items: null, pv: null, bid: null };
  const pend = b1PendGet(uid);
  panel('<div class="gxc"><b>⬆️ استيراد مواقع التشغيل إلى الخادم (خطة مصرّح بها)</b><div class="gxm" style="margin:6px 0">للمدير فقط. الخادم يستورد دفعة واحدة معتمدة مسبقاً (خط وأرقام محددة) ولا يقبل غيرها؛ لا يستبدل موقعاً موجوداً ولا يحيي محذوفاً ولا يغيّر الترقيم أو الكشوف.</div>' + (pend ? '' : '<div id="gxB1Plan" class="gxm">جارٍ قراءة الخطة…</div>') + '<div id="gxB1Msg" style="margin-top:6px"></div><div id="gxB1Out" style="margin-top:8px"></div><div class="gxr" style="margin-top:8px"><button class="gxbtn sec" id="gxB1Close">إغلاق</button></div></div>');
  const cb = el('gxB1Close'); if (cb) cb.onclick = () => { S.b1 = null; panel(''); };
  if (pend) { b1PendBox(pend, gen); return; }
  if (navigator.onLine === false) { b1Msg('يلزم اتصال بالإنترنت لقراءة الخطة والمعاينة والتنفيذ.', 'gxm gxw'); return; }
  const r = await csCall('app_gps_b1_plan', {}, { timeout: 30000, __lc: 1 });
  if (!b1Live(gen, uid, tok)) return;
  if (!r || r.ok !== true) { const p = el('gxB1Plan'); if (p) p.innerHTML = '❌ ' + esc(r && B1_ERR[r.code] || 'تعذّرت قراءة الخطة' + (r && r.code ? ' (' + r.code + ')' : '')); return; }
  if (!r.plans.length) { const p = el('gxB1Plan'); if (p) p.innerHTML = 'لا توجد خطة مصرّح بها متاحة (منفّذة أو غير مركّبة).'; return; }
  S.b1.plans = r.plans; b1PlanUi();
}
function b1PendBox(pend, gen) {
  const rb = el('gxB1Out'); if (!rb) return; const pb = pend.request.p_batch, n = pb.items ? pb.items.length : 0;
  rb.innerHTML = '<div class="gxm gxw">⚠️ لديك دفعة معلّقة (' + n + ' أبراج، خطة ' + esc(pend.plan_id || '') + ') لم يصل ردّها' + (pend.state === 'sending' ? ' (انقطعت أثناء الإرسال)' : '') + '. قد تكون نُفّذت. المعرّف والمحتوى ثابتان: أعد نفس الطلب حرفياً (إن كانت نُفّذت تعود «سبق تنفيذها» بلا كتابة)، أو استعلم عن حالتها دون كتابة. لا معاينة جديدة قبل نتيجة قطعية.</div><div class="gxr" style="margin-top:6px"><button class="gxbtn" id="gxB1Retry">↻ إعادة نفس الطلب</button><button class="gxbtn sec" id="gxB1Chk">🔎 استعلام عن الحالة (بلا كتابة)</button></div><div id="gxB1Res" style="margin-top:6px"></div>';
  const b = el('gxB1Retry'); if (b) b.onclick = () => b1Send(pb, pend.plan_id, true, gen); const c = el('gxB1Chk'); if (c) c.onclick = () => b1Check(pb, pend.plan_id, gen);
}
function b1PlanUi() {
  const o = el('gxB1Plan'); if (!o || !S.b1) return; const ps = S.b1.plans;
  o.innerHTML = (ps.length > 1 ? '<select id="gxB1Sel">' + ps.map((p, i) => '<option value="' + i + '">' + esc(p.plan_id) + '</option>').join('') + '</select>' : '') + '<div id="gxB1PlanInfo"></div>';
  const show = i => { const p = ps[i]; S.b1.plan = p; S.b1.items = null; S.b1.pv = null; S.b1.bid = null; const nums = p.items.map(x => x.num).sort((a, b) => Number(a) - Number(b)); const ini = p.items.filter(x => x.init).length;
    el('gxB1PlanInfo').innerHTML = '<div class="gxm">الخط: <b>' + esc(p.line) + '</b><br>الأبراج: <b>' + esc(nums.join('، ')) + '</b> — هويات جديدة: <b>' + ini + '</b><br>الحالة: <b>' + (p.status === 'approved' ? 'معتمدة من المالك' : 'مقترحة — معاينة فقط حتى اعتماد المالك') + '</b></div>' +
      '<div class="gxm" style="margin-top:6px">اختر ملف KMZ الأصلي (الذي بصمته SHA-256 مطابقة للخطة). الإحداثيات تُؤخذ منه وحده.</div><input type="file" id="gxB1File" accept=".kmz,.kml,application/vnd.google-earth.kmz" style="margin-top:4px">'; el('gxB1File').onchange = ev => { const f = ev.target.files && ev.target.files[0]; if (f) b1Load(f); }; };
  const se = el('gxB1Sel'); if (se) se.onchange = () => show(Number(se.value)); show(0);
}
async function b1Load(file) {
  if (!b1Mine() || !S.b1.plan || B1_FLY) return; const gen = S.b1.gen, uid = S.b1.uid, tok = S.b1.tok, plan = S.b1.plan; b1Msg('⏳ فحص الملف…');
  try {
    const buf = await file.arrayBuffer(); const sha = await sha256Hex(buf); if (!b1Live(gen, uid, tok)) return;
    if (sha !== plan.source_kmz_sha256) { b1Msg('❌ هذا الملف ليس KMZ المصدر المعتمد للخطة (SHA-256 لا يطابق). لا يُستورد منه شيء.', 'gxe'); S.b1.items = null; return; }
    const kml = await readKml(buf); if (!b1Live(gen, uid, tok)) return; const x = b1Extract(kml, plan);
    if (x.errs.length || x.items.length !== plan.items.length) { b1Msg('❌ الملف لا يطابق عناصر الخطة: ' + esc(x.errs.slice(0, 4).join(' | ')), 'gxe'); S.b1.items = null; return; }
    S.b1.items = x.items; S.b1.bid = b1Genid(); b1Msg('✔️ الملف مطابق للمصدر المعتمد. جارٍ المعاينة (بلا كتابة)…'); await b1Preview();   // معرّف الدفعة يُنشأ هنا قبل المعاينة ويرتبط بها وبالتنفيذ
  } catch (e) { if (S.b1 && S.b1.gen === gen) b1Msg('❌ تعذّر فحص الملف: ' + esc(String(e && e.message || e).slice(0, 100)), 'gxe'); }
}
function b1Batch() { const p = S.b1.plan; return { line: p.line, src_sha256: p.source_kmz_sha256, batch_id: S.b1.bid, items: S.b1.items }; }
async function b1Preview() {
  if (!b1Mine() || !S.b1.items || !S.b1.bid || B1_FLY) return; const uid = S.b1.uid, gen = S.b1.gen, tok = S.b1.tok, bid = S.b1.bid, planId = S.b1.plan.plan_id; if (b1PendGet(uid)) { b1Msg('لديك دفعة معلّقة: أعد المحاولة بها أولاً.', 'gxm gxw'); return; }
  if (navigator.onLine === false) { b1Msg('لا اتصال — لم يُرسل شيء.', 'gxm gxw'); return; }
  B1_FLY = true; let r; try { r = await csCall('app_gps_b1_import', { p_batch: b1Batch(), p_dry_run: true }, { timeout: 40000, __lc: 1 }); } finally { B1_FLY = false; }
  if (!b1Live(gen, uid, tok) || S.b1.bid !== bid || S.b1.plan.plan_id !== planId) return;   // تبدّل الحساب/الجلسة/الدور/إغلاق وإعادة فتح اللوحة/تغيّر الدفعة أثناء الانتظار: يُهمل الرد
  if (!r || r.ok !== true || r.batch_id !== bid) { S.b1.pv = null; b1Msg('❌ ' + esc(B1_ERR[r && r.code] || ('تعذّرت المعاينة' + (r && r.code ? ' (' + r.code + ')' : ''))) + (r && r.code === 'topology_blockers' ? ' — ' + esc(JSON.stringify(r.blockers || []).slice(0, 160)) : ''), 'gxe'); const o = el('gxB1Out'); if (o) o.innerHTML = ''; return; }
  S.b1.pv = r; b1Msg(''); b1Render();
}
function b1Render() {
  const pv = S.b1.pv, p = S.b1.plan; if (!pv) return; const o = el('gxB1Out'); if (!o) return; const approved = pv.plan_status === 'approved';
  let h = '<div class="gxm">الخادم: ترقيم ' + esc(pv.current.rev) + ' · تكوين ' + esc(pv.current.cfg_count) + ' رقماً · جاهز للكتابة: <b>' + pv.would_write_locations + '</b> · هويات جديدة: <b>' + pv.would_init_identities + '</b> · متخطّى: <b>' + pv.skipped + '</b></div>';
  h += '<div style="max-height:220px;overflow:auto;margin-top:6px">' + pv.items.map(i => '<div class="gxlr"><b>برج ' + esc(i.num) + '</b><span class="gxm">' + esc(B1_LBL[i.verdict] || i.verdict) + '</span></div>').join('') + '</div>';
  if (!approved) h += '<div class="gxm gxw" style="margin-top:8px">الخطة مقترحة وغير معتمدة: لا تنفيذ. بعد اعتماد المالك أعد اختيار الملف لإجراء معاينة جديدة بعد الاعتماد (المعاينة السابقة لا تصلح للتنفيذ).</div>';
  else if (pv.clean) h += '<div class="gxm" style="margin-top:8px">للتنفيذ اكتب كلمة <b>نفّذ</b>: <input type="text" id="gxB1Conf" style="width:90px"> <button class="gxbtn" id="gxB1Go">⬆️ تنفيذ الدفعة</button></div>';
  else h += '<div class="gxm gxw" style="margin-top:8px">لا تنفيذ: في الدفعة عناصر غير جاهزة (لا كتابة جزئية).</div>';
  h += '<div id="gxB1Res" style="margin-top:6px"></div>'; o.innerHTML = h; const go = el('gxB1Go'); if (go) go.onclick = () => b1Apply();
}
function b1Apply() {
  if (!b1Mine() || !S.b1.pv || !S.b1.pv.clean || S.b1.pv.plan_status !== 'approved' || S.b1.pv.batch_id !== S.b1.bid || B1_FLY) return; const pv = S.b1.pv;
  const conf = toLat(el('gxB1Conf') ? el('gxB1Conf').value : '').replace(/\s+/g, ''); if (conf !== 'نفّذ' && conf !== 'نفذ') { const r0 = el('gxB1Res'); if (r0) r0.innerHTML = '<span class="gxe">اكتب كلمة «نفّذ» للتأكيد.</span>'; return; }
  if (navigator.onLine === false) { const r0 = el('gxB1Res'); if (r0) r0.innerHTML = '<span class="gxe">لا اتصال — لم يُرسل شيء.</span>'; return; }
  const batch = Object.assign(b1Batch(), { confirm: pv.confirm }); b1Send(batch, S.b1.plan.plan_id, false, S.b1.gen);   // نفس batch_id المستعمل في المعاينة
}
async function b1Send(batch, planId, isRetry, gen) {   // يحفظ الدفعة المعلّقة (كتابة + قراءة راجعة مطابقة) قبل أي إرسال؛ فشل الحفظ ⇒ لا إرسال
  const uid = b1Uid(), tok = b1Tok(); if (!uid || !tok || !isOwner() || B1_FLY) return; const bid = batch.batch_id;
  const say = h => { if (S.b1 && S.b1.gen === gen && S.b1.uid === uid && b1Uid() === uid) { const rs = el('gxB1Res'); if (rs) { rs.innerHTML = h; return true; } } return false; };
  B1_FLY = true;
  try {
    const out = await b1WithLock(uid, async () => {
      const cur = b1PendGet(uid), same = cur && cur.request.p_batch.batch_id === bid && JSON.stringify(cur.request.p_batch) === JSON.stringify(batch);
      if (isRetry ? !same : !!cur) { say('<span class="gxe">' + (isRetry ? 'الدفعة المعلّقة تغيّرت (تبويب آخر؟) — أغلق اللوحة وأعد فتحها.' : 'لديك دفعة معلّقة: أعد نفس الطلب أو استعلم عن حالتها أولاً.') + '</span>'); return null; }
      if (!b1PendWrite(uid, { v: 1, uid, plan_id: planId, request: { p_batch: batch, p_dry_run: false }, state: 'sending', at: Date.now() }) || b1PendBid(uid) !== bid) {   // لا تستبدل pending أخرى: إن فشلت الكتابة/القراءة الراجعة لا إرسال
        if (!isRetry) b1PendClear(uid, bid); say('<span class="gxe">❌ ' + esc(B1_ERR.pending_storage) + '.</span>'); return null; }
      say('جارٍ ' + (isRetry ? 'إعادة المحاولة' : 'التنفيذ') + '…'); const bt = el('gxB1Go'); if (bt) bt.disabled = true;
      return await csCall('app_gps_b1_import', { p_batch: batch, p_dry_run: false }, { timeout: 60000, __lc: 1 });
    });
    if (out === null) return;
    if (out && out.tabBusy) { say('<span class="gxw">تبويب آخر يرسل هذه الدفعة الآن — انتظر نتيجته.</span>'); return; }
    const r = out;
    if (r && r.ok === true && r.dry_run === false && r.batch_id === bid) { b1PendClear(uid, bid); if (S.b1 && S.b1.gen === gen) S.b1.pv = null; say('<span class="gxok">✅ ' + (r.duplicate ? 'سبق تنفيذ هذه الدفعة (لا كتابة جديدة): ' : 'تم: ') + r.written_locations + ' موقع، ' + r.identities_created + ' هوية جديدة. افتح «GPS وخريطة الأبراج» لعرضها.</span>'); return; }
    if (r && r.ok === false && B1_DEF.has(r.code) && !B1_AUTH[r.code]) { b1PendClear(uid, bid); say('<span class="gxe">❌ ' + esc(B1_ERR[r.code] || r.code) + ' — لم يُكتب شيء. أعد المعاينة من جديد.</span>'); return; }
    b1PendMark(uid, bid, 'unknown');   // مبهم (انقطاع/رد غير مفهوم/server_error/جلسة أو دور تغيّر/رمز غير معروف): تبقى الدفعة بمعرّفها ومحتواها
    const why = r && r.code && B1_ERR[r.code] ? esc(B1_ERR[r.code]) : (r && r.code ? 'رد غير متوقع (' + esc(r.code) + ')' : 'لم يصل الرد');
    say('<span class="gxw">⚠️ ' + why + ' — لا يُعرف إن نُفّذت الدفعة. أعد نفس الطلب (آمن) أو استعلم عن حالتها بعد استعادة الاتصال/الدخول.</span> <button class="gxbtn" id="gxB1Retry">↻ إعادة نفس الطلب</button> <button class="gxbtn sec" id="gxB1Chk">🔎 استعلام</button>');
    const rb = el('gxB1Retry'); if (rb) rb.onclick = () => b1Send(batch, planId, true, gen); const cb = el('gxB1Chk'); if (cb) cb.onclick = () => b1Check(batch, planId, gen);
  } finally { B1_FLY = false; }
}
async function b1Check(batch, planId, gen) {   // استعلام عن حالة دفعة معلّقة دون أي كتابة: معاينة dry-run بنفس المعرّف (الخادم يعيد النتيجة المخزّنة duplicate إن كانت نُفّذت)
  const uid = b1Uid(), tok = b1Tok(); if (!uid || !tok || !isOwner() || B1_FLY) return; const bid = batch.batch_id; const say = h => { if (S.b1 && S.b1.gen === gen && S.b1.uid === uid && b1Uid() === uid) { const rs = el('gxB1Res'); if (rs) { rs.innerHTML = h; return true; } } return false; };
  const q = Object.assign({}, batch); delete q.confirm; B1_FLY = true; let r; try { say('جارٍ الاستعلام (بلا كتابة)…'); r = await csCall('app_gps_b1_import', { p_batch: q, p_dry_run: true }, { timeout: 40000, __lc: 1 }); } finally { B1_FLY = false; }
  if (r && r.ok === true && r.duplicate === true && r.batch_id === bid) { b1PendClear(uid, bid); say('<span class="gxok">✅ الدفعة نُفّذت سابقاً: ' + r.written_locations + ' موقع، ' + r.identities_created + ' هوية جديدة (لا كتابة جديدة). أُزيلت الحالة المعلّقة.</span>'); return; }
  if (r && r.ok === true && !r.duplicate) { say('<span class="gxw">الخادم لا يسجّل هذه الدفعة (غير منفّذة حتى الآن).</span> <button class="gxbtn sec" id="gxB1Drop">تجاهل الدفعة المعلّقة</button>'); const d = el('gxB1Drop'); if (d) d.onclick = () => { if (b1PendClear(uid, bid)) say('أُزيلت الدفعة المعلّقة. افتح الاستيراد من جديد لمعاينة جديدة.'); else say('<span class="gxe">تعذّر إزالتها (تغيّرت؟).</span>'); }; return; }
  if (r && r.ok === false && B1_DEF.has(r.code) && r.code !== 'batch_id_reused') { say('<span class="gxw">الخادم رفض الاستعلام: ' + esc(B1_ERR[r.code] || r.code) + ' — الدفعة غير مسجّلة عنده.</span> <button class="gxbtn sec" id="gxB1Drop">تجاهل الدفعة المعلّقة</button>'); const d = el('gxB1Drop'); if (d) d.onclick = () => { if (b1PendClear(uid, bid)) say('أُزيلت الدفعة المعلّقة.'); }; return; }
  say('<span class="gxw">تعذّر الاستعلام' + (r && r.code ? ' (' + esc(r.code) + ')' : '') + ' — الدفعة باقية؛ أعد المحاولة لاحقاً.</span>');
}
// ---------- location ----------
function geoErr(c) { return c === 1 ? 'رُفض إذن الموقع. فعّله من إعدادات المتصفح/الجهاز لهذا الموقع ثم أعد المحاولة.' : c === 2 ? 'تعذّر تحديد الموقع (إشارة ضعيفة).' : c === 3 ? 'انتهت مهلة تحديد الموقع.' : 'الموقع غير مدعوم في هذا المتصفح.'; }
function locate() {
  if (!('geolocation' in navigator)) { S.locMsg = geoErr(0); paintLoc(); return; } S.locMsg = '⏳ جاري تحديد موقعك…'; paintLoc();
  navigator.geolocation.getCurrentPosition(pos => { S.user = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, at: Date.now() }; S.locMsg = ''; if (!S.sel || true) { S.view.lat = S.user.lat; S.view.lon = S.user.lon; S.view.z = Math.max(S.view.z, 15); } paintLoc(); paintNear(); paintSheet(); requestDraw(); }, er => { S.locMsg = '⚠️ ' + geoErr(er && er.code); paintLoc(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}
function paintLoc() { const b = el('gxLocBox'); if (!b) return; b.innerHTML = S.user ? '📍 موقعك: دقة ±' + Math.round(S.user.acc || 0) + ' م — ' + fmtTime(S.user.at) + ' <small>(بالذاكرة فقط؛ لا يُخزَّن ولا يُرسَل)</small> <a href="#" id="gxLocOff">إخفاء</a>' : (S.locMsg ? '<span class="gxw">' + esc(S.locMsg) + '</span>' : 'موقعك غير ظاهر. اضغط 📍 على الخريطة وفعّل الإذن لإظهاره.'); const o = el('gxLocOff'); if (o) o.onclick = ev => { ev.preventDefault(); S.user = null; paintLoc(); paintNear(); requestDraw(); }; }
function paintNear() {
  const b = el('gxNear'); if (!b) return; if (!S.user) { b.innerHTML = ''; return; }
  const src = S.sel ? (S.byLine.get(S.sel) || []) : S.pts; const arr = src.map(p => { const e = EFF.get(p.id); return { e, d: haversine(S.user.lat, S.user.lon, e.lat, e.lon) }; }).sort((a, b) => a.d - b.d).slice(0, 5);
  b.innerHTML = '<div class="gxm" style="margin-top:6px"><b>الأقرب إليك' + (S.sel ? ' (في الخط المختار)' : '') + ':</b></div>' + arr.map(x => '<div class="gxrow" data-id="' + esc(x.e.id) + '" style="cursor:pointer"><span>' + (x.e.num != null ? 'برج ' + esc(x.e.num) : '<span class="gxe">بلا رقم</span>') + ' <small class="gxm">' + esc((S.lineByKey.get(x.e.line) || {}).name || '') + '</small></span><span>' + fmtDist(x.d) + '</span></div>').join('');
  b.querySelectorAll('[data-id]').forEach(n => n.onclick = () => { const id = n.dataset.id, p = S.byId.get(id); if (!S.sel || S.sel !== p.line) selectLine(p.line); S.pick = id; const e = EFF.get(id); S.view.lat = e.lat; S.view.lon = e.lon; S.view.z = Math.max(S.view.z, 16); paintSheet(); requestDraw(); });
}


// ---------- ZIP (store) for the update bundle ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipStore(entries) {
  const enc = new TextEncoder(), now = new Date(), dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF; const parts = [], cen = []; let off = 0;
  entries.forEach(e => { const nm = enc.encode(e.name), crc = crc32(e.data), sz = e.data.length; const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, dt, true); lh.setUint16(12, dd, true); lh.setUint32(14, crc, true); lh.setUint32(18, sz, true); lh.setUint32(22, sz, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), nm, e.data); const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dt, true); ch.setUint16(14, dd, true); ch.setUint32(16, crc, true); ch.setUint32(20, sz, true); ch.setUint32(24, sz, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    cen.push(new Uint8Array(ch.buffer), nm); off += 30 + nm.length + sz; });
  const cs = cen.reduce((a, b) => a + b.length, 0), eo = new DataView(new ArrayBuffer(22)); eo.setUint32(0, 0x06054b50, true); eo.setUint16(8, entries.length, true); eo.setUint16(10, entries.length, true); eo.setUint32(12, cs, true); eo.setUint32(16, off, true);
  return new Blob(parts.concat(cen, [new Uint8Array(eo.buffer)]), { type: 'application/zip' });
}
function deliver(blob, name, okText) {
  const done = () => msg('✅ ' + okText, 'gxok');
  try { const f = new File([blob], name, { type: blob.type }); if (navigator.canShare && navigator.canShare({ files: [f] }) && !window.__gpsxNoShare) { navigator.share({ files: [f], title: name }).then(done).catch(() => dl(blob, name, okText)); return; } } catch (e) {}
  dl(blob, name, okText);
}
function dl(blob, name, okText) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 4000); msg('✅ ' + okText, 'gxok'); }
async function exportUpdate() {
  if (!isOwner()) return; if (S.busy) return; S.busy = true;
  try {
    const n = diffCount(); if (!n && !S.pendSpecs.length) { msg('لا تغييرات غير منشورة للتصدير.', 'gxw'); return; }
    const pubRev = Math.max(S.pub ? S.pub.rev : 0, S.index ? S.index.rev : 0, S.draft ? S.draft.baseRev || 0 : 0), rev = pubRev + 1, iso = new Date().toISOString();
    const D = S.draft || (S.pub ? JSON.parse(JSON.stringify(S.pub)) : EMPTY_OV()); const ov = { format: 'tower-gps-overlay', version: 1, rev, updatedAt: iso, edits: D.edits, adds: D.adds, deletes: D.deletes, lines: D.lines };
    const enc = new TextEncoder(), ovBytes = enc.encode(JSON.stringify(ov, null, 1)), ovSha = await sha256Hex(ovBytes.buffer.slice(ovBytes.byteOffset, ovBytes.byteOffset + ovBytes.byteLength));
    const pend = new Map(S.pendSpecs.map(s => [s.file, s])); const files = []; ((S.index && S.index.idx && S.index.idx.files) || []).forEach(s => { if (!pend.has(s.file)) files.push(s); }); S.pendSpecs.forEach(s => files.push(s));
    const idx = { format: 'tower-gps-index', version: 1, rev, updated: iso, files, overlay: { file: 'overlay.json', sha256: ovSha, rev }, basemap: (S.index && S.index.idx && S.index.idx.basemap) || null };
    const entries = [{ name: 'gps-data/index.json', data: enc.encode(JSON.stringify(idx, null, 1)) }, { name: 'gps-data/overlay.json', data: ovBytes }];
    const c = ctxNow(); const d = await pdb(c); for (const ps of S.pendSpecs) { const rec = await reqP(d.transaction('pending').objectStore('pending').get(ps.file)); if (!rec) throw new Error('ملف معلّق مفقود: ' + ps.file); entries.push({ name: 'gps-data/' + ps.file, data: new Uint8Array(rec.buf) }); }
    entries.push({ name: 'README.txt', data: enc.encode('ملفات تحديث GPS — إصدار ' + rev + '\r\n\r\n1) افتح مستودع التطبيق على GitHub.\r\n2) ارفع محتويات المجلد gps-data/ من هذا الأرشيف إلى مجلد gps-data/ في جذر المستودع (استبدل index.json و overlay.json وأضف ملفات KMZ).\r\n3) انتظر اكتمال نشر GitHub Pages ثم افتح GPS في التطبيق (أو اضغط «تحديث البيانات»): ينتشر التحديث للجميع.\r\n4) لا تعدّل الملفات يدوياً: الفهرس يحمل بصمات SHA-256 ويُرفض أي ملف لا يطابقها.\r\n') });
    const blob = zipStore(entries);
    const nd = draftEnsure(); nd.exported = { sha: ovSha, rev, at: Date.now() }; await kvPut('draft', nd, c);
    deliver(blob, 'gps-update-r' + rev + '.zip', 'صُدّرت ملفات التحديث (إصدار ' + rev + '): ' + entries.length + ' ملفاً. ارفع محتوى gps-data/ إلى المستودع لينتشر للجميع.'); paintData();
  } catch (x) { msg('❌ تعذّر التصدير: ' + (x && x.message || x), 'gxe'); } finally { S.busy = false; }
}
async function importOverlayFile(file) {
  if (!isOwner()) return; const c = ctxNow(); try {
    if (diffCount()) { msg('توجد مسودة غير منشورة؛ صدّرها أو «تجاهل المسودة» قبل استيراد مسودة أخرى.', 'gxw'); return; }
    const o = JSON.parse(await file.text()); if (!ctxLive(c)) return; const cc = cleanOverlay(o); if (cc.err) throw new Error(cc.err);
    S.draft = cc.ov; S.draft.baseRev = S.pub ? S.pub.rev : 0; S.draft.exported = null; await draftCommit(); rebuildEff(); paintAll(); msg('✅ استُوردت المسودة' + (cc.bad ? ' (أُهمل ' + cc.bad + ' سجل غير صالح)' : '') + ': ' + diffCount() + ' تغيير.', 'gxok');
  } catch (x) { msg('❌ تعذّر استيراد المسودة: ' + (x && x.message || x), 'gxe'); }
}
async function dropDraft() {
  if (!isOwner()) return; const b = el('gxDropDraft'); if (!diffCount() && !S.draft) { msg('لا مسودة لتجاهلها.', 'gxw'); return; }
  if (b && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '⚠️ اضغط مرة ثانية للتأكيد'; setTimeout(() => { const bb = el('gxDropDraft'); if (bb) { bb.dataset.sure = ''; bb.textContent = '🗑️ تجاهل المسودة'; } }, 5000); return; }
  const c = ctxNow(); try { S.draft = null; S.conflict = false; await kvDel('draft', c); for (const ps of S.pendSpecs) await dropFile(ps.file, true, true, c); S.pendSpecs = []; await kvPut('pendSpecs', [], c); await loadAll(); rebuildEff(); S.sel = S.lineByKey.has(S.sel) ? S.sel : ''; if (b) { b.dataset.sure = ''; b.textContent = '🗑️ تجاهل المسودة'; } paintAll(); msg('🗑️ حُذفت المسودة؛ تُعرض النسخة المنشورة.', 'gxok'); }
  catch (x) { msg('❌ ' + (x.message || x), 'gxe'); }
}

// ---------- «تحميل الخريطة أوفلاين»: الفهرس + كل ملفات الخطوط + طبقة المالك + خريطة الأساس ----------
const offMsg = (t, cls) => { S.omMsg = t; const m = el('gxOffMsg'); if (m) m.innerHTML = t ? '<span class="' + (cls || '') + '">' + esc(t) + '</span>' : ''; };
const bar = f => { const b = el('gxBar'), i = el('gxBarI'); if (!b || !i) return; b.style.display = f == null ? 'none' : ''; i.style.width = Math.round(Math.max(0, Math.min(1, f || 0)) * 100) + '%'; };
const tileOf = (lat, lon, z) => { const n = Math.pow(2, z), x = Math.floor((lon + 180) / 360 * n), r = lat * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); return [x, y]; };
async function coverageCheck() {
  const o = OM(); if (!o || !o.ready()) return null; const cur = o.state().cur; const z = Math.max(cur.minzoom, Math.min(cur.maxzoom, 12)), tiles = new Map(); const pts = S.pts.map(p => EFF.get(p.id)).filter(Boolean); let outBox = 0;
  pts.forEach(e => { if (!o.coversPoint(e.lat, e.lon)) { outBox++; return; } const [x, y] = tileOf(e.lat, e.lon, z), k = x + '/' + y; tiles.set(k, (tiles.get(k) || 0) + 1); });
  let missT = 0, missP = 0; for (const [k, n] of tiles) { const [x, y] = k.split('/').map(Number); let ok = false; try { ok = !!(await o.probeTile(z, x, y)); } catch (e) { ok = false; } if (!ok) { missT++; missP += n; } }
  return { z, total: pts.length, outBox, inBox: pts.length - outBox, missT, missP };
}
async function basemapStep(idx) {
  const o = OM(); if (!o) return { skip: 'وحدة الخريطة غير محمّلة' }; const path = (idx.basemap && idx.basemap.manifest) || 'maps/wasit-manifest.json';
  if (/^[a-z]+:|\.\./.test(path)) return { err: 'مسار بيان الخريطة غير مسموح' };
  let man; try { const r = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' }); if (r.status === 404) return { none: true }; if (!r.ok) return { err: 'بيان الخريطة: HTTP ' + r.status }; man = await r.json(); if (!man || !man.file || !man.bytes) return { err: 'بيان الخريطة غير صالح' }; } catch (e) { return { err: 'تعذّر جلب بيان الخريطة' }; }
  await o.init(); const cur = o.state().cur; if (cur && man.sha256 && cur.sha256 === man.sha256) return { ok: true, same: true, man };
  await o.download({ manifest: man }); return { ok: true, man };
}
async function downloadOffline(onProgress) {
  if (S.omBusy || S.syncing) return { ok: false, code: 'busy' };
  const account = accountKey();
  const notify = (text, cls) => { offMsg(text, cls); if (typeof onProgress === 'function') onProgress(text); };
  if (navigator.onLine === false) { offMsg('يلزم اتصال بالإنترنت لتنزيل الخريطة والخطوط (مرة واحدة). بعدها يعمل GPS دون إنترنت.', 'gxw'); return { ok: false, code: 'offline' }; }
  S.omBusy = true; const btn = el('gxOffBtn'); if (btn) btn.disabled = true; bar(0.02);
  try {
    const fail = (stage, text, detail) => { const e = new Error(text); e.stage = stage; e.detail = detail || null; return e; };
    notify('⏳ فحص فهرس GPS…'); await loadAll(); const r = await syncIndex();
    if (!r.ok) throw fail('index', r.none ? 'لا يوجد فهرس منشور في المستودع بعد (gps-data/index.json)' : r.bad ? 'ملف الفهرس أو طبقة التعديلات غير صالح: ' + r.bad : r.http ? 'المستودع ردّ على فهرس GPS بـ HTTP ' + r.http : r.offline ? 'لا اتصال بالإنترنت' : 'تعذّر الاتصال بالمستودع لجلب فهرس GPS (مهلة أو شبكة)', { http: r.http || null, none: !!r.none });
    await loadAll(); rebuildEff(); const idx = S.index.idx, pend = new Set(S.pendSpecs.map(s => s.file)), list = idx.files.map(f => f.file).filter(f => !pend.has(f));
    const o = await syncFiles(list, (i, n, f) => { bar(0.05 + 0.45 * i / n); notify('⏳ ملفات GPS: ' + i + ' / ' + n); }); if (o.err.length) throw fail('files', 'تعذّر تنزيل ' + o.err.length + ' من ' + list.length + ' ملف GPS — ' + o.err.slice(0, 3).join(' · ') + (o.err.length > 3 ? ' …' : ''), { failedFiles: o.err.slice(0, 8), total: list.length });
    const verified = idx.files.filter(spec => {
      const f = S.files.get(spec.file);
      return f && f.sha256 === spec.sha256 && !f.pending;
    }).length;
    if (verified !== idx.files.length) throw fail('verify', 'بعض ملفات GPS المنشورة لم تُتحقّق (' + verified + ' من ' + idx.files.length + ' ببصمة مطابقة)', { total: idx.files.length });
    if (!verified && !S.pts.length) throw fail('empty', 'فهرس GPS المنشور لا يحتوي نقاطاً بعد');
    bar(0.5); let bm = { skip: 'لا خريطة' }; const om = OM(); if (om && !S.omHook) { S.omHook = true; om.onChange(() => { const j = om.state().job; if (S.omBusy && j && j.phase === 'downloading' && j.total) { bar(0.5 + 0.5 * j.done / j.total); offMsg('⏳ خريطة الأساس: ' + Math.round(j.done / 1048576) + ' / ' + Math.round(j.total / 1048576) + ' م.ب'); } if (S.open) requestDraw(); }); }
    try { notify('⏳ تحميل خريطة الأساس…'); bm = await basemapStep(idx); } catch (e) { bm = { err: 'فشل تنزيل خريطة الأساس: ' + (e && e.message || e) }; }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    if (accountKey() !== account) return { ok: false, code: 'session_changed' };
    S.dev = { at: Date.now(), uid: account, rev: S.index.rev, files: verified, basemap: !!bm.ok }; await kvPut('device', S.dev);
    if (typeof onProgress !== 'function') lsSet('gpsx_device', JSON.stringify({ at: S.dev.at, rev: S.dev.rev }));
    let cov = null; if (bm.ok) { try { cov = await coverageCheck(); } catch (e) { cov = null; } }
    const parts = ['✅ الخطوط والنقاط وتفاصيلها محمّلة على الجهاز (' + verified + ' ملف، ' + S.pts.length + ' نقطة).'];
    parts.push(bm.ok ? (bm.same ? '✅ خريطة الأساس مثبّتة سابقاً (نفس الإصدار).' : '✅ خريطة الأساس نُزّلت وتحقّقت بصمتها.') : bm.none ? '⚠️ لا توجد خريطة أساس منشورة بعد: تعمل الخطوط والنقاط أوفلاين بلا خلفية.' : '⚠️ ' + (bm.err || bm.skip));
    if (cov) parts.push((cov.outBox ? '⚠️ ' : '✅ ') + 'نطاق الخريطة المحلية: ' + cov.inBox + ' من ' + cov.total + ' نقطة داخل حدود الخريطة' + (cov.outBox ? ' (' + cov.outBox + ' نقطة خارجها فلا خلفية لها أوفلاين)' : '') + '؛ بلاطات z=' + cov.z + ' غير موجودة لـ ' + cov.missP + ' نقطة داخل الحدود (قد تكون بلاطات فارغة بلا معالم)' + (idx.basemap && idx.basemap.coverage ? ' — النطاق المعلن: ' + (idx.basemap.coverage.kind === 'union_buffer' ? 'اتحاد ' + (idx.basemap.coverage.meters / 1000) + ' كم حول النقاط' : esc(idx.basemap.coverage.kind || '')) : '') + '.');
    parts.push(typeof onProgress === 'function' ? 'يمكن الآن فتح GPS من داخل التطبيق دون إنترنت.' :
      'يمكن الآن فتح GPS دون إنترنت، ومن شاشة الدخول على هذا الجهاز دون مطالبة جديدة بالدخول.'); offMsg(parts.join(' '), bm.ok || bm.none ? 'gxok' : 'gxw'); bar(1);
    return { ok: true, files: verified, points: S.pts.length, basemap: !!bm.ok, coverage: cov,
      mapIssue: bm.ok ? null : (bm.err || bm.skip || 'خريطة الأساس غير منشورة'), mapDetail: bm.ok ? null : { none: !!bm.none } };
  } catch (x) {
    const message = String(x && x.message || x);
    notify('❌ ' + message, 'gxe'); bar(null);
    const stage = x && x.stage || 'unknown'; return { ok: false, code: ({ index: 'gps_index', files: 'gps_files', verify: 'gps_verify', empty: 'gps_empty' })[stage] || 'gps_download', stage, message, detail: x && x.detail || null };
  } finally {
    S.omBusy = false;
    const b2 = el('gxOffBtn'); if (b2) b2.disabled = false;
    if (S.open) { rebuildEff(); paintAll(); }
  }
}

window.gpsxPrepareOffline = downloadOffline;
window.gpsxOfflineStatus = async function () {
  if (S.omBusy || S.syncing) return null;
  await loadAll();
  const manifest = S.index && S.index.idx;
  if (!manifest) return null;
  const files = manifest.files.filter(spec => {
    const saved = S.files.get(spec.file);
    return saved && !saved.pending && saved.sha256 === spec.sha256;
  }).length;
  const map = OM();
  if (map) await map.init();
  return { files, expected: manifest.files.length, points: S.base.length, basemap: !!(map && map.ready()),
    at: S.dev && S.dev.rev === S.index.rev ? S.dev.at : null };
};

function paintLegacy() {   // مسودة/ملفات KMZ معلّقة قديمة (قبل العزل) في المخزن المشترك: محفوظة ومخفية عن الجميع؛ التبنّي صريح من مدير واحد، ينسخ ولا يحذف ولا يستبدل شيئاً عنده
  const d = el('gxLegacy'); if (!d) return; const L = S.legacy;
  if (!isOwner() || !L || L.claimed || !(L.draft || L.pend)) { d.innerHTML = ''; return; }
  d.innerHTML = '<div class="gxc gxm gxw">توجد مسودة/ملفات KMZ معلّقة قديمة (من قبل عزل الحسابات) محفوظة ومخفية عن الجميع ولم تُحذف. <button class="gxbtn sec" id="gxClaim">تبنّي المسودة القديمة لحسابي (نسخ)</button></div>'; const b = el('gxClaim');
  if (b) b.onclick = async () => { const c = ctxNow(); if (!ctxWrite(c)) return; b.disabled = true; try {
      const sd = await db(), kvs = await reqP(sd.transaction('kv').objectStore('kv').getAll()), gs = k => (kvs.find(x => x.k === k) || {}).v || null; if (gs('legacy_claimed')) { await loadAll(); paintLegacy(); return; }
      const pd = await pdb(c), pk = await reqP(pd.transaction('kv').objectStore('kv').getAll()), gp = k => (pk.find(x => x.k === k) || {}).v || null;
      const have = new Set((gp('pendSpecs') || []).map(x => x.file)), np = (gp('pendSpecs') || []).slice(); let n = 0, skipped = 0;
      for (const sp of (gs('pendSpecs') || [])) { if (have.has(sp.file)) { skipped++; continue; } const rec = await reqP(sd.transaction('pending').objectStore('pending').get(sp.file)); if (!rec) { skipped++; continue; }
        const r = await parseKmz(rec.buf, sp); await saveFile(sp.file, { file: sp.file, sha256: sp.sha256, bytes: sp.bytes, at: Date.now(), pending: true, owner: c.uid, points: r.pts.length }, r, rec.buf, c); np.push(sp); n++; }
      if (n) await kvPut('pendSpecs', np, c); let dr = 0; if (gs('draft') && !gp('draft')) { await kvPut('draft', gs('draft'), c); dr = 1; } else if (gs('draft')) skipped++;
      if (!ctxWrite(c)) throw new Error('not_owner'); const tx = sd.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ k: 'legacy_claimed', v: { uid: c.uid, at: Date.now() } }); await txDone(tx);
      await loadAll(); rebuildEff(); paintAll(); paintLegacy(); msg('✅ نُسخ إلى حسابك: ' + n + ' ملف معلّق' + (dr ? ' ومسودة' : '') + (skipped ? ' — تُركت ' + skipped + ' (موجودة عندك أو مفقودة؛ لا استبدال)' : '') + '. النسخة القديمة باقية دون حذف.', 'gxok');
    } catch (x) { b.disabled = false; msg('❌ ' + (x && x.message || x), 'gxe'); } };
}
// ---------- entry ----------
window.gpsxOpenImpl = async function (tok) {
  const root = el('gpsxRoot'); if (!root) return; S.open = true; S.sel = ''; S.pick = null; S.editing = null; S.user = null; S.locMsg = ''; S.filter = 'all'; S.msg = null; S.panel = ''; S.addKmz = null; S.sync = { state: 'idle', note: '' };
  bumpCtx(); S.b1 = null; S.draft = null; S.pub = null; S.pendSpecs = []; S.files = new Map(); S.base = []; S.legacy = null; S.hiddenPending = 0;   // N25R58a: لا بيانات حساب سابق قبل تحميل بيانات الحساب الحالي
  build(root); root.insertAdjacentHTML('afterbegin', '<div id="gxLegacy"></div>'); paintLoc(); try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  try { await loadAll(); rebuildEff(); } catch (x) { msg('❌ تعذّر فتح تخزين الجهاز: ' + (x && x.message || x), 'gxe'); }
  const saved = lsGet('gpsx_sel_' + accountKey()) || (window.__gpsOnly ? lsGet('gpsx_last') : ''); if (saved && S.lineByKey.has(saved) && !S.lineByKey.get(saved).deleted) S.sel = saved;
  paintLegacy(); paintAll(); if (S.ro) { try { S.ro.disconnect(); } catch (e) {} } try { S.ro = new ResizeObserver(() => resize()); S.ro.observe(el('gxWrap')); } catch (e) {}
  const o = OM(); if (o && !S._omHook) { S._omHook = true; try { o.onChange(() => { if (S.open) { requestDraw(); paintData(); } }); o.init().then(() => { if (S.open) { requestDraw(); paintData(); } }); } catch (e) {} }
  setTimeout(async () => { resize(); if (S.sel) { const L = S.lineByKey.get(S.sel); if (L && !L.local) await ensureLine(L); fit(); } else if (S.lines.length) fitAll(); requestDraw(); }, 0);
  doSync(false);   // خلفية: لا تمنع العرض من البيانات المحفوظة
};
window.gpsxLeave = function () { bumpCtx(); S.b1 = null; S.addKmz = null; S.draft = null; S.pendSpecs = []; S.legacy = null; S.open = false; S.user = null; S.locMsg = ''; S.editing = null; try { if (S.ro) S.ro.disconnect(); } catch (e) {} };
window.__gpsxInfo = function () { const st = S.sel ? lineStats(S.sel) : null; return { hidden: S.hiddenPending || 0, hasDraft: !!S.draft, pend: (S.pendSpecs || []).length, legacy: S.legacy ? { draft: !!S.legacy.draft, pend: !!S.legacy.pend } : null, lines: S.lines.length, points: S.pts.length, basePoints: S.base.length, files: S.files.size, sel: S.sel, shown: S.shown, stats: st, user: S.user ? { lat: S.user.lat, lon: S.user.lon, acc: S.user.acc } : null, view: Object.assign({}, S.view), pick: S.pick, editing: !!S.editing, owner: isOwner(), sync: S.sync.state, syncNote: S.sync.note, pubRev: S.pub ? S.pub.rev : null, indexRev: S.index ? S.index.rev : null, draft: diffCount(), conflict: S.conflict, pend: S.pendSpecs.length, dev: S.dev, lineInfo: S.allLines.map(l => ({ key: l.key, name: l.name, n: l.n, kind: l.kind, local: l.local, deleted: l.deleted, scope: l.scopeAr })) }; };
window.__gpsxDrawn = function () { return S.drawn.map(d => { const e = EFF.get(d.id); return { id: d.id, x: d.x, y: d.y, ov: !!d.ov, num: e ? e.num : null, tk: e ? e.tk : null, edited: e ? e.edited : false, added: e ? e.added : false, line: e ? e.line : null }; }); };
window.__gpsxPoint = function (id) { const e = EFF.get(id); return e ? { id, num: e.num, tk: e.tk, tSrc: e.tSrc, lat: e.lat, lon: e.lon, edited: e.edited, added: e.added, line: e.line, raw: e.p.raw, baseLat: e.p.lat, baseLon: e.p.lon } : null; };
window.__gpsxIds = function (lineKey) { return (S.byLine.get(lineKey) || []).map(p => p.id); };
(window.__featModules = window.__featModules || {}).gpsx = true;
})();
