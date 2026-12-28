// ========================
// تقرير الفترة (ملخّص التقارير اليومية المحفوظة بين تاريخين)
// ========================
let periodSummaryData = []; // [{ line_name, activities:Set, visualDates:[], thermalEntries:[{date,towers}], outageEntries:[{date,detail}], noOutageEntries:[{date,detail}], fireDates:[] }]

function onDrpActivityAllToggle() {
  const allChecked = document.getElementById('drpActivityAll').checked;
  document.querySelectorAll('.drpActivityChk').forEach(cb => { cb.disabled = allChecked; if (allChecked) cb.checked = false; });
}
function onDrpActivityPick() {
  const anyChecked = Array.from(document.querySelectorAll('.drpActivityChk')).some(cb => cb.checked);
  document.getElementById('drpActivityAll').checked = !anyChecked;
  document.querySelectorAll('.drpActivityChk').forEach(cb => cb.disabled = !anyChecked && document.getElementById('drpActivityAll').checked);
}
// null = بدون تصفية (كل الأنواع)
function getDrpSelectedActivities() {
  if (document.getElementById('drpActivityAll').checked) return null;
  const picked = Array.from(document.querySelectorAll('.drpActivityChk:checked')).map(cb => cb.value);
  return picked.length ? picked : null;
}

