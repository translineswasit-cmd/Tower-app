/* N25R54 — توحيد الأرقام: الأرقام العربية الهندية (٠-٩) والفارسية (۰-۹) تتحوّل فور الكتابة أو اللصق إلى 0-9 في كل الحقول والنصوص القابلة للتحرير.
   - يحوّل النص المُدخَل حديثاً فقط (beforeinput: كتابة/لصق/إفلات)، لا محتوى الحقل القديم ولا عند تحريك المؤشر: لا يغيّر سجلاً قديماً ولا عرضاً ولا طباعة ولا تصديراً، ولا يلمس قاعدة البيانات.
   - مستثنى بالكامل: المذكرات (تحرير/معاينة/أرشيف/ترقيم رسمي)، كلمات المرور والرموز السرية وحقول الدخول/الحساب، وأي عنصر عليه data-no-digits.
   - التحويل 1:1 بنفس الطول فلا يتحرك المؤشر.
   - N25R55 Archive3a3: حقول type=number لا تكشف المؤشر/التحديد على WebKit/iOS ويفشل فيها execCommand (فيسقط الرقم العربي). لذلك تُحوَّل (الثابتة والديناميكية) إلى type=text مع inputmode=decimal
     (وسم data-dn-num) ويُحافَظ على التحقق الرقمي بتنقية فورية: 0-9 و«.» واحدة و«-» في البداية فقط (الفاصلة/«٫» تصير «.»)، مع حفظ المؤشر. الإدراج: execCommand ثم تحقّق أنه غيّر القيمة فعلاً، وإلا setRangeText بالمؤشر/التحديد الحقيقي. */
