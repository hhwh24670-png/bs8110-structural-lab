/**
 * BS 8110-1:1997 Phase 3 Structural Modules (re-exported by bs8110Engine.js):
 *  - RC Columns (Section 3.8: Tables 3.19, 3.20, 3.21, short/slender, emin, Madd, Nuz, P-M curve)
 *  - Isolated Pad Foundations / Bases (Section 3.11: SLS soil bearing, ULS bending at col face,
 *    1.0d beam shear, 1.5d punching shear, Cl. 3.3.1.4 blinding 40mm vs direct soil 75mm cover)
 *
 * Strictly uses γm (steel) = 1.05 -> 0.95fy, γm (conc) = 1.50, γm (shear) = 1.25.
 */

import { BS8110_CONSTANTS, barArea, checkCover } from './bs8110Engine.js';
import { barAreaPerMeter, computeVcTable38 } from './bs8110Extensions.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export const BS8110_COLUMN_TABLES = Object.freeze({
  // Table 3.19 — Values of β for braced columns (topEnd 1..3, bottomEnd 1..3)
  TABLE_3_19_BRACED: Object.freeze({
    1: { 1: 0.75, 2: 0.80, 3: 0.90 },
    2: { 1: 0.80, 2: 0.85, 3: 0.95 },
    3: { 1: 0.90, 2: 0.95, 3: 1.00 }
  }),
  // Table 3.20 — Values of β for unbraced columns (topEnd 1..4, bottomEnd 1..3; null = unstable)
  TABLE_3_20_UNBRACED: Object.freeze({
    1: { 1: 1.2, 2: 1.3, 3: 1.6 },
    2: { 1: 1.3, 2: 1.5, 3: 1.8 },
    3: { 1: 1.6, 2: 1.8, 3: null },
    4: { 1: 2.2, 2: null, 3: null }
  }),
  END_LABELS_AR: Object.freeze({
    1: 'حالة 1: اتصال ثابت قوي (Rigid/Deeper Beam)',
    2: 'حالة 2: اتصال جزئي (Lighter Beam/Slab)',
    3: 'حالة 3: مفصلي (Pinned / Simple)',
    4: 'حالة 4: حر (Free End — Cantilever)'
  })
});

/**
 * Compute exact BS 8110-1:1997 rectangular column P-M interaction curve
 * using strain compatibility (εcu = 0.0035, 0.45fcu stress block depth 0.9x, fyd = 0.95fy).
 * Symmetrical bars divided equally on top/bottom faces for uniaxial bending about major axis (h).
 */
function buildColumnInteractionCurve(b, h, dPrime, fcu, fy, Asc) {
  const Es = 200000; // N/mm²
  const fyd = BS8110_CONSTANTS.STEEL_DESIGN_FACTOR * fy; // 0.95fy
  const AsHalf = Asc / 2;
  const d = Math.max(dPrime + 20, h - dPrime);
  const Ac = Math.max(1, b * h - Asc);

  // Squash axial capacity requested: Nuz = 0.45*fcu*Ac + 0.95*fy*Asc (N -> kN)
  const Nuz_kN = (0.45 * fcu * Ac + fyd * Asc) / 1000;
  // Practical design max axial cap for short braced column w/ min ecc (Cl. 3.8.4.3 / 3.8.4.4)
  const N_pure_short = (0.4 * fcu * Ac + 0.8 * fyd * Asc) / 1000; // ~0.4fcu*Ac + 0.76fy*Asc

  const steelStress = (eps) => clamp(eps * Es, -fyd, fyd);

  const pts = [];
  // Pure tension anchor
  pts.push({ N: (-fyd * Asc) / 1000, M: 0 });

  const xSamples = [
    0.08 * h, 0.14 * h, 0.2 * h, 0.28 * h, 0.36 * h, 0.44 * h,
    0.52 * h, 0.6 * h, 0.68 * h, 0.78 * h, 0.9 * h, 1.02 * h,
    1.18 * h, 1.38 * h, 1.65 * h, 2.1 * h, 3.0 * h, 5.0 * h
  ];

  for (const x of xSamples) {
    const s = Math.min(h, 0.9 * x);
    const Fc = 0.45 * fcu * b * s; // Concrete compression (N)
    const epsC = 0.0035;
    const epsTop = epsC * (1 - dPrime / x);
    const epsBot = epsC * (1 - d / x);
    const fTop = steelStress(epsTop);
    const fBot = steelStress(epsBot);

    const FsTop = AsHalf * fTop;
    const FsBot = AsHalf * fBot;

    const N = (Fc + FsTop + FsBot) / 1000; // kN
    const M =
      (Fc * (h / 2 - s / 2) +
        FsTop * (h / 2 - dPrime) -
        FsBot * (h / 2 - dPrime)) /
      1e6; // kN·m

    pts.push({ N: Math.min(Nuz_kN, N), M: Math.max(0, M) });
  }
  pts.push({ N: Nuz_kN, M: 0 });

  // Evaluate max moment resistance M_cap at a given axial load N via envelope interpolation
  const capAtN = (Ntarget) => {
    if (Ntarget > Nuz_kN) return 0;
    if (Ntarget < pts[0].N) return 0;
    let bestM = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      if ((a.N <= Ntarget && c.N >= Ntarget) || (c.N <= Ntarget && a.N >= Ntarget)) {
        const dn = c.N - a.N;
        const t = Math.abs(dn) < 1e-6 ? 0 : (Ntarget - a.N) / dn;
        const m = a.M + t * (c.M - a.M);
        if (m > bestM) bestM = m;
      }
    }
    return bestM;
  };

  // Balanced axial load Nbal ≈ 0.25*fcu*b*d (Cl. 3.8.3.1)
  const Nbal_kN = (0.25 * fcu * b * d) / 1000;

  return { pts, Nuz_kN, N_pure_short, Nbal_kN, capAtN };
}

