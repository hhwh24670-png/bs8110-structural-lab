/**
 * 2D Direct Stiffness Method (DSM) Truss Bridge Structural Analyzer.
 * Supports arbitrary user-edited nodes, members, pin/roller supports,
 * moving multi-axle truck loads, tension/compression color mapping,
 * yield & Euler buckling failure detection!
 */

const STEEL_E_KPA = 200e6; // 200 GPa = 200e6 kN/m²
const DEFAULT_AREA_M2 = 0.0022; // ~2200 mm² hollow/angle chord section
const DEFAULT_I_M4 = 3.2e-6;    // Second moment of area for Euler buckling
const DEFAULT_FY_KPA = 250e3;   // 250 MPa steel yield

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Gaussian elimination with partial pivoting for Ax = b.
 * Returns null if matrix is singular (kinematic mechanism / unstable truss!).
 */
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-3) return null; // Singular -> unstable mechanism!
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const piv = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / piv;
      if (Math.abs(factor) < 1e-12) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) sum -= M[r][c] * x[c];
    x[r] = sum / M[r][r];
    if (!Number.isFinite(x[r])) return null;
  }
  return x;
}

/**
 * Analyze a 2D truss bridge under deck self-weight + moving truck axles.
 * @param {Object} truss { nodes: [{id, x, y, support: 'none'|'pin'|'roller'}], members: [{id, a, b, areaM2?, iM4?, fyKpa?}] }
 * @param {Object} loadOpts { truckWeightKN, truckCenterX, deadLoadPerNodeKN? }
 */
