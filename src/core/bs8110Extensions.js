/**
 * BS 8110-1:1997 Extended Structural Modules (re-exported by bs8110Engine.js):
 *  - Solid Slabs (Section 3.5: Tables 3.12, 3.13, 3.14, 3.15, 3.16 & Cl. 3.5.7)
 *  - Flat Slabs & Punching Shear (Section 3.7: Table 3.18, Cl. 3.7.6.2, Cl. 3.7.7)
 *  - Staircases (Section 3.10: Comfort 2R+G, sloped self-weight, bending, shear, deflection)
 *
 * Strictly enforces BS 8110-1:1997 partial factors:
 *  - Table 2.1: 1.4Gk + 1.6Qk (max), 1.0Gk (min)
 *  - Table 2.2: γm steel = 1.05 -> 0.95fy, concrete = 1.50, shear = 1.25
 */

import {
  BS8110_CONSTANTS,
  barArea,
  checkCover,
  checkDeflection
} from './bs8110Engine.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerpTable(ratio, xs, ys) {
  if (ratio <= xs[0]) return ys[0];
  if (ratio >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (ratio >= xs[i] && ratio <= xs[i + 1]) {
      const t = (ratio - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] + t * (ys[i + 1] - ys[i]);
    }
  }
  return ys[ys.length - 1];
}

export function barAreaPerMeter(diaMm, spacingMm) {
  if (!diaMm || !spacingMm || spacingMm <= 0) return 0;
  return barArea(diaMm) * (1000 / spacingMm);
}

/**
 * Shared flexural calculation for a 1000 mm wide slab/stair strip (Cl. 3.4.4.4, γm = 1.05 -> 0.95fy).
 */
function slabFlexureStrip(M_kNmPerM, b, h, d, fcu, fy, As_prov, minRatio) {
  const M = Math.max(0, M_kNmPerM) * 1e6;
  const fyd = BS8110_CONSTANTS.STEEL_DESIGN_FACTOR * fy; // 0.95fy
  const K = d > 0 ? M / (b * d * d * fcu) : Infinity;
  const K_prime = BS8110_CONSTANTS.K_PRIME; // 0.156
  const Kc = Math.min(K, K_prime);
  const z = Math.min(
    BS8110_CONSTANTS.MAX_Z_FACTOR * d,
    d * (0.5 + Math.sqrt(Math.max(0, 0.25 - Kc / 0.9)))
  );
  const As_req = M > 0 && z > 0 ? M / (fyd * z) : 0;
  const As_min = minRatio * b * h;
  const reqFinal = Math.max(As_req, As_min);

  // Moment capacity of provided steel per m strip
  const x_bal = (d - d * (0.5 + Math.sqrt(0.25 - K_prime / 0.9))) / 0.45;
  const T = fyd * As_prov;
  const x = clamp(T / (0.405 * fcu * b), 0, x_bal);
  const M_cap_kNmPerM = (0.405 * fcu * b * x * (d - 0.45 * x)) / 1e6;

  return {
    M_kNmPerM,
    M_cap_kNmPerM,
    K,
    K_prime,
    z,
    As_req,
    As_min,
    As_req_gov: reqFinal,
    As_prov,
    singlyOk: K <= K_prime,
    steelOk: As_prov + 0.5 >= reqFinal,
    pass: K <= K_prime && As_prov + 0.5 >= reqFinal && M_kNmPerM <= M_cap_kNmPerM + 0.05,
    utilization: M_cap_kNmPerM > 0 ? M_kNmPerM / M_cap_kNmPerM : Infinity
  };
}

/**
 * Shared concrete shear stress vc per Table 3.8 (γm = 1.25).
 */
export function computeVcTable38(As_prov_mm2, bv, d, fcu) {
  const rho = clamp((100 * As_prov_mm2) / Math.max(1, bv * d), 0.15, 3.0);
  const depthTerm = Math.max(400 / Math.max(1, d), 1.0);
  const fcuTerm = Math.min(fcu, 40) / 25;
  return (
    ((0.79 * Math.cbrt(rho) * Math.pow(depthTerm, 0.25)) / BS8110_CONSTANTS.GAMMA_M_SHEAR) *
    Math.cbrt(fcuTerm)
  );
}

// BS 8110-1:1997 Tables 3.13, 3.14 & 3.15
const LY_LX_AXIS = [1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2.0];

export const BS8110_SLAB_TABLES = Object.freeze({
  LY_LX_AXIS,
  // Table 3.13: Two-way simply supported (no corners held down)
  TABLE_3_13: Object.freeze({
    asx: [0.062, 0.074, 0.084, 0.093, 0.099, 0.104, 0.113, 0.118],
    asy: [0.062, 0.061, 0.059, 0.055, 0.051, 0.046, 0.037, 0.029]
  }),
  // Table 3.14: Restrained rectangular panels (with corner torsion reinforcement)
  TABLE_3_14: Object.freeze({
    interior: {
      labelAr: 'لوحة داخلية (4 حواف مستمرة)',
      negX: [0.031, 0.037, 0.042, 0.046, 0.050, 0.053, 0.059, 0.063],
      posX: [0.024, 0.028, 0.032, 0.035, 0.037, 0.040, 0.044, 0.048],
      negY: 0.032,
      posY: 0.024,
      shearX: [0.33, 0.36, 0.39, 0.41, 0.43, 0.45, 0.48, 0.50],
      shearY: 0.33,
      discEdges: { top: false, bottom: false, left: false, right: false }
    },
    one_short_disc: {
      labelAr: 'حافة قصيرة غير مستمرة',
      negX: [0.039, 0.044, 0.048, 0.052, 0.055, 0.058, 0.063, 0.067],
      posX: [0.029, 0.033, 0.036, 0.039, 0.041, 0.043, 0.047, 0.050],
      negY: 0.037,
      posY: 0.028,
      shearX: [0.36, 0.39, 0.42, 0.44, 0.45, 0.47, 0.50, 0.52],
      shearY: 0.36,
      discEdges: { top: true, bottom: false, left: false, right: false }
    },
    one_long_disc: {
      labelAr: 'حافة طويلة غير مستمرة',
      negX: [0.039, 0.049, 0.056, 0.062, 0.068, 0.073, 0.082, 0.089],
      posX: [0.030, 0.036, 0.042, 0.047, 0.051, 0.055, 0.062, 0.067],
      negY: 0.037,
      posY: 0.028,
      shearX: [0.36, 0.40, 0.44, 0.47, 0.49, 0.51, 0.55, 0.59],
      shearY: 0.36,
      discEdges: { top: false, bottom: false, left: true, right: false }
    },
    two_adj_disc: {
      labelAr: 'حافتان متجاورتان غير مستمرتين',
      negX: [0.047, 0.056, 0.063, 0.069, 0.074, 0.078, 0.087, 0.093],
      posX: [0.036, 0.042, 0.047, 0.051, 0.055, 0.059, 0.065, 0.070],
      negY: 0.045,
      posY: 0.034,
      shearX: [0.40, 0.44, 0.47, 0.50, 0.52, 0.54, 0.57, 0.60],
      shearY: 0.40,
      discEdges: { top: true, bottom: false, left: true, right: false }
    },
    four_disc_restrained: {
      labelAr: 'مقيدة الزوايا (4 حواف غير مستمرة)',
      negX: [0, 0, 0, 0, 0, 0, 0, 0],
      posX: [0.055, 0.065, 0.074, 0.081, 0.087, 0.092, 0.103, 0.111],
      negY: 0,
      posY: 0.056,
      shearX: [0.33, 0.36, 0.39, 0.41, 0.43, 0.45, 0.48, 0.50],
      shearY: 0.33,
      discEdges: { top: true, bottom: true, left: true, right: true }
    }
  }),
  // Table 3.18: Flat slab moment apportionment
  TABLE_3_18: Object.freeze({
    negColumnStrip: 0.75,
    negMiddleStrip: 0.25,
    posColumnStrip: 0.55,
    posMiddleStrip: 0.45
  })
});