// N25-R45: هوية الخط الرسمية قبل التجميع. أسماء قديمة مؤكَّدة (شرطة مختلفة/مسافات/بدون «400 ك.ف») تُوحَّد لاسم الخط الرسمي؛
// الاسم الملتبس (يطابق أكثر من خط رسمي) أو غير المعروف يبقى كما هو ولا يُدمج.
function periodNormDash(n) { return String(n == null ? '' : n).replace(/[\u2010-\u2015\u2212\u0640]/g, m => m === '\u0640' ? '' : '-').replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ').trim(); }
function periodSplitVolt(n) { const m = /^(.*?)\s*(400|132)\s*ك\.ف\s*$/.exec(n); return m ? { bare: m[1].trim(), v: Number(m[2]) } : { bare: n, v: 0 }; }
let _periodCanonIdx = null, _periodCanonSrc = null;
function periodOfficialIndex() {
  const info = (typeof linesInfoCache !== 'undefined' && Array.isArray(linesInfoCache)) ? linesInfoCache : [];
  if (_periodCanonIdx && _periodCanonSrc === info) return _periodCanonIdx;
  const idx = {};   // bare -> { 400: official, 132: official }
  const add = (name, v) => { const b = periodNormDash(periodSplitVolt(periodNormDash(name)).bare); if (!b || !(v === 400 || v === 132)) return; (idx[b] = idx[b] || {})[v] = b + ' ' + v + ' ك.ف'; };
  info.forEach(r => { if (r && r.name) add(r.name, Number(r.voltage) || periodSplitVolt(periodNormDash(r.name)).v); });
  try { Object.keys(LINES_DATA).forEach(k => { const p = periodSplitVolt(periodNormDash(k)); if (p.v) add(k, p.v); }); } catch (e) {}
  _periodCanonIdx = idx; _periodCanonSrc = info; return idx;
}
function periodCanonLine(raw) {
  const n = periodNormDash(raw); if (!n) return { key: '', display: '' };
  const p = periodSplitVolt(n), cand = periodOfficialIndex()[p.bare];
  if (!cand) return { key: 'RAW:' + n, display: n };                       // غير معروف: يبقى كما هو
  if (p.v) return cand[p.v] ? { key: cand[p.v], display: cand[p.v] } : { key: 'RAW:' + n, display: n };
  const vs = Object.keys(cand);
  if (vs.length === 1) return { key: cand[vs[0]], display: cand[vs[0]] };   // اسم بلا جهد وله خط رسمي واحد
  return { key: 'RAW:' + n, display: n };                                   // ملتبس (يطابق 400 و132): لا دمج
}

// N25-R45: تجميع نقي قابل للاختبار. selected: null = الكل (الأنشطة الستة). «صيانة بإطفاء» = مبرمجة + طارئة معاً.
function periodAggregate(days, selected) {
  const byLine = {};
  const want = (key) => !selected || selected.includes(key);
  (days || []).forEach(day => {
    const rows = Array.isArray(day.rows) ? day.rows : [];
    rows.forEach(r => {
      if (!r.line_name) return;
      const hasAny = (r.visual && want('visual')) || (r.thermal && want('thermal')) ||
                     (r.sched_outage && want('maint_outage')) || (r.emergency_outage && want('maint_outage')) ||
                     (r.sched_no_outage && want('maint_no_outage')) || (r.fire_removal && want('fire'));
      if (!hasAny) return;
      const c = periodCanonLine(r.line_name);
      if (!byLine[c.key]) byLine[c.key] = { line_name: c.display, activities: new Set(), visualDates: [], thermalEntries: [], outageEntries: [], emergencyEntries: [], noOutageEntries: [], fireDates: [] };
      const e = byLine[c.key];
      if (r.visual && want('visual')) { e.activities.add('visual'); e.visualDates.push(day.report_date); }
      if (r.thermal && want('thermal')) { e.activities.add('thermal'); e.thermalEntries.push({ date: day.report_date, towers: r.thermal_towers || '' }); }
      if (r.sched_outage && want('maint_outage')) { e.activities.add('maint_outage'); e.outageEntries.push({ date: day.report_date, detail: r.work_details || '' }); }
      if (r.emergency_outage && want('maint_outage')) { e.activities.add('emergency_outage'); e.emergencyEntries.push({ date: day.report_date, detail: r.work_details || '' }); }
      if (r.sched_no_outage && want('maint_no_outage')) { e.activities.add('maint_no_outage'); e.noOutageEntries.push({ date: day.report_date, detail: r.work_details || '' }); }
      if (r.fire_removal && want('fire')) { e.activities.add('fire'); e.fireDates.push(day.report_date); }
    });
  });
  return Object.values(byLine).sort((a, b) => lineOrderCmp(a.line_name, b.line_name));
}

async function generatePeriodSummaryReport() {
  const from = document.getElementById('drp_from').value;
  const to = document.getElementById('drp_to').value;
  if (!from || !to) { showToast('⚠️ اختر التاريخين أولاً', 'error'); return; }
  document.getElementById('drPeriodRowsWrap').innerHTML = '<div class="empty-state">⏳ جاري التجميع...</div>';
  document.getElementById('drPeriodActions').style.display = 'none';

  try {
    const days = await fetchAllPages(`daily_reports?select=report_date,rows&report_date=gte.${from}&report_date=lte.${to}&order=report_date.asc`);
    periodSummaryData = periodAggregate(days, getDrpSelectedActivities());
    renderPeriodSummary();
    document.getElementById('drpResultCount').textContent = `📅 عدد التقارير اليومية المشمولة: ${days.length} | عدد الخطوط المطابقة: ${periodSummaryData.length}`;
    document.getElementById('drPeriodActions').style.display = periodSummaryData.length ? 'flex' : 'none';
  } catch (e) {
    document.getElementById('drPeriodRowsWrap').innerHTML = '<div class="empty-state">❌ تعذر توليد الملخّص</div>';
  }
}

const PERIOD_ACT_ORDER = ['visual', 'thermal', 'maint_outage', 'emergency_outage', 'maint_no_outage', 'fire'];
function periodActs(e) { return PERIOD_ACT_ORDER.filter(k => e.activities.has(k)); }
const ACTIVITY_LABELS = { visual: '🔍 كشف بصري', thermal: '🌡️ كشف حراري', maint_outage: '🔧 صيانة مبرمجة بإطفاء', emergency_outage: '🚨 صيانة طارئة بإطفاء', maint_no_outage: '🔧 صيانة بدون إطفاء', fire: '🔥 إزالة مسببات حرائق' };

function renderPeriodSummary() {
  const wrap = document.getElementById('drPeriodRowsWrap');
  if (!periodSummaryData.length) { wrap.innerHTML = '<div class="empty-state">لا توجد تقارير يومية محفوظة مطابقة لهذي الفترة/النشاط المختار</div>'; return; }
  wrap.innerHTML = periodSummaryData.map(e => {
    const activityLine = periodActs(e).map(a => ACTIVITY_LABELS[a]).join(' + ') || '—';
    let html = `<div class="dep-card"><div class="dep-card-header"><div class="dep-card-title">${escapeHtml(lineOfficialName(e.line_name))}</div></div>`;
    html += `<p style="font-size:0.82rem;color:#4A5568;margin-top:6px"><b>النشاط:</b> ${escapeHtml(activityLine)}</p>`;
    if (e.visualDates.length) html += `<p style="font-size:0.8rem;margin-top:6px">🔍 كشف بصري: ${e.visualDates.length} مرة — بتاريخ ${escapeHtml(e.visualDates.join('، '))}</p>`;
    if (e.thermalEntries.length) {
      html += `<p style="font-size:0.8rem;margin-top:6px">🌡️ كشف حراري:</p><ul style="margin:2px 0 0 0;padding-right:18px;font-size:0.78rem">`;
      e.thermalEntries.forEach(t => html += `<li>${escapeHtml(t.date)} — ${escapeHtml(t.towers || '—')} برج</li>`);
      html += `</ul>`;
    }
    if (e.outageEntries.length) {
      html += `<p style="font-size:0.8rem;margin-top:6px">🔧 صيانة مبرمجة بإطفاء:</p><ul style="margin:2px 0 0 0;padding-right:18px;font-size:0.78rem">`;
      e.outageEntries.forEach(m => html += `<li>${escapeHtml(m.date)} — ${escapeHtml(m.detail || '—')}</li>`);
      html += `</ul>`;
    }
    if (e.emergencyEntries.length) {
      html += `<p style="font-size:0.8rem;margin-top:6px">🚨 صيانة طارئة بإطفاء:</p><ul style="margin:2px 0 0 0;padding-right:18px;font-size:0.78rem">`;
      e.emergencyEntries.forEach(m => html += `<li>${escapeHtml(m.date)} — ${escapeHtml(m.detail || '—')}</li>`);
      html += `</ul>`;
    }
    if (e.noOutageEntries.length) {
      html += `<p style="font-size:0.8rem;margin-top:6px">🔧 صيانة بدون إطفاء:</p><ul style="margin:2px 0 0 0;padding-right:18px;font-size:0.78rem">`;
      e.noOutageEntries.forEach(m => html += `<li>${escapeHtml(m.date)} — ${escapeHtml(m.detail || '—')}</li>`);
      html += `</ul>`;
    }
    if (e.fireDates.length) html += `<p style="font-size:0.8rem;margin-top:6px">🔥 إزالة مسببات حرائق: بتاريخ ${escapeHtml(e.fireDates.join('، '))}</p>`;
    html += `</div>`;
    return html;
  }).join('');
}

async function exportPeriodSummaryExcel() {
  if (!periodSummaryData.length) { showToast('⚠️ ولّد الملخّص أولاً', 'error'); return; }
  const data = periodSummaryData.map(e => ({
    'اسم الخط': e.line_name,
    'النشاط': periodActs(e).map(a => ACTIVITY_LABELS[a].replace(/^\S+\s/, '')).join(' + '),
    'عدد أيام الكشف البصري': e.visualDates.length,
    'تواريخ الكشف البصري': e.visualDates.join('، '),
    'كشف حراري (تاريخ — عدد الأبراج)': e.thermalEntries.map(t => `${t.date}: ${t.towers||'-'}`).join(' | '),
    'صيانة مبرمجة بإطفاء (تاريخ — التفاصيل)': e.outageEntries.map(m => `${m.date}: ${m.detail||'-'}`).join(' | '),
    'صيانة طارئة بإطفاء (تاريخ — التفاصيل)': e.emergencyEntries.map(m => `${m.date}: ${m.detail||'-'}`).join(' | '),
    'صيانة بدون إطفاء (تاريخ — التفاصيل)': e.noOutageEntries.map(m => `${m.date}: ${m.detail||'-'}`).join(' | '),
    'إزالة مسببات حرائق': e.fireDates.join('، ')
  }));
  await ensureXLSXLoaded(); // Lazy load: يضمن اكتمال تحميل XLSX قبل الاستخدام
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'ملخص الفترة');
  const from = document.getElementById('drp_from').value, to = document.getElementById('drp_to').value;
  XLSX.writeFile(wb, `ملخص_تقارير_${from}_الى_${to}.xlsx`);
  showToast('✅ تم تصدير Excel');
}

