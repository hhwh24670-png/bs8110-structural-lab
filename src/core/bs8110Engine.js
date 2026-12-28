/**
 * BS 8110-1:1997 Reinforced Concrete Beam Design & Verification Engine
 * Pure standalone ES module (zero DOM / Three.js dependencies).
 *
 * Strictly follows BS 8110-1:1997 (incorporating Amendment No. 6, γm = 1.05 for steel):
 *  - Table 2.1: Load combinations (1.4Gk + 1.6Qk max, 1.0Gk beneficial)
 *  - Table 2.2: Material partial safety factors (γm steel = 1.05 -> 0.95fy, concrete = 1.50, shear = 1.25)
 *  - Table 3.3: Nominal cover for durability (Mild, Moderate, Severe)
 *  - Clause 3.4.4.4: Flexural design (K' = 0.156, singly & doubly reinforced)
 *  - Clause 3.4.5, Tables 3.7 & 3.8: Shear stress, vc, minimum & designed links, spacing <= 0.75d
 *  - Clause 3.4.6, Tables 3.9–3.11: Span/effective depth deflection check (MF_t <= 2.0, MF_c <= 1.5)
 *  - Clause 3.12.5.3 / Table 3.25 & 3.12.6.1: Minimum & maximum reinforcement areas
 *  - Clause 3.12.11.1: Clear bar spacing rules (normal max aggregate 20 mm)
 */

export const BS8110_CONSTANTS = Object.freeze({
  GAMMA_G_MAX: 1.4,       // Table 2.1: Adverse dead load
  GAMMA_Q_MAX: 1.6,       // Table 2.1: Adverse imposed load
  GAMMA_G_MIN: 1.0,       // Table 2.1: Beneficial dead load
  GAMMA_M_STEEL: 1.05,    // Table 2.2 (1997): Reinforcement partial safety factor
  GAMMA_M_CONCRETE: 1.50, // Table 2.2: Concrete flexure/compression
  GAMMA_M_SHEAR: 1.25,    // Table 2.2: Concrete shear
  STEEL_DESIGN_FACTOR: 0.95, // 1 / 1.05 ≈ 0.9524, BS 8110-1:1997 uses 0.95fy
  K_PRIME: 0.156,         // Cl. 3.4.4.4: Redistribution <= 10% (βb >= 0.9)
  MAX_Z_FACTOR: 0.95,     // Cl. 3.4.4.4: z <= 0.95d
  MAX_SHEAR_ABS: 5.0,     // Cl. 3.4.5.2: 5 N/mm² absolute cap
  MAX_SHEAR_SQRT_COEFF: 0.8, // Cl. 3.4.5.2: 0.8 * sqrt(fcu)
  MIN_LINK_STRESS: 0.4,   // Table 3.7: 0.4 * bv / (0.95 * fyv)
  MAX_LINK_SPACING_FACTOR: 0.75, // Cl. 3.4.5.5: sv <= 0.75d
  CONCRETE_UNIT_WEIGHT: 24, // kN/m³ reinforced concrete (normal weight)
  STEEL_MODULUS: 200000,  // N/mm²
  ULTIMATE_CONCRETE_STRAIN: 0.0035,
  MAX_AGG_SIZE: 20,       // mm nominal maximum aggregate
  VALID_CONCRETE_GRADES: Object.freeze([25, 30, 35, 40, 45, 50]),
  VALID_STEEL_GRADES: Object.freeze([250, 460]),
  BASIC_LD_RATIOS: Object.freeze({
    cantilever: 7,   // Table 3.9
    simple: 20,      // Table 3.9
    continuous: 26   // Table 3.9
  }),
  // Table 3.3 — Nominal cover (mm) for 20 mm normal-weight aggregate
  // Note: Mild lists C30 as lowest standard grade; C25 may only be used if relaxed by max 5 N/mm² (Cl. 3.3.5.1 note)
  COVER_TABLE_3_3: Object.freeze({
    Mild: Object.freeze({
      labelAr: 'خفيفة (Mild)',
      minGrade: 30,
      relaxedGrade: 25,
      covers: Object.freeze({ 25: 25, 30: 25, 35: 20, 40: 20, 45: 20, 50: 20 })
    }),
    Moderate: Object.freeze({
      labelAr: 'متوسطة (Moderate)',
      minGrade: 35,
      relaxedGrade: 35,
      covers: Object.freeze({ 35: 35, 40: 30, 45: 25, 50: 20 })
    }),
    Severe: Object.freeze({
      labelAr: 'قاسية (Severe)',
      minGrade: 40,
      relaxedGrade: 40,
      covers: Object.freeze({ 40: 40, 45: 30, 50: 25 })
    })
  }),
  SUPPORT_LABELS_AR: Object.freeze({
    simple: 'بسيط الارتكاز (Simply Supported)',
    cantilever: 'كابولي (Cantilever)',
    continuous: 'مستمر (Continuous)'
  })
});

export function barArea(diameterMm) {
  return (Math.PI * diameterMm * diameterMm) / 4;
}

export function steelArea(count, diameterMm) {
  if (!count || count <= 0 || !diameterMm || diameterMm <= 0) return 0;
  return count * barArea(diameterMm);
}

/**
 * Clamp helper
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute bar row layout and exact centroid distance from the outer concrete face.
 * Respects cover, link diameter, and minimum horizontal clear spacing max(dia, h_agg+5 = 25 mm).
 */
