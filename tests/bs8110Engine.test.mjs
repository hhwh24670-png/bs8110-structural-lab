import assert from 'node:assert/strict';
import {
  BS8110_CONSTANTS,
  computeLoads,
  analyzeBeam,
  checkFlexureSection,
  checkShear,
  checkDeflection,
  checkCover,
  evaluateBeamDesign
} from '../src/core/bs8110Engine.js';
import { BEAM_LEVELS } from '../src/core/levels.js';

function approx(actual, expected, tol = 1e-2, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg} expected ${expected}, got ${actual} (tol ${tol})`
  );
}

// 1. Table 2.1 & 2.2 constants check
assert.equal(BS8110_CONSTANTS.GAMMA_M_STEEL, 1.05, 'γm for steel must be 1.05');
assert.equal(BS8110_CONSTANTS.STEEL_DESIGN_FACTOR, 0.95, '0.95fy required for BS 8110-1:1997');
assert.equal(BS8110_CONSTANTS.GAMMA_M_CONCRETE, 1.50, 'γm concrete must be 1.50');
assert.equal(BS8110_CONSTANTS.GAMMA_M_SHEAR, 1.25, 'γm shear must be 1.25');
assert.equal(BS8110_CONSTANTS.K_PRIME, 0.156, "K' must be 0.156");

// 2. Load combinations (Table 2.1)
const loads = computeLoads({ b: 300, h: 500, gk: 20, qk: 10, includeSelfWeight: true });
approx(loads.selfWeight, 3.6, 1e-4, 'selfWeight');
approx(loads.gkTotal, 23.6, 1e-4, 'gkTotal');
approx(loads.wu, 1.4 * 23.6 + 1.6 * 10, 1e-4, 'wu = 1.4Gk + 1.6Qk');
approx(loads.wMin, 23.6, 1e-4, 'wMin = 1.0Gk');

// 3. Hand-worked singly reinforced beam (Cl. 3.4.4.4)
// b = 250, h = 500, d = 450, fcu = 30, fy = 460, M = 150 kN·m
const s1 = checkFlexureSection({
  M_kNm: 150,
  b: 250,
  h: 500,
  d: 450,
  dPrime: 40,
  fcu: 30,
  fy: 460,
  As_prov: 1000,
  As_prime_prov: 0
});
const expK = 150e6 / (250 * 450 * 450 * 30); // 0.098765
const expZ = 450 * (0.5 + Math.sqrt(0.25 - expK / 0.9)); // 393.56 mm
const expAs = 150e6 / (0.95 * 460 * expZ); // 872.07 mm²
approx(s1.K, expK, 1e-5, 'K singly');
assert.equal(s1.requiresCompressionSteel, false);
approx(s1.z, expZ, 0.05, 'z singly');
approx(s1.As_req, expAs, 0.5, 'As_req singly using 0.95fy');
assert.equal(s1.pass, true);

// 4. Lever arm cap z <= 0.95d
const sLow = checkFlexureSection({
  M_kNm: 10,
  b: 300,
  h: 600,
  d: 550,
  dPrime: 40,
  fcu: 35,
  fy: 460,
  As_prov: 400,
  As_prime_prov: 0
});
approx(sLow.z, 0.95 * 550, 0.01, 'z capped at 0.95d');

// 5. Doubly reinforced beam (K > 0.156) — verified against BS 8110-1:1997 example
// b = 325, h = 550, d = 505, d' = 45, fcu = 30, fy = 460, M = 400.08 kN·m
const s2 = checkFlexureSection({
  M_kNm: 400.08,
  b: 325,
  h: 550,
  d: 505,
  dPrime: 45,
  fcu: 30,
  fy: 460,
  As_prov: 2412,
  As_prime_prov: 402
});
approx(s2.K, 0.1609, 1e-3, 'K doubly');
assert.equal(s2.requiresCompressionSteel, true);
approx(s2.z, 505 * (0.5 + Math.sqrt(0.25 - 0.156 / 0.9)), 0.1, 'z at K=0.156');
// Expected As' = (0.1609-0.156)*30*325*505^2 / (0.95*460*(505-45)) ≈ 61.8 mm²
approx(s2.As_prime_req, 61.4, 2.5, "As'_req doubly");
assert.equal(s2.pass, true);

// 6. Shear check (Cl. 3.4.5, Tables 3.7 & 3.8)
const sh1 = checkShear({
  V_max_kN: 200.04,
  bv: 325,
  d: 505,
  fcu: 30,
  fyv: 250,
  As_prov_tension: 2412,
  linkDia: 10,
  linkLegs: 2,
  linkSpacing: 275,
  wu: 50.01,
  spanM: 8.0
});
approx(sh1.v, 200040 / (325 * 505), 0.01, 'shear stress v');
approx(sh1.v_max, 0.8 * Math.sqrt(30), 0.01, 'v_max = 0.8*sqrt(30)');
const expVc = (0.79 * Math.cbrt((100 * 2412) / (325 * 505)) * Math.pow(1.0, 0.25) / 1.25) * Math.cbrt(30 / 25);
approx(sh1.vc, expVc, 0.01, 'vc Table 3.8');
approx(sh1.Asv_sv_min, (0.4 * 325) / (0.95 * 250), 0.005, 'Asv/sv min using 0.95fyv');
approx(sh1.sv_max, 0.75 * 505, 0.05, 'sv_max = 0.75d');
assert.equal(sh1.linksAreaOk, false, 'R10@275 (0.571) < req (0.623) at Vmax');
assert.equal(sh1.pass, false);

const sh1Ok = checkShear({
  V_max_kN: 200.04,
  bv: 325,
  d: 505,
  fcu: 30,
  fyv: 250,
  As_prov_tension: 2412,
  linkDia: 10,
  linkLegs: 2,
  linkSpacing: 250,
  wu: 50.01,
  spanM: 8.0
});
assert.equal(sh1Ok.pass, true, 'R10@250 (0.628) >= req (0.623) should pass');

// 7. Shear spacing failure (> 0.75d) & web crushing (v > 5)
const shFail = checkShear({
  V_max_kN: 600,
  bv: 200,
  d: 400,
  fcu: 45,
  fyv: 250,
  As_prov_tension: 1200,
  linkDia: 8,
  linkLegs: 2,
  linkSpacing: 350,
  wu: 100,
  spanM: 6
});
assert.equal(shFail.v_max, 5.0, 'v_max capped at 5.0 N/mm²');
assert.equal(shFail.vMaxOk, false, 'v = 7.5 > 5.0 should fail');
assert.equal(shFail.spacingOk, false, 'sv = 350 > 300 should fail');

// 8. Deflection check (Tables 3.9–3.11)
const defl = checkDeflection({
  spanM: 8.0,
  supportType: 'simple',
  b: 325,
  d: 505,
  M_kNm: 400.08,
  fy: 460,
  As_req: 2326.9,
  As_prov: 2410,
  As_prime_prov: 402
});
assert.equal(defl.basicLd, 20);
approx(defl.fs, (2 / 3) * 460 * (2326.9 / 2410), 0.1, 'fs = (2/3)fy*As,req/As,prov');
approx(defl.MF_t, 0.81, 0.02, 'MF_t');
assert.ok(defl.MF_t <= 2.0 && defl.MF_c <= 1.5, 'MF caps');
const rhoP = (100 * 402) / (325 * 505);
approx(defl.MF_c, 1 + rhoP / (3 + rhoP), 0.005, 'MF_c');

// 9. Cover Table 3.3
assert.equal(checkCover({ exposure: 'Mild', fcu: 30, cover: 25, linkDia: 8, mainBarDia: 16 }).pass, true);
assert.equal(checkCover({ exposure: 'Mild', fcu: 30, cover: 20, linkDia: 8, mainBarDia: 16 }).pass, false);
assert.equal(checkCover({ exposure: 'Moderate', fcu: 35, cover: 35, linkDia: 8, mainBarDia: 20 }).pass, true);
assert.equal(checkCover({ exposure: 'Moderate', fcu: 30, cover: 40, linkDia: 8, mainBarDia: 20 }).pass, false);
assert.equal(checkCover({ exposure: 'Severe', fcu: 40, cover: 40, linkDia: 8, mainBarDia: 20 }).pass, true);
assert.equal(checkCover({ exposure: 'Severe', fcu: 40, cover: 30, linkDia: 8, mainBarDia: 20 }).pass, false);
assert.equal(checkCover({ exposure: 'Severe', fcu: 45, cover: 30, linkDia: 8, mainBarDia: 20 }).pass, true);

// 10. Analysis equilibrium dM/dx ≈ V(x) for all 3 support types
for (const type of ['simple', 'cantilever', 'continuous']) {
  const a = analyzeBeam(6.0, type, 40, 20, 121);
  for (let i = 1; i < a.points.length - 1; i++) {
    const p0 = a.points[i - 1];
    const p1 = a.points[i + 1];
    const dMdx = (p1.M - p0.M) / (p1.x - p0.x);
    approx(dMdx, a.points[i].V, 0.2, `dM/dx == V for ${type}`);
  }
}

// 11. Sanity check all 4 challenge presets start failing (so player solves them!) and sandbox passes
for (const lvl of BEAM_LEVELS) {
  const res = evaluateBeamDesign(lvl.initial);
  if (lvl.id === 'sandbox') {
    assert.equal(res.allPassed, true, `Sandbox should pass initially, got violations: ${res.violations.map(v => v.title).join(', ')}`);
  } else {
    assert.equal(res.allPassed, false, `${lvl.id} should start with instructive BS 8110 violation(s)`);
    assert.ok(res.crackZones.length > 0, `${lvl.id} should produce 3D crack zones`);
  }
}

// 12. Verify Level 1 can be solved cleanly
const lvl1Pass = evaluateBeamDesign({ ...BEAM_LEVELS[0].initial, tensionCount: 4, tensionDia: 16, linkSpacing: 200 });
assert.equal(lvl1Pass.allPassed, true, `Level 1 solution should pass: ${JSON.stringify(lvl1Pass.violations)}`);

// 13. Verify Level 3 doubly reinforced solution passes
const lvl3Pass = evaluateBeamDesign({
  ...BEAM_LEVELS[2].initial,
  b: 300,
  h: 550,
  tensionCount: 5,
  tensionDia: 25,
  compCount: 3,
  compDia: 16,
  fyv: 460,
  linkDia: 10,
  linkSpacing: 150
});
assert.equal(lvl3Pass.allPassed, true, `Level 3 solution should pass: ${JSON.stringify(lvl3Pass.violations)}`);

// --- PHASE 2 TESTS: Solid Slabs, Flat Slabs, Staircases ---
import {
  evaluateSolidSlabDesign,
  evaluateFlatSlabDesign,
  evaluateStaircaseDesign
} from '../src/core/bs8110Engine.js';

// 14. Solid Slab One-Way vs Two-Way detection & Table 3.13/3.14
const oneWay = evaluateSolidSlabDesign({ lx: 2.8, ly: 6.5, edgeCondition: 'simple', h: 150, shortDia: 10, shortSpacing: 150, longDia: 8, longSpacing: 250 });
assert.equal(oneWay.isOneWay, true, 'ly/lx = 2.32 > 2 should be One-Way');
assert.ok(oneWay.tableRef.includes('3.12'));

const twoWaySimple = evaluateSolidSlabDesign({ lx: 4.0, ly: 4.0, edgeCondition: 'simple', h: 150, shortDia: 10, shortSpacing: 150, longDia: 10, longSpacing: 150 });
assert.equal(twoWaySimple.isOneWay, false);
approx(twoWaySimple.coeffs.betaSxPos, 0.062, 1e-4, 'Table 3.13 square alpha_sx');
approx(twoWaySimple.coeffs.betaSyPos, 0.062, 1e-4, 'Table 3.13 square alpha_sy');

const twoWayRestrainedNoTorsion = evaluateSolidSlabDesign({ lx: 4.0, ly: 5.0, edgeCondition: 'two_adj_disc', h: 150, torsionProvided: false });
assert.equal(twoWayRestrainedNoTorsion.needsTorsionCorners, true);
assert.equal(twoWayRestrainedNoTorsion.torsionOk, false, 'Missing torsion steel must fail Cl. 3.5.3.5');
approx(twoWayRestrainedNoTorsion.torsionMatLengthM, 0.8, 1e-3, 'Torsion mat length = lx/5');
approx(twoWayRestrainedNoTorsion.coeffs.betaSxNeg, 0.066, 0.002, 'Table 3.14 two_adj_disc negX @ 1.25');

const twoWayRestrainedOk = evaluateSolidSlabDesign({ lx: 4.0, ly: 5.0, edgeCondition: 'two_adj_disc', h: 175, cover: 25, shortDia: 12, shortSpacing: 150, longDia: 10, longSpacing: 175, topDia: 12, topSpacing: 150, torsionProvided: true });
assert.equal(twoWayRestrainedOk.torsionOk, true);
assert.equal(twoWayRestrainedOk.allPassed, true, `Expected passing restrained slab, got: ${JSON.stringify(twoWayRestrainedOk.violations)}`);

// 15. Flat Slab Table 3.18 split & Punching Shear (Cl. 3.7.7)
const flatThin = evaluateFlatSlabDesign({ lx: 6.5, ly: 6.5, h: 175, cx: 350, cy: 350, columnLocation: 'internal', hasPunchingLinks: true });
assert.equal(flatThin.punching.linksAllowedByDepth, false, 'Links disabled when h < 200mm (Cl. 3.7.7.6)');
assert.equal(flatThin.punching.pass, false);

const flatInt = evaluateFlatSlabDesign({ lx: 6.0, ly: 6.0, h: 250, cx: 450, cy: 450, columnLocation: 'internal', fcu: 35, colStripDia: 16, colStripSpacing: 125, midStripDia: 12, midStripSpacing: 150, hasPunchingLinks: true, punchLinkDia: 12, punchLinkCountPerRim: 16 });
approx(flatInt.moments.M_neg_col / flatInt.moments.M_neg_total, 0.75, 1e-4, 'Table 3.18 neg col strip 75%');
approx(flatInt.moments.M_pos_col / flatInt.moments.M_pos_total, 0.55, 1e-4, 'Table 3.18 pos col strip 55%');
approx(flatInt.punching.betaMoment, 1.15, 1e-4, 'Internal beta = 1.15');
approx(flatInt.punching.u1, 2 * (450 + 450) + 12 * flatInt.d, 1e-2, 'Internal 1.5d perimeter u1');

const flatEdge = evaluateFlatSlabDesign({ lx: 6.0, ly: 6.0, h: 225, cx: 400, cy: 400, columnLocation: 'edge' });
approx(flatEdge.punching.betaMoment, 1.40, 1e-4, 'Edge beta = 1.40');
approx(flatEdge.punching.u1, 400 + 2 * 400 + 6 * flatEdge.d, 1e-2, 'Edge 1.5d perimeter u1');

const flatCorner = evaluateFlatSlabDesign({ lx: 6.0, ly: 6.0, h: 225, cx: 400, cy: 400, columnLocation: 'corner' });
approx(flatCorner.punching.betaMoment, 1.25, 1e-4, 'Corner beta = 1.25');
approx(flatCorner.punching.u1, 400 + 400 + 3 * flatCorner.d, 1e-2, 'Corner 1.5d perimeter u1');

// 16. Staircase (Section 3.10) comfort & sloped self-weight
const stairBad = evaluateStaircaseDesign({ riser: 220, going: 270, waist: 120, flightLength: 3.4, landingLength: 1.6, mainDia: 10, mainSpacing: 225 });
assert.equal(stairBad.comfort.pass, false, '2*220+270 = 710 > 700 must fail comfort');
assert.equal(stairBad.allPassed, false);

const stairOk = evaluateStaircaseDesign({ riser: 165, going: 280, waist: 190, flightLength: 2.8, landingLength: 1.4, mainDia: 12, mainSpacing: 125, secDia: 10, secSpacing: 200 });
approx(stairOk.comfort.value, 610, 0.1, '2R+G = 610mm');
assert.equal(stairOk.comfort.pass, true);
assert.ok(stairOk.loads.swFlight > stairOk.loads.swLanding, 'Sloped flight self-weight must exceed landing');
assert.equal(stairOk.allPassed, true, `Expected passing staircase, got: ${JSON.stringify(stairOk.violations)}`);

// --- PHASE 3 TESTS: RC Columns, Pad Foundations, Truss Bridge DSM ---
import {
  evaluateColumnDesign,
  evaluatePadFoundationDesign
} from '../src/core/bs8110Engine.js';
import {
  analyzeTrussBridge,
  makePrattTruss,
  makeWeakTruss
} from '../src/core/trussEngine.js';

// 17. RC Columns (Section 3.8 — Tables 3.19, 3.20, 3.21, emin, Nuz with 0.95fy)
const colShort = evaluateColumnDesign({ b: 300, h: 400, lo: 3.2, isBraced: true, topEnd: 1, bottomEnd: 1, cover: 30, fcu: 35, fy: 460, N_kN: 1200, M_kNm: 85, barCount: 6, barDia: 20 });
approx(colShort.beta, 0.75, 1e-4, 'Table 3.19 braced (1,1) beta = 0.75');
assert.equal(colShort.isSlender, false, 'Short braced column check');
approx(colShort.eminMm, 20, 1e-4, 'emin = min(0.05*400, 20) = 20mm');
const expectedAsc = 6 * Math.PI * 100;
const expectedNuz = (0.45 * 35 * (300 * 400 - expectedAsc) + 0.95 * 460 * expectedAsc) / 1000;
approx(colShort.Nuz_kN, expectedNuz, 1.0, 'Nuz = 0.45fcu*Ac + 0.95fy*Asc');
assert.equal(colShort.allPassed, true, `Expected short col pass, got: ${JSON.stringify(colShort.violations)}`);

const colSlender = evaluateColumnDesign({ b: 250, h: 300, lo: 4.4, isBraced: false, topEnd: 2, bottomEnd: 1, N_kN: 950, M_kNm: 65, barCount: 6, barDia: 16 });
approx(colSlender.beta, 1.3, 1e-4, 'Table 3.20 unbraced (2,1) beta = 1.3');
assert.equal(colSlender.isSlender, true, 'Unbraced tall column must be slender');
assert.ok(colSlender.M_add_kNm > 0, 'Slender column must generate Madd = N*au');
assert.equal(colSlender.allPassed, false);

const colCrush = evaluateColumnDesign({ b: 250, h: 250, lo: 3.0, isBraced: true, N_kN: 1850, M_kNm: 40, fcu: 25, barCount: 4, barDia: 16 });
assert.equal(colCrush.axialOk, false);
assert.equal(colCrush.failureMode, 'crushing');

const colUnstable = evaluateColumnDesign({ isBraced: false, topEnd: 4, bottomEnd: 3 });
assert.equal(colUnstable.isUnstable, true, 'Unbraced (4,3) must be unstable');

// 18. Pad Foundations (Section 3.11 & Cl. 3.3.1.4)
const padOk = evaluatePadFoundationDesign({ L: 2.4, B: 2.4, h: 550, cx: 400, cy: 400, gk: 650, qk: 350, qa: 200, hasBlinding: true, cover: 50, exposure: 'Moderate', fcu: 35, barDiaX: 16, barSpacingX: 150, barDiaY: 16, barSpacingY: 150 });
assert.equal(padOk.soilOk, true);
assert.equal(padOk.beamShear.pass, true);
assert.equal(padOk.punching.pass, true);
assert.equal(padOk.allPassed, true, `Expected passing pad base, got: ${JSON.stringify(padOk.violations)}`);

const padNoBlind = evaluatePadFoundationDesign({ L: 1.8, B: 1.8, h: 400, gk: 650, qk: 400, qa: 180, hasBlinding: false, cover: 50 });
assert.equal(padNoBlind.soilOk, false, 'SLS pressure 324 > 180');
assert.equal(padNoBlind.cover.requiredCover, 75, 'Cl. 3.3.1.4: direct soil requires >= 75mm cover');
assert.equal(padNoBlind.cover.pass, false);

const padPunchFail = evaluatePadFoundationDesign({ L: 2.8, B: 2.8, h: 275, cx: 300, cy: 300, gk: 950, qk: 550, qa: 220, hasBlinding: true, cover: 50, fcu: 30 });
assert.equal(padPunchFail.punching.pass, false, 'Thin footing under high load must fail punching shear');

// 19. Truss Bridge DSM solver
const prattRes = analyzeTrussBridge(makePrattTruss(), { truckWeightKN: 180, truckCenterX: 0 });
assert.equal(prattRes.stable, true, 'Pratt truss must be stable');
assert.equal(prattRes.allSafe, true, 'Pratt truss should handle 180 kN truck safely');
const sumRy = Object.values(prattRes.reactions).reduce((acc, r) => acc + r.Ry, 0);
approx(sumRy, 180 + 5 * 4.0, 0.5, 'Vertical equilibrium ΣRy == truck + deck dead load');

const weakRes = analyzeTrussBridge(makeWeakTruss(), { truckWeightKN: 240, truckCenterX: 0 });
assert.equal(weakRes.stable, true);
assert.equal(weakRes.allSafe, false, 'Weak truss must fail under 240 kN truck');
assert.ok(weakRes.failedMemberIds.length > 0);

console.log('ALL BS 8110-1:1997 PHASES 1, 2 & 3 + TRUSS DSM TESTS PASSED ✅');