// N25-R45: بطاقة الخط تُرسم على عرض A4 عمودي (≈535pt) بقياس 1:1 تقريباً؛ البطاقة الطويلة تُقسَّم بين الصفحات بحدود الأسطر (لا اقتطاع)
const PERIOD_PDF = { W: 535, PAD: 10, LH: 18 };
function periodCardLines(e, ctx, width) {
  const lines = [];
  const activityLine = periodActs(e).map(a => ACTIVITY_LABELS[a]).join(' + ') || '—';
  lines.push(`النشاط: ${activityLine}`);
  if (e.visualDates.length) lines.push(`🔍 كشف بصري: ${e.visualDates.length} مرة — بتاريخ ${e.visualDates.join('، ')}`);
  e.thermalEntries.forEach(t => lines.push(`🌡️ كشف حراري: ${t.date} — ${t.towers || '—'} برج`));
  e.outageEntries.forEach(m => lines.push(`🔧 صيانة مبرمجة بإطفاء: ${m.date} — ${m.detail || '—'}`));
  e.emergencyEntries.forEach(m => lines.push(`🚨 صيانة طارئة بإطفاء: ${m.date} — ${m.detail || '—'}`));
  e.noOutageEntries.forEach(m => lines.push(`🔧 صيانة بدون إطفاء: ${m.date} — ${m.detail || '—'}`));
  if (e.fireDates.length) lines.push(`🔥 إزالة مسببات حرائق: بتاريخ ${e.fireDates.join('، ')}`);
  const wrapped = [];
  lines.forEach(line => _wrapTreatText(ctx, line, width).forEach(l => wrapped.push(l)));
  return wrapped;
}
function periodDrawCardPart(e, wrapped, cont) {
  const { W, PAD, LH } = PERIOD_PDF;
  const headerH = 36, totalH = headerH + wrapped.length * LH + 10 + PAD;
  const scale = 1.6;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(W * scale); canvas.height = Math.ceil(totalH * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, totalH);
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  let y = PAD + 10;
  ctx.fillStyle = '#1A2A46'; ctx.font = 'bold 14px Tahoma, Arial, sans-serif';
  ctx.fillText(`الخط: ${lineOfficialName(e.line_name)}${cont ? ' (تابع)' : ''}`, W - PAD, y);
  y += 16;
  ctx.strokeStyle = '#E2E8F0'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
  y += 18;
  ctx.font = '13px Tahoma, Arial, sans-serif'; ctx.fillStyle = '#3C3C3C';
  wrapped.forEach(line => { ctx.fillText(line, W - PAD, y); y += LH; });
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.6), w: W, h: totalH };
}
function periodCardParts(e, maxH) {   // يعيد أجزاء البطاقة كلٌّ ضمن maxH
  const { W, PAD, LH } = PERIOD_PDF;
  const m = document.createElement('canvas').getContext('2d'); m.font = '13px Tahoma, Arial, sans-serif';
  const wrapped = periodCardLines(e, m, W - PAD * 2);
  const per = Math.max(1, Math.floor((maxH - 36 - 10 - PAD) / LH));
  const parts = [];
  for (let i = 0; i < wrapped.length; i += per) parts.push(periodDrawCardPart(e, wrapped.slice(i, i + per), i > 0));
  if (!parts.length) parts.push(periodDrawCardPart(e, [], false));
  return parts;
}