export function computeBarLayout(b, cover, linkDia, count, dia) {
  if (!count || count <= 0) {
    return {
      count: 0,
      dia,
      layers: [],
      centroidFromFace: cover + linkDia + dia / 2,
      minClearSpacingReq: Math.max(dia, BS8110_CONSTANTS.MAX_AGG_SIZE + 5),
      actualClearSpacing: Infinity,
      maxBarsPerLayer: 0,
      fitsCleanly: true,
      congested: false,
      spacingOk: true
    };
  }

  const innerWidth = b - 2 * (cover + linkDia);
  const minClear = Math.max(dia, BS8110_CONSTANTS.MAX_AGG_SIZE + 5);
  const maxBarsPerLayer = Math.max(
    1,
    Math.floor((innerWidth + minClear) / (dia + minClear))
  );

  const layers = [];
  let remaining = count;
  let layerIdx = 0;
  const verticalGap = Math.max(dia, BS8110_CONSTANTS.MAX_AGG_SIZE + 5);

  // Place bars in up to 3 layers (flagging >2 layers as congested)
  while (remaining > 0 && layerIdx < 3) {
    const cap = layerIdx === 2 ? remaining : Math.min(remaining, Math.max(2, maxBarsPerLayer));
    const nInLayer = Math.min(remaining, cap);
    const yFromFace = cover + linkDia + dia / 2 + layerIdx * (dia + verticalGap);

    const xPositions = [];
    if (nInLayer === 1) {
      xPositions.push(0);
    } else {
      const span = Math.max(0, innerWidth - dia);
      for (let i = 0; i < nInLayer; i++) {
        xPositions.push(-span / 2 + (span * i) / (nInLayer - 1));
      }
    }

    const actualClear =
      nInLayer > 1 ? Math.max(0, (innerWidth - nInLayer * dia) / (nInLayer - 1)) : innerWidth - dia;

    layers.push({ nInLayer, yFromFace, xPositions, actualClear });
    remaining -= nInLayer;
    layerIdx += 1;
  }

  const centroidFromFace =
    layers.reduce((sum, l) => sum + l.nInLayer * l.yFromFace, 0) / count;
  const worstClearSpacing = Math.min(...layers.map((l) => l.actualClear));
  const spacingOk = worstClearSpacing >= minClear - 0.1 && innerWidth >= dia;
  const congested = layers.length > 2 || !spacingOk;

  return {
    count,
    dia,
    layers,
    centroidFromFace,
    minClearSpacingReq: minClear,
    actualClearSpacing: worstClearSpacing,
    maxBarsPerLayer,
    fitsCleanly: layers.length <= 2 && spacingOk,
    congested,
    spacingOk
  };
}

/**
 * Load combination calculations per Table 2.1 (BS 8110-1:1997)
 */
export function computeLoads(input) {
  const b = Number(input.b);
  const h = Number(input.h);
  const gkUser = Math.max(0, Number(input.gk));
  const qk = Math.max(0, Number(input.qk));
  const includeSelfWeight = input.includeSelfWeight !== false;

  const selfWeight = includeSelfWeight
    ? BS8110_CONSTANTS.CONCRETE_UNIT_WEIGHT * (b / 1000) * (h / 1000)
    : 0;
  const gkTotal = gkUser + selfWeight;

  // Table 2.1
  const wu = BS8110_CONSTANTS.GAMMA_G_MAX * gkTotal + BS8110_CONSTANTS.GAMMA_Q_MAX * qk; // kN/m
  const wMin = BS8110_CONSTANTS.GAMMA_G_MIN * gkTotal; // kN/m (beneficial / dead only)
  const wService = gkTotal + qk; // kN/m unfactored service load (for visual deflection comparison)

  return {
    gkUser,
    selfWeight,
    gkTotal,
    qk,
    wu,
    wMin,
    wService,
    includeSelfWeight,
    combinationMaxText: `1.4Gk + 1.6Qk = ${wu.toFixed(2)} kN/m`,
    combinationMinText: `1.0Gk = ${wMin.toFixed(2)} kN/m`
  };
}

/**
 * Compute internal forces V(x) [kN] and M(x) [kN·m] (sagging positive).
 * All three models satisfy dM/dx = V(x) rigorously.
 */
export function analyzeBeam(spanM, supportType, wu, wMin, samples = 81) {
  const L = spanM;
  const points = [];

  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const x = t * L;
    let V = 0;
    let M = 0;
    let Vmin = 0;
    let Mmin = 0;

    if (supportType === 'cantilever') {
      // Fixed at x = 0, free at x = L
      V = wu * (L - x);
      M = -0.5 * wu * (L - x) * (L - x);
      Vmin = wMin * (L - x);
      Mmin = -0.5 * wMin * (L - x) * (L - x);
    } else if (supportType === 'continuous') {
      // Symmetric continuous interior span (fixed-end parabolic equilibrium):
      // M_hog = -wL²/12 at supports, M_sag = +wL²/24 at midspan, V = ±wL/2
      V = wu * (L / 2 - x);
      M = -(wu * L * L) / 12 + (wu * L * x) / 2 - 0.5 * wu * x * x;
      Vmin = wMin * (L / 2 - x);
      Mmin = -(wMin * L * L) / 12 + (wMin * L * x) / 2 - 0.5 * wMin * x * x;
    } else {
      // Simply supported: M_sag = +wL²/8, V = ±wL/2
      V = wu * (L / 2 - x);
      M = 0.5 * wu * x * (L - x);
      Vmin = wMin * (L / 2 - x);
      Mmin = 0.5 * wMin * x * (L - x);
    }

    points.push({ x, t, V, M, Vmin, Mmin });
  }

  let M_sag_max = 0;
  let M_hog_max = 0;
  let V_max = 0;
  let x_M_sag = L / 2;
  let x_M_hog = 0;
  let x_V_max = 0;

  for (const p of points) {
    if (p.M > M_sag_max) {
      M_sag_max = p.M;
      x_M_sag = p.x;
    }
    if (-p.M > M_hog_max) {
      M_hog_max = -p.M;
      x_M_hog = p.x;
    }
    if (Math.abs(p.V) > V_max) {
      V_max = Math.abs(p.V);
      x_V_max = p.x;
    }
  }

  // Exact analytical peaks
  if (supportType === 'cantilever') {
    M_sag_max = 0;
    M_hog_max = (wu * L * L) / 2;
    V_max = wu * L;
    x_M_hog = 0;
    x_V_max = 0;
  } else if (supportType === 'continuous') {
    M_sag_max = (wu * L * L) / 24;
    M_hog_max = (wu * L * L) / 12;
    V_max = (wu * L) / 2;
    x_M_sag = L / 2;
    x_M_hog = 0;
    x_V_max = 0;
  } else {
    M_sag_max = (wu * L * L) / 8;
    M_hog_max = 0;
    V_max = (wu * L) / 2;
    x_M_sag = L / 2;
    x_V_max = 0;
  }

  const M_design = Math.max(M_sag_max, M_hog_max);
  const dominantSign = M_hog_max > M_sag_max ? 'hogging' : 'sagging';

  return {
    points,
    M_sag_max,
    M_hog_max,
    M_design,
    dominantSign,
    V_max,
    x_M_sag,
    x_M_hog,
    x_V_max
  };
}