/**
 * 1. RC Column Design & Verification (BS 8110-1:1997 Section 3.8)
 */
export function evaluateColumnDesign(rawInput) {
  const b = clamp(Number(rawInput.b) || 300, 200, 900);
  const h = clamp(Number(rawInput.h) || 400, 200, 1200);
  const input = {
    b,
    h,
    lo: clamp(Number(rawInput.lo) || 3.4, 2.0, 12.0), // Clear height (m)
    isBraced: rawInput.isBraced !== false,
    topEnd: clamp(Math.round(Number(rawInput.topEnd) || 1), 1, 4),
    bottomEnd: clamp(Math.round(Number(rawInput.bottomEnd) || 1), 1, 3),
    cover: clamp(Number(rawInput.cover) || 30, 20, 65),
    exposure: rawInput.exposure || 'Mild',
    fcu: clamp(Number(rawInput.fcu) || 35, 25, 50),
    fy: Number(rawInput.fy) === 250 ? 250 : 460,
    N_kN: Math.max(0, Number(rawInput.N_kN ?? 1200)), // Design ultimate axial load (kN)
    M_kNm: Math.max(0, Number(rawInput.M_kNm ?? 85)),  // Design ultimate initial moment (kN·m)
    barCount: clamp(Math.round(Number(rawInput.barCount) || 6), 4, 16),
    barDia: clamp(Number(rawInput.barDia) || 20, 12, 40),
    linkDia: clamp(Number(rawInput.linkDia) || 8, 6, 16),
    linkSpacing: clamp(Number(rawInput.linkSpacing) || 200, 75, 400)
  };
  // Force even bar count for symmetric rectangular column face detailing
  if (input.barCount % 2 !== 0) input.barCount += 1;

  // Braced columns only permit conditions 1–3
  const effTopEnd = input.isBraced ? Math.min(3, input.topEnd) : input.topEnd;
  const effBotEnd = Math.min(3, input.bottomEnd);
  const tableRef = input.isBraced ? 'Table 3.19 (Braced)' : 'Table 3.20 (Unbraced)';
  const beta = input.isBraced
    ? BS8110_COLUMN_TABLES.TABLE_3_19_BRACED[effTopEnd][effBotEnd]
    : BS8110_COLUMN_TABLES.TABLE_3_20_UNBRACED[effTopEnd][effBotEnd];

  const isUnstable = beta === null;
  const betaUsed = isUnstable ? 2.5 : beta;

  const loMm = input.lo * 1000;
  const leMm = betaUsed * loMm;
  const leM = leMm / 1000;

  // Slenderness ratios (about major h and minor b)
  const slendernessH = leMm / input.h;
  const slendernessB = leMm / input.b;
  const slendernessMax = Math.max(slendernessH, slendernessB);
  const slendernessLimit = input.isBraced ? 15 : 10;
  const isSlender = isUnstable || slendernessH >= slendernessLimit || slendernessB >= slendernessLimit;

  // Max slenderness check (Cl. 3.8.1.7)
  const maxLoAllowedMm = input.isBraced
    ? 60 * Math.min(input.b, input.h)
    : Math.min(60 * Math.min(input.b, input.h), (100 * Math.min(input.b, input.h) ** 2) / Math.max(input.b, input.h));
  const loLimitOk = loMm <= maxLoAllowedMm;

  // Steel area & percentage (0.4% to 6.0% per Cl. 3.12.5.3 / 3.12.6.1)
  const Asc = input.barCount * barArea(input.barDia);
  const Ag = input.b * input.h;
  const rhoPct = (100 * Asc) / Ag;
  const steelRatioOk = rhoPct >= 0.4 - 1e-6 && rhoPct <= 6.0 + 1e-6;

  // Links detailing check (Cl. 3.12.7.1)
  const minLinkDia = Math.max(6, Math.ceil(input.barDia / 4));
  const maxLinkSpacing = Math.min(12 * input.barDia, input.b, input.h);
  const linksOk = input.linkDia >= minLinkDia && input.linkSpacing <= maxLinkSpacing;

  // P-M Interaction envelope with 0.45fcu & 0.95fy (γm = 1.05)
  const dPrime = input.cover + input.linkDia + input.barDia / 2;
  const pm = buildColumnInteractionCurve(input.b, input.h, dPrime, input.fcu, input.fy, Asc);

  // Minimum eccentricity (Cl. 3.8.2.4): emin = min(0.05h, 20 mm)
  const eminMm = Math.min(0.05 * input.h, 20);
  const M_min_kNm = input.N_kN * (eminMm / 1000);

  // Additional moment Madd for slender columns (Cl. 3.8.3.1 & Table 3.21)
  // βa = (1 / 2000) * (le / b')²
  const bPrime = Math.min(input.b, input.h);
  const betaA = (1 / 2000) * Math.pow(leMm / bPrime, 2);
  const K_slender =
    pm.Nuz_kN > pm.Nbal_kN
      ? clamp((pm.Nuz_kN - input.N_kN) / (pm.Nuz_kN - pm.Nbal_kN), 0, 1)
      : 1;
  // Note: au = βa * K * h (mm) -> Madd = N * au (kN·m)
  const auMm = isSlender ? betaA * K_slender * input.h : 0;
  const M_add_kNm = isSlender ? input.N_kN * (auMm / 1000) : 0;

  // Governing total design moment
  const M_total_kNm = Math.max(M_min_kNm, input.M_kNm + M_add_kNm);

  // Axial & P-M interaction check
  const axialOk = input.N_kN <= pm.Nuz_kN;
  const M_cap_at_N = pm.capAtN(input.N_kN);
  const momentOk = axialOk && M_total_kNm <= M_cap_at_N + 0.05;
  const utilizationM = M_cap_at_N > 0 ? M_total_kNm / M_cap_at_N : Infinity;
  const utilizationN = pm.Nuz_kN > 0 ? input.N_kN / pm.Nuz_kN : Infinity;

  // Cover check (Table 3.3)
  const cover = checkCover({
    exposure: input.exposure,
    fcu: input.fcu,
    cover: input.cover,
    linkDia: input.linkDia,
    mainBarDia: input.barDia
  });

  const violations = [];
  let failureMode = null; // 'unstable' | 'buckling' | 'crushing' | 'detailing'

  if (isUnstable) {
    failureMode = 'unstable';
    violations.push({
      category: 'stability',
      clause: 'BS 8110-1:1997 — Table 3.20',
      title: 'تركيبة نهايات غير مستقرة لعمود غير مقيد (Unbraced)',
      message: `العمود Unbraced بحالة علوية ${effTopEnd} وسفلية ${effBotEnd} يمثل آلية حركة جانبية غير مستقرة.`,
      fix: 'غيّر التثبيت إلى Braced أو اختر Condition 1 عند القاعدة.'
    });
  }
  if (!loLimitOk) {
    if (!failureMode) failureMode = 'buckling';
    violations.push({
      category: 'slenderness',
      clause: 'BS 8110-1:1997 — Cl. 3.8.1.7',
      title: 'تجاوز الارتفاع الصافي الحد الأقصى المسموح',
      message: `lo = ${loMm.toFixed(0)} mm أكبر من الحد الأقصى ${maxLoAllowedMm.toFixed(0)} mm.`,
      fix: 'زد أبعاد المقطع (b, h) أو قلل الارتفاع الصافي lo.'
    });
  }
  if (!axialOk) {
    failureMode = 'crushing';
    violations.push({
      category: 'crushing',
      clause: 'BS 8110-1:1997 — Cl. 3.8.3.1 / 3.8.4',
      title: 'سحق الخرسانة — تجاوز التحمل المحوري الأقصى Nuz',
      message: `الحمل المحوري N = ${input.N_kN.toFixed(0)} kN يتجاوز Nuz = ${pm.Nuz_kN.toFixed(0)} kN (0.45fcu·Ac + 0.95fy·Asc).`,
      fix: 'كبّر أبعاد العمود أو ارفع رتبة الخرسانة fcu أو زد الحديد الرأسي Asc.'
    });
  } else if (!momentOk) {
    failureMode = isSlender ? 'buckling' : 'crushing';
    violations.push({
      category: isSlender ? 'buckling' : 'flexure',
      clause: isSlender ? 'BS 8110-1:1997 — Cl. 3.8.3.1 & Table 3.21' : 'BS 8110-1:1997 — Cl. 3.8.4',
      title: isSlender ? 'انبعاج جانبي — فشل العمود النحيف مع العزم الإضافي Madd' : 'تجاوز منحنى التفاعل (P–M Interaction)',
      message: `العزم الكلي M_total = ${M_total_kNm.toFixed(1)} kN·m (يشمل Madd = ${M_add_kNm.toFixed(1)} kN·m، emin = ${eminMm.toFixed(1)} mm) أكبر من مقاومة المقطع ${M_cap_at_N.toFixed(1)} kN·m عند N = ${input.N_kN.toFixed(0)} kN.`,
      fix: isSlender
        ? 'زد أبعاد المقطع لتخفيض النحافة le/b أو اجعل العمود Braced أو زد عدد/قطر الأسياخ.'
        : 'زد تسليح العمود Asc أو أبعاد المقطع (b, h) أو fcu.'
    });
  }
  if (!steelRatioOk) {
    if (!failureMode) failureMode = 'detailing';
    violations.push({
      category: 'detailing',
      clause: 'BS 8110-1:1997 — Cl. 3.12.5.3 / 3.12.6.1',
      title: rhoPct < 0.4 ? 'نسبة التسليح أقل من الحد الأدنى 0.4%' : 'نسبة التسليح أعلى من الحد الأقصى 6.0%',
      message: `نسبة الحديد الحالية ρ = ${rhoPct.toFixed(2)}% (Asc = ${Asc.toFixed(0)} mm²).`,
      fix: rhoPct < 0.4 ? 'زد عدد أو قطر الأسياخ لتتجاوز 0.4%.' : 'قلل الحديد أو كبّر أبعاد المقطع لتقليل النسبة عن 6%.'
    });
  }
  if (!linksOk) {
    violations.push({
      category: 'detailing',
      clause: 'BS 8110-1:1997 — Cl. 3.12.7.1',
      title: 'مخالفة قطر أو تباعد كانات العمود',
      message: `المطلوب: قطر ≥ ${minLinkDia} mm وتباعد ≤ ${maxLinkSpacing.toFixed(0)} mm (12Ø) لمنع انبعاج الأسياخ.`,
      fix: `اضبط الكانات لتكون Ø${minLinkDia} @ ≤ ${Math.floor(maxLinkSpacing)} mm.`
    });
  }
  if (!cover.pass) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Table 3.3',
      title: 'نقص الغطاء الخرساني أو رتبة الخرسانة',
      message: `الغطاء ${input.cover} mm / C${input.fcu} لا يفي ببيئة ${cover.exposureLabelAr}.`,
      fix: `ارفع الغطاء إلى ≥ ${cover.requiredCover} mm والرتبة إلى ≥ C${cover.minGradeRequired}.`
    });
  }

  const allPassed = violations.length === 0;
  const concVol = (input.b / 1000) * (input.h / 1000) * input.lo;
  const score = allPassed ? 94 : Math.max(10, Math.round(((6 - Math.min(5, violations.length)) / 6) * 55));

  return {
    mode: 'column',
    input,
    tableRef,
    effTopEnd,
    effBotEnd,
    beta: betaUsed,
    isUnstable,
    leM,
    leMm,
    slendernessH,
    slendernessB,
    slendernessMax,
    slendernessLimit,
    isSlender,
    loLimitOk,
    maxLoAllowedMm,
    Asc,
    Ag,
    rhoPct,
    steelRatioOk,
    links: { minLinkDia, maxLinkSpacing, pass: linksOk },
    eminMm,
    M_min_kNm,
    betaA,
    K_slender,
    auMm,
    M_add_kNm,
    M_total_kNm,
    M_cap_at_N,
    Nuz_kN: pm.Nuz_kN,
    Nbal_kN: pm.Nbal_kN,
    N_pure_short: pm.N_pure_short,
    interactionPts: pm.pts,
    axialOk,
    momentOk,
    utilizationM,
    utilizationN,
    cover,
    failureMode,
    violations,
    allPassed,
    metrics: { concreteVolumeM3: concVol, score, stars: allPassed ? 3 : 0 }
  };
}