export function analyzeTrussBridge(truss, loadOpts = {}) {
  const nodes = truss.nodes || [];
  const members = truss.members || [];
  const truckW = Math.max(0, Number(loadOpts.truckWeightKN ?? 180));
  const truckX = loadOpts.truckCenterX ?? null; // null => static center check or parked at midspan
  const deadNode = Number(loadOpts.deadLoadPerNodeKN ?? 4.0);

  const nodeIdx = new Map();
  nodes.forEach((nd, i) => nodeIdx.set(nd.id, i));

  const nNodes = nodes.length;
  const dof = nNodes * 2;
  if (nNodes < 3 || members.length < 3) {
    return {
      stable: false,
      reason: 'الجسر يحتاج 3 عقد و 3 عناصر على الأقل للاتزان.',
      memberResults: [],
      displacements: [],
      maxUtil: 0,
      failedMemberIds: [],
      reactions: {}
    };
  }

  // Assemble global stiffness matrix K (kN/m)
  const K = Array.from({ length: dof }, () => new Array(dof).fill(0));
  const mMeta = [];

  for (const m of members) {
    const ia = nodeIdx.get(m.a);
    const ib = nodeIdx.get(m.b);
    if (ia === undefined || ib === undefined || ia === ib) continue;
    const na = nodes[ia];
    const nb = nodes[ib];
    const dx = nb.x - na.x;
    const dy = nb.y - na.y;
    const L = Math.hypot(dx, dy);
    if (L < 0.05) continue;

    const c = dx / L;
    const s = dy / L;
    const A = m.areaM2 || DEFAULT_AREA_M2;
    const I = m.iM4 || DEFAULT_I_M4;
    const fy = m.fyKpa || DEFAULT_FY_KPA;
    const kAxial = (STEEL_E_KPA * A) / L;

    const ke = [
      [c * c, c * s, -c * c, -c * s],
      [c * s, s * s, -c * s, -s * s],
      [-c * c, -c * s, c * c, c * s],
      [-c * s, -s * s, c * s, s * s]
    ];
    const map = [ia * 2, ia * 2 + 1, ib * 2, ib * 2 + 1];
    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 4; col++) {
        K[map[r]][map[col]] += kAxial * ke[r][col];
      }
    }

    // Tensile yield capacity vs Compressive Euler buckling (with 0.85 safety knockdown)
    const tensCapKN = A * fy; // e.g., 0.0022 * 250000 = 550 kN
    const eulerCapKN = (Math.PI * Math.PI * STEEL_E_KPA * I) / (L * L);
    const compCapKN = Math.min(tensCapKN, 0.85 * eulerCapKN);

    mMeta.push({ m, ia, ib, L, c, s, A, kAxial, tensCapKN, compCapKN });
  }

  // Build nodal load vector F (kN, downward is -Y)
  const F = new Array(dof).fill(0);
  // Deck nodes = nodes lying near bottom road level (y <= 0.45)
  const deckNodes = nodes
    .filter((nd) => Math.abs(nd.y) <= 0.45)
    .sort((a, b) => a.x - b.x);

  for (const dn of deckNodes) {
    F[nodeIdx.get(dn.id) * 2 + 1] -= deadNode;
  }

  // Distribute two-axle moving truck load (40% front + 60% rear, 2.2m wheelbase)
  if (truckW > 0 && deckNodes.length >= 2) {
    const cx = truckX !== null ? truckX : (deckNodes[0].x + deckNodes[deckNodes.length - 1].x) / 2;
    const axles = [
      { x: cx + 1.05, load: truckW * 0.4 },
      { x: cx - 1.05, load: truckW * 0.6 }
    ];
    for (const ax of axles) {
      if (ax.x < deckNodes[0].x - 0.1 || ax.x > deckNodes[deckNodes.length - 1].x + 0.1) continue;
      // Find bracketing deck nodes
      let left = deckNodes[0];
      let right = deckNodes[deckNodes.length - 1];
      for (let i = 0; i < deckNodes.length - 1; i++) {
        if (ax.x >= deckNodes[i].x && ax.x <= deckNodes[i + 1].x) {
          left = deckNodes[i];
          right = deckNodes[i + 1];
          break;
        }
      }
      const span = right.x - left.x;
      if (span < 0.01) {
        F[nodeIdx.get(left.id) * 2 + 1] -= ax.load;
      } else {
        const t = clamp((ax.x - left.x) / span, 0, 1);
        F[nodeIdx.get(left.id) * 2 + 1] -= ax.load * (1 - t);
        F[nodeIdx.get(right.id) * 2 + 1] -= ax.load * t;
      }
    }
  }

  // Identify restrained DOFs from pin / roller supports
  const fixedDofs = new Set();
  let pinCount = 0;
  let rollerCount = 0;
  for (const nd of nodes) {
    const i = nodeIdx.get(nd.id);
    if (nd.support === 'pin') {
      fixedDofs.add(i * 2);
      fixedDofs.add(i * 2 + 1);
      pinCount++;
    } else if (nd.support === 'roller') {
      fixedDofs.add(i * 2 + 1);
      rollerCount++;
    }
  }

  if (pinCount === 0 || pinCount + rollerCount < 2) {
    return {
      stable: false,
      reason: 'يجب وضع مسند Pin واحد على الأقل ومسند ثانٍ (Pin أو Roller) لمنع انهيار الجسر.',
      memberResults: [],
      displacements: [],
      maxUtil: 0,
      failedMemberIds: [],
      reactions: {}
    };
  }

  const freeIdx = [];
  for (let i = 0; i < dof; i++) {
    if (!fixedDofs.has(i)) freeIdx.push(i);
  }
  const Kf = freeIdx.map((r) => freeIdx.map((c) => K[r][c]));
  const Ff = freeIdx.map((r) => F[r]);
  const uf = solveLinearSystem(Kf, Ff);

  if (!uf) {
    return {
      stable: false,
      reason: 'الجسر غير مستقر هندسياً (Mechanism)! أضف عناصر مائلة لتثبيت المثلثات.',
      memberResults: [],
      displacements: [],
      maxUtil: 99,
      failedMemberIds: [],
      reactions: {}
    };
  }

  const u = new Array(dof).fill(0);
  freeIdx.forEach((gi, k) => { u[gi] = uf[k]; });

  // Member axial forces (+ = Tension, - = Compression)
  let maxUtil = 0;
  let maxForceAbs = 0;
  const memberResults = [];
  const failedMemberIds = [];

  for (const meta of mMeta) {
    const { m, ia, ib, L, c, s, kAxial, tensCapKN, compCapKN, A } = meta;
    const uax = u[ia * 2], uay = u[ia * 2 + 1];
    const ubx = u[ib * 2], uby = u[ib * 2 + 1];
    const elongation = (ubx - uax) * c + (uby - uay) * s;
    const forceKN = kAxial * elongation; // + Tension, - Compression
    const capKN = forceKN >= 0 ? tensCapKN : compCapKN;
    const util = Math.abs(forceKN) / Math.max(1, capKN);
    const stressMPa = (forceKN / A) / 1000;

    if (util > maxUtil) maxUtil = util;
    if (Math.abs(forceKN) > maxForceAbs) maxForceAbs = Math.abs(forceKN);
    if (util >= 1.0) failedMemberIds.push(m.id);

    memberResults.push({
      id: m.id,
      a: m.a,
      b: m.b,
      lengthM: L,
      forceKN,
      type: Math.abs(forceKN) < 0.5 ? 'zero' : forceKN > 0 ? 'tension' : 'compression',
      capacityKN: capKN,
      stressMPa,
      utilization: util,
      failed: util >= 1.0
    });
  }

  // Max vertical deflection
  let maxDeflMm = 0;
  const displacements = nodes.map((nd, i) => {
    const dxM = u[i * 2];
    const dyM = u[i * 2 + 1];
    if (Math.abs(dyM) * 1000 > maxDeflMm) maxDeflMm = Math.abs(dyM) * 1000;
    return { id: nd.id, dx: dxM, dy: dyM };
  });

  // Support reactions R = K*u - F at fixed DOFs
  const reactions = {};
  for (const nd of nodes) {
    if (nd.support === 'none') continue;
    const i = nodeIdx.get(nd.id);
    const rxRow = K[i * 2];
    const ryRow = K[i * 2 + 1];
    let Rx = -F[i * 2];
    let Ry = -F[i * 2 + 1];
    for (let c = 0; c < dof; c++) {
      Rx += rxRow[c] * u[c];
      Ry += ryRow[c] * u[c];
    }
    reactions[nd.id] = { Rx, Ry };
  }

  return {
    stable: true,
    reason: null,
    memberResults,
    displacements,
    maxDeflMm,
    maxUtil,
    maxForceAbs,
    failedMemberIds,
    allSafe: failedMemberIds.length === 0,
    reactions,
    nodeCount: nNodes,
    memberCount: members.length
  };
}