/**
 * Evaluate a rectangular RC section for bending moment M (kN·m) per BS 8110-1:1997 Cl. 3.4.4.4.
 */
export function checkFlexureSection({
  M_kNm,
  b,
  h,
  d,
  dPrime,
  fcu,
  fy,
  As_prov,
  As_prime_prov,
  label = 'القطاع الحرج'
}) {
  const M = Math.max(0, M_kNm) * 1e6; // N·mm
  const fyd = BS8110_CONSTANTS.STEEL_DESIGN_FACTOR * fy; // 0.95 * fy (γm = 1.05)
  const K_prime = BS8110_CONSTANTS.K_PRIME; // 0.156

  const K = d > 0 ? M / (b * d * d * fcu) : Infinity;
  const requiresCompressionSteel = K > K_prime;

  let z = 0;
  let x = 0;
  let As_req = 0;
  let As_prime_req = 0;
  let fsc = fyd;
  let compressionYields = true;
  let dPrimeOverX = 0;

  if (!requiresCompressionSteel) {
    // Singly reinforced section — Cl. 3.4.4.4
    const rad = Math.max(0, 0.25 - K / 0.9);
    z = Math.min(BS8110_CONSTANTS.MAX_Z_FACTOR * d, d * (0.5 + Math.sqrt(rad)));
    x = (d - z) / 0.45;
    As_req = M > 0 && z > 0 ? M / (fyd * z) : 0;
    As_prime_req = 0;
  } else {
    // Doubly reinforced section — Cl. 3.4.4.4
    z = Math.min(BS8110_CONSTANTS.MAX_Z_FACTOR * d, d * (0.5 + Math.sqrt(0.25 - K_prime / 0.9)));
    x = (d - z) / 0.45;
    dPrimeOverX = x > 0 ? dPrime / x : 1;

    // Compression steel strain compatibility with εcu = 0.0035 and γm = 1.05
    const strainLimit = fyd / BS8110_CONSTANTS.STEEL_MODULUS; // e.g. 437/200000 = 0.002185 for fy=460
    const epsSC = BS8110_CONSTANTS.ULTIMATE_CONCRETE_STRAIN * (1 - dPrimeOverX);
    if (epsSC >= strainLimit) {
      fsc = fyd;
      compressionYields = true;
    } else {
      fsc = Math.max(0, BS8110_CONSTANTS.STEEL_MODULUS * epsSC);
      compressionYields = false;
    }

    const leverArmSteel = Math.max(10, d - dPrime);
    As_prime_req = fsc > 0 ? ((K - K_prime) * fcu * b * d * d) / (fsc * leverArmSteel) : Infinity;
    As_req =
      (K_prime * fcu * b * d * d) / (fyd * z) +
      As_prime_req * (fsc / fyd);
  }

  // Compute actual section ultimate moment capacity M_cap (N·mm) respecting x <= x_bal (K' = 0.156)
  const x_bal = (d - d * (0.5 + Math.sqrt(0.25 - K_prime / 0.9))) / 0.45; // ≈ 0.4958 d
  const M_conc_bal = K_prime * fcu * b * d * d;
  const z_bal = d - 0.45 * x_bal;

  // Neutral axis check for concrete compression block vs steel tension
  const fsc_at_bal = Math.min(
    fyd,
    Math.max(0, BS8110_CONSTANTS.STEEL_MODULUS * BS8110_CONSTANTS.ULTIMATE_CONCRETE_STRAIN * (1 - dPrime / Math.max(1, x_bal)))
  );
  const T_prov = fyd * As_prov;
  const C_comp_bal = fsc_at_bal * As_prime_prov;
  const C_conc_bal = 0.45 * fcu * b * 0.9 * x_bal;

  let M_cap = 0;
  let failureMode = 'none';
  if (T_prov <= C_conc_bal + C_comp_bal) {
    // Ductile / under-reinforced: solve for neutral axis x accurately
    let x_act = (T_prov - fyd * As_prime_prov) / (0.405 * fcu * b);
    if (As_prime_prov > 0 && x_act < 2.67 * dPrime) {
      // Solve quadratic when compression steel may not have yielded
      const A = 0.405 * fcu * b;
      const B = 700 * As_prime_prov - T_prov;
      const C = -700 * dPrime * As_prime_prov;
      const disc = Math.max(0, B * B - 4 * A * C);
      x_act = (-B + Math.sqrt(disc)) / (2 * A);
      // Verify capped stress doesn't exceed fyd
      const fsc_trial = Math.min(fyd, Math.max(0, 700 * (1 - dPrime / Math.max(1, x_act))));
      const x_re = (T_prov - fsc_trial * As_prime_prov) / (0.405 * fcu * b);
      x_act = Math.max(0, Math.min(x_bal, x_re));
    } else {
      x_act = Math.max(0, Math.min(x_bal, x_act));
    }
    const fsc_act = Math.min(fyd, Math.max(0, 700 * (1 - dPrime / Math.max(1, x_act))));
    const C_conc = 0.405 * fcu * b * x_act;
    const C_comp = fsc_act * As_prime_prov;
    // Take moments about tension steel centroid
    M_cap = C_conc * (d - 0.45 * x_act) + C_comp * Math.max(0, d - dPrime);
  } else {
    // Over-reinforced / compression-controlled capacity capped at x_bal (K' = 0.156)
    M_cap = M_conc_bal + fsc_at_bal * As_prime_prov * Math.max(0, d - dPrime);
  }

  // Clamp M_cap against tension steel yielding limit just in case
  if (As_prime_prov > 0 && z_bal > 0) {
    M_cap = Math.max(0, M_cap);
  }
  const M_cap_kNm = M_cap / 1e6;

  // Table 3.25 — Minimum & maximum reinforcement areas (rectangular beams)
  const minRatio = fy <= 250 ? 0.0024 : 0.0013; // 0.24% mild, 0.13% high yield
  const As_min = minRatio * b * h;
  const As_max = 0.04 * b * h; // Cl. 3.12.6.1: 4% of gross concrete area
  const As_prime_min = requiresCompressionSteel ? 0.002 * b * h : 0; // Table 3.25: 0.2% b*h

  const tensionSteelOk = As_prov + 0.5 >= As_req;
  const compSteelOk = !requiresCompressionSteel || As_prime_prov + 0.5 >= As_prime_req;
  const minSteelOk = As_prov >= As_min;
  const maxSteelOk = As_prov <= As_max && As_prime_prov <= As_max;
  const capacityOk = M_kNm <= M_cap_kNm + 0.05;
  const pass = M_kNm === 0
    ? minSteelOk && maxSteelOk
    : tensionSteelOk && compSteelOk && minSteelOk && maxSteelOk && capacityOk;

  if (!pass) {
    if (!compSteelOk) failureMode = 'compression_steel';
    else if (!tensionSteelOk || !capacityOk) failureMode = 'tension_bending';
    else if (!minSteelOk) failureMode = 'min_steel';
    else if (!maxSteelOk) failureMode = 'max_steel';
  }

  const utilization = M_cap_kNm > 0 ? M_kNm / M_cap_kNm : Infinity;

  return {
    label,
    M_kNm,
    M_cap_kNm,
    utilization,
    K,
    K_prime,
    requiresCompressionSteel,
    z,
    x,
    x_bal,
    dPrimeOverX,
    compressionYields,
    fsc,
    fyd,
    As_req,
    As_prime_req,
    As_prov,
    As_prime_prov,
    As_min,
    As_prime_min,
    As_max,
    tensionSteelOk,
    compSteelOk,
    minSteelOk,
    maxSteelOk,
    capacityOk,
    failureMode,
    pass
  };
}

