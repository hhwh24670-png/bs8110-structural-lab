import {
  renderSolidSlabPlanSvg,
  renderFlatSlabPlanSvg,
  renderStairProfileSvg,
  renderColumnInteractionSvg,
  renderPadFoundationSvg
} from './Diagrams.js';

const CONC_GRADES = [25, 30, 35, 40, 45, 50];
const EXPOSURES = ['Mild', 'Moderate', 'Severe'];

export const MODE_META = {
  beam: {
    label: 'كمرات',
    sub: 'الوضع 1: الكمرات الخرسانية (<span dir="ltr">RC Beams</span>)',
    panelTitle: 'مدخلات الكمرة — BS 8110-1:1997',
    camLabels: { '3d': '3D', side: 'جانبي', section: 'مقطع' }
  },
  solid_slab: {
    label: 'مصمتة',
    sub: 'الوضع 2: البلاطات المصمتة (<span dir="ltr">Solid Slabs — Sec. 3.5</span>)',
    panelTitle: 'مدخلات البلاطة المصمتة — Section 3.5',
    camLabels: { '3d': '3D', side: 'جانبي', section: 'أفقي' }
  },
  flat_slab: {
    label: 'مسطحة',
    sub: 'الوضع 3: البلاطات المسطحة والقص الثاقب (<span dir="ltr">Sec. 3.7</span>)',
    panelTitle: 'مدخلات البلاطة المسطحة — Section 3.7',
    camLabels: { '3d': '3D', side: 'جانبي', section: 'أفقي' }
  },
  staircase: {
    label: 'درج',
    sub: 'الوضع 4: الدرج الخرساني (<span dir="ltr">Staircases — Sec. 3.10</span>)',
    panelTitle: 'مدخلات الدرج الخرساني — Section 3.10',
    camLabels: { '3d': '3D', side: 'جانبي', section: 'علوي' }
  },
  column: {
    label: 'أعمدة',
    sub: 'الوضع 5: الأعمدة الخرسانية (<span dir="ltr">RC Columns — Sec. 3.8</span>)',
    panelTitle: 'مدخلات العمود الخرساني — Section 3.8',
    camLabels: { '3d': '3D', side: 'جانبي', section: 'علوي' }
  },
  pad_foundation: {
    label: 'قواعد',
    sub: 'الوضع 6: القواعد المنفصلة (<span dir="ltr">Pad Bases — Sec. 3.11</span>)',
    panelTitle: 'مدخلات القاعدة المنفصلة — Section 3.11',
    camLabels: { '3d': '3D', side: 'جانبي', section: 'أفقي' }
  },
  truss_bridge: {
    label: 'جسر',
    sub: 'الوضع 7: الجسور المعدنية (<span dir="ltr">Truss + Physics</span>)',
    panelTitle: 'محرر الجسر المعدني واختبار الشاحنة',
    camLabels: { '3d': '3D', side: 'واجهة', section: 'علوي' }
  }
};

