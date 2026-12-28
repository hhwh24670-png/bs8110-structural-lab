import {
  renderColumnInteractionSvg,
  renderPadFoundationSvg
} from './Diagrams.js';
import { fmtBidi } from './ModeViews.js';

const CONC_GRADES = [25, 30, 35, 40, 45, 50];
const EXPOSURES = ['Mild', 'Moderate', 'Severe'];

function rField(s, key, label, unit, min, max, step, display = null) {
  return `
    <div class="field">
      <div class="field-head">
        <span>${label}</span>
        <span class="field-val" dir="ltr">${display ?? s[key]}${unit ? ' ' + unit : ''}</span>
      </div>
      <input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}" />
    </div>`;
}

function cField(s, key, label, options) {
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

export function getPhase3RangeUnit(key) {
  if (['L', 'B', 'lo'].includes(key)) return { unit: 'm', fixed: 1 };
  if (['N_kN', 'gk', 'qk'].includes(key)) return { unit: 'kN', fixed: 0 };
  if (key === 'M_kNm') return { unit: 'kN·m', fixed: 0 };
  if (key === 'qa') return { unit: 'kN/m²', fixed: 0 };
  if (key === 'barCount') return { unit: 'bars', fixed: 0 };
  if (key === 'truckWeightKN') return { unit: 'kN', fixed: 0 };
  return { unit: 'mm', fixed: 0 };
}

export function getPhase3Metrics(mode, r, lastOutcome, trussSum) {
  if (mode === 'column') {
    return [
      { lbl: r.isSlender ? 'Slender' : 'Short', val: `λ=${r.slendernessMax.toFixed(1)}`, status: r.isUnstable ? 'bad' : '' },
      { lbl: 'le', val: `${r.leM.toFixed(2)} m` },
      { lbl: 'Mtot', val: `${r.M_total_kNm.toFixed(0)} kN·m`, status: lastOutcome ? (r.momentOk ? 'ok' : 'bad') : '' },
      { lbl: 'N/Nuz', val: `${r.input.N_kN.toFixed(0)}/${r.Nuz_kN.toFixed(0)}`, status: lastOutcome ? (r.axialOk ? 'ok' : 'bad') : '' },
      { lbl: 'ρ', val: `${r.rhoPct.toFixed(2)}%`, status: r.steelRatioOk ? 'ok' : 'bad' }
    ];
  }
  if (mode === 'pad_foundation') {
    return [
      { lbl: 'p/qa', val: `${r.loads.p_sls.toFixed(0)}/${r.input.qa}`, status: lastOutcome ? (r.soilOk ? 'ok' : 'bad') : '' },
      { lbl: '1.0d v', val: `${Math.max(r.beamShear.vx, r.beamShear.vy).toFixed(2)}`, status: lastOutcome ? (r.beamShear.pass ? 'ok' : 'bad') : '' },
      { lbl: '1.5d v1', val: `${r.punching.v1.toFixed(2)}/${r.punching.vcAvg.toFixed(2)}`, status: lastOutcome ? (r.punching.pass ? 'ok' : 'bad') : '' },
      { lbl: 'Cover', val: `${r.input.cover}/${r.cover.requiredCover} mm`, status: r.cover.pass ? 'ok' : 'bad' }
    ];
  }
  if (mode === 'truss_bridge' && trussSum) {
    return [
      { lbl: 'Truck', val: `${trussSum.truckWeightKN} kN` },
      { lbl: 'Util', val: `${trussSum.maxUtilPct}%`, status: trussSum.simState === 'collapsed' || !trussSum.allSafe ? 'bad' : 'ok' },
      { lbl: 'Nodes', val: `${trussSum.nodeCount}` },
      { lbl: 'Members', val: `${trussSum.memberCount}` },
      { lbl: 'State', val: trussSum.simState === 'collapsed' ? 'انهيار' : trussSum.simState === 'passed' ? 'نجح ✓' : trussSum.simState === 'running' ? 'يعبر...' : trussSum.stable ? 'مستقر' : 'غير مستقر', status: trussSum.simState === 'collapsed' || !trussSum.stable ? 'bad' : trussSum.simState === 'passed' ? 'ok' : '' }
    ];
  }
  return [];
}

export function renderPhase3ControlsHtml(mode, activeTab, s, r, trussSum) {
  const exposureOpts = EXPOSURES.map((e) => ({
    val: e,
    label: e === 'Mild' ? 'Mild خفيفة' : e === 'Moderate' ? 'Moderate متوسطة' : 'Severe قاسية'
  }));

  if (mode === 'column') {
    if (activeTab === 'geometry') {
      return `
        ${cField(s, 'isBraced', 'نظام التثبيت الجانبي', [
          { val: true, label: 'مقيد (Braced — 3.19)' },
          { val: false, label: 'غير مقيد (Unbraced — 3.20)' }
        ])}
        ${rField(s, 'b', 'عرض العمود b', 'mm', 200, 800, 25)}
        ${rField(s, 'h', 'عمق العمود h (مستوى العزم)', 'mm', 200, 900, 25)}
        ${rField(s, 'lo', 'الارتفاع الصافي lo', 'm', 2.2, 8.5, 0.2, Number(s.lo).toFixed(1))}
        ${cField(s, 'topEnd', 'شرط النهاية العلوية', [
          { val: 1, label: '1 ثابت' }, { val: 2, label: '2 جزئي' }, { val: 3, label: '3 مفصلي' },
          ...(s.isBraced ? [] : [{ val: 4, label: '4 حر' }])
        ])}
        ${cField(s, 'bottomEnd', 'شرط النهاية السفلية', [
          { val: 1, label: '1 ثابت' }, { val: 2, label: '2 جزئي' }, { val: 3, label: '3 مفصلي' }
        ])}
        ${rField(s, 'cover', 'الغطاء الخرساني Cover', 'mm', 20, 60, 5)}
        ${cField(s, 'exposure', 'بيئة التعرض (Table 3.3)', exposureOpts)}
      `;
    }
    if (activeTab === 'materials') {
      return `
        ${cField(s, 'fcu', 'رتبة الخرسانة fcu', CONC_GRADES.map((g) => ({ val: g, label: `C${g}` })))}
        ${cField(s, 'fy', 'الحديد fy (N/mm²)', [{ val: 460, label: '460 (T)' }, { val: 250, label: '250 (R)' }])}
        ${rField(s, 'N_kN', 'الحمل المحوري التصميمي N', 'kN', 100, 3600, 50)}
        ${rField(s, 'M_kNm', 'العزم الابتدائي M', 'kN·m', 0, 500, 10)}
        <div class="field"><div class="brand-sub" dir="ltr">β = ${r.beta.toFixed(2)} | le = ${r.leM.toFixed(2)} m | emin = ${r.eminMm.toFixed(1)} mm<br/>Madd = ${r.M_add_kNm.toFixed(1)} kN·m | Nuz = ${r.Nuz_kN.toFixed(0)} kN</div></div>
      `;
    }
    return `
      ${rField(s, 'barCount', 'عدد الأسياخ الرأسية (زوجي)', 'bars', 4, 16, 2)}
      ${cField(s, 'barDia', 'قطر الأسياخ الرأسية', [12, 16, 20, 25, 32].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${cField(s, 'linkDia', 'قطر الكانات', [6, 8, 10, 12].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rField(s, 'linkSpacing', 'تباعد الكانات', 'mm', 75, 350, 25)}
      <div class="field"><div class="brand-sub" dir="ltr">Asc = ${r.Asc.toFixed(0)} mm² | ρ = ${r.rhoPct.toFixed(2)}% (0.4%–6.0%)</div></div>
    `;
  }

  if (mode === 'pad_foundation') {
    if (activeTab === 'geometry') {
      return `
        ${rField(s, 'L', 'طول القاعدة L', 'm', 1.2, 5.0, 0.2, Number(s.L).toFixed(1))}
        ${rField(s, 'B', 'عرض القاعدة B', 'm', 1.2, 5.0, 0.2, Number(s.B).toFixed(1))}
        ${rField(s, 'h', 'سمك القاعدة h', 'mm', 250, 1000, 25)}
        ${rField(s, 'cx', 'عرض العمود Cx', 'mm', 250, 800, 50)}
        ${rField(s, 'cy', 'عمق العمود Cy', 'mm', 250, 800, 50)}
        <div class="field" style="border-color:${r.cover.pass ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.6)'};">
          <div class="toggle-row">
            <span>خرسانة نظافة (<span dir="ltr">Blinding</span>)</span>
            <button class="switch-btn ${s.hasBlinding ? 'on' : ''}" data-toggle="hasBlinding">${s.hasBlinding ? 'موجودة <span dir="ltr">(≥40mm)</span>' : 'تربة مباشرة <span dir="ltr">(≥75mm)</span>'}</button>
          </div>
        </div>
        ${rField(s, 'cover', 'الغطاء الخرساني Cover', 'mm', 25, 95, 5)}
        ${cField(s, 'exposure', 'بيئة التعرض (Table 3.3)', exposureOpts)}
      `;
    }
    if (activeTab === 'materials') {
      return `
        ${cField(s, 'fcu', 'رتبة الخرسانة fcu', CONC_GRADES.map((g) => ({ val: g, label: `C${g}` })))}
        ${cField(s, 'fy', 'الحديد fy (N/mm²)', [{ val: 460, label: '460 (T)' }, { val: 250, label: '250 (R)' }])}
        ${rField(s, 'gk', 'حمل العمود الميت Gk', 'kN', 100, 2200, 50)}
        ${rField(s, 'qk', 'حمل العمود الحي Qk', 'kN', 50, 1500, 50)}
        ${rField(s, 'qa', 'قدرة تحمل التربة المسموحة qa', 'kN/m²', 75, 450, 25)}
        <div class="field"><div class="brand-sub" dir="ltr">p_sls = ${r.loads.p_sls.toFixed(1)} kN/m² | N_uls = ${r.loads.N_uls.toFixed(0)} kN</div></div>
      `;
    }
    return `
      ${cField(s, 'barDiaX', 'قطر شبكة التسليح X', [12, 16, 20, 25].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rField(s, 'barSpacingX', 'تباعد الاتجاه X', 'mm', 75, 275, 25)}
      ${cField(s, 'barDiaY', 'قطر شبكة التسليح Y', [12, 16, 20, 25].map((d) => ({ val: d, label: `Ø${d}` })))}
      ${rField(s, 'barSpacingY', 'تباعد الاتجاه Y', 'mm', 75, 275, 25)}
      <div class="field"><div class="brand-sub" dir="ltr">d_avg = ${r.d.avg.toFixed(0)} mm | 1.0d vx=${r.beamShear.vx.toFixed(2)} | 1.5d v1=${r.punching.v1.toFixed(2)}</div></div>
    `;
  }

  // Truss Bridge Editor Panel
  const tool = trussSum?.editTool || 'view';
  const w = trussSum?.truckWeightKN ?? s.truckWeightKN ?? 180;
  return `
    <div class="field" style="border-color:rgba(56,189,248,0.45);">
      <div class="field-head"><span>أدوات لمس الجسر (Edit Tools)</span></div>
      <div class="chip-row">
        <button class="chip ${tool === 'view' ? 'active' : ''}" data-trusstool="view">👁️ تحريك/فحص</button>
        <button class="chip ${tool === 'add_node' ? 'active' : ''}" data-trusstool="add_node">➕ عقدة</button>
        <button class="chip ${tool === 'add_member' ? 'active' : ''}" data-trusstool="add_member">📏 عنصر</button>
        <button class="chip ${tool === 'delete' ? 'active' : ''}" data-trusstool="delete">🗑️ حذف</button>
        <button class="chip ${tool === 'support' ? 'active' : ''}" data-trusstool="support">🔺 مسند</button>
      </div>
      <div class="brand-sub" style="margin-top:6px;">
        ${tool === 'add_node' ? 'المس شبكة المثلثات لإضافة عقدة جديدة.' : tool === 'add_member' ? 'المس عقدتين لربطهما بعنصر معدني.' : tool === 'delete' ? 'المس أي عنصر أو عقدة لحذفها.' : tool === 'support' ? 'المس عقدة للتبديل بين Pin / Roller / حر.' : 'المس أي عنصر لعرض قوة الشد (أحمر) أو الضغط (أخضر).'}
      </div>
    </div>

    <div class="field" style="border-color:rgba(245,158,11,0.45);">
      <div class="field-head">
        <span>وزن الشاحنة (Truck Load)</span>
        <span class="field-val" dir="ltr">${w} kN</span>
      </div>
      <input type="range" data-trussweight="1" min="40" max="460" step="10" value="${w}" />
    </div>

    <div class="field">
      <div class="chip-row">
        <button class="btn-check" style="width:100%;justify-content:center;min-height:40px;" data-trussact="run">🚚 اختبار التحميل (Run Test)</button>
        <button class="chip" style="width:100%;min-height:36px;" data-trussact="reset">🔄 إعادة ضبط الجسر</button>
      </div>
    </div>

    <div class="field">
      <div class="brand-sub" style="line-height:1.6;">
        <span style="color:#34d399;">■</span> أخضر: ضغط (Compression) &nbsp;
        <span style="color:#f87171;">■</span> أحمر: شد (Tension)
        <br/>
        <span style="color:#facc15;">■</span> وميض أصفر: قرب الانهيار <span dir="ltr">(≥ 80%) → cannon-es</span>
        ${trussSum && !trussSum.stable ? `<div style="color:#fca5a5;margin-top:4px;font-weight:700;">⚠️ ${trussSum.reason}</div>` : ''}
      </div>
    </div>
  `;
}

export function renderPhase3ReportHtml(mode, r) {
  const starsText = r.allPassed ? '★'.repeat(r.metrics.stars) + '☆'.repeat(3 - r.metrics.stars) : '—';
  const violationsHtml =
    r.violations?.length > 0
      ? `<div class="violations-list">${r.violations
          .map(
            (v) => `
          <div class="violation-item">
            <div class="v-clause" dir="ltr">${v.clause}</div>
            <div class="v-title">❌ ${v.title}</div>
            <div class="v-msg">${fmtBidi(v.message)}</div>
            <div class="v-fix">💡 الحل: ${fmtBidi(v.fix)}</div>
          </div>`
          )
          .join('')}</div>`
      : '';

  const banner = `
    <div class="verdict-banner ${r.allPassed ? 'pass' : 'fail'}">
      <div>
        <div class="verdict-title">${r.allPassed ? '✅ التصميم آمن ومطابق لكود BS 8110-1:1997' : '❌ التصميم غير آمن — توجد مخالفات'}</div>
        <div class="verdict-meta"><span dir="ltr">γm (steel) = 1.05 → 0.95fy | γm (concrete) = 1.50 | γm (shear) = 1.25</span></div>
      </div>
      <div class="score-badge">
        <div class="score-val" dir="ltr">${r.metrics.score}/100</div>
        <div class="score-lbl">${starsText}</div>
      </div>
    </div>
    ${violationsHtml}`;

  if (mode === 'column') {
    const sub = `${r.tableRef} | ${r.input.b}×${r.input.h} mm | lo = ${r.input.lo.toFixed(1)} m | ${r.isSlender ? 'Slender' : 'Short'}`;
    const body = `
      ${banner}
      <div class="checks-grid">
        <div class="check-card ${r.isUnstable || !r.loLimitOk ? 'fail' : 'pass'}">
          <div class="check-card-head">
            <span>1. التصنيف والنحافة — <span dir="ltr">${r.tableRef}</span></span>
            <span class="status-tag ${r.isUnstable ? 'fail' : 'pass'}">${r.isSlender ? 'نحيف' : 'قصير'}</span>
          </div>
          <div class="check-kv">
            <span>معامل الطول الفعال β</span><span dir="ltr">${r.beta.toFixed(2)}</span>
            <span>الطول الفعال le</span><span dir="ltr">${r.leM.toFixed(2)} m</span>
            <span>نسبة النحافة le/b (الحد)</span><span dir="ltr">${r.slendernessMax.toFixed(1)} (${r.slendernessLimit})</span>
            <span>اللامركزية الدنيا emin</span><span dir="ltr">${r.eminMm.toFixed(1)} mm</span>
          </div>
        </div>
        <div class="check-card ${r.axialOk && r.momentOk ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>2. السعة والعزم الإضافي (<span dir="ltr">Table 3.21</span>)</span>
            <span class="status-tag ${r.axialOk && r.momentOk ? 'pass' : 'fail'}">${r.axialOk && r.momentOk ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>السعة القصوى Nuz</span><span dir="ltr">${r.Nuz_kN.toFixed(0)} kN</span>
            <span>الحمل المحوري N</span><span dir="ltr">${r.input.N_kN.toFixed(0)} kN</span>
            <span>معامل βa / au</span><span dir="ltr">${r.betaA.toFixed(3)} / ${r.auMm.toFixed(1)} mm</span>
            <span>العزم الإضافي Madd</span><span dir="ltr">${r.M_add_kNm.toFixed(1)} kN·m</span>
            <span>العزم الكلي / المقاومة</span><span dir="ltr">${r.M_total_kNm.toFixed(1)} / ${r.M_cap_at_N.toFixed(1)} kN·m</span>
          </div>
        </div>
        <div class="check-card ${r.steelRatioOk && r.links.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>3. التسليح والكانات (<span dir="ltr">0.4%–6%</span>)</span>
            <span class="status-tag ${r.steelRatioOk && r.links.pass ? 'pass' : 'fail'}">${r.steelRatioOk && r.links.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>المساحة Asc / النسبة ρ</span><span dir="ltr">${r.Asc.toFixed(0)} mm² (${r.rhoPct.toFixed(2)}%)</span>
            <span>كانات (الحد الأدنى/التباعد)</span><span dir="ltr">Ø${r.input.linkDia} @ ${r.input.linkSpacing} (≤${Math.floor(r.links.maxLinkSpacing)})</span>
          </div>
        </div>
        <div class="check-card ${r.cover.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>4. الغطاء والمتانة (<span dir="ltr">Table 3.3</span>)</span>
            <span class="status-tag ${r.cover.pass ? 'pass' : 'fail'}">${r.cover.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>الغطاء موفر / أدنى</span><span dir="ltr">${r.cover.providedCover} / ${r.cover.requiredCover} mm</span>
            <span>الخرسانة / حجمها</span><span dir="ltr">C${r.input.fcu} (${r.metrics.concreteVolumeM3.toFixed(2)} m³)</span>
          </div>
        </div>
      </div>
      <div class="diagrams-grid">
        <div class="diagram-box wide">
          <div class="diagram-title"><span>منحنى التفاعل (P–M Interaction Envelope)</span><span dir="ltr" style="color:#38bdf8;">0.45fcu / 0.95fy</span></div>
          ${renderColumnInteractionSvg(r)}
        </div>
      </div>`;
    return { sub, body };
  }

  // Pad Foundation report
  const sub = `${r.input.L.toFixed(1)}×${r.input.B.toFixed(1)}×${r.input.h} mm | qa = ${r.input.qa} kN/m² | ${r.input.hasBlinding ? 'Blinding' : 'Direct Soil'}`;
  const body = `
    ${banner}
    <div class="checks-grid">
      <div class="check-card ${r.soilOk ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>1. إجهاد التربة التشغيلي (<span dir="ltr">SLS</span>)</span>
          <span class="status-tag ${r.soilOk ? 'pass' : 'fail'}">${r.soilOk ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>(Gk+Qk) / (L×B)</span><span dir="ltr">${r.loads.p_sls.toFixed(1)} kN/m²</span>
          <span>مع الوزن الذاتي للقاعدة</span><span dir="ltr">${r.loads.p_sls_withSW.toFixed(1)} kN/m²</span>
          <span>تحمل التربة المسموح qa</span><span dir="ltr">${r.input.qa.toFixed(0)} kN/m²</span>
        </div>
      </div>
      <div class="check-card ${r.flexX.pass && r.flexY.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>2. الانحناء عند وجه العمود (<span dir="ltr">0.95fy</span>)</span>
          <span class="status-tag ${r.flexX.pass && r.flexY.pass ? 'pass' : 'fail'}">${r.flexX.pass && r.flexY.pass ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>العزم mx / my</span><span dir="ltr">${r.moments.mxPerM.toFixed(1)} / ${r.moments.myPerM.toFixed(1)} kN·m/m</span>
          <span>As,x موفر / مطلوب</span><span dir="ltr">${r.flexX.As_prov.toFixed(0)} / ${r.flexX.As_req_gov.toFixed(0)} mm²/m</span>
          <span>As,y موفر / مطلوب</span><span dir="ltr">${r.flexY.As_prov.toFixed(0)} / ${r.flexY.As_req_gov.toFixed(0)} mm²/m</span>
        </div>
      </div>
      <div class="check-card ${r.beamShear.pass && r.punching.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>3. القص (1.0d) والثاقب (1.5d)</span>
          <span class="status-tag ${r.beamShear.pass && r.punching.pass ? 'pass' : 'fail'}">${r.beamShear.pass && r.punching.pass ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>قص 1.0d vx / vcx</span><span dir="ltr">${r.beamShear.vx.toFixed(2)} / ${r.beamShear.vcx.toFixed(2)}</span>
          <span>وجه العمود v_face / max</span><span dir="ltr">${r.punching.v_face.toFixed(2)} / ${r.punching.v_max.toFixed(2)}</span>
          <span>محيط 1.5d v1 / vc</span><span dir="ltr">${r.punching.v1.toFixed(2)} / ${r.punching.vcAvg.toFixed(2)}</span>
        </div>
      </div>
      <div class="check-card ${r.cover.pass ? 'pass' : 'fail'}">
        <div class="check-card-head">
          <span>4. الغطاء الخرساني (<span dir="ltr">Cl. 3.3.1.4</span>)</span>
          <span class="status-tag ${r.cover.pass ? 'pass' : 'fail'}">${r.cover.pass ? 'ناجح' : 'فشل'}</span>
        </div>
        <div class="check-kv">
          <span>الحالة</span><span>${r.input.hasBlinding ? 'فوق نظافة Blinding' : 'مباشرة على التربة'}</span>
          <span>الغطاء موفر / المطلوب</span><span dir="ltr">${r.cover.providedCover} / ${r.cover.requiredCover} mm</span>
          <span>الرتبة / الأدنى</span><span dir="ltr">C${r.input.fcu} / C${r.cover.minGradeRequired}</span>
          <span>حجم الخرسانة</span><span dir="ltr">${r.metrics.concreteVolumeM3.toFixed(2)} m³</span>
        </div>
      </div>
    </div>
    <div class="diagrams-grid">
      <div class="diagram-box wide">
        <div class="diagram-title"><span>مقطع القاعدة ومستويات القص الحرجة</span><span dir="ltr" style="color:#fbbf24;">1.0d & 1.5d</span></div>
        ${renderPadFoundationSvg(r)}
      </div>
    </div>`;
  return { sub, body };
}