async function exportPeriodSummaryPDF() {
  if (!periodSummaryData.length) { showToast('⚠️ ولّد الملخّص أولاً', 'error'); return; }
  showToast('⏳ جاري تحضير التقرير...');
  try {
    await ensureJsPDFLoaded(); // Lazy load: يضمن اكتمال تحميل jsPDF قبل الاستخدام
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });   // N25-R45: A4 عمودي
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginX = (pageW - PERIOD_PDF.W) / 2, marginTop = 56, marginBottom = 30;
    let y = marginTop;
    const from = document.getElementById('drp_from').value, to = document.getElementById('drp_to').value;

    doc.setFontSize(13); doc.setTextColor(0,0,0);
    doc.text('Period Summary Report', pageW/2, 28, { align: 'center' });
    doc.setFontSize(9);
    doc.text(`${from} - ${to}`, pageW/2, 42, { align: 'center' });

    for (const e of periodSummaryData) {
      const usable = pageH - marginTop - marginBottom;
      const parts = periodCardParts(e, usable);
      for (let i = 0; i < parts.length; i++) {
        const card = parts[i];
        if (y > marginTop && y + card.h > pageH - marginBottom) { doc.addPage(); y = marginTop; }
        doc.addImage(card.dataUrl, 'JPEG', marginX, y, card.w, card.h);
        y += card.h + 8;
      }
    }

    const blob = doc.output('blob');
    await shareOrDownloadFile(blob, `ملخص_تقارير_${from}_الى_${to}.pdf`, 'application/pdf');
    showToast('✅ تم تجهيز التقرير');
  } catch (err) {
    console.error(err);
    showToast('❌ تعذر تجهيز التقرير', 'error');
  }
}