/**
 * 1. Solid Slab Design & Verification (BS 8110-1:1997 Section 3.5)
 */
export function evaluateSolidSlabDesign(rawInput) {
  let lx = clamp(Number(rawInput.lx) || 4.0, 1.5, 9.0);
  let ly = clamp(Number(rawInput.ly) || 5.0, 1.5, 12.0);
  if (lx > ly) {
    const tmp = lx; lx = ly; ly = tmp;
  }

  const input = {
    lx,
    ly,
    edgeCondition: rawInput.edgeCondition || 'two_adj_disc', // 'simple' | Table 3.14 keys
    h: clamp(Number(rawInput.h) || 150, 100, 350),
    cover: clamp(Number(rawInput.cover) || 20, 15, 60),
    exposure: rawInput.exposure || 'Mild',
    fcu: clamp(Number(rawInput.fcu) || 30, 25, 50),
    fy: Number(rawInput.fy) === 250 ? 250 : 460,
    gk: Math.max(0, Number(rawInput.gk ?? 2.0)), // Finishes/partitions (kN/m²)
    qk: Math.max(0, Number(rawInput.qk ?? 3.0)), // Live load (kN/m²)
    shortDia: clamp(Number(rawInput.shortDia) || 10, 6, 20),
    shortSpacing: clamp(Number(rawInput.shortSpacing) || 175, 75, 350),
    longDia: clamp(Number(rawInput.longDia) || 10, 6, 20),
    longSpacing: clamp(Number(rawInput.longSpacing) || 200, 75, 350),
    topDia: clamp(Number(rawInput.topDia) || 10, 6, 20),
    topSpacing: clamp(Number(rawInput.topSpacing) || 200, 75, 350),
    torsionProvided: rawInput.torsionProvided !== false
  };

  const ratio = input.ly / input.lx;
  const isOneWay = ratio > 2.0;
  const isSimple = input.edgeCondition === 'simple';
  const supportClass = isSimple ? 'simple' : 'continuous';

  // Self-weight + Table 2.1 loads (kN/m²)
  const selfWeight = BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * (input.h / 1000);
  const gkTotal = input.gk + selfWeight;
  const n = BS8110_CONSTANTS.GAMMA_G_MAX * gkTotal + BS8110_CONSTANTS.GAMMA_Q_MAX * input.qk;
  const nMin = BS8110_CONSTANTS.GAMMA_G_MIN * gkTotal;

  // Effective depths (short bars outer layer for max lever arm)
  const dx = Math.max(40, input.h - input.cover - input.shortDia / 2);
  const dy = Math.max(35, input.h - input.cover - input.shortDia - input.longDia / 2);
  const dTop = Math.max(40, input.h - input.cover - input.topDia / 2);

  let tableRef = 'Table 3.12';
  let betaSxPos = 0, betaSyPos = 0, betaSxNeg = 0, betaSyNeg = 0, betaVx = 0.5;
  let edgeLabelAr = isSimple ? 'بسيطة الارتكاز (4 حواف)' : BS8110_SLAB_TABLES.TABLE_3_14[input.edgeCondition]?.labelAr || 'مقيدة';
  let discEdges = { top: true, bottom: true, left: true, right: true };

  if (isOneWay) {
    // Table 3.12 — One-way slab coefficients
    tableRef = 'Table 3.12 (One-Way)';
    if (isSimple) {
      betaSxPos = 0.125;
      betaSxNeg = 0;
      betaVx = 0.5;
    } else if (input.edgeCondition === 'interior') {
      betaSxPos = 0.063;
      betaSxNeg = 0.063;
      betaVx = 0.5;
      discEdges = { top: false, bottom: false, left: false, right: false };
    } else {
      betaSxPos = 0.086;
      betaSxNeg = 0.086;
      betaVx = 0.6;
      discEdges = BS8110_SLAB_TABLES.TABLE_3_14[input.edgeCondition]?.discEdges || { top: true, bottom: false, left: false, right: false };
    }
    betaSyPos = 0;
    betaSyNeg = 0;
  } else if (isSimple) {
    // Table 3.13 — Two-way simply supported (no corners held down)
    tableRef = 'Table 3.13 (Two-Way Simple)';
    betaSxPos = lerpTable(ratio, LY_LX_AXIS, BS8110_SLAB_TABLES.TABLE_3_13.asx);
    betaSyPos = lerpTable(ratio, LY_LX_AXIS, BS8110_SLAB_TABLES.TABLE_3_13.asy);
    betaVx = 0.5;
    discEdges = { top: true, bottom: true, left: true, right: true };
  } else {
    // Table 3.14 — Restrained panel with corner torsion steel
    tableRef = 'Table 3.14 (Two-Way Restrained)';
    const row = BS8110_SLAB_TABLES.TABLE_3_14[input.edgeCondition] || BS8110_SLAB_TABLES.TABLE_3_14.two_adj_disc;
    betaSxPos = lerpTable(ratio, LY_LX_AXIS, row.posX);
    betaSxNeg = lerpTable(ratio, LY_LX_AXIS, row.negX);
    betaSyPos = row.posY;
    betaSyNeg = row.negY;
    betaVx = lerpTable(ratio, LY_LX_AXIS, row.shearX);
    discEdges = row.discEdges;
  }

  // Design ultimate moments (kN·m / m)
  const msxPos = betaSxPos * n * input.lx * input.lx;
  const msyPos = betaSyPos * n * input.lx * input.lx;
  const msxNeg = betaSxNeg * n * input.lx * input.lx;
  const msyNeg = betaSyNeg * n * input.lx * input.lx;

  const minRatio = input.fy <= 250 ? 0.0024 : 0.0013; // Table 3.25
  const As_x_prov = barAreaPerMeter(input.shortDia, input.shortSpacing);
  const As_y_prov = barAreaPerMeter(input.longDia, input.longSpacing);
  const As_top_prov = barAreaPerMeter(input.topDia, input.topSpacing);

  const flexX = slabFlexureStrip(msxPos, 1000, input.h, dx, input.fcu, input.fy, As_x_prov, minRatio);
  const flexY = slabFlexureStrip(msyPos, 1000, input.h, dy, input.fcu, input.fy, As_y_prov, minRatio);
  const mNegMax = Math.max(msxNeg, msyNeg);
  const flexTop = mNegMax > 0
    ? slabFlexureStrip(mNegMax, 1000, input.h, dTop, input.fcu, input.fy, As_top_prov, minRatio)
    : { pass: true, M_kNmPerM: 0, As_req: 0, As_req_gov: 0, As_prov: As_top_prov, M_cap_kNmPerM: 999, utilization: 0 };

  // Corner torsion reinforcement check (Cl. 3.5.3.5) for restrained two-way panels
  // Corners: TL(top,left), TR(top,right), BL(bottom,left), BR(bottom,right)
  const corners = [
    { id: 'TL', label: 'أعلى يسار', dCount: (discEdges.top ? 1 : 0) + (discEdges.left ? 1 : 0) },
    { id: 'TR', label: 'أعلى يمين', dCount: (discEdges.top ? 1 : 0) + (discEdges.right ? 1 : 0) },
    { id: 'BL', label: 'أسفل يسار', dCount: (discEdges.bottom ? 1 : 0) + (discEdges.left ? 1 : 0) },
    { id: 'BR', label: 'أسفل يمين', dCount: (discEdges.bottom ? 1 : 0) + (discEdges.right ? 1 : 0) }
  ];
  const needsTorsionCorners = !isOneWay && !isSimple && corners.some((c) => c.dCount >= 1);
  const torsionReqFull = needsTorsionCorners ? 0.75 * Math.max(flexX.As_req_gov, flexX.As_min) : 0;
  const torsionMatLengthM = input.lx / 5;
  const torsionOk = !needsTorsionCorners || input.torsionProvided;

  // Shear check (Table 3.16 — solid slabs without links require v <= vc)
  const Vsx = betaVx * n * input.lx; // kN/m
  const v = (Vsx * 1000) / (1000 * dx);
  const vMax = Math.min(0.8 * Math.sqrt(input.fcu), 5.0);
  const vc = computeVcTable38(As_x_prov, 1000, dx, input.fcu);
  const shearPass = v <= vc && v <= vMax;

  // Deflection check on short span lx (Cl. 3.5.7 & Tables 3.9–3.11)
  const deflection = checkDeflection({
    spanM: input.lx,
    supportType: supportClass,
    b: 1000,
    d: dx,
    M_kNm: msxPos,
    fy: input.fy,
    As_req: flexX.As_req_gov,
    As_prov: As_x_prov,
    As_prime_prov: 0
  });

  // Bar max spacing rule (Cl. 3.12.11.2.7: <= min(3d, 750 mm))
  const maxBarSpacing = Math.min(3 * dx, 750);
  const barSpacingOk = input.shortSpacing <= maxBarSpacing && input.longSpacing <= maxBarSpacing;

  // Cover check (Table 3.3)
  const cover = checkCover({
    exposure: input.exposure,
    fcu: input.fcu,
    cover: input.cover,
    linkDia: 0,
    mainBarDia: Math.max(input.shortDia, input.longDia)
  });

  const violations = [];
  const crackZones = [];

  if (!flexX.pass) {
    violations.push({
      category: 'flexure',
      clause: `BS 8110-1:1997 — ${tableRef} & Cl. 3.4.4.4`,
      title: 'فشل انحناء في الاتجاه القصير (lx)',
      message: `العزم msx = ${msxPos.toFixed(1)} kN·m/m يحتاج As = ${flexX.As_req_gov.toFixed(0)} mm²/m بينما المتوفر ${As_x_prov.toFixed(0)} mm²/m (باستخدام 0.95fy).`,
      fix: 'قلل تباعد أسياخ الاتجاه القصير أو زِد قطرها أو ارفع سمك البلاطة h.'
    });
    crackZones.push({ type: 'flexural_slab', zone: 'midspan', severity: clamp(flexX.utilization - 0.5, 0.45, 1) });
  }
  if (!isOneWay && !flexY.pass) {
    violations.push({
      category: 'flexure',
      clause: `BS 8110-1:1997 — ${tableRef}`,
      title: 'فشل انحناء في الاتجاه الطويل (ly)',
      message: `العزم msy = ${msyPos.toFixed(1)} kN·m/m يحتاج As = ${flexY.As_req_gov.toFixed(0)} mm²/m بينما المتوفر ${As_y_prov.toFixed(0)} mm²/m.`,
      fix: 'قلل تباعد أو زِد قطر أسياخ الاتجاه الطويل.'
    });
    crackZones.push({ type: 'flexural_slab', zone: 'midspan', severity: 0.65 });
  }
  if (!flexTop.pass) {
    violations.push({
      category: 'flexure',
      clause: `BS 8110-1:1997 — ${tableRef}`,
      title: 'فشل العزم السالب فوق الحواف المستمرة',
      message: `العزم السالب m_neg = ${mNegMax.toFixed(1)} kN·m/m يحتاج As,top = ${flexTop.As_req_gov.toFixed(0)} mm²/m مقابل ${As_top_prov.toFixed(0)} mm²/m.`,
      fix: 'زِد قطر أو قلل تباعد التسليح العلوي عند الحواف المستمرة.'
    });
    crackZones.push({ type: 'hogging_edge', zone: 'continuous_edges', severity: 0.7 });
  }
  if (!torsionOk) {
    violations.push({
      category: 'torsion',
      clause: 'BS 8110-1:1997 — Cl. 3.5.3.5',
      title: 'نقص حديد اللي (Torsion Reinforcement) عند الزوايا',
      message: `اللوحة مقيدة الزوايا وتحتاج شبكة لي علوية وسفلية عند الزوايا غير المستمرة بطول lx/5 = ${torsionMatLengthM.toFixed(2)} m ومساحة >= ${torsionReqFull.toFixed(0)} mm²/m (3/4 As,mid).`,
      fix: 'فعّل خيار إضافة حديد اللي بالزوايا (Torsion Mats).'
    });
    crackZones.push({ type: 'corner_torsion', zone: 'corners', severity: 0.85 });
  }
  if (!shearPass) {
    violations.push({
      category: 'shear',
      clause: 'BS 8110-1:1997 — Cl. 3.5.5 / Table 3.16',
      title: 'فشل القص في البلاطة المصمتة',
      message: `إجهاد القص v = ${v.toFixed(2)} N/mm² يتجاوز مقاومة الخرسانة vc = ${vc.toFixed(2)} N/mm².`,
      fix: 'في البلاطات المصمتة يُفضّل زيادة السمك h أو رتبة الخرسانة fcu بدل وضع كانات.'
    });
    crackZones.push({ type: 'slab_shear', zone: 'edges', severity: 0.8 });
  }
  if (!deflection.pass) {
    violations.push({
      category: 'deflection',
      clause: 'BS 8110-1:1997 — Cl. 3.5.7 & Tables 3.9–3.11',
      title: 'فشل الترخيم على البحر القصير (lx)',
      message: `نسبة lx/d الفعلية = ${deflection.actualLd.toFixed(1)} أكبر من المسموح ${deflection.allowableLd.toFixed(1)} (MF_t = ${deflection.MF_t.toFixed(2)}).`,
      fix: 'ارفع سمك البلاطة h أو قلل تباعد حديد الاتجاه القصير لخفض إجهاد الخدمة fs.'
    });
    crackZones.push({ type: 'deflection', zone: 'midspan', severity: clamp(deflection.utilization - 0.5, 0.5, 1) });
  }
  if (!cover.pass) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Table 3.3',
      title: 'مخالفة الغطاء الخرساني أو رتبة الخرسانة للمتانة',
      message: `الغطاء الموفر ${input.cover} mm أو الرتبة C${input.fcu} لا تفي بمتطلبات بيئة ${cover.exposureLabelAr} (المطلوب >= ${cover.requiredCover} mm، >= C${cover.minGradeRequired}).`,
      fix: `ارفع الغطاء إلى ${cover.requiredCover} mm ودرجة الخرسانة إلى C${cover.minGradeRequired}.`
    });
    crackZones.push({ type: 'corrosion', zone: 'edges', severity: 0.65 });
  }
  if (!barSpacingOk) {
    violations.push({
      category: 'detailing',
      clause: 'BS 8110-1:1997 — Cl. 3.12.11.2.7',
      title: 'تجاوز التباعد الأقصى بين أسياخ البلاطة',
      message: `التباعد يجب ألا يتجاوز min(3d, 750) = ${maxBarSpacing.toFixed(0)} mm.`,
      fix: `قلل تباعد الأسياخ إلى <= ${Math.floor(maxBarSpacing)} mm.`
    });
  }

  const allPassed = violations.length === 0;
  const concVol = input.lx * input.ly * (input.h / 1000);
  const score = allPassed ? 92 : Math.max(10, Math.round(((7 - Math.min(6, violations.length)) / 7) * 58));

  return {
    mode: 'solid_slab',
    input,
    isOneWay,
    ratio,
    tableRef,
    edgeLabelAr,
    discEdges,
    corners,
    needsTorsionCorners,
    torsionReqFull,
    torsionMatLengthM,
    torsionOk,
    loads: { selfWeight, gkTotal, wu: n, wMin: nMin },
    dx,
    dy,
    coeffs: { betaSxPos, betaSyPos, betaSxNeg, betaSyNeg, betaVx },
    moments: { msxPos, msyPos, msxNeg, msyNeg },
    flexX,
    flexY,
    flexTop,
    shear: { V_kN: Vsx, v, vc, vMax, pass: shearPass },
    deflection,
    cover,
    violations,
    crackZones,
    allPassed,
    metrics: { concreteVolumeM3: concVol, score, stars: allPassed ? 3 : 0 }
  };
}