/**
 * 2. Isolated Pad Foundation / Base Design (BS 8110-1:1997 Section 3.11)
 */
export function evaluatePadFoundationDesign(rawInput) {
  const input = {
    L: clamp(Number(rawInput.L) || 2.4, 1.0, 6.0),       // Length X (m)
    B: clamp(Number(rawInput.B) || 2.4, 1.0, 6.0),       // Width Y (m)
    h: clamp(Number(rawInput.h) || 500, 250, 1200),      // Depth h (mm)
    cx: clamp(Number(rawInput.cx) || 400, 200, 900),     // Col X (mm)
    cy: clamp(Number(rawInput.cy) || 400, 200, 900),     // Col Y (mm)
    gk: Math.max(0, Number(rawInput.gk ?? 650)),         // Service dead load (kN)
    qk: Math.max(0, Number(rawInput.qk ?? 350)),         // Service live load (kN)
    qa: clamp(Number(rawInput.qa) || 200, 50, 600),      // Allowable bearing pressure (kN/m²)
    hasBlinding: rawInput.hasBlinding !== false,         // Cl. 3.3.1.4: 40mm on blinding vs 75mm soil
    cover: clamp(Number(rawInput.cover) || 50, 20, 100),
    exposure: rawInput.exposure || 'Moderate',
    fcu: clamp(Number(rawInput.fcu) || 35, 25, 50),
    fy: Number(rawInput.fy) === 250 ? 250 : 460,
    barDiaX: clamp(Number(rawInput.barDiaX) || 16, 10, 32),
    barSpacingX: clamp(Number(rawInput.barSpacingX) || 150, 75, 300),
    barDiaY: clamp(Number(rawInput.barDiaY) || 16, 10, 32),
    barSpacingY: clamp(Number(rawInput.barSpacingY) || 150, 75, 300)
  };

  const area = input.L * input.B;
  const selfWeight_kN = BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * area * (input.h / 1000);

  // SLS Bearing Pressure check: (Gk + Qk) / (L * B) <= qa (plus display total with SW)
  const N_sls = input.gk + input.qk;
  const p_sls = N_sls / area;
  const p_sls_withSW = (N_sls + selfWeight_kN) / area;
  const soilOk = p_sls <= input.qa + 1e-6;

  // ULS Net soil reaction (self-weight cancels out in bending & shear)
  const N_uls = BS8110_CONSTANTS.GAMMA_G_MAX * input.gk + BS8110_CONSTANTS.GAMMA_Q_MAX * input.qk;
  const p_u = N_uls / area; // kN/m²

  // Effective depths
  const dx = Math.max(100, input.h - input.cover - input.barDiaX / 2);
  const dy = Math.max(90, input.h - input.cover - input.barDiaX - input.barDiaY / 2);
  const dAvg = (dx + dy) / 2;

  // Critical Bending Moment at column face (Cl. 3.11.2.2) — per m width & total
  const ax = Math.max(0, (input.L - input.cx / 1000) / 2);
  const ay = Math.max(0, (input.B - input.cy / 1000) / 2);
  const mxPerM = (p_u * ax * ax) / 2; // kN·m/m
  const myPerM = (p_u * ay * ay) / 2;
  const Mx_total = mxPerM * input.B;
  const My_total = myPerM * input.L;

  const minRatio = input.fy <= 250 ? 0.0024 : 0.0013;
  const fyd = BS8110_CONSTANTS.STEEL_DESIGN_FACTOR * input.fy; // 0.95fy

  const evalDirFlex = (mPerM, d, dia, sp) => {
    const M = mPerM * 1e6;
    const K = M / (1000 * d * d * input.fcu);
    const Kc = Math.min(K, BS8110_CONSTANTS.K_PRIME);
    const z = Math.min(0.95 * d, d * (0.5 + Math.sqrt(Math.max(0, 0.25 - Kc / 0.9))));
    const As_req = M > 0 ? M / (fyd * z) : 0;
    const As_min = minRatio * 1000 * input.h;
    const As_req_gov = Math.max(As_req, As_min);
    const As_prov = barAreaPerMeter(dia, sp);
    return {
      mPerM, K, z, As_req, As_min, As_req_gov, As_prov,
      pass: K <= BS8110_CONSTANTS.K_PRIME && As_prov + 0.5 >= As_req_gov
    };
  };

  const flexX = evalDirFlex(mxPerM, dx, input.barDiaX, input.barSpacingX);
  const flexY = evalDirFlex(myPerM, dy, input.barDiaY, input.barSpacingY);

  // One-Way Beam Shear at 1.0d from column face (Cl. 3.11.3.3)
  const dist1dX = Math.max(0, ax - dx / 1000);
  const dist1dY = Math.max(0, ay - dy / 1000);
  const Vx_kN = p_u * input.B * dist1dX;
  const Vy_kN = p_u * input.L * dist1dY;
  const vx = dist1dX > 0 ? (Vx_kN * 1000) / (input.B * 1000 * dx) : 0;
  const vy = dist1dY > 0 ? (Vy_kN * 1000) / (input.L * 1000 * dy) : 0;
  const vcx = computeVcTable38(flexX.As_prov, 1000, dx, input.fcu);
  const vcy = computeVcTable38(flexY.As_prov, 1000, dy, input.fcu);
  const beamShearOk = vx <= vcx && vy <= vcy;

  // Punching Shear (Cl. 3.11.3.4 / Cl. 3.7.7)
  const u0 = 2 * (input.cx + input.cy);
  const v_face = (N_uls * 1000) / (u0 * dAvg);
  const v_max = Math.min(0.8 * Math.sqrt(input.fcu), 5.0);
  const faceOk = v_face <= v_max;

  const sideX15 = input.cx / 1000 + 3 * (dAvg / 1000);
  const sideY15 = input.cy / 1000 + 3 * (dAvg / 1000);
  const perimInsideBase = sideX15 < input.L && sideY15 < input.B;
  const u1 = 2 * (input.cx + input.cy) + 12 * dAvg;
  const A_inside = Math.min(area, sideX15 * sideY15);
  const V_punch = perimInsideBase ? Math.max(0, N_uls - p_u * A_inside) : 0;
  const v1 = perimInsideBase ? (V_punch * 1000) / (u1 * dAvg) : 0;
  const vcAvg = computeVcTable38((flexX.As_prov + flexY.As_prov) / 2, 1000, dAvg, input.fcu);
  const punch15Ok = !perimInsideBase || v1 <= vcAvg;
  const punchOk = faceOk && punch15Ok;

  // Cover check: Table 3.3 + Cl. 3.3.1.4 (75mm directly on soil, 40mm on blinding!)
  const table33 = checkCover({
    exposure: input.exposure,
    fcu: input.fcu,
    cover: input.cover,
    linkDia: 0,
    mainBarDia: Math.max(input.barDiaX, input.barDiaY)
  });
  const minFoundationCover = input.hasBlinding ? 40 : 75;
  const reqCoverGov = Math.max(table33.requiredCover, minFoundationCover);
  const coverOk = input.cover >= reqCoverGov && input.fcu >= table33.minGradeRequired;

  const violations = [];
  let failureMode = null;

  if (!soilOk) {
    failureMode = 'soil';
    violations.push({
      category: 'soil',
      clause: 'BS 8110-1:1997 — Cl. 3.11.1 (SLS Bearing)',
      title: 'تجاوز قدرة تحمل التربة المسموحة (qa)',
      message: `إجهاد التربة التشغيلي (Gk+Qk)/(L×B) = ${p_sls.toFixed(1)} kN/m² أكبر من المسموح qa = ${input.qa.toFixed(0)} kN/m² (ومع الوزن الذاتي ${p_sls_withSW.toFixed(1)} kN/m²).`,
      fix: 'كبّر أبعاد القاعدة (L, B) لخفض الإجهاد تحت المسموح qa.'
    });
  }
  if (!punchOk) {
    failureMode = 'punching';
    violations.push({
      category: 'punching',
      clause: 'BS 8110-1:1997 — Cl. 3.11.3.4',
      title: !faceOk ? 'فشل القص الثاقب عند وجه العمود' : 'فشل القص الثاقب عند محيط 1.5d',
      message: !faceOk
        ? `v_face = ${v_face.toFixed(2)} N/mm² > vmax = ${v_max.toFixed(2)} N/mm².`
        : `v1 = ${v1.toFixed(2)} N/mm² > vc = ${vcAvg.toFixed(2)} N/mm² (V_punch = ${V_punch.toFixed(0)} kN).`,
      fix: 'ارفع سمك القاعدة h أو أبعاد العمود أو رتبة الخرسانة fcu.'
    });
  }
  if (!beamShearOk) {
    if (!failureMode) failureMode = 'shear';
    violations.push({
      category: 'shear',
      clause: 'BS 8110-1:1997 — Cl. 3.11.3.3',
      title: 'فشل القص أحادي الاتجاه (1.0d من وجه العمود)',
      message: `vx = ${vx.toFixed(2)} / vcx = ${vcx.toFixed(2)} | vy = ${vy.toFixed(2)} / vcy = ${vcy.toFixed(2)} N/mm².`,
      fix: 'ارفع سمك القاعدة h أو زد نسبة التسليح السفلية أو fcu.'
    });
  }
  if (!flexX.pass || !flexY.pass) {
    if (!failureMode) failureMode = 'flexure';
    violations.push({
      category: 'flexure',
      clause: 'BS 8110-1:1997 — Cl. 3.11.2.2 (0.95fy)',
      title: 'نقص تسليح الانحناء السفلي بالقاعدة',
      message: `الاتجاه X: As = ${flexX.As_prov.toFixed(0)} / ${flexX.As_req_gov.toFixed(0)} | الاتجاه Y: As = ${flexY.As_prov.toFixed(0)} / ${flexY.As_req_gov.toFixed(0)} mm²/m.`,
      fix: 'زد قطر أسياخ الشبكة السفلية أو قلل التباعد أو ارفع السمك h.'
    });
  }
  if (!coverOk) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Cl. 3.3.1.4 & Table 3.3',
      title: input.hasBlinding
        ? 'نقص الغطاء الخرساني فوق خرسانة النظافة (>= 40mm)'
        : 'نقص الغطاء الخرساني مباشرة على التربة (>= 75mm)',
      message: `الموفر ${input.cover} mm / C${input.fcu} بينما المطلوب >= ${reqCoverGov} mm / C${table33.minGradeRequired} (${input.hasBlinding ? 'مع نظافة Blinding' : 'بدون نظافة — تربة مباشرة'}).`,
      fix: `ارفع الغطاء إلى ${reqCoverGov} mm على الأقل أو فعّل طبقة خرسانة النظافة.`
    });
  }

  const allPassed = violations.length === 0;
  const concVol = area * (input.h / 1000);
  const score = allPassed ? 95 : Math.max(12, Math.round(((5 - Math.min(4, violations.length)) / 5) * 55));

  return {
    mode: 'pad_foundation',
    input,
    area,
    selfWeight_kN,
    loads: { N_sls, N_uls, p_sls, p_sls_withSW, p_u },
    soilOk,
    d: { dx, dy, avg: dAvg },
    projections: { ax, ay },
    moments: { mxPerM, myPerM, Mx_total, My_total },
    flexX,
    flexY,
    beamShear: { dist1dX, dist1dY, Vx_kN, Vy_kN, vx, vy, vcx, vcy, pass: beamShearOk },
    punching: { u0, u1, v_face, v_max, faceOk, perimInsideBase, sideX15, sideY15, V_punch, v1, vcAvg, punch15Ok, pass: punchOk },
    cover: { ...table33, minFoundationCover, requiredCover: reqCoverGov, pass: coverOk },
    failureMode,
    violations,
    allPassed,
    metrics: { concreteVolumeM3: concVol, score, stars: allPassed ? 3 : 0 }
  };
}