export function fmtBidi(text) {
  return String(text).replace(
    /((?:<=|>=|<|>)\s*\d+(?:\.\d+)?(?:\s*(?:mm²\/mm|N\/mm²|kN·m\/m|kN\/m²|kN·m|kN\/m|mm²|mm|kN|m|%)?)?|[A-Za-z][A-Za-z0-9_',/]*(?:\s*=\s*\d+(?:\.\d+)?(?:\s*(?:mm²\/mm|N\/mm²|kN·m\/m|kN\/m²|kN·m|kN\/m|mm²|mm|kN|m|%))?)?)/g,
    (m) => (/[=<>0-9]/.test(m) ? `<span dir="ltr" class="num">${m}</span>` : m)
  );
}

function rangeField(s, key, label, unit, min, max, step, display = null) {
  return `
    <div class="field">
      <div class="field-head">
        <span>${label}</span>
        <span class="field-val" dir="ltr">${display ?? s[key]} ${unit}</span>
      </div>
      <input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}" />
    </div>`;
}

function chipField(s, key, label, options) {
  return `
    <div class="field">
      <div class="field-head"><span>${label}</span></div>
      <div class="chip-row">
        ${options
          .map(
            (o) =>
              `<button class="chip ${s[key] === o.val ? 'active' : ''}" data-ckey="${key}" data-cval="${o.val}">${o.label}</button>`
          )
          .join('')}
      </div>
    </div>`;
}

export function getRangeUnitForMode(mode, key) {
  if (['lx', 'ly', 'flightLength', 'landingLength', 'width', 'span'].includes(key)) return { unit: 'm', fixed: 1 };
  if (['gk', 'qk', 'gkFinish'].includes(key)) return { unit: mode === 'beam' ? 'kN/m' : 'kN/m²', fixed: 1 };
  if (['tensionCount', 'compCount', 'punchLinkCountPerRim'].includes(key)) return { unit: '', fixed: 0 };
  return { unit: 'mm', fixed: 0 };
}

export function getModeMetrics(mode, r, lastOutcome) {
  if (mode === 'solid_slab') {
    return [
      { lbl: r.isOneWay ? '1-Way' : '2-Way', val: `ly/lx=${r.ratio.toFixed(2)}` },
      { lbl: 'wu', val: `${r.loads.wu.toFixed(1)} kN/m²` },
      { lbl: 'msx', val: `${r.moments.msxPos.toFixed(1)} kN·m/m`, status: lastOutcome ? (r.flexX.pass ? 'ok' : 'bad') : '' },
      { lbl: 'v/vc', val: `${r.shear.v.toFixed(2)}/${r.shear.vc.toFixed(2)}`, status: lastOutcome ? (r.shear.pass ? 'ok' : 'bad') : '' },
      { lbl: 'Torsion', val: r.needsTorsionCorners ? (r.torsionOk ? 'OK' : 'ناقص') : '—', status: lastOutcome && r.needsTorsionCorners ? (r.torsionOk ? 'ok' : 'bad') : '' }
    ];
  }
  if (mode === 'flat_slab') {
    return [
      { lbl: 'wu', val: `${r.loads.wu.toFixed(1)} kN/m²` },
      { lbl: 'Veff', val: `${r.punching.Veff.toFixed(0)} kN` },
      { lbl: 'v1/vc', val: `${r.punching.v1.toFixed(2)}/${r.punching.vc.toFixed(2)}`, status: lastOutcome ? (r.punching.pass ? 'ok' : 'bad') : '' },
      { lbl: 'Col M', val: `${r.moments.mColPerM.toFixed(1)} kN·m/m`, status: lastOutcome ? (r.flexCol.pass ? 'ok' : 'bad') : '' },
      { lbl: 'h', val: `${r.input.h} mm`, status: r.input.h < 200 && r.punching.needsPunchingLinks ? 'bad' : '' }
    ];
  }
  if (mode === 'staircase') {
    return [
      { lbl: '2R+G', val: `${r.comfort.value.toFixed(0)} mm`, status: r.comfort.pass ? 'ok' : 'bad' },
      { lbl: 'θ', val: `${r.geometry.slopeDeg.toFixed(1)}°` },
      { lbl: 'nF', val: `${r.loads.nFlight.toFixed(1)} kN/m²` },
      { lbl: 'M', val: `${r.analysis.M_design.toFixed(1)} kN·m/m`, status: lastOutcome ? (r.flexure.pass ? 'ok' : 'bad') : '' },
      { lbl: 'v/vc', val: `${r.shear.v.toFixed(2)}/${r.shear.vc.toFixed(2)}`, status: lastOutcome ? (r.shear.pass ? 'ok' : 'bad') : '' }
    ];
  }
  return [];
}

export function renderModeControlsHtml(mode, activeTab, s, r) {
  const exposureOpts = EXPOSURES.map((e) => ({
    val: e,
    label: e === 'Mild' ? 'Mild خفيفة' : e === 'Moderate' ? 'Moderate متوسطة' : 'Severe قاسية'
  }));
  const bsNote = `
    <div class="field">
      <div class="brand-sub" style="line-height:1.5;">
        معاملات <strong>BS 8110-1:1997</strong>:
        <br/><span dir="ltr">γm (steel) = 1.05 → 0.95fy | γm (shear) = 1.25</span>
        <br/><span dir="ltr">ULS = 1.4Gk + 1.6Qk</span>
      </div>
    </div>`;

  const camMobRow = `
    <div class="field mobile-cam-row">
      <div class="field-head"><span>زاوية الكاميرا</span></div>
      <div class="chip-row">
        <button class="chip" data-mobview="3d">3D</button>
        <button class="chip" data-mobview="side">جانبي</button>
        <button class="chip" data-mobview="section">${MODE_META[mode].camLabels.section}</button>
      </div>
    </div>`;

  if (mode === 'solid_slab') {
    if (activeTab === 'geometry') {
      return `
        ${rangeField(s, 'lx', 'البحر القصير lx', 'm', 2.0, 7.5, 0.2, Number(s.lx).toFixed(1))}
        ${rangeField(s, 'ly', 'البحر الطويل ly', 'm', 2.4, 9.5, 0.2, Number(s.ly).toFixed(1))}
        ${chipField(s, 'edgeCondition', 'شروط الحواف (Tables 3.13 / 3.14)', [
          { val: 'simple', label: 'بسيطة 3.13' },
          { val: 'two_adj_disc', label: 'حافتان منقطعتان' },
          { val: 'one_short_disc', label: 'قصيرة منقطعة' },
          { val: 'one_long_disc', label: 'طويلة منقطعة' },
          { val: 'interior', label: 'داخلية (4 مستمرة)' },
          { val: 'four_disc_restrained', label: 'مقيدة الزوايا' }
        ])}
        ${rangeField(s, 'h', 'سمك البلاطة h', 'mm', 100, 300, 10)}
        ${rangeField(s, 'cover', 'الغطاء الخرساني Cover', 'mm', 15, 50, 5)}
        ${chipField(s, 'exposure', 'بيئة التعرض (Table 3.3)', exposureOpts)}
        ${camMobRow}
      `;
    }
    if (activeTab === 'materials') {
      return `
        ${chipField(s, 'fcu', 'رتبة الخرسانة fcu', CONC_GRADES.map((g) => ({ val: g, label: `C${g}` })))}
        ${chipField(s, 'fy', 'الحديد fy (N/mm²)', [{ val: 460, label: '460 (T)' }, { val: 250, label: '250 (R)' }])}
        ${rangeField(s, 'gk', 'أحمال تشطيبات إضافية Gk', 'kN/m²', 0, 10, 0.5, Number(s.gk).toFixed(1))}
        ${rangeField(s, 'qk', 'الحمل الحي Qk', 'kN/m²', 1, 12, 0.5, Number(s.qk).toFixed(1))}
        <div class="field"><div class="brand-sub" dir="ltr">SW = ${r.loads.selfWeight.toFixed(2)} kN/m² | wu = ${r.loads.wu.toFixed(2)} kN/m²</div></div>
        ${bsNote}
      `;
    }
    return `
      ${chipField(s, 'shortDia', 'قطر حديد الاتجاه القصير (lx)', [8, 10, 12, 16].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rangeField(s, 'shortSpacing', 'تباعد الاتجاه القصير', 'mm', 75, 300, 25)}
      ${chipField(s, 'longDia', 'قطر حديد الاتجاه الطويل (ly)', [8, 10, 12, 16].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rangeField(s, 'longSpacing', 'تباعد الاتجاه الطويل', 'mm', 75, 300, 25)}
      ${chipField(s, 'topDia', 'قطر الحديد العلوي (الحواف المستمرة)', [8, 10, 12, 16].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rangeField(s, 'topSpacing', 'تباعد الحديد العلوي', 'mm', 75, 300, 25)}
      <div class="field">
        <div class="toggle-row">
          <span>حديد اللي بالزوايا (<span dir="ltr">Torsion Mats</span>)</span>
          <button class="switch-btn ${s.torsionProvided ? 'on' : ''}" data-toggle="torsionProvided">${s.torsionProvided ? 'مفعّل' : 'غير موفر'}</button>
        </div>
        <div class="brand-sub" style="margin-top:4px;">بطول <span dir="ltr" class="num">lx/5 = ${(r.torsionMatLengthM || s.lx / 5).toFixed(2)} m</span> وفق <span dir="ltr" class="num">Cl. 3.5.3.5</span></div>
      </div>
    `;
  }

  if (mode === 'flat_slab') {
    if (activeTab === 'geometry') {
      return `
        ${chipField(s, 'columnLocation', 'موقع العمود', [
          { val: 'internal', label: 'داخلي (Internal)' },
          { val: 'edge', label: 'طرفي (Edge)' },
          { val: 'corner', label: 'ركني (Corner)' }
        ])}
        ${rangeField(s, 'lx', 'عرض الباكية lx', 'm', 3.5, 9.0, 0.25, Number(s.lx).toFixed(1))}
        ${rangeField(s, 'ly', 'طول الباكية ly', 'm', 3.5, 9.0, 0.25, Number(s.ly).toFixed(1))}
        ${rangeField(s, 'h', 'سمك البلاطة h (أدنى 125mm)', 'mm', 125, 400, 25)}
        ${rangeField(s, 'cx', 'عرض العمود Cx', 'mm', 250, 800, 50)}
        ${rangeField(s, 'cy', 'عمق العمود Cy', 'mm', 250, 800, 50)}
        ${rangeField(s, 'cover', 'الغطاء الخرساني Cover', 'mm', 20, 50, 5)}
        ${chipField(s, 'exposure', 'بيئة التعرض (Table 3.3)', exposureOpts)}
        ${camMobRow}
      `;
    }
    if (activeTab === 'materials') {
      return `
        ${chipField(s, 'fcu', 'رتبة الخرسانة fcu', CONC_GRADES.map((g) => ({ val: g, label: `C${g}` })))}
        ${chipField(s, 'fy', 'حديد التسليح الرئيسي fy', [{ val: 460, label: '460 (T)' }, { val: 250, label: '250 (R)' }])}
        ${chipField(s, 'fyv', 'كانات القص الثاقب fyv', [{ val: 250, label: '250 (R)' }, { val: 460, label: '460 (T)' }])}
        ${rangeField(s, 'gk', 'أحمال ميتة إضافية Gk', 'kN/m²', 0, 10, 0.5, Number(s.gk).toFixed(1))}
        ${rangeField(s, 'qk', 'الحمل الحي Qk', 'kN/m²', 1, 12, 0.5, Number(s.qk).toFixed(1))}
        <div class="field"><div class="brand-sub" dir="ltr">F = ${r.loads.F_bay.toFixed(0)} kN | Veff = ${r.punching.Veff.toFixed(0)} kN (β = ${r.punching.betaMoment})</div></div>
        ${bsNote}
      `;
    }
    return `
      ${chipField(s, 'colStripDia', 'شريحة العمود — القطر (Column Strip)', [10, 12, 16, 20, 25].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rangeField(s, 'colStripSpacing', 'شريحة العمود — التباعد', 'mm', 75, 250, 25)}
      ${chipField(s, 'midStripDia', 'شريحة الوسط — القطر (Middle Strip)', [10, 12, 16, 20].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rangeField(s, 'midStripSpacing', 'شريحة الوسط — التباعد', 'mm', 100, 300, 25)}
      <div class="field" style="border-color:rgba(16,185,129,0.4);">
        <div class="toggle-row">
          <span>كانات القص الثاقب (<span dir="ltr">h ≥ 200mm</span>)</span>
          <button class="switch-btn ${s.hasPunchingLinks ? 'on' : ''}" data-toggle="hasPunchingLinks">${s.hasPunchingLinks ? 'مفعّلة' : 'مغلقة'}</button>
        </div>
        ${s.h < 200 ? '<div class="brand-sub" style="color:#fbbf24;margin-top:4px;">⚠️ Cl. 3.7.7.6: لا تُحتسب الكانات إذا كان السمك أقل من 200mm.</div>' : ''}
      </div>
      ${chipField(s, 'punchLinkDia', 'قطر كانات القص الثاقب', [8, 10, 12, 16].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rangeField(s, 'punchLinkCountPerRim', 'عدد الكانات لكل محيط', '', 6, 28, 2)}
    `;
  }

  // Staircase controls
  if (activeTab === 'geometry') {
    return `
      ${rangeField(s, 'riser', 'ارتفاع القائمة Riser (R)', 'mm', 120, 240, 5)}
      ${rangeField(s, 'going', 'عرض النائمة Going (G)', 'mm', 200, 350, 5)}
      <div class="field" style="border-color:${r.comfort.pass ? 'rgba(16,185,129,0.45)' : 'rgba(239,68,68,0.5)'};">
        <div class="field-head">
          <span>شرط الراحة (<span dir="ltr">550 ≤ 2R+G ≤ 700</span>)</span>
          <span class="field-val" dir="ltr" style="color:${r.comfort.pass ? '#6ee7b7' : '#fca5a5'};">${r.comfort.value.toFixed(0)} mm ${r.comfort.pass ? '✓' : '✗'}</span>
        </div>
        <div class="brand-sub" dir="ltr">θ = ${r.geometry.slopeDeg.toFixed(1)}° | ${r.geometry.numSteps} steps | Rise = ${r.geometry.totalRiseM.toFixed(2)} m</div>
      </div>
      ${rangeField(s, 'waist', 'سمك البلاطة المائلة (Waist)', 'mm', 100, 280, 10)}
      ${rangeField(s, 'flightLength', 'الطول الأفقي للقلبة Flight', 'm', 1.8, 4.4, 0.2, Number(s.flightLength).toFixed(1))}
      ${rangeField(s, 'landingLength', 'طول البسطة Landing', 'm', 0.9, 2.4, 0.1, Number(s.landingLength).toFixed(1))}
      ${chipField(s, 'supportType', 'الاستناد', [{ val: 'simple', label: 'بسيط' }, { val: 'continuous', label: 'مستمر' }])}
      ${rangeField(s, 'cover', 'الغطاء الخرساني Cover', 'mm', 15, 50, 5)}
      ${camMobRow}
    `;
  }
  if (activeTab === 'materials') {
    return `
      ${chipField(s, 'fcu', 'رتبة الخرسانة fcu', CONC_GRADES.map((g) => ({ val: g, label: `C${g}` })))}
      ${chipField(s, 'fy', 'الحديد fy (N/mm²)', [{ val: 460, label: '460 (T)' }, { val: 250, label: '250 (R)' }])}
      ${chipField(s, 'exposure', 'بيئة التعرض (Table 3.3)', exposureOpts)}
      ${rangeField(s, 'gkFinish', 'وزن التشطيبات والرخام Gk', 'kN/m²', 0, 5, 0.25, Number(s.gkFinish).toFixed(1))}
      ${rangeField(s, 'qk', 'الحمل الحي Qk', 'kN/m²', 1.5, 8, 0.5, Number(s.qk).toFixed(1))}
      <div class="field"><div class="brand-sub" dir="ltr">SW (flight) = ${r.loads.swFlight.toFixed(2)} kN/m² | nF = ${r.loads.nFlight.toFixed(1)} kN/m²</div></div>
      ${bsNote}
    `;
  }
  return `
    ${chipField(s, 'mainDia', 'قطر التسليح الرئيسي (Main Bars)', [10, 12, 16, 20].map((d) => ({ val: d, label: `Ø${d}` })))}
    ${rangeField(s, 'mainSpacing', 'تباعد التسليح الرئيسي', 'mm', 75, 275, 25)}
    ${chipField(s, 'secDia', 'قطر حديد التوزيع الثانوي', [8, 10, 12].map((d) => ({ val: d, label: `Ø${d}` })))}
    ${rangeField(s, 'secSpacing', 'تباعد الحديد الثانوي', 'mm', 100, 350, 25)}
    <div class="field">
      <div class="brand-sub">يُظهر النموذج ثلاثي الأبعاد <strong>تداخل المقص (Scissor Lap)</strong> عند التقاء القلبة بالبسطة لمنع تمزق الغطاء الداخلي.</div>
    </div>
  `;
}

export function renderModeReportHtml(mode, r) {
  const starsText = r.allPassed ? '★'.repeat(r.metrics.stars) + '☆'.repeat(3 - r.metrics.stars) : '—';
  const violationsHtml =
    r.violations.length > 0 || r.cover.relaxedGradeNote
      ? `<div class="violations-list">
          ${r.violations
            .map(
              (v) => `
            <div class="violation-item">
              <div class="v-clause" dir="ltr">${v.clause}</div>
              <div class="v-title">❌ ${v.title}</div>
              <div class="v-msg">${fmtBidi(v.message)}</div>
              <div class="v-fix">💡 الحل: ${fmtBidi(v.fix)}</div>
            </div>`
            )
            .join('')}
          ${r.cover.relaxedGradeNote ? `<div class="violation-item warn"><div class="v-clause">Table 3.3 Note</div><div class="v-msg">ℹ️ ${fmtBidi(r.cover.relaxedGradeNote)}</div></div>` : ''}
        </div>`
      : '';

  const banner = `
    <div class="verdict-banner ${r.allPassed ? 'pass' : 'fail'}">
      <div>
        <div class="verdict-title">${r.allPassed ? '✅ التصميم آمن ومطابق لكود BS 8110-1:1997' : '❌ التصميم غير آمن — توجد مخالفات'}</div>
        <div class="verdict-meta"><span dir="ltr">ULS = 1.4Gk + 1.6Qk | γm(steel) = 1.05 (0.95fy) | γm(shear) = 1.25</span></div>
      </div>
      <div class="score-badge">
        <div class="score-val" dir="ltr">${r.metrics.score}/100</div>
        <div class="score-lbl">${starsText}</div>
      </div>
    </div>
    ${violationsHtml}`;

  if (mode === 'solid_slab') {
    const sub = `${r.tableRef} | ${r.input.lx.toFixed(1)}×${r.input.ly.toFixed(1)} m | h = ${r.input.h} mm | C${r.input.fcu}`;
    const body = `
      ${banner}
      <div class="checks-grid">
        <div class="check-card ${r.flexX.pass && (r.isOneWay || r.flexY.pass) && r.flexTop.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>1. عزوم الانحناء (<span dir="ltr">${r.tableRef}</span>)</span>
            <span class="status-tag ${r.flexX.pass && (r.isOneWay || r.flexY.pass) && r.flexTop.pass ? 'pass' : 'fail'}">${r.flexX.pass && (r.isOneWay || r.flexY.pass) && r.flexTop.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>النوع / النسبة</span><span dir="ltr">${r.isOneWay ? 'One-Way' : 'Two-Way'} (${r.ratio.toFixed(2)})</span>
            <span>msx موجب</span><span dir="ltr">${r.moments.msxPos.toFixed(1)} kN·m/m</span>
            <span>msy موجب</span><span dir="ltr">${r.moments.msyPos.toFixed(1)} kN·m/m</span>
            <span>As,x مطلوب / موفر</span><span dir="ltr">${r.flexX.As_req_gov.toFixed(0)} / ${r.flexX.As_prov.toFixed(0)} mm²/m</span>
            <span>As,y مطلوب / موفر</span><span dir="ltr">${r.flexY.As_req_gov.toFixed(0)} / ${r.flexY.As_prov.toFixed(0)} mm²/m</span>
            <span>الوزن الكلي wu</span><span dir="ltr">${r.loads.wu.toFixed(1)} kN/m²</span>
          </div>
        </div>
        <div class="check-card ${r.shear.pass && r.torsionOk ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>2. القص واللي (<span dir="ltr">Cl. 3.5.3.5 / 3.5.5</span>)</span>
            <span class="status-tag ${r.shear.pass && r.torsionOk ? 'pass' : 'fail'}">${r.shear.pass && r.torsionOk ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>إجهاد القص v / vc</span><span dir="ltr">${r.shear.v.toFixed(2)} / ${r.shear.vc.toFixed(2)} N/mm²</span>
            <span>القص Vsx</span><span dir="ltr">${r.shear.V_kN.toFixed(1)} kN/m</span>
            <span>حديد اللي بالزوايا</span><span>${r.needsTorsionCorners ? (r.torsionOk ? 'موفر ✓' : 'مطلوب ✗') : 'غير مطلوب'}</span>
            <span>طول شبكة اللي</span><span dir="ltr">lx/5 = ${r.torsionMatLengthM.toFixed(2)} m</span>
            <span>مساحة اللي المطلوبة</span><span dir="ltr">${r.torsionReqFull.toFixed(0)} mm²/m</span>
          </div>
        </div>
        <div class="check-card ${r.deflection.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>3. الترخيم على <span dir="ltr">lx (Cl. 3.5.7)</span></span>
            <span class="status-tag ${r.deflection.pass ? 'pass' : 'fail'}">${r.deflection.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>العمق الفعال dx</span><span dir="ltr">${r.dx.toFixed(0)} mm</span>
            <span>MF_t / fs</span><span dir="ltr">${r.deflection.MF_t.toFixed(2)} / ${r.deflection.fs.toFixed(0)}</span>
            <span>المسموح (lx/d)</span><span dir="ltr">${r.deflection.allowableLd.toFixed(1)}</span>
            <span>الفعلي (lx/d)</span><span dir="ltr">${r.deflection.actualLd.toFixed(1)}</span>
          </div>
        </div>
        <div class="check-card ${r.cover.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>4. الغطاء والمتانة (<span dir="ltr">Table 3.3</span>)</span>
            <span class="status-tag ${r.cover.pass ? 'pass' : 'fail'}">${r.cover.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>بيئة التعرض</span><span>${r.cover.exposureLabelAr}</span>
            <span>الغطاء موفر / أدنى</span><span dir="ltr">${r.cover.providedCover} / ${r.cover.requiredCover} mm</span>
            <span>الخرسانة</span><span dir="ltr">C${r.input.fcu} (≥ C${r.cover.minGradeRequired})</span>
            <span>حجم الخرسانة</span><span dir="ltr">${r.metrics.concreteVolumeM3.toFixed(2)} m³</span>
          </div>
        </div>
      </div>
      <div class="diagrams-grid">
        <div class="diagram-box wide">
          <div class="diagram-title"><span>مخطط البلاطة المصمتة وحديد اللي بالزوايا</span><span dir="ltr" style="color:#e879f9;">${r.tableRef}</span></div>
          ${renderSolidSlabPlanSvg(r)}
        </div>
      </div>`;
    return { sub, body };
  }

  if (mode === 'flat_slab') {
    const sub = `${r.locLabelAr} | ${r.input.lx.toFixed(1)}×${r.input.ly.toFixed(1)} m | h = ${r.input.h} mm | Col ${r.input.cx}×${r.input.cy} mm`;
    const body = `
      ${banner}
      <div class="checks-grid">
        <div class="check-card ${r.punching.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>1. القص الثاقب (<span dir="ltr">Cl. 3.7.7</span>)</span>
            <span class="status-tag ${r.punching.pass ? 'pass' : 'fail'}">${r.punching.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>الحمل المحسّن Veff</span><span dir="ltr">${r.punching.Veff.toFixed(1)} kN (β=${r.punching.betaMoment})</span>
            <span>وجه العمود v_face / max</span><span dir="ltr">${r.punching.v_face.toFixed(2)} / ${r.punching.v_max.toFixed(2)}</span>
            <span>المحيط الحرج u1 (1.5d)</span><span dir="ltr">${r.punching.u1.toFixed(0)} mm</span>
            <span>v1 / vc (2vc)</span><span dir="ltr">${r.punching.v1.toFixed(2)} / ${r.punching.vc.toFixed(2)} (${r.punching.v1MaxWithLinks.toFixed(2)})</span>
            <span>كانات القص (h ≥ 200)</span><span dir="ltr">${r.punching.Asv_prov_perim.toFixed(0)} / ${r.punching.Asv_req_perim.toFixed(0)} mm²</span>
          </div>
        </div>
        <div class="check-card ${r.flexCol.pass && r.flexMid.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>2. شرائح العزم (<span dir="ltr">Table 3.18</span>)</span>
            <span class="status-tag ${r.flexCol.pass && r.flexMid.pass ? 'pass' : 'fail'}">${r.flexCol.pass && r.flexMid.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>شريحة العمود (75%− / 55%+)</span><span dir="ltr">${r.moments.mColPerM.toFixed(1)} kN·m/m</span>
            <span>As,col موفر / مطلوب</span><span dir="ltr">${r.flexCol.As_prov.toFixed(0)} / ${r.flexCol.As_req_gov.toFixed(0)}</span>
            <span>شريحة الوسط (25%− / 45%+)</span><span dir="ltr">${r.moments.mMidPerM.toFixed(1)} kN·m/m</span>
            <span>As,mid موفر / مطلوب</span><span dir="ltr">${r.flexMid.As_prov.toFixed(0)} / ${r.flexMid.As_req_gov.toFixed(0)}</span>
            <span>العمق الفعال d</span><span dir="ltr">${r.d.toFixed(0)} mm</span>
          </div>
        </div>
        <div class="check-card ${r.deflection.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>3. الترخيم بدون سقوط (<span dir="ltr">× 0.9</span>)</span>
            <span class="status-tag ${r.deflection.pass ? 'pass' : 'fail'}">${r.deflection.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>المسموح (L/d × 0.9)</span><span dir="ltr">${r.deflection.allowableLd.toFixed(1)}</span>
            <span>الفعلي (L/d)</span><span dir="ltr">${r.deflection.actualLd.toFixed(1)}</span>
            <span>MF_t / fs</span><span dir="ltr">${r.deflection.MF_t.toFixed(2)} / ${r.deflection.fs.toFixed(0)}</span>
          </div>
        </div>
        <div class="check-card ${r.cover.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>4. الغطاء والمتانة (<span dir="ltr">Table 3.3</span>)</span>
            <span class="status-tag ${r.cover.pass ? 'pass' : 'fail'}">${r.cover.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>بيئة التعرض</span><span>${r.cover.exposureLabelAr}</span>
            <span>الغطاء موفر / أدنى</span><span dir="ltr">${r.cover.providedCover} / ${r.cover.requiredCover} mm</span>
            <span>حجم الخرسانة</span><span dir="ltr">${r.metrics.concreteVolumeM3.toFixed(2)} m³</span>
          </div>
        </div>
      </div>
      <div class="diagrams-grid">
        <div class="diagram-box wide">
          <div class="diagram-title"><span>شرائح العزم ومحيط القص الثاقب 1.5d</span><span dir="ltr" style="color:${r.punching.pass ? '#34d399' : '#f87171'};">u1 = ${r.punching.u1.toFixed(0)} mm</span></div>
          ${renderFlatSlabPlanSvg(r)}
        </div>
      </div>`;
    return { sub, body };
  }

  // Staircase report
  const sub = `R = ${r.input.riser} mm | G = ${r.input.going} mm | Waist = ${r.input.waist} mm | L = ${r.geometry.L_total.toFixed(1)} m`;
  const body = `
    ${banner}
    <div class="checks-grid">
      <div class="check-card ${r.comfort.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>1. الراحة والوزن على المائل</span>
          <span class="status-tag ${r.comfort.pass ? 'pass' : 'fail'}">${r.comfort.pass ? 'مريح' : 'مخالف'}</span>
        </div>
        <div class="check-kv">
          <span>قاعدة الراحة 2R+G</span><span dir="ltr">${r.comfort.value.toFixed(0)} mm (550–700)</span>
          <span>زاوية الميل θ</span><span dir="ltr">${r.geometry.slopeDeg.toFixed(1)}°</span>
          <span>الوزن الذاتي (القلبة)</span><span dir="ltr">${r.loads.swFlight.toFixed(2)} kN/m²</span>
          <span>الحمل التصميمي nF / nL</span><span dir="ltr">${r.loads.nFlight.toFixed(1)} / ${r.loads.nLanding.toFixed(1)} kN/m²</span>
        </div>
      </div>
      <div class="check-card ${r.flexure.pass && r.secondary.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>2. الانحناء والتسليح (<span dir="ltr">0.95fy</span>)</span>
          <span class="status-tag ${r.flexure.pass && r.secondary.pass ? 'pass' : 'fail'}">${r.flexure.pass && r.secondary.pass ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>العزم التصميمي M</span><span dir="ltr">${r.analysis.M_design.toFixed(1)} kN·m/m</span>
          <span>مقاومة المقطع M_cap</span><span dir="ltr">${r.flexure.M_cap_kNmPerM.toFixed(1)} kN·m/m</span>
          <span>رئيسي مطلوب / موفر</span><span dir="ltr">${r.flexure.As_req_gov.toFixed(0)} / ${r.flexure.As_prov.toFixed(0)} mm²/m</span>
          <span>ثانوي مطلوب / موفر</span><span dir="ltr">${r.secondary.As_sec_min.toFixed(0)} / ${r.secondary.As_sec_prov.toFixed(0)} mm²/m</span>
        </div>
      </div>
      <div class="check-card ${r.shear.pass && r.deflection.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>3. القص والترخيم (<span dir="ltr">Cl. 3.10</span>)</span>
          <span class="status-tag ${r.shear.pass && r.deflection.pass ? 'pass' : 'fail'}">${r.shear.pass && r.deflection.pass ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>أقصى قص V_max</span><span dir="ltr">${r.analysis.V_max.toFixed(1)} kN/m</span>
          <span>إجهاد v / vc</span><span dir="ltr">${r.shear.v.toFixed(2)} / ${r.shear.vc.toFixed(2)} N/mm²</span>
          <span>الترخيم فعلي / مسموح</span><span dir="ltr">${r.deflection.actualLd.toFixed(1)} / ${r.deflection.allowableLd.toFixed(1)}</span>
          <span>العمق الفعال d</span><span dir="ltr">${r.d.toFixed(0)} mm</span>
        </div>
      </div>
      <div class="check-card ${r.cover.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>4. الغطاء والمتانة (<span dir="ltr">Table 3.3</span>)</span>
          <span class="status-tag ${r.cover.pass ? 'pass' : 'fail'}">${r.cover.pass ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>الغطاء موفر / أدنى</span><span dir="ltr">${r.cover.providedCover} / ${r.cover.requiredCover} mm</span>
          <span>رتبة الخرسانة</span><span dir="ltr">C${r.input.fcu}</span>
          <span>حجم الخرسانة</span><span dir="ltr">${r.metrics.concreteVolumeM3.toFixed(2)} m³</span>
        </div>
      </div>
    </div>
    <div class="diagrams-grid">
      <div class="diagram-box wide">
        <div class="diagram-title"><span>مقطع الدرج الخرساني وتداخل المقص (Scissor Detail)</span><span dir="ltr" style="color:#e879f9;">θ = ${r.geometry.slopeDeg.toFixed(1)}°</span></div>
        ${renderStairProfileSvg(r)}
      </div>
    </div>`;
  return { sub, body };
}