(function () {
  'use strict';
  if (window.DigitsNorm) return;
  var RE = /[\u0660-\u0669\u06F0-\u06F9]/;
  var REG = /[\u0660-\u0669\u06F0-\u06F9]/g;
  function conv(s) { return String(s).replace(REG, function (c) { var k = c.charCodeAt(0); return String.fromCharCode(48 + (k >= 0x06F0 ? k - 0x06F0 : k - 0x0660)); }); }
  var MEMO_SEL = '#memoHomeView,#memoNewView,#memoArchiveView,#memoPreviewOv,[id^="memo"],[class*="memo-ov"],[data-no-digits]';
  var SECRET_RE = /pass|pwd|token|secret|otp|passcode|login|(^|_)user(name)?($|_|input)|username/i;
  var TEXTY = { number: 1, text: 1, search: 1, tel: 1, email: 1, url: 1, '': 1 };
  function secret(el) {
    var t = (el.getAttribute && el.getAttribute('type') || '').toLowerCase(); if (t === 'password') return true;
    var ac = (el.getAttribute && el.getAttribute('autocomplete') || '').toLowerCase(); if (/password|one-time-code/.test(ac)) return true;
    var idn = (el.id || '') + ' ' + (el.getAttribute && el.getAttribute('name') || ''); return SECRET_RE.test(idn);
  }
  function excluded(el) {
    try { if (el.closest && el.closest(MEMO_SEL)) return true; if (secret(el)) return true; if (el.closest && el.closest('[data-no-digits]')) return true; } catch (e) {}
    return false;
  }
  // لا يُحوَّل إلا النص المُدخَل حديثاً (كتابة/لصق/إفلات): محتوى الحقل القديم لا يُمسّ، وتحريك المؤشر أو التعديل في منتصفه لا يحوّل ما حوله.
  var snap = new WeakMap();   // حالة الحقل قبل التعديل مباشرة (لمسار الاحتياط)
  function controlOf(el) {
    if (!el || el.nodeType !== 1) return null;
    var tag = el.tagName;
    if (tag === 'TEXTAREA') return el;
    if (tag === 'INPUT') { var t = (el.getAttribute('type') || '').toLowerCase(); return TEXTY[t] ? el : null; }
    return null;
  }
  function editableOf(el) {
    if (!el || el.nodeType !== 1 || !el.isContentEditable) return null;
    return el.closest('[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]') || el;
  }
  var INSERT = /^insert(Text|FromPaste|FromDrop|ReplacementText|FromYank|Transpose)?$/;
  function insertedText(e) {
    if (e.data != null) return e.data;
    try { if (e.dataTransfer) return e.dataTransfer.getData('text/plain'); } catch (x) {}
    return null;
  }
  // المسار الرئيسي: نمنع إدراج النص الأصلي ونُدرج نسخته المحوّلة في موضع المؤشر نفسه (مع التراجع/الإعادة)
  document.addEventListener('beforeinput', function (e) {
    var tgt = e.target; if (!tgt || tgt.nodeType !== 1) return;
    var ctl = controlOf(tgt), ed = ctl ? null : editableOf(tgt), host = ctl || ed; if (!host) return;
    if (ctl) { try { snap.set(ctl, { v: ctl.value, a: ctl.selectionStart, b: ctl.selectionEnd }); } catch (x) {} }
    if (e.isComposing || !INSERT.test(e.inputType || '')) return;
    var txt = insertedText(e); if (txt == null || !RE.test(txt)) return;
    if (excluded(host)) return;
    if (!e.cancelable) return;                                  // مسار الاحتياط عند input
    e.preventDefault();
    var c = conv(txt), ok = false;
    var before = ctl ? ctl.value : null, sa = null, sb = null, expected = null;
    if (ctl) { try { sa = ctl.selectionStart; sb = ctl.selectionEnd; if (sa != null && sb != null) expected = before.slice(0, sa) + c + before.slice(sb); } catch (x) {} }   // التحديد الأصلي والنتيجة المتوقعة قبل أي محاولة
    try { ok = document.execCommand('insertText', false, c); } catch (x) { ok = false; }
    if (ok && ctl && c !== '') {
      // النجاح = القيمة صارت النتيجة المتوقعة تماماً (استبدال ١٢٣ المحددة بـ123 يعطي القيمة نفسها وهو نجاح، فلا نعيد الإدراج).
      // WebKit قد يُرجع true دون إدراج (القيمة = before وexpected مختلفة) أو بنتيجة غير متوقعة: فشل ← نستعيد الحالة الأصلية ثم المسار البديل
      if (expected != null) {
        if (ctl.value !== expected) { if (ctl.value !== before) ctl.value = before; try { ctl.setSelectionRange(sa, sb); } catch (x) {} ok = false; }
      } else if (ctl.value === before) ok = false;
    }
    if (!ok && ctl && (ctl.getAttribute('type') || '').toLowerCase() === 'number') {
      // حقل number لا يكشف المؤشر ولا التحديد: لا إلحاق أعمى. نكتب فقط حين يكون الموضع معلوماً بيقين: حقل فارغ، أو التحديد يغطي القيمة كاملة. غير ذلك: لا تغيير.
      try {
        var cur = ctl.value, st = String(window.getSelection ? window.getSelection().toString() : '');
        if (cur === '' || (st !== '' && st === cur)) { ctl.value = c; ctl.dispatchEvent(new Event('input', { bubbles: true })); }
        ok = true;
      } catch (x) {}
    }
    if (!ok && ctl) { try { var a = sa != null ? sa : ctl.selectionStart, b = sb != null ? sb : ctl.selectionEnd; ctl.setRangeText(c, a, b, 'end'); ctl.dispatchEvent(new Event('input', { bubbles: true })); ok = true; } catch (x) {} }
    if (!ok && ed) { try { var sel = window.getSelection(); if (sel.rangeCount) { var r = sel.getRangeAt(0); r.deleteContents(); var tn = document.createTextNode(c); r.insertNode(tn); r.setStartAfter(tn); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); ed.dispatchEvent(new Event('input', { bubbles: true })); } } catch (x) {} }
  }, true);
  // احتياط (إدراج لم يكن قابلاً للإلغاء، كاقتراح لوحة المفاتيح): نحوّل المدرَج فقط، أي المقطع المنتهي عند موضع المؤشر بطول الفرق عن الحالة السابقة
  document.addEventListener('input', function (e) {
    var ctl = controlOf(e.target); if (!ctl || e.isComposing) return;
    var st = snap.get(ctl); snap.delete(ctl);
    if (!st || !INSERT.test(e.inputType || '')) return;
    var v = ctl.value; if (typeof v !== 'string' || !RE.test(v) || excluded(ctl)) return;
    var removed = (st.b || 0) - (st.a || 0), insLen = v.length - (st.v.length - removed), end = ctl.selectionEnd;
    if (insLen <= 0 || end == null || end - insLen < 0 || end > v.length) return;
    var start = end - insLen;
    if (v.slice(0, start) !== st.v.slice(0, st.a) || v.slice(end) !== st.v.slice(st.b)) return;   // أي تغيير غير متوقع: لا نلمس شيئاً
    var seg = v.slice(start, end); if (!RE.test(seg)) return;
    var a = ctl.selectionStart, b = ctl.selectionEnd;
    ctl.value = v.slice(0, start) + conv(seg) + v.slice(end);
    try { ctl.setSelectionRange(a, b); } catch (x) {}
  }, true);
  // ---- حقول number -> text+inputmode (موثوق على WebKit/iOS) مع الحفاظ على التحقق الرقمي ----
  var NUMSEL = 'input[type="number"]';
  function numClean(v) {
    v = conv(v).replace(/[\u066B,]/g, '.').replace(/[^0-9.\-]/g, '');
    var out = '', dot = false;
    for (var i = 0; i < v.length; i++) { var ch = v.charAt(i); if (ch === '-') { if (out === '' && i === 0) out += ch; } else if (ch === '.') { if (!dot) { dot = true; out += ch; } } else out += ch; }
    return out;
  }
  function convertNumber(el) {
    try {
      if (!el || el.nodeType !== 1 || el.tagName !== 'INPUT') return;
      if ((el.getAttribute('type') || '').toLowerCase() !== 'number' || excluded(el)) return;
      var v = el.value;
      el.setAttribute('data-dn-num', '1'); el.setAttribute('type', 'text');
      if (!el.hasAttribute('inputmode')) el.setAttribute('inputmode', 'decimal');
      if (el.value !== v) el.value = v;   // القيمة كما كانت (المنقّاة أصلاً من المتصفح): لا نغيّر أي رقم قديم
    } catch (x) {}
  }
  function convertTree(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(NUMSEL)) convertNumber(root);
    if (root.querySelectorAll) { var l = root.querySelectorAll(NUMSEL); for (var i = 0; i < l.length; i++) convertNumber(l[i]); }
  }
  document.addEventListener('input', function (e) {   // تنقية فورية بعد أي إدخال (كتابة/لصق/اقتراح): الحروف والرموز غير الرقمية تُحذف والمؤشر يُحفظ
    var el = e.target; if (!el || el.nodeType !== 1 || el.getAttribute('data-dn-num') !== '1' || e.isComposing) return;
    var v = el.value, c = numClean(v); if (c === v) return;
    var pos = null; try { pos = el.selectionStart; } catch (x) {}
    el.value = c;
    if (pos != null) { try { var np = numClean(v.slice(0, pos)).length; el.setSelectionRange(np, np); } catch (x) {} }
  }, true);
  function sanitizeNum(el) {
    if (!el || el.nodeType !== 1 || el.getAttribute('data-dn-num') !== '1') return;
    var v = el.value, c = numClean(v); if (c === v) return;
    var pos = null; try { pos = el.selectionStart; } catch (x) {}
    el.value = c;
    if (pos != null) { try { var np = numClean(v.slice(0, pos)).length; el.setSelectionRange(np, np); } catch (x) {} }
  }
  // IME: أثناء التركيب لا نلمس الحقل؛ عند انتهائه (وبعد آخر input في Safari) ننقّي القيمة النهائية
  document.addEventListener('compositionend', function (e) { var el = e.target; setTimeout(function () { sanitizeNum(el); }, 0); sanitizeNum(el); }, true);
  document.addEventListener('focusin', function (e) { var el = e.target; if (el && el.nodeType === 1 && el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'number') convertNumber(el); }, true);   // احتياط: حقل أُنشئ/غُيّر نوعه بمسار لم تلتقطه المراقبة
  try {
    convertTree(document.documentElement);
    document.addEventListener('DOMContentLoaded', function () { convertTree(document.documentElement); });
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'attributes') { if (m.target.getAttribute && (m.target.getAttribute('type') || '').toLowerCase() === 'number') convertNumber(m.target); continue; }
        for (var j = 0; j < m.addedNodes.length; j++) convertTree(m.addedNodes[j]);
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] });
  } catch (x) {}
  window.DigitsNorm = { conv: conv, has: function (s) { return RE.test(String(s)); }, excluded: excluded, numClean: numClean };
})();