/**
 * Shear Check per BS 8110-1:1997 Cl. 3.4.5, Tables 3.7 and 3.8
 */
export function checkShear({
  V_max_kN,
  bv,
  d,
  fcu,
  fyv,
  As_prov_tension,
  linkDia,
  linkLegs,
  linkSpacing,
  wu,
  spanM
}) {
  const V = Math.max(0, V_max_kN) * 1000; // N
  const v = d > 0 ? V / (bv * d) : Infinity; // N/mm²
  const v_max = Math.min(
    BS8110_CONSTANTS.MAX_SHEAR_SQRT_COEFF * Math.sqrt(fcu),
    BS8110_CONSTANTS.MAX_SHEAR_ABS
  );
  const fydv = BS8110_CONSTANTS.STEEL_DESIGN_FACTOR * fyv; // 0.95 * fyv

  // Table 3.8 concrete shear stress vc (γm = 1.25)
  const rhoRaw = d > 0 ? (100 * As_prov_tension) / (bv * d) : 0.15;
  const rhoTerm = clamp(rhoRaw, 0.15, 3.0);
  const depthTerm = Math.max(400 / Math.max(1, d), 1.0); // Beams with min links
  const fcuTerm = Math.min(fcu, 40) / 25;

  const vc =
    ((0.79 * Math.cbrt(rhoTerm) * Math.pow(depthTerm, 0.25)) / BS8110_CONSTANTS.GAMMA_M_SHEAR) *
    Math.cbrt(fcuTerm);

  const Asv = linkLegs * barArea(linkDia); // mm²
  const sv = Math.max(1, Number(linkSpacing));
  const Asv_sv_prov = Asv / sv; // mm²/mm

  const Asv_sv_min = (BS8110_CONSTANTS.MIN_LINK_STRESS * bv) / fydv; // 0.4 * bv / (0.95 * fyv)
  const Asv_sv_design = v > vc + 0.4 ? (bv * (v - vc)) / fydv : 0;
  const Asv_sv_req = Math.max(Asv_sv_min, Asv_sv_design);

  const sv_max = BS8110_CONSTANTS.MAX_LINK_SPACING_FACTOR * d; // 0.75 * d
  const sv_req_for_prov_links = Asv_sv_req > 0 ? Math.min(sv_max, Asv / Asv_sv_req) : sv_max;

  let zone = 'min_links';
  if (v > v_max) zone = 'crushing';
  else if (v > vc + 0.4) zone = 'design_links';
  else if (v > 0.5 * vc) zone = 'min_links';
  else zone = 'nominal';

  // Shear capacity with provided links
  const v_cap_links = Asv_sv_prov >= Asv_sv_min - 1e-6
    ? Math.min(v_max, Math.max(vc + 0.4, vc + (Asv_sv_prov * fydv) / bv))
    : vc; // Insufficient links
  const V_cap_kN = (v_cap_links * bv * d) / 1000;

  // Compute length near high-shear support where v > vc + 0.4
  const V_threshold_kN = ((vc + 0.4) * bv * d) / 1000;
  const criticalShearLength =
    wu > 0 && V_max_kN > V_threshold_kN
      ? Math.min(spanM / 2, (V_max_kN - V_threshold_kN) / wu)
      : 0;

  const vMaxOk = v <= v_max + 1e-6;
  const linksAreaOk = Asv_sv_prov >= Asv_sv_req - 1e-6;
  const spacingOk = sv <= sv_max + 0.5;
  const pass = vMaxOk && linksAreaOk && spacingOk;

  let failureMode = 'none';
  if (!vMaxOk) failureMode = 'web_crushing';
  else if (!linksAreaOk) failureMode = 'insufficient_links';
  else if (!spacingOk) failureMode = 'spacing_exceeded';

  const utilization = v_cap_links > 0 ? v / v_cap_links : Infinity;

  return {
    V_max_kN,
    V_cap_kN,
    v,
    v_max,
    vc,
    v_cap_links,
    rhoTerm,
    depthTerm,
    fcuTerm,
    Asv,
    sv,
    sv_max,
    sv_req_for_prov_links,
    Asv_sv_min,
    Asv_sv_design,
    Asv_sv_req,
    Asv_sv_prov,
    zone,
    V_threshold_kN,
    criticalShearLength,
    vMaxOk,
    linksAreaOk,
    spacingOk,
    failureMode,
    utilization,
    pass
  };
}

/**
 * Deflection Check per BS 8110-1:1997 Cl. 3.4.6, Tables 3.9, 3.10, and 3.11
 */