/**
 * Default Pratt Truss Bridge (12 m span, 4 bays x 3 m, height 2.8 m).
 */
export function makePrattTruss() {
  return {
    nodes: [
      { id: 'N0', x: -6, y: 0, support: 'pin' },
      { id: 'N1', x: -3, y: 0, support: 'none' },
      { id: 'N2', x: 0, y: 0, support: 'none' },
      { id: 'N3', x: 3, y: 0, support: 'none' },
      { id: 'N4', x: 6, y: 0, support: 'roller' },
      { id: 'N5', x: -3, y: 2.8, support: 'none' },
      { id: 'N6', x: 0, y: 2.8, support: 'none' },
      { id: 'N7', x: 3, y: 2.8, support: 'none' }
    ],
    members: [
      // Bottom chord
      { id: 'M0', a: 'N0', b: 'N1' },
      { id: 'M1', a: 'N1', b: 'N2' },
      { id: 'M2', a: 'N2', b: 'N3' },
      { id: 'M3', a: 'N3', b: 'N4' },
      // Top chord
      { id: 'M4', a: 'N5', b: 'N6' },
      { id: 'M5', a: 'N6', b: 'N7' },
      // End portals
      { id: 'M6', a: 'N0', b: 'N5' },
      { id: 'M7', a: 'N4', b: 'N7' },
      // Verticals
      { id: 'M8', a: 'N1', b: 'N5' },
      { id: 'M9', a: 'N2', b: 'N6' },
      { id: 'M10', a: 'N3', b: 'N7' },
      // Pratt diagonals
      { id: 'M11', a: 'N5', b: 'N2' },
      { id: 'M12', a: 'N7', b: 'N2' }
    ]
  };
}

export function makeWarrenTruss() {
  return {
    nodes: [
      { id: 'N0', x: -6, y: 0, support: 'pin' },
      { id: 'N1', x: -2, y: 0, support: 'none' },
      { id: 'N2', x: 2, y: 0, support: 'none' },
      { id: 'N3', x: 6, y: 0, support: 'roller' },
      { id: 'N4', x: -4, y: 2.8, support: 'none' },
      { id: 'N5', x: 0, y: 2.8, support: 'none' },
      { id: 'N6', x: 4, y: 2.8, support: 'none' }
    ],
    members: [
      { id: 'M0', a: 'N0', b: 'N1' },
      { id: 'M1', a: 'N1', b: 'N2' },
      { id: 'M2', a: 'N2', b: 'N3' },
      { id: 'M3', a: 'N4', b: 'N5' },
      { id: 'M4', a: 'N5', b: 'N6' },
      { id: 'M5', a: 'N0', b: 'N4' },
      { id: 'M6', a: 'N4', b: 'N1' },
      { id: 'M7', a: 'N1', b: 'N5' },
      { id: 'M8', a: 'N5', b: 'N2' },
      { id: 'M9', a: 'N2', b: 'N6' },
      { id: 'M10', a: 'N6', b: 'N3' }
    ]
  };
}

export function makeWeakTruss() {
  // Intentionally undersized steel sections so a heavy truck causes a dramatic collapse!
  const weak = makeWarrenTruss();
  weak.members = weak.members.map((m) => ({
    ...m,
    areaM2: 0.00075,
    iM4: 5.5e-7,
    fyKpa: 185e3
  }));
  return weak;
}