/**
 * 2. Flat Slab & Punching Shear Design (BS 8110-1:1997 Section 3.7)
 */
export function evaluateFlatSlabDesign(rawInput) {
  const input = {
    lx: clamp(Number(rawInput.lx) || 6.0, 3.0, 10.0), // Bay X (m)
    ly: clamp(Number(rawInput.ly) || 6.0, 3.0, 10.0), // Bay Y (m)
    h: clamp(Number(rawInput.h) || 225, 125, 450),    // Min 125mm per Cl. 3.7.1.3
    cx: clamp(Number(rawInput.cx) || 400, 200, 900),  // Column X (mm)
    cy: clamp(Number(rawInput.cy) || 400, 200, 900),  // Column Y (mm)
    columnLocation: rawInput.columnLocation || 'internal', // 'internal' | 'edge' | 'corner'
    cover: clamp(Number(rawInput.cover) || 25, 15, 60),
    exposure: rawInput.exposure || 'Mild',
    fcu: clamp(Number(rawInput.fcu) || 35, 25, 50),
    fy: Number(rawInput.fy) === 250 ? 250 : 460,
    fyv: Number(rawInput.fyv) === 460 ? 460 : 250,
    gk: Math.max(0, Number(rawInput.gk ?? 2.5)),
    qk: Math.max(0, Number(rawInput.qk ?? 4.0)),
    colStripDia: clamp(Number(rawInput.colStripDia) || 16, 10, 25),
    colStripSpacing: clamp(Number(rawInput.colStripSpacing) || 150, 75, 300),
    midStripDia: clamp(Number(rawInput.midStripDia) || 12, 8, 20),
    midStripSpacing: clamp(Number(rawInput.midStripSpacing) || 200, 75, 300),
    hasPunchingLinks: rawInput.hasPunchingLinks !== false,
    punchLinkDia: clamp(Number(rawInput.punchLinkDia) || 10, 6, 16),
    punchLinkCountPerRim: clamp(Math.round(Number(rawInput.punchLinkCountPerRim) || 12), 4, 32)
  };

  const selfWeight = BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * (input.h / 1000);
  const gkTotal = input.gk + selfWeight;
  const n = BS8110_CONSTANTS.GAMMA_G_MAX * gkTotal + BS8110_CONSTANTS.GAMMA_Q_MAX * input.qk; // kN/m²
  const nMin = BS8110_CONSTANTS.GAMMA_G_MIN * gkTotal;

  // Average effective depth of top X & Y layers
  const d = Math.max(60, input.h - input.cover - input.colStripDia);
  const hMinOk = input.h >= 125;

  // Span analysis (simplified BS 8110 Table 3.18 / Cl. 3.7.2.4 for flat slabs)
  const lSpan = Math.max(input.lx, input.ly);
  const lPerp = Math.min(input.lx, input.ly);
  const F = n * input.lx * input.ly; // Total design ultimate load on bay (kN)
  const M_neg_total = 0.063 * F * lSpan; // kN·m (interior support typical; edge adjusted conservatively)
  const M_pos_total = 0.075 * F * lSpan; // kN·m

  // Table 3.18 split between Column Strip (width lPerp/2) and Middle Strip (width lPerp/2)
  const stripWidthM = lPerp / 2;
  const M_neg_col = M_neg_total * BS8110_SLAB_TABLES.TABLE_3_18.negColumnStrip; // 75%
  const M_neg_mid = M_neg_total * BS8110_SLAB_TABLES.TABLE_3_18.negMiddleStrip; // 25%
  const M_pos_col = M_pos_total * BS8110_SLAB_TABLES.TABLE_3_18.posColumnStrip; // 55%
  const M_pos_mid = M_pos_total * BS8110_SLAB_TABLES.TABLE_3_18.posMiddleStrip; // 45%

  const mColPerM = Math.max(M_neg_col, M_pos_col) / stripWidthM;
  const mMidPerM = Math.max(M_neg_mid, M_pos_mid) / stripWidthM;

  const minRatio = input.fy <= 250 ? 0.0024 : 0.0013;
  const As_col_prov = barAreaPerMeter(input.colStripDia, input.colStripSpacing);
  const As_mid_prov = barAreaPerMeter(input.midStripDia, input.midStripSpacing);

  const flexCol = slabFlexureStrip(mColPerM, 1000, input.h, d, input.fcu, input.fy, As_col_prov, minRatio);
  const flexMid = slabFlexureStrip(mMidPerM, 1000, input.h, d, input.fcu, input.fy, As_mid_prov, minRatio);

  // --- Punching Shear Check (BS 8110-1:1997 Cl. 3.7.6.2 & Cl. 3.7.7) ---
  // Tributary load Vt transferred to the column depending on location
  const locFactors = {
    internal: { labelAr: 'داخلي (Internal)', tribFactor: 1.0, betaMoment: 1.15 },
    edge: { labelAr: 'طرفي (Edge)', tribFactor: 0.55, betaMoment: 1.40 },
    corner: { labelAr: 'ركني (Corner)', tribFactor: 0.28, betaMoment: 1.25 }
  };
  const loc = locFactors[input.columnLocation] || locFactors.internal;
  const Vt = F * loc.tribFactor; // kN
  const Veff = Vt * loc.betaMoment; // Enhanced shear force Veff (Cl. 3.7.6.2)

  // Column face perimeter u0 & 1.5d critical perimeter u1 (rectangular perimeters, Cl. 3.7.7.3)
  let u0 = 0;
  let u1 = 0;
  if (input.columnLocation === 'edge') {
    u0 = input.cx + 2 * input.cy;
    u1 = input.cx + 2 * input.cy + 6 * d;
  } else if (input.columnLocation === 'corner') {
    u0 = input.cx + input.cy;
    u1 = input.cx + input.cy + 3 * d;
  } else {
    u0 = 2 * (input.cx + input.cy);
    u1 = 2 * (input.cx + input.cy) + 12 * d;
  }

  const v_face = (Veff * 1000) / (u0 * d);
  const v_max = Math.min(0.8 * Math.sqrt(input.fcu), 5.0);
  const faceOk = v_face <= v_max;

  const v1 = (Veff * 1000) / (u1 * d);
  const vc = computeVcTable38(As_col_prov, 1000, d, input.fcu);
  const fydv = BS8110_CONSTANTS.STEEL_DESIGN_FACTOR * input.fyv; // 0.95fyv

  const needsPunchingLinks = v1 > vc;
  const linksAllowedByDepth = input.h >= 200; // Cl. 3.7.7.6: links not effective if h < 200mm
  const v1MaxWithLinks = 2.0 * vc;

  let Asv_req_perim = 0;
  if (needsPunchingLinks) {
    const calc = ((v1 - vc) * u1 * d) / fydv;
    const minAsv = (0.4 * u1 * d) / fydv;
    Asv_req_perim = Math.max(calc, minAsv);
  }
  const Asv_prov_perim =
    input.hasPunchingLinks && linksAllowedByDepth
      ? input.punchLinkCountPerRim * barArea(input.punchLinkDia)
      : 0;

  let punchingPass = true;
  let punchingFailReason = null;
  if (!faceOk) {
    punchingPass = false;
    punchingFailReason = 'face_crushing';
  } else if (v1 > v1MaxWithLinks) {
    punchingPass = false;
    punchingFailReason = 'exceeds_2vc';
  } else if (needsPunchingLinks && !linksAllowedByDepth) {
    punchingPass = false;
    punchingFailReason = 'slab_too_thin_for_links';
  } else if (needsPunchingLinks && (!input.hasPunchingLinks || Asv_prov_perim < Asv_req_perim)) {
    punchingPass = false;
    punchingFailReason = 'insufficient_links';
  }

  // Deflection check (Cl. 3.7.8 — continuous flat slab, basic L/d = 26, factor 0.9 if drops absent!)
  const deflRaw = checkDeflection({
    spanM: lSpan,
    supportType: 'continuous',
    b: 1000,
    d,
    M_kNm: mColPerM,
    fy: input.fy,
    As_req: flexCol.As_req_gov,
    As_prov: As_col_prov,
    As_prime_prov: 0
  });
  const allowableLdNoDrop = deflRaw.allowableLd * 0.9; // Cl. 3.7.8: no drops -> × 0.9
  const deflection = {
    ...deflRaw,
    allowableLd: allowableLdNoDrop,
    pass: deflRaw.actualLd <= allowableLdNoDrop + 1e-6,
    utilization: deflRaw.actualLd / Math.max(1, allowableLdNoDrop)
  };

  const cover = checkCover({
    exposure: input.exposure,
    fcu: input.fcu,
    cover: input.cover,
    linkDia: input.hasPunchingLinks && linksAllowedByDepth ? input.punchLinkDia : 0,
    mainBarDia: input.colStripDia
  });

  const violations = [];
  const crackZones = [];

  if (!hMinOk) {
    violations.push({
      category: 'geometry',
      clause: 'BS 8110-1:1997 — Cl. 3.7.1.3',
      title: 'سمك البلاطة المسطحة أقل من الحد الأدنى',
      message: `السمك h = ${input.h} mm أقل من الحد الأدنى 125 mm.`,
      fix: 'ارفع سمك البلاطة إلى 125 mm أو أكثر.'
    });
  }
  if (!punchingPass) {
    if (punchingFailReason === 'face_crushing') {
      violations.push({
        category: 'punching',
        clause: 'BS 8110-1:1997 — Cl. 3.7.7.2',
        title: 'اختراق القص الثاقب عند وجه العمود (Face Crushing)',
        message: `إجهاد القص عند وجه العمود v_face = ${v_face.toFixed(2)} N/mm² يتجاوز min(0.8√fcu, 5) = ${v_max.toFixed(2)} N/mm² (Veff = ${Veff.toFixed(1)} kN).`,
        fix: 'كبّر أبعاد العمود (Cx, Cy) أو ارفع سمك البلاطة h أو رتبة الخرسانة fcu.'
      });
    } else if (punchingFailReason === 'slab_too_thin_for_links') {
      violations.push({
        category: 'punching',
        clause: 'BS 8110-1:1997 — Cl. 3.7.7.6',
        title: 'فشل قص ثاقب — لا يُسمح بكانات قص بسمك أقل من 200mm',
        message: `v1 = ${v1.toFixed(2)} > vc = ${vc.toFixed(2)} N/mm² عند محيط 1.5d (u1 = ${u1.toFixed(0)} mm)، وسمك البلاطة h = ${input.h} mm أقل من 200 mm فلا تعمل كانات القص الثاقب.`,
        fix: 'ارفع سمك البلاطة h إلى 200 mm على الأقل لتفعيل كانات القص الثاقب أو أكثر لتتحمل الخرسانة.'
      });
    } else if (punchingFailReason === 'exceeds_2vc') {
      violations.push({
        category: 'punching',
        clause: 'BS 8110-1:1997 — Cl. 3.7.7.5',
        title: 'تجاوز القص الثاقب للحد الأقصى (2vc)',
        message: `v1 = ${v1.toFixed(2)} N/mm² أكبر من 2vc = ${v1MaxWithLinks.toFixed(2)} N/mm².`,
        fix: 'ارفع سمك البلاطة h أو أبعاد العمود Cx, Cy أو حديد شريحة العمود.'
      });
    } else {
      violations.push({
        category: 'punching',
        clause: 'BS 8110-1:1997 — Cl. 3.7.7.5',
        title: 'فشل قص ثاقب — نقص كانات القص الثاقب',
        message: `v1 = ${v1.toFixed(2)} > vc = ${vc.toFixed(2)} N/mm² عند مسافة 1.5d (Veff = ${Veff.toFixed(1)} kN). المطلوب Asv = ${Asv_req_perim.toFixed(0)} mm² مقابل ${Asv_prov_perim.toFixed(0)} mm².`,
        fix: 'فعّل كانات القص الثاقب وزِد عددها أو قطرها، أو ارفع سمك البلاطة h.'
      });
    }
    crackZones.push({ type: 'punching_cone', zone: 'column', severity: clamp(v1 / Math.max(0.1, vc) - 0.3, 0.55, 1) });
  }
  if (!flexCol.pass) {
    violations.push({
      category: 'flexure',
      clause: 'BS 8110-1:1997 — Table 3.18',
      title: 'فشل انحناء في شريحة العمود (Column Strip)',
      message: `العزم M = ${mColPerM.toFixed(1)} kN·m/m يحتاج As = ${flexCol.As_req_gov.toFixed(0)} mm²/m مقابل ${As_col_prov.toFixed(0)} mm²/m.`,
      fix: 'زِد قطر أو قلل تباعد تسليح شريحة العمود أو ارفع السمك h.'
    });
  }
  if (!flexMid.pass) {
    violations.push({
      category: 'flexure',
      clause: 'BS 8110-1:1997 — Table 3.18',
      title: 'فشل انحناء في شريحة الوسط (Middle Strip)',
      message: `العزم M = ${mMidPerM.toFixed(1)} kN·m/m يحتاج As = ${flexMid.As_req_gov.toFixed(0)} mm²/m مقابل ${As_mid_prov.toFixed(0)} mm²/m.`,
      fix: 'زِد قطر أو قلل تباعد تسليح شريحة الوسط.'
    });
  }
  if (!deflection.pass) {
    violations.push({
      category: 'deflection',
      clause: 'BS 8110-1:1997 — Cl. 3.7.8 & Table 3.9',
      title: 'فشل الترخيم (معامل 0.9 للبلاطة بدون سقوط Drops)',
      message: `L/d الفعلي = ${deflection.actualLd.toFixed(1)} أكبر من المسموح ${deflection.allowableLd.toFixed(1)}.`,
      fix: 'ارفع سمك البلاطة h أو زِد حديد شريحة العمود.'
    });
  }
  if (!cover.pass) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Table 3.3',
      title: 'مخالفة الغطاء الخرساني أو رتبة الخرسانة',
      message: `الغطاء الموفر ${input.cover} mm أو الرتبة C${input.fcu} لا تفي ببيئة ${cover.exposureLabelAr}.`,
      fix: `ارفع الغطاء إلى >= ${cover.requiredCover} mm والرتبة إلى >= C${cover.minGradeRequired}.`
    });
  }

  const allPassed = violations.length === 0;
  const concVol = input.lx * input.ly * (input.h / 1000);
  const score = allPassed ? 94 : Math.max(12, Math.round(((6 - Math.min(5, violations.length)) / 6) * 55));

  return {
    mode: 'flat_slab',
    input,
    locLabelAr: loc.labelAr,
    loads: { selfWeight, gkTotal, wu: n, wMin: nMin, F_bay: F },
    d,
    moments: {
      M_neg_total, M_pos_total,
      M_neg_col, M_neg_mid, M_pos_col, M_pos_mid,
      mColPerM, mMidPerM, stripWidthM
    },
    flexCol,
    flexMid,
    punching: {
      Vt, Veff, betaMoment: loc.betaMoment,
      u0, u1, v_face, v_max, v1, vc, v1MaxWithLinks,
      faceOk, needsPunchingLinks, linksAllowedByDepth,
      Asv_req_perim, Asv_prov_perim,
      failReason: punchingFailReason,
      pass: punchingPass
    },
    deflection,
    cover,
    violations,
    crackZones,
    allPassed,
    metrics: { concreteVolumeM3: concVol, score, stars: allPassed ? 3 : 0 }
  };
}