export function checkDeflection({
  spanM,
  supportType,
  b,
  d,
  M_kNm,
  fy,
  As_req,
  As_prov,
  As_prime_prov,
  beta_b = 1.0
}) {
  const basicLd = BS8110_CONSTANTS.BASIC_LD_RATIOS[supportType] ?? 20;
  // Cl. 3.4.6.3: For spans > 10 m (except cantilevers), multiply by 10 / span
  const spanFactor = supportType !== 'cantilever' && spanM > 10 ? 10 / spanM : 1.0;

  // Table 3.10 — BS 8110-1:1997 with γm = 1.05 uses fs = (2/3) * fy * (As_req / As_prov) * (1 / βb)
  const effectiveAsReq = Math.max(0, As_req);
  const ratio = As_prov > 0 ? effectiveAsReq / As_prov : 10;
  const fs = (2 / 3) * fy * ratio * (1 / beta_b);

  const M_bd2 = d > 0 ? (Math.max(0, M_kNm) * 1e6) / (b * d * d) : 0;
  const mfT_raw = 0.55 + (477 - fs) / (120 * (0.9 + M_bd2));
  const MF_t = clamp(mfT_raw, 0.55, 2.0); // Table 3.10: <= 2.0

  // Table 3.11 — Compression reinforcement modification factor
  const rhoPrime = d > 0 ? (100 * As_prime_prov) / (b * d) : 0;
  const mfC_raw = 1 + rhoPrime / (3 + rhoPrime);
  const MF_c = Math.min(1.5, mfC_raw); // Table 3.11: <= 1.5

  const allowableLd = basicLd * spanFactor * MF_t * MF_c;
  const actualLd = d > 0 ? (spanM * 1000) / d : Infinity;
  const pass = actualLd <= allowableLd + 1e-6;
  const utilization = allowableLd > 0 ? actualLd / allowableLd : Infinity;

  return {
    basicLd,
    spanFactor,
    fs,
    M_bd2,
    mfT_raw,
    MF_t,
    rhoPrime,
    mfC_raw,
    MF_c,
    allowableLd,
    actualLd,
    utilization,
    pass
  };
}

/**
 * Nominal concrete cover & durability check per BS 8110-1:1997 Table 3.3 and Cl. 3.3.1.2
 */
export function checkCover({ exposure, fcu, cover, linkDia, mainBarDia }) {
  const row = BS8110_CONSTANTS.COVER_TABLE_3_3[exposure] || BS8110_CONSTANTS.COVER_TABLE_3_3.Mild;
  const gradeOkStrict = fcu >= row.minGrade;
  const gradeOkRelaxed = fcu >= row.relaxedGrade;

  // Lookup required cover for selected fcu (or nearest higher grade if fcu < minGrade)
  let reqDurabilityCover = row.covers[fcu];
  if (reqDurabilityCover === undefined) {
    reqDurabilityCover = row.covers[row.minGrade];
  }

  // Cl. 3.3.1.2: Nominal cover to main bars >= main bar diameter
  const barCoverOk = cover + linkDia >= mainBarDia;
  const minCoverForMainBar = Math.max(0, mainBarDia - linkDia);
  // Cl. 3.3.1.3: Minimum cover >= max agg size (20 mm) for standard durability
  const minCoverAgg = BS8110_CONSTANTS.MAX_AGG_SIZE;

  const requiredCover = Math.max(reqDurabilityCover, minCoverForMainBar, minCoverAgg);
  const coverOk = cover >= reqDurabilityCover && barCoverOk;
  const pass = coverOk && gradeOkRelaxed;

  let relaxedGradeNote = null;
  if (!gradeOkStrict && gradeOkRelaxed) {
    relaxedGradeNote = `ملاحظة: في بيئة ${row.labelAr}، الدرجة القياسية الأدنى في Table 3.3 هي C${row.minGrade}، ويُسمح بخفضها إلى C${fcu} بشروط ضبط جودة خاصة (Cl. 3.3.5.1).`;
  }

  return {
    exposure,
    exposureLabelAr: row.labelAr,
    fcu,
    minGradeRequired: row.minGrade,
    gradeOkStrict,
    gradeOkRelaxed,
    relaxedGradeNote,
    reqDurabilityCover,
    minCoverForMainBar,
    requiredCover,
    providedCover: cover,
    barCoverOk,
    coverOk,
    pass
  };
}

/**
 * Full RC beam verification under BS 8110-1:1997.
 *
 * Input fields:
 *  - supportType: 'simple' | 'cantilever' | 'continuous'
 *  - span: m
 *  - b: mm (width)
 *  - h: mm (overall depth)
 *  - cover: mm (nominal cover to links)
 *  - exposure: 'Mild' | 'Moderate' | 'Severe'
 *  - fcu: 25 | 30 | 35 | 40 | 45 | 50 (N/mm²)
 *  - fy: 250 | 460 (N/mm²)
 *  - fyv: 250 | 460 (N/mm²)
 *  - gk: kN/m (superimposed / dead load excluding self-weight if includeSelfWeight=true)
 *  - qk: kN/m (imposed / live load)
 *  - includeSelfWeight: boolean (default true)
 *  - tensionCount: number of main tension bars (bottom for simple; top for cantilever; bottom/sagging for continuous)
 *  - tensionDia: mm
 *  - compCount: number of opposite-face bars (top for simple; bottom for cantilever; top/hogging for continuous)
 *  - compDia: mm
 *  - linkDia: mm
 *  - linkLegs: number (default 2)
 *  - linkSpacing: mm
 */
