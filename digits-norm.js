/* N25R54 — توحيد الأرقام: الأرقام العربية الهندية (٠-٩) والفارسية (۰-۹) تتحوّل فور الكتابة أو اللصق إلى 0-9 في كل الحقول والنصوص القابلة للتحرير.
   - يحوّل النص المُدخَل حديثاً فقط (beforeinput: كتابة/لصق/إفلات)، لا محتوى الحقل القديم ولا عند تحريك المؤشر: لا يغيّر سجلاً قديماً ولا عرضاً ولا طباعة ولا تصديراً، ولا يلمس قاعدة البيانات.
   - مستثنى بالكامل: المذكرات (تحرير/معاينة/أرشيف/ترقيم رسمي)، كلمات المرور والرموز السرية وحقول الدخول/الحساب، وأي عنصر عليه data-no-digits.
   - التحويل 1:1 بنفس الطول فلا يتحرك المؤشر. */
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
    try { ok = document.execCommand('insertText', false, c); } catch (x) { ok = false; }
    if (!ok && ctl && (ctl.getAttribute('type') || '').toLowerCase() === 'number') {
      // حقل number لا يكشف المؤشر ولا التحديد: لا إلحاق أعمى. نكتب فقط حين يكون الموضع معلوماً بيقين: حقل فارغ، أو التحديد يغطي القيمة كاملة. غير ذلك: لا تغيير.
      try {
        var cur = ctl.value, st = String(window.getSelection ? window.getSelection().toString() : '');
        if (cur === '' || (st !== '' && st === cur)) { ctl.value = c; ctl.dispatchEvent(new Event('input', { bubbles: true })); }
        ok = true;
      } catch (x) {}
    }
    if (!ok && ctl) { try { var a = ctl.selectionStart, b = ctl.selectionEnd; ctl.setRangeText(c, a, b, 'end'); ctl.dispatchEvent(new Event('input', { bubbles: true })); ok = true; } catch (x) {} }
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
  window.DigitsNorm = { conv: conv, has: function (s) { return RE.test(String(s)); }, excluded: excluded };
})();