/**
 * 3. Staircase Design & Verification (BS 8110-1:1997 Section 3.10)
 */
export function evaluateStaircaseDesign(rawInput) {
  const input = {
    riser: clamp(Number(rawInput.riser) || 165, 110, 250),         // R (mm)
    going: clamp(Number(rawInput.going) || 280, 180, 380),         // G (mm)
    waist: clamp(Number(rawInput.waist) || 160, 100, 300),         // h waist (mm)
    flightLength: clamp(Number(rawInput.flightLength) || 2.8, 1.5, 5.0), // Horizontal projection (m)
    landingLength: clamp(Number(rawInput.landingLength) || 1.4, 0.8, 2.8), // Horizontal (m)
    width: clamp(Number(rawInput.width) || 1.2, 0.9, 2.4),         // Stair width (m)
    supportType: rawInput.supportType || 'simple',                 // 'simple' | 'continuous'
    cover: clamp(Number(rawInput.cover) || 25, 15, 50),
    exposure: rawInput.exposure || 'Mild',
    fcu: clamp(Number(rawInput.fcu) || 30, 25, 50),
    fy: Number(rawInput.fy) === 250 ? 250 : 460,
    gkFinish: Math.max(0, Number(rawInput.gkFinish ?? 1.5)),       // Plaster/marble finish (kN/m²)
    qk: Math.max(0, Number(rawInput.qk ?? 3.0)),                   // Imposed load (kN/m²)
    mainDia: clamp(Number(rawInput.mainDia) || 12, 8, 20),
    mainSpacing: clamp(Number(rawInput.mainSpacing) || 150, 75, 300),
    secDia: clamp(Number(rawInput.secDia) || 10, 6, 16),
    secSpacing: clamp(Number(rawInput.secSpacing) || 250, 100, 350)
  };

  // Comfort check: 550 <= 2R + G <= 700 mm
  const comfortVal = 2 * input.riser + input.going;
  const comfortOk = comfortVal >= 550 && comfortVal <= 700;

  // Slope geometry & self-weight on inclined waist
  const hyp = Math.hypot(input.riser, input.going);
  const cosTheta = input.going / hyp;
  const sinTheta = input.riser / hyp;
  const slopeDeg = (Math.atan2(input.riser, input.going) * 180) / Math.PI;
  const numSteps = Math.max(2, Math.round((input.flightLength * 1000) / input.going));
  const totalRiseM = (numSteps * input.riser) / 1000;

  const waistVertM = (input.waist / 1000) / cosTheta; // Vertical equivalent thickness on plan
  const swFlight = BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * waistVertM + BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * (input.riser / 2000);
  const swLanding = BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * (input.waist / 1000);

  const nFlight = 1.4 * (swFlight + input.gkFinish) + 1.6 * input.qk;   // kN/m² on plan
  const nLanding = 1.4 * (swLanding + input.gkFinish) + 1.6 * input.qk; // kN/m² on plan

  // Effective span (horizontal plan per BS 8110 Cl. 3.10.1.3)
  const L_total = input.flightLength + input.landingLength;
  const L_flight = input.flightLength;
  const L_land = input.landingLength;

  // Exact static equilibrium for stepped two-zone distributed load (simply supported at ends):
  // RA * L = nFlight * L_f * (L - L_f/2) + nLanding * L_l * (L_l/2)
  const RA = (nFlight * L_flight * (L_total - L_flight / 2) + nLanding * L_land * (L_land / 2)) / L_total;
  const RB = nFlight * L_flight + nLanding * L_land - RA;
  const xZeroShear = Math.min(L_flight, RA / Math.max(0.01, nFlight));
  const M_simple_max = RA * xZeroShear - 0.5 * nFlight * xZeroShear * xZeroShear;

  const momentCoeffFactor = input.supportType === 'continuous' ? 0.8 : 1.0; // Continuous ~ wL²/10 vs wL²/8
  const M_design = M_simple_max * momentCoeffFactor;
  const V_max = Math.max(RA, RB);

  // Design per 1m width using 0.95fy (γm = 1.05)
  const d = Math.max(50, input.waist - input.cover - input.mainDia / 2);
  const minRatio = input.fy <= 250 ? 0.0024 : 0.0013;
  const As_main_prov = barAreaPerMeter(input.mainDia, input.mainSpacing);
  const As_sec_prov = barAreaPerMeter(input.secDia, input.secSpacing);

  const flexure = slabFlexureStrip(M_design, 1000, input.waist, d, input.fcu, input.fy, As_main_prov, minRatio);
  const As_sec_min = Math.max(minRatio * 1000 * input.waist, 0.2 * As_main_prov);
  const secSteelOk = As_sec_prov >= As_sec_min - 0.5;

  // Shear check (Cl. 3.10 / Table 3.16)
  const v = (V_max * 1000) / (1000 * d);
  const vc = computeVcTable38(As_main_prov, 1000, d, input.fcu);
  const vMax = Math.min(0.8 * Math.sqrt(input.fcu), 5.0);
  const shearPass = v <= vc && v <= vMax;

  // Deflection check (Cl. 3.10.2.2 -> same basic ratios as slabs, Table 3.9–3.11)
  const deflection = checkDeflection({
    spanM: L_total,
    supportType: input.supportType === 'continuous' ? 'continuous' : 'simple',
    b: 1000,
    d,
    M_kNm: M_design,
    fy: input.fy,
    As_req: flexure.As_req_gov,
    As_prov: As_main_prov,
    As_prime_prov: 0
  });

  const cover = checkCover({
    exposure: input.exposure,
    fcu: input.fcu,
    cover: input.cover,
    linkDia: 0,
    mainBarDia: input.mainDia
  });

  const violations = [];
  const crackZones = [];

  if (!comfortOk) {
    violations.push({
      category: 'comfort',
      clause: 'الراحة الهندسية للدرج (2R + G)',
      title: 'مخالفة شرط الراحة الهندسية للدرجات',
      message: `القيمة 2R + G = ${comfortVal.toFixed(0)} mm خارج المجال المريح (550 إلى 700 mm).`,
      fix: 'عدّل ارتفاع القائمة (Riser) أو عرض النائمة (Going) ليقع 2R+G بين 550 و 700 mm.'
    });
  }
  if (!flexure.pass) {
    violations.push({
      category: 'flexure',
      clause: 'BS 8110-1:1997 — Cl. 3.10 & Cl. 3.4.4.4',
      title: 'فشل انحناء في الدرج الخرساني',
      message: `العزم التصميمي M = ${M_design.toFixed(1)} kN·m/m يحتاج As = ${flexure.As_req_gov.toFixed(0)} mm²/m بينما المتوفر ${As_main_prov.toFixed(0)} mm²/m (0.95fy).`,
      fix: 'زِد سمك البلاطة المائلة (Waist) أو قطر الأسياخ الرئيسية أو قلل تباعدها.'
    });
    crackZones.push({ type: 'stair_flexure', zone: 'midflight', severity: clamp(flexure.utilization - 0.5, 0.5, 1) });
  }
  if (!secSteelOk) {
    violations.push({
      category: 'detailing',
      clause: 'BS 8110-1:1997 — Table 3.25 (Secondary Steel)',
      title: 'نقص حديد التوزيع الثانوي',
      message: `المتوفر ${As_sec_prov.toFixed(0)} mm²/m أقل من المطلوب ${As_sec_min.toFixed(0)} mm²/m.`,
      fix: 'قلل تباعد الحديد الثانوي أو زِد قطره.'
    });
  }
  if (!shearPass) {
    violations.push({
      category: 'shear',
      clause: 'BS 8110-1:1997 — Cl. 3.10 & Table 3.8',
      title: 'فشل القص في الدرج',
      message: `إجهاد القص v = ${v.toFixed(2)} N/mm² يتجاوز مقاومة الخرسانة vc = ${vc.toFixed(2)} N/mm².`,
      fix: 'ارفع سمك البلاطة المائلة (Waist) أو رتبة الخرسانة fcu.'
    });
    crackZones.push({ type: 'stair_shear', zone: 'junction', severity: 0.85 });
  }
  if (!deflection.pass) {
    violations.push({
      category: 'deflection',
      clause: 'BS 8110-1:1997 — Cl. 3.10.2.2 & Tables 3.9–3.11',
      title: 'فشل الترخيم في الدرج',
      message: `L/d الفعلي = ${deflection.actualLd.toFixed(1)} أكبر من المسموح ${deflection.allowableLd.toFixed(1)}.`,
      fix: 'ارفع سمك البلاطة المائلة (Waist) أو قلل تباعد التسليح الرئيسي.'
    });
    crackZones.push({ type: 'deflection', zone: 'midflight', severity: clamp(deflection.utilization - 0.5, 0.5, 1) });
  }
  if (!cover.pass) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Table 3.3',
      title: 'نقص الغطاء الخرساني أو رتبة الخرسانة',
      message: `الموفر ${input.cover} mm / C${input.fcu} لا يفي ببيئة ${cover.exposureLabelAr}.`,
      fix: `ارفع الغطاء إلى >= ${cover.requiredCover} mm والرتبة إلى >= C${cover.minGradeRequired}.`
    });
  }

  const allPassed = violations.length === 0;
  const concVol =
    input.width *
    (L_flight * (waistVertM + input.riser / 2000) + L_land * (input.waist / 1000));
  const score = allPassed ? 93 : Math.max(12, Math.round(((6 - Math.min(5, violations.length)) / 6) * 58));

  return {
    mode: 'staircase',
    input,
    comfort: { value: comfortVal, pass: comfortOk, min: 550, max: 700 },
    geometry: { numSteps, totalRiseM, cosTheta, sinTheta, slopeDeg, L_total, waistVertM },
    loads: { swFlight, swLanding, nFlight, nLanding, wu: nFlight, wMin: swFlight + input.gkFinish },
    analysis: { RA, RB, xZeroShear, M_design, V_max },
    d,
    flexure,
    secondary: { As_sec_prov, As_sec_min, pass: secSteelOk },
    shear: { V_max, v, vc, vMax, pass: shearPass },
    deflection,
    cover,
    violations,
    crackZones,
    allPassed,
    metrics: { concreteVolumeM3: concVol, score, stars: allPassed ? 3 : 0 }
  };
}