export function evaluateBeamDesign(rawInput) {
  const input = {
    supportType: rawInput.supportType || 'simple',
    span: clamp(Number(rawInput.span) || 5.0, 1.0, 18.0),
    b: clamp(Number(rawInput.b) || 250, 150, 1000),
    h: clamp(Number(rawInput.h) || 450, 200, 1500),
    cover: clamp(Number(rawInput.cover) || 25, 10, 80),
    exposure: rawInput.exposure || 'Mild',
    fcu: clamp(Number(rawInput.fcu) || 30, 25, 50),
    fy: Number(rawInput.fy) === 250 ? 250 : 460,
    fyv: Number(rawInput.fyv) === 460 ? 460 : 250,
    gk: Math.max(0, Number(rawInput.gk) ?? 15),
    qk: Math.max(0, Number(rawInput.qk) ?? 10),
    includeSelfWeight: rawInput.includeSelfWeight !== false,
    tensionCount: clamp(Math.round(Number(rawInput.tensionCount) || 2), 1, 12),
    tensionDia: clamp(Number(rawInput.tensionDia) || 16, 8, 40),
    compCount: clamp(Math.round(Number(rawInput.compCount) ?? 2), 0, 10),
    compDia: clamp(Number(rawInput.compDia) || 12, 6, 40),
    linkDia: clamp(Number(rawInput.linkDia) || 8, 6, 16),
    linkLegs: clamp(Math.round(Number(rawInput.linkLegs) || 2), 2, 6),
    linkSpacing: clamp(Number(rawInput.linkSpacing) || 200, 50, 500)
  };

  // Validate minimum materials
  const minConcreteOk = input.fcu >= 25;

  // Bar layouts & exact effective depths
  const tensionLayout = computeBarLayout(
    input.b,
    input.cover,
    input.linkDia,
    input.tensionCount,
    input.tensionDia
  );
  const compLayout = computeBarLayout(
    input.b,
    input.cover,
    input.linkDia,
    input.compCount,
    input.compDia
  );

  const d = Math.max(50, input.h - tensionLayout.centroidFromFace);
  const dPrime = input.compCount > 0
    ? Math.max(20, compLayout.centroidFromFace)
    : input.cover + input.linkDia + 6;
  const dHog = input.compCount > 0 ? Math.max(50, input.h - compLayout.centroidFromFace) : d;
  const dPrimeHog = Math.max(20, tensionLayout.centroidFromFace);

  const As_tension = steelArea(input.tensionCount, input.tensionDia);
  const As_comp = steelArea(input.compCount, input.compDia);

  // Loads (Table 2.1) & Analysis
  const loads = computeLoads(input);
  const analysis = analyzeBeam(input.span, input.supportType, loads.wu, loads.wMin);

  // Flexural checks (Cl. 3.4.4.4)
  let flexurePrimary;
  let flexureSecondary = null;
  let tensionFace = 'bottom';

  if (input.supportType === 'cantilever') {
    // Tension steel sits on top face for hogging
    tensionFace = 'top';
    flexurePrimary = checkFlexureSection({
      M_kNm: analysis.M_hog_max,
      b: input.b,
      h: input.h,
      d,
      dPrime,
      fcu: input.fcu,
      fy: input.fy,
      As_prov: As_tension,
      As_prime_prov: As_comp,
      label: 'عزم سالب عند الركيزة الثابتة (Hogging)'
    });
  } else if (input.supportType === 'continuous') {
    // Tension bars = bottom (sagging), Comp bars = top (also resist hogging at supports!)
    tensionFace = 'bottom';
    const sagCheck = checkFlexureSection({
      M_kNm: analysis.M_sag_max,
      b: input.b,
      h: input.h,
      d,
      dPrime,
      fcu: input.fcu,
      fy: input.fy,
      As_prov: As_tension,
      As_prime_prov: As_comp,
      label: 'عزم موجب بالمنتصف (Sagging)'
    });
    const hogCheck = checkFlexureSection({
      M_kNm: analysis.M_hog_max,
      b: input.b,
      h: input.h,
      d: dHog,
      dPrime: dPrimeHog,
      fcu: input.fcu,
      fy: input.fy,
      As_prov: As_comp,
      As_prime_prov: As_tension,
      label: 'عزم سالب عند المساند (Hogging)'
    });
    // Governing check is whichever fails or has higher utilization
    if (!hogCheck.pass && sagCheck.pass) {
      flexurePrimary = hogCheck;
      flexureSecondary = sagCheck;
    } else if (!sagCheck.pass && hogCheck.pass) {
      flexurePrimary = sagCheck;
      flexureSecondary = hogCheck;
    } else {
      flexurePrimary = hogCheck.utilization >= sagCheck.utilization ? hogCheck : sagCheck;
      flexureSecondary = flexurePrimary === hogCheck ? sagCheck : hogCheck;
    }
    flexurePrimary.sagCheck = sagCheck;
    flexurePrimary.hogCheck = hogCheck;
  } else {
    // Simply supported
    tensionFace = 'bottom';
    flexurePrimary = checkFlexureSection({
      M_kNm: analysis.M_sag_max,
      b: input.b,
      h: input.h,
      d,
      dPrime,
      fcu: input.fcu,
      fy: input.fy,
      As_prov: As_tension,
      As_prime_prov: As_comp,
      label: 'عزم موجب بالمنتصف (Sagging)'
    });
  }

  const flexurePass = flexureSecondary
    ? flexurePrimary.pass && flexureSecondary.pass
    : flexurePrimary.pass;

  // Shear check (Cl. 3.4.5, Tables 3.7 & 3.8)
  // At fixed/continuous support, main anchored tension steel is on top face
  const shearTensionAs = input.supportType === 'continuous'
    ? Math.max(As_comp, As_tension * 0.5)
    : As_tension;
  const shearEffectiveD = input.supportType === 'continuous' ? dHog : d;

  const shear = checkShear({
    V_max_kN: analysis.V_max,
    bv: input.b,
    d: shearEffectiveD,
    fcu: input.fcu,
    fyv: input.fyv,
    As_prov_tension: shearTensionAs,
    linkDia: input.linkDia,
    linkLegs: input.linkLegs,
    linkSpacing: input.linkSpacing,
    wu: loads.wu,
    spanM: input.span
  });

  // Deflection check (Cl. 3.4.6, Tables 3.9–3.11)
  // Checked at midspan for simple/continuous, or fixed end for cantilever
  const deflSection =
    input.supportType === 'continuous' ? flexurePrimary.sagCheck : flexurePrimary;
  const deflection = checkDeflection({
    spanM: input.span,
    supportType: input.supportType,
    b: input.b,
    d,
    M_kNm: deflSection.M_kNm,
    fy: input.fy,
    As_req: deflSection.As_req,
    As_prov: As_tension,
    As_prime_prov: As_comp,
    beta_b: 1.0
  });

  // Cover & Durability (Table 3.3)
  const maxMainBarDia = Math.max(input.tensionDia, input.compCount > 0 ? input.compDia : 0);
  const coverCheck = checkCover({
    exposure: input.exposure,
    fcu: input.fcu,
    cover: input.cover,
    linkDia: input.linkDia,
    mainBarDia: maxMainBarDia
  });

  // Build detailed Arabic violations & crack instructions
  const violations = [];
  const crackZones = [];

  if (!minConcreteOk) {
    violations.push({
      category: 'materials',
      clause: 'BS 8110-1:1997 — Table 3.3 / Cl. 3.1',
      title: 'رتبة الخرسانة أقل من الحد الأدنى',
      message: `تم اختيار خرسانة C${input.fcu}، وأقل رتبة مسموحة هنا هي C25 (fcu >= 25 N/mm²).`,
      fix: 'ارفع رتبة الخرسانة إلى C25 على الأقل (أو أعلى حسب بيئة التعرض).'
    });
  }

  // Flexure violations
  const flexChecksToReport = flexureSecondary
    ? [flexurePrimary.sagCheck, flexurePrimary.hogCheck]
    : [flexurePrimary];

  for (const fc of flexChecksToReport) {
    if (fc.pass) continue;
    const isHog = fc.label.includes('سالب');
    if (fc.failureMode === 'compression_steel') {
      violations.push({
        category: 'flexure',
        clause: 'BS 8110-1:1997 — Cl. 3.4.4.4',
        title: `فشل ضغط / حاجة لتسليح ضغط As' (${fc.label})`,
        message: `معامل العزم K = ${fc.K.toFixed(3)} أكبر من الحد المفرد K' = 0.156، والمطلوب حديد ضغط As' = ${fc.As_prime_req.toFixed(0)} mm² بينما المتوفر ${fc.As_prime_prov.toFixed(0)} mm².`,
        fix: 'زيادة عمق الكمرة h أو عرضها b أو رتبة الخرسانة fcu، أو إضافة حديد ضغط كافٍ.'
      });
      crackZones.push({
        type: 'compression_crush',
        zone: input.supportType === 'cantilever' ? 'left_support_bottom' : isHog ? 'supports_bottom' : 'midspan_top',
        severity: clamp((fc.K - 0.156) / 0.12 + 0.4, 0.4, 1.0),
        clause: 'Cl. 3.4.4.4'
      });
    } else if (fc.failureMode === 'tension_bending') {
      violations.push({
        category: 'flexure',
        clause: 'BS 8110-1:1997 — Cl. 3.4.4.4 & Table 2.2',
        title: `فشل انحناء — نقص حديد الشد As (${fc.label})`,
        message: `العزم الأقصى M = ${fc.M_kNm.toFixed(1)} kN·m يتجاوز مقاومة المقطع M_cap = ${fc.M_cap_kNm.toFixed(1)} kN·m. الحديد المطلوب As = ${fc.As_req.toFixed(0)} mm² مقابل المتوفر ${fc.As_prov.toFixed(0)} mm² (باستخدام 0.95fy).`,
        fix: input.supportType === 'continuous' && isHog
          ? 'زِد عدد أو قطر الأسياخ العلوية فوق المساند لمقاومة العزم السالب.'
          : 'زِد عدد أو قطر أسياخ الشد أو ارفع عمق الكمرة h.'
      });
      crackZones.push({
        type: 'flexural',
        zone: input.supportType === 'cantilever' ? 'left_support_top' : isHog ? 'supports_top' : 'midspan_bottom',
        severity: clamp(fc.utilization - 0.6, 0.4, 1.0),
        clause: 'Cl. 3.4.4.4'
      });
    } else if (fc.failureMode === 'min_steel') {
      violations.push({
        category: 'flexure',
        clause: 'BS 8110-1:1997 — Cl. 3.12.5.3 / Table 3.25',
        title: `نقص عن الحد الأدنى للتسليح (${fc.label})`,
        message: `المساحة المتوفرة ${fc.As_prov.toFixed(0)} mm² أقل من الحد الأدنى ${fc.As_min.toFixed(0)} mm² المطلوب لمنع التشققات المفاجئة.`,
        fix: 'زِد عدد أو قطر الأسياخ لتجاوز الحد الأدنى As,min.'
      });
      crackZones.push({
        type: 'flexural',
        zone: isHog ? 'supports_top' : 'midspan_bottom',
        severity: 0.45,
        clause: 'Table 3.25'
      });
    } else if (fc.failureMode === 'max_steel') {
      violations.push({
        category: 'flexure',
        clause: 'BS 8110-1:1997 — Cl. 3.12.6.1',
        title: `تجاوز الحد الأقصى لنسبة التسليح (${fc.label})`,
        message: `نسبة الحديد تتجاوز 4% من مساحة المقطع (As,max = ${fc.As_max.toFixed(0)} mm²)، مما يسبب ازدحاماً وصعوبة دمك الخرسانة.`,
        fix: 'قلل عدد/قطر الأسياخ وزِد أبعاد المقطع (b أو h).'
      });
    }
  }

  // Shear violations
  if (!shear.vMaxOk) {
    violations.push({
      category: 'shear',
      clause: 'BS 8110-1:1997 — Cl. 3.4.5.2',
      title: 'انهيار قص بالضغط في الخرسانة (Web Crushing)',
      message: `إجهاد القص v = ${shear.v.toFixed(2)} N/mm² يتجاوز الحد الأقصى المسموح min(0.8√fcu, 5) = ${shear.v_max.toFixed(2)} N/mm².`,
      fix: 'زيادة الكانات لا تكفي! يجب زيادة عرض الكمرة b أو عمقها h أو رفع رتبة الخرسانة fcu.'
    });
    crackZones.push({
      type: 'shear',
      zone: input.supportType === 'cantilever' ? 'left_support' : 'both_supports',
      severity: 1.0,
      clause: 'Cl. 3.4.5.2'
    });
  } else if (!shear.linksAreaOk) {
    violations.push({
      category: 'shear',
      clause: 'BS 8110-1:1997 — Cl. 3.4.5 & Tables 3.7/3.8',
      title: 'فشل قص — نقص مساحة أو كثافة الكانات',
      message: `إجهاد القص v = ${shear.v.toFixed(2)} N/mm² مقابل مقاومة الخرسانة vc = ${shear.vc.toFixed(2)} N/mm². المطلوب Asv/sv = ${shear.Asv_sv_req.toFixed(2)} mm²/mm بينما المتوفر ${shear.Asv_sv_prov.toFixed(2)} mm²/mm.`,
      fix: `قلل تباعد الكانات إلى <= ${Math.floor(shear.sv_req_for_prov_links)} mm أو ارفع قطر الكانة/عدد الأفرع.`
    });
    crackZones.push({
      type: 'shear',
      zone: input.supportType === 'cantilever' ? 'left_support' : 'both_supports',
      severity: clamp((shear.Asv_sv_req / Math.max(0.01, shear.Asv_sv_prov)) - 0.5, 0.5, 1.0),
      clause: 'Table 3.7 / 3.8'
    });
  } else if (!shear.spacingOk) {
    violations.push({
      category: 'shear',
      clause: 'BS 8110-1:1997 — Cl. 3.4.5.5',
      title: 'تجاوز التباعد الأقصى للكانات',
      message: `التباعد المختار sv = ${shear.sv} mm يتجاوز الحد الأقصى 0.75d = ${shear.sv_max.toFixed(0)} mm.`,
      fix: `قلل تباعد الكانات إلى ${Math.floor(shear.sv_max)} mm أو أقل.`
    });
    crackZones.push({
      type: 'shear',
      zone: input.supportType === 'cantilever' ? 'left_support' : 'both_supports',
      severity: 0.55,
      clause: 'Cl. 3.4.5.5'
    });
  }

  // Deflection violation
  if (!deflection.pass) {
    violations.push({
      category: 'deflection',
      clause: 'BS 8110-1:1997 — Cl. 3.4.6 & Tables 3.9–3.11',
      title: 'فشل الترخيم (تجاوز نسبة L/d)',
      message: `النسبة الفعلية L/d = ${deflection.actualLd.toFixed(1)} أكبر من النسبة المسموحة ${deflection.allowableLd.toFixed(1)} (الأساسية ${deflection.basicLd} × MF_t ${deflection.MF_t.toFixed(2)} × MF_c ${deflection.MF_c.toFixed(2)}).`,
      fix: 'ارفع عمق الكمرة h أو أضف حديد شد إضافي (لتقليل إجهاد الخدمة fs ورفع MF_t) أو حديد ضغط.'
    });
    crackZones.push({
      type: 'deflection',
      zone: input.supportType === 'cantilever' ? 'tip' : 'midspan',
      severity: clamp(deflection.utilization - 0.5, 0.4, 1.0),
      clause: 'Cl. 3.4.6'
    });
  }

  // Cover & durability violation
  if (!coverCheck.gradeOkRelaxed) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Table 3.3',
      title: 'رتبة الخرسانة غير مناسبة لبيئة التعرض',
      message: `البيئة ${coverCheck.exposureLabelAr} تتطلب خرسانة لا تقل عن C${coverCheck.minGradeRequired}، والمختار C${input.fcu}.`,
      fix: `ارفع رتبة الخرسانة إلى C${coverCheck.minGradeRequired} على الأقل.`
    });
    crackZones.push({
      type: 'corrosion',
      zone: 'rebar',
      severity: 0.7,
      clause: 'Table 3.3'
    });
  }
  if (!coverCheck.coverOk) {
    violations.push({
      category: 'cover',
      clause: 'BS 8110-1:1997 — Table 3.3 & Cl. 3.3.1.2',
      title: 'الغطاء الخرساني غير كافٍ',
      message: `الغطاء الموفر ${coverCheck.providedCover} mm أقل من الغطاء الاسمي المطلوب ${coverCheck.requiredCover} mm (${coverCheck.exposureLabelAr}، C${input.fcu}).`,
      fix: `ارفع الغطاء الخرساني cover إلى ${coverCheck.requiredCover} mm على الأقل.`
    });
    crackZones.push({
      type: 'corrosion',
      zone: 'rebar',
      severity: 0.6,
      clause: 'Table 3.3'
    });
  }

  // Bar congestion advisory (warning, not blocking core ULS/SLS pass unless spacing violated badly)
  const spacingWarning =
    tensionLayout.congested
      ? `تنبيه (Cl. 3.12.11.1): تباعد أسياخ الشد (${tensionLayout.actualClearSpacing.toFixed(0)} mm) ضيق مقارنة بالمطلوب (${tensionLayout.minClearSpacingReq} mm). يُنصح بتوسيع عرض الكمرة b أو استخدام قطر أكبر بعدد أقل.`
      : null;

  const allPassed =
    minConcreteOk && flexurePass && shear.pass && deflection.pass && coverCheck.pass;

  // Material quantity & efficiency score (gamification!)
  const concreteVolumeM3 = (input.b / 1000) * (input.h / 1000) * input.span;
  const totalSteelVolumeM3 =
    ((As_tension + As_comp) / 1e6) * input.span * 1.08 + // longitudinal + anchorage hooks
    ((Math.floor((input.span * 1000) / input.linkSpacing) + 1) *
      (2 * ((input.b - 2 * input.cover) + (input.h - 2 * input.cover)) + 120) *
      barArea(input.linkDia)) /
      1e9;
  const steelKg = totalSteelVolumeM3 * 7850;
  const estimatedCost = concreteVolumeM3 * 120 + steelKg * 1.1; // Normalized lab cost index

  let score = 0;
  let stars = 0;
  if (allPassed) {
    // Reward safe AND economical designs (lower cost index & tighter utilization near 0.65–0.92)
    const peakUtil = Math.max(flexurePrimary.utilization, shear.utilization, deflection.utilization);
    const economyBonus = peakUtil >= 0.65 && peakUtil <= 0.98 ? 20 : peakUtil >= 0.45 ? 12 : 6;
    const spacingBonus = !tensionLayout.congested ? 10 : 4;
    score = Math.min(100, Math.round(70 + economyBonus + spacingBonus));
    stars = score >= 90 ? 3 : score >= 78 ? 2 : 1;
  } else {
    const passedChecks = [minConcreteOk, flexurePass, shear.pass, deflection.pass, coverCheck.pass].filter(Boolean).length;
    score = Math.round((passedChecks / 5) * 55);
    stars = 0;
  }

  return {
    input,
    loads,
    analysis,
    d,
    dPrime,
    dHog,
    tensionFace,
    tensionLayout,
    compLayout,
    As_tension,
    As_comp,
    flexure: flexurePrimary,
    flexurePass,
    shear,
    deflection,
    cover: coverCheck,
    minConcreteOk,
    spacingWarning,
    violations,
    crackZones,
    allPassed,
    metrics: {
      concreteVolumeM3,
      steelKg,
      estimatedCost,
      score,
      stars
    }
  };
}

export {
  BS8110_SLAB_TABLES,
  barAreaPerMeter,
  computeVcTable38,
  evaluateSolidSlabDesign,
  evaluateFlatSlabDesign,
  evaluateStaircaseDesign
} from './bs8110Extensions.js';

export {
  BS8110_COLUMN_TABLES,
  evaluateColumnDesign,
  evaluatePadFoundationDesign
} from './bs8110Phase3.js';
