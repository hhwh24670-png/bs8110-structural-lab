import * as THREE from 'three';
import { makeTextSprite } from './Textures.js';

/**
 * Procedural 3D Flat Slab & Punching Shear Builder (BS 8110-1:1997 Section 3.7).
 * Shows column-strip vs middle-strip reinforcement, critical 1.5d punching frustum cone,
 * punching shear links (when h >= 200mm), and dramatic column punch-through animation on fail!
 */

function buildArrowGeos() {
  const head = new THREE.ConeGeometry(0.055, 0.13, 8);
  head.rotateX(Math.PI);
  head.translate(0, 0.065, 0);
  const shaft = new THREE.CylinderGeometry(0.016, 0.016, 0.22, 6);
  shaft.translate(0, 0.24, 0);
  return { head, shaft };
}

/**
 * Build a custom slanted frustum (truncated pyramid) between bottom rect (at y=0)
 * and top rect (at y=hM) with exact BS 8110 1.5d flare on free sides only.
 */
function buildPunchingFrustumGeometry(bxMin, bxMax, bzMin, bzMax, txMin, txMax, tzMin, tzMax, hM) {
  const b = [
    [bxMin, 0, bzMin],
    [bxMax, 0, bzMin],
    [bxMax, 0, bzMax],
    [bxMin, 0, bzMax]
  ];
  const t = [
    [txMin, hM, tzMin],
    [txMax, hM, tzMin],
    [txMax, hM, tzMax],
    [txMin, hM, tzMax]
  ];
  const pos = [];
  const pushTri = (p1, p2, p3) => {
    pos.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
  };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    pushTri(b[i], b[j], t[j]);
    pushTri(b[i], t[j], t[i]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildFlatSlabAssembly(result, textures, { opacity = 0.26, testState = 'idle' } = {}) {
  const slabDropRoot = new THREE.Group();
  slabDropRoot.name = 'flatSlabDropRoot';
  const supports = new THREE.Group();
  supports.name = 'flatSlabColumnFixed';

  const inp = result.input;
  const lx = inp.lx;
  const ly = inp.ly;
  const hM = inp.h / 1000;
  const dM = result.d / 1000;
  const covM = inp.cover / 1000;
  const cxM = inp.cx / 1000;
  const cyM = inp.cy / 1000;
  const floorY = -1.65;
  const punchFail = testState === 'fail' && !result.punching.pass;

  // Determine exact column placement matching Cl. 3.7.7.3 rectangular perimeters:
  // internal: center (0, 0)
  // edge: flush along front edge Z = +ly/2 (so cx faces edge -> u1 = cx + 2*cy + 6d)
  // corner: flush along +X and +Z corner (so u1 = cx + cy + 3d)
  let colX = 0;
  let colZ = 0;
  let freeMinX = true, freeMaxX = true, freeMinZ = true, freeMaxZ = true;
  if (inp.columnLocation === 'edge') {
    colX = 0;
    colZ = ly / 2 - cyM / 2;
    freeMaxZ = false;
  } else if (inp.columnLocation === 'corner') {
    colX = lx / 2 - cxM / 2;
    colZ = ly / 2 - cyM / 2;
    freeMaxX = false;
    freeMaxZ = false;
  }

  // --- Fixed Column Shaft & Floor Footing ---
  const colMat = new THREE.MeshStandardMaterial({
    color: punchFail ? 0xe5e7eb : 0xdbe4ef,
    map: textures.hatchColor,
    roughness: 0.72,
    metalness: 0.08
  });
  colMat.userData.sharedMap = true;

  const colH = Math.abs(floorY);
  const colGeo = new THREE.BoxGeometry(cxM, colH, cyM);
  const colMesh = new THREE.Mesh(colGeo, colMat);
  colMesh.position.set(colX, -colH / 2, colZ);
  colMesh.castShadow = true;
  colMesh.receiveShadow = true;
  colMesh.userData = {
    selectable: true,
    kind: 'column',
    title: `العمود (${result.locLabelAr})`,
    detail: `الأبعاد: ${inp.cx}×${inp.cy} mm | Veff = ${result.punching.Veff.toFixed(1)} kN (β = ${result.punching.betaMoment})`
  };
  supports.add(colMesh);

  // Pedestal footing at lab floor
  const footGeo = new THREE.BoxGeometry(Math.max(0.9, cxM + 0.55), 0.16, Math.max(0.9, cyM + 0.55));
  const footMesh = new THREE.Mesh(footGeo, colMat);
  footMesh.position.set(colX, floorY + 0.08, colZ);
  footMesh.receiveShadow = true;
  supports.add(footMesh);

  // Punching shear plug right on top of column (stays fixed when slab drops -> shows punch-through!)
  const plugH = hM + 0.015;
  const plugMat = new THREE.MeshStandardMaterial({
    color: punchFail ? 0xf87171 : 0xcbd5e1,
    emissive: punchFail ? 0x7f1d1d : 0x0f172a,
    emissiveIntensity: punchFail ? 0.45 : 0.05,
    transparent: !punchFail,
    opacity: punchFail ? 0.96 : 0.25,
    roughness: 0.68
  });
  const plugMesh = new THREE.Mesh(new THREE.BoxGeometry(cxM + 0.004, plugH, cyM + 0.004), plugMat);
  plugMesh.position.set(colX, plugH / 2 - 0.005, colZ);
  supports.add(plugMesh);

  // Subtle continuation ghost column stub above slab
  const upColGeo = new THREE.BoxGeometry(cxM, 0.42, cyM);
  const upCol = new THREE.Mesh(
    upColGeo,
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16, depthWrite: false })
  );
  upCol.position.set(colX, hM + 0.21, colZ);
  supports.add(upCol);
  const upEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(upColGeo),
    new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.42 })
  );
  upEdges.position.copy(upCol.position);
  supports.add(upEdges);

  // Slender steel corner prop tubes so far edges feel supported in the lab rig
  const propMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.35, transparent: true, opacity: 0.45 });
  const propGeo = new THREE.CylinderGeometry(0.032, 0.032, colH, 8);
  const propCorners = [
    [-lx / 2 + 0.15, -ly / 2 + 0.15],
    [lx / 2 - 0.15, -ly / 2 + 0.15],
    [-lx / 2 + 0.15, ly / 2 - 0.15],
    [lx / 2 - 0.15, ly / 2 - 0.15]
  ];
  for (const [px, pz] of propCorners) {
    if (Math.hypot(px - colX, pz - colZ) < 0.75) continue;
    const prop = new THREE.Mesh(propGeo, propMat);
    prop.position.set(px, -colH / 2, pz);
    supports.add(prop);
  }

  // --- Translucent Flat Slab Bay (moves slightly downward on punching failure!) ---
  const slabGeo = new THREE.BoxGeometry(lx, hM, ly);
  const concTint = testState === 'pass' ? 0x9fd8c4 : testState === 'fail' ? 0xd9a9a4 : 0xc8d2de;
  const concreteMat = new THREE.MeshPhysicalMaterial({
    color: concTint,
    map: textures.concreteColor,
    bumpMap: textures.concreteBump,
    bumpScale: 0.008,
    roughness: 0.58,
    metalness: 0.04,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  concreteMat.userData.sharedMap = true;

  const slabMesh = new THREE.Mesh(slabGeo, concreteMat);
  slabMesh.position.set(0, hM / 2, 0);
  slabMesh.receiveShadow = true;
  slabMesh.renderOrder = 5;
  slabMesh.userData = {
    selectable: true,
    kind: 'concrete',
    title: `بلاطة مسطحة بدون كمرات (${lx.toFixed(1)}×${ly.toFixed(1)} m)`,
    detail: `السمك h = ${inp.h} mm | d = ${result.d.toFixed(0)} mm | C${inp.fcu} | الغطاء: ${inp.cover} mm`
  };
  slabDropRoot.add(slabMesh);

  const edgeColor = testState === 'pass' ? 0x34d399 : testState === 'fail' ? 0xf87171 : 0x94a3b8;
  const slabEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(slabGeo),
    new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.86 })
  );
  slabEdges.position.copy(slabMesh.position);
  slabDropRoot.add(slabEdges);

  // --- Column Strip vs Middle Strip Rebar Mesh (Table 3.18) ---
  const dummy = new THREE.Object3D();
  const cRad = Math.max(0.006, inp.colStripDia / 2000);
  const mRad = Math.max(0.005, inp.midStripDia / 2000);
  const colStripHalfW = Math.min(lx, ly) * 0.25; // Width = lPerp/2 centered on column axis

  const colStripMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexCol.pass ? 0xef4444 : 0xf59e0b,
    emissive: 0x451a03,
    emissiveIntensity: 0.22,
    metalness: 0.74,
    roughness: 0.28
  });
  const midStripMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexMid.pass ? 0xef4444 : 0x38bdf8,
    emissive: 0x082f49,
    emissiveIntensity: 0.18,
    metalness: 0.74,
    roughness: 0.3
  });

  // Top & Bottom bars running along X (differentiate column strip band vs middle strip band!)
  const yTop = Math.max(hM * 0.65, hM - covM - cRad);
  const yBot = Math.min(hM * 0.35, covM + mRad);
  const spCol = inp.colStripSpacing / 1000;
  const spMid = inp.midStripSpacing / 1000;

  const isInColStripZ = (z) => Math.abs(z - colZ) <= colStripHalfW;
  const isInColStripX = (x) => Math.abs(x - colX) <= colStripHalfW;

  const zListCol = [];
  const zListMid = [];
  const stepZ = Math.min(spCol, 0.32);
  for (let z = -ly / 2 + 0.15; z <= ly / 2 - 0.15; z += stepZ) {
    if (isInColStripZ(z)) zListCol.push(z);
    else if (zListMid.length < 22) zListMid.push(z);
  }
  const barXColGeo = new THREE.CylinderGeometry(cRad, cRad, lx - 2 * covM, 6);
  barXColGeo.rotateZ(Math.PI / 2);
  if (zListCol.length) {
    const inst = new THREE.InstancedMesh(barXColGeo, colStripMat, zListCol.length);
    zListCol.forEach((z, i) => {
      dummy.position.set(0, yTop, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.userData = {
      selectable: true,
      kind: 'col_strip',
      title: `شريحة العمود (Column Strip): Ø${inp.colStripDia} @ ${inp.colStripSpacing} mm`,
      detail: `75% من العزم السالب و 55% من الموجب (Table 3.18) | M = ${result.moments.mColPerM.toFixed(1)} kN·m/m`
    };
    slabDropRoot.add(inst);
  }
  const barXMidGeo = new THREE.CylinderGeometry(mRad, mRad, lx - 2 * covM, 6);
  barXMidGeo.rotateZ(Math.PI / 2);
  if (zListMid.length) {
    const inst = new THREE.InstancedMesh(barXMidGeo, midStripMat, zListMid.length);
    zListMid.forEach((z, i) => {
      dummy.position.set(0, yBot, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.userData = {
      selectable: true,
      kind: 'mid_strip',
      title: `شريحة الوسط (Middle Strip): Ø${inp.midStripDia} @ ${inp.midStripSpacing} mm`,
      detail: `25% من العزم السالب و 45% من الموجب (Table 3.18) | M = ${result.moments.mMidPerM.toFixed(1)} kN·m/m`
    };
    slabDropRoot.add(inst);
  }

  // Cross bars running along Z
  const xListCol = [];
  const xListMid = [];
  for (let x = -lx / 2 + 0.15; x <= lx / 2 - 0.15; x += Math.max(spMid, 0.28)) {
    if (isInColStripX(x)) xListCol.push(x);
    else xListMid.push(x);
  }
  const barZGeo = new THREE.CylinderGeometry(cRad * 0.9, cRad * 0.9, ly - 2 * covM, 6);
  barZGeo.rotateX(Math.PI / 2);
  if (xListCol.length) {
    const inst = new THREE.InstancedMesh(barZGeo, colStripMat, xListCol.length);
    xListCol.forEach((x, i) => {
      dummy.position.set(x, yTop - 0.016, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    slabDropRoot.add(inst);
  }
  if (xListMid.length) {
    const inst = new THREE.InstancedMesh(barZGeo, midStripMat, xListMid.length);
    xListMid.forEach((x, i) => {
      dummy.position.set(x, yBot + 0.014, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    slabDropRoot.add(inst);
  }

  // --- Critical Punching Shear Frustum / Cone at 1.5d (Cl. 3.7.7) ---
  const offset = 1.5 * dM;
  const bxMin = colX - cxM / 2;
  const bxMax = colX + cxM / 2;
  const bzMin = colZ - cyM / 2;
  const bzMax = colZ + cyM / 2;

  const txMin = freeMinX ? Math.max(-lx / 2 + 0.02, bxMin - offset) : bxMin;
  const txMax = freeMaxX ? Math.min(lx / 2 - 0.02, bxMax + offset) : bxMax;
  const tzMin = freeMinZ ? Math.max(-ly / 2 + 0.02, bzMin - offset) : bzMin;
  const tzMax = freeMaxZ ? Math.min(ly / 2 - 0.02, bzMax + offset) : bzMax;

  const coneColor = punchFail
    ? 0xef4444
    : testState === 'pass'
      ? 0x10b981
      : result.punching.needsPunchingLinks
        ? 0xf59e0b
        : 0x22d3ee;

  const frustumGeo = buildPunchingFrustumGeometry(bxMin, bxMax, bzMin, bzMax, txMin, txMax, tzMin, tzMax, hM + 0.02);
  const frustumMat = new THREE.MeshStandardMaterial({
    color: coneColor,
    emissive: coneColor,
    emissiveIntensity: punchFail ? 0.95 : 0.42,
    transparent: true,
    opacity: punchFail ? 0.56 : 0.28,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const frustumMesh = new THREE.Mesh(frustumGeo, frustumMat);
  frustumMesh.renderOrder = 11;
  frustumMesh.userData = {
    selectable: true,
    kind: 'punching_cone',
    title: `محيط القص الثاقب الحرج (1.5d — Cl. 3.7.7)`,
    detail: `u1 = ${result.punching.u1.toFixed(0)} mm | v1 = ${result.punching.v1.toFixed(2)} N/mm² | vc = ${result.punching.vc.toFixed(2)} N/mm² | Veff = ${result.punching.Veff.toFixed(1)} kN`
  };
  slabDropRoot.add(frustumMesh);

  // Crisp glowing top 1.5d perimeter rectangle outline
  const perimPts = [
    new THREE.Vector3(txMin, hM + 0.018, tzMin),
    new THREE.Vector3(txMax, hM + 0.018, tzMin),
    new THREE.Vector3(txMax, hM + 0.018, tzMax),
    new THREE.Vector3(txMin, hM + 0.018, tzMax),
    new THREE.Vector3(txMin, hM + 0.018, tzMin)
  ];
  const perimLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(perimPts),
    new THREE.LineBasicMaterial({ color: coneColor, transparent: true, opacity: 0.96 })
  );
  perimLine.renderOrder = 13;
  slabDropRoot.add(perimLine);

  // --- Punching Shear Links / Studs (ONLY permitted when h >= 200mm per Cl. 3.7.7.6) ---
  if (inp.hasPunchingLinks && inp.h >= 200) {
    const linkMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x065f46,
      emissiveIntensity: 0.45,
      metalness: 0.75,
      roughness: 0.25
    });
    const studH = Math.max(0.08, hM - 2 * covM);
    const studR = Math.max(0.007, inp.punchLinkDia / 2000);
    const studGeo = new THREE.CylinderGeometry(studR, studR, studH, 6);
    const capGeo = new THREE.CylinderGeometry(studR * 2.1, studR * 2.1, 0.012, 8);

    const pts = [];
    for (const ringMult of [0.5, 1.25]) {
      const off = ringMult * dM;
      const rxMin = freeMinX ? Math.max(-lx / 2 + 0.06, bxMin - off) : bxMin + 0.04;
      const rxMax = freeMaxX ? Math.min(lx / 2 - 0.06, bxMax + off) : bxMax - 0.04;
      const rzMin = freeMinZ ? Math.max(-ly / 2 + 0.06, bzMin - off) : bzMin + 0.04;
      const rzMax = freeMaxZ ? Math.min(ly / 2 - 0.06, bzMax + off) : bzMax - 0.04;

      const edges = [];
      if (freeMinZ) edges.push([rxMin, rzMin, rxMax, rzMin]);
      if (freeMaxZ) edges.push([rxMin, rzMax, rxMax, rzMax]);
      if (freeMinX) edges.push([rxMin, rzMin, rxMin, rzMax]);
      if (freeMaxX) edges.push([rxMax, rzMin, rxMax, rzMax]);

      const perEdge = Math.max(2, Math.round(inp.punchLinkCountPerRim / Math.max(1, edges.length)));
      for (const [x0, z0, x1, z1] of edges) {
        for (let k = 0; k < perEdge; k++) {
          const t = perEdge === 1 ? 0.5 : (k + 0.5) / perEdge;
          pts.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
        }
      }
    }

    if (pts.length > 0) {
      const studInst = new THREE.InstancedMesh(studGeo, linkMat, pts.length);
      const capInst = new THREE.InstancedMesh(capGeo, linkMat, pts.length * 2);
      pts.forEach(([px, pz], i) => {
        dummy.position.set(px, hM / 2, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        studInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(px, hM - covM, pz);
        dummy.updateMatrix();
        capInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(px, covM, pz);
        dummy.updateMatrix();
        capInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      });
      studInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      studInst.userData = {
        selectable: true,
        kind: 'punch_links',
        title: `كانات القص الثاقب (Punching Links): ${inp.punchLinkCountPerRim}×Ø${inp.punchLinkDia}`,
        detail: `موزعة على محيطي 0.5d و 1.25d حول العمود | Asv موفر: ${result.punching.Asv_prov_perim.toFixed(0)} mm²`
      };
      slabDropRoot.add(studInst, capInst);
    }
  }

  // --- Distributed Slab Load Arrows ---
  const { head, shaft } = buildArrowGeos();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' ? 0xf87171 : 0x38bdf8,
    emissive: testState === 'fail' ? 0x7f1d1d : 0x0c4a6e,
    emissiveIntensity: 0.42
  });
  const loadArrowsGroup = new THREE.Group();
  const coords = [-0.36, -0.12, 0.12, 0.36];
  const hInst = new THREE.InstancedMesh(head, arrowMat, 16);
  const sInst = new THREE.InstancedMesh(shaft, arrowMat, 16);
  let idx = 0;
  for (const fx of coords) {
    for (const fz of coords) {
      dummy.position.set(fx * lx, hM + 0.1, fz * ly);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.88, 0.88, 0.88);
      dummy.updateMatrix();
      hInst.setMatrixAt(idx, dummy.matrix);
      sInst.setMatrixAt(idx, dummy.matrix);
      idx++;
    }
  }
  hInst.instanceMatrix.needsUpdate = true;
  sInst.instanceMatrix.needsUpdate = true;
  loadArrowsGroup.add(hInst, sInst);
  slabDropRoot.add(loadArrowsGroup);

  // --- Punching Failure Shards & Radial Cracks ---
  const glowMats = [frustumMat];
  let particles = null;
  if (punchFail) {
    // Radial cracks from column corners outward on slab top face
    const crackMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      side: THREE.DoubleSide
    });
    glowMats.push(crackMat);
    const dirs = [
      [-1, -1], [1, -1], [-1, 1], [1, 1],
      [0, -1], [-1, 0], [1, 0], [0, 1]
    ];
    for (const [dx, dz] of dirs) {
      const tx = colX + dx * Math.min(lx * 0.42, 1.35);
      const tz = colZ + dz * Math.min(ly * 0.42, 1.35);
      if (Math.abs(tx) > lx / 2 - 0.05 || Math.abs(tz) > ly / 2 - 0.05) continue;
      const len = Math.hypot(tx - colX, tz - colZ);
      const rGeo = new THREE.PlaneGeometry(len, 0.045);
      rGeo.rotateX(-Math.PI / 2);
      const rMesh = new THREE.Mesh(rGeo, crackMat);
      rMesh.position.set((colX + tx) / 2, hM + 0.022, (colZ + tz) / 2);
      rMesh.rotation.y = -Math.atan2(tz - colZ, tx - colX);
      rMesh.renderOrder = 14;
      slabDropRoot.add(rMesh);
    }

    // Concrete spalling ring particles
    const pCount = 60;
    const pArr = new Float32Array(pCount * 3);
    const pVel = [];
    for (let i = 0; i < pCount; i++) {
      const ang = (i / pCount) * Math.PI * 2;
      const rad = Math.max(cxM, cyM) * 0.65 + (i % 5) * 0.06;
      const px = Math.max(-lx / 2 + 0.05, Math.min(lx / 2 - 0.05, colX + Math.cos(ang) * rad));
      const pz = Math.max(-ly / 2 + 0.05, Math.min(ly / 2 - 0.05, colZ + Math.sin(ang) * rad));
      pArr[i * 3] = px;
      pArr[i * 3 + 1] = hM + 0.03;
      pArr[i * 3 + 2] = pz;
      pVel.push({ ox: px, oy: hM + 0.03, oz: pz, vx: Math.cos(ang) * 0.45, vy: 0.4 + Math.random() * 0.6, vz: Math.sin(ang) * 0.45 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    const points = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0xfca5a5, size: 0.045, transparent: true, opacity: 0.9 })
    );
    slabDropRoot.add(points);
    particles = { points, pVel, age: 0 };
  }

  // --- Floating Technical Labels ---
  const punchTag = makeTextSprite(
    `1.5d: v1=${result.punching.v1.toFixed(2)} | vc=${result.punching.vc.toFixed(2)} N/mm2`,
    {
      bg: punchFail ? 'rgba(127, 29, 29, 0.94)' : 'rgba(12, 34, 62, 0.9)',
      border: punchFail ? '#f87171' : '#22d3ee',
      fontSize: 28,
      scale: 0.0031
    }
  );
  punchTag.position.set(colX, hM + 0.85, colZ);
  slabDropRoot.add(punchTag);

  if (inp.hasPunchingLinks && inp.h < 200) {
    const warnTag = makeTextSprite('h < 200mm: Links Ineffective (Cl. 3.7.7.6)', {
      bg: 'rgba(120, 53, 15, 0.94)',
      border: '#f59e0b',
      fontSize: 25,
      scale: 0.0028
    });
    warnTag.position.set(colX, hM + 1.15, colZ);
    slabDropRoot.add(warnTag);
  }

  const dimBadge = makeTextSprite(`${lx.toFixed(1)}x${ly.toFixed(1)} m | h=${inp.h}mm | Veff=${result.punching.Veff.toFixed(0)} kN`, {
    fontSize: 26,
    scale: 0.0029,
    border: 'rgba(148, 163, 184, 0.5)'
  });
  dimBadge.position.set(0, -0.35, ly / 2 + 0.6);
  supports.add(dimBadge);

  let tAcc = 0;
  return {
    beamGroup: slabDropRoot,
    supportsGroup: supports,
    floorY,
    concreteMat,
    loadArrowsGroup,
    bboxSize: new THREE.Vector3(lx + 1.0, Math.abs(floorY) + hM + 1.1, ly + 1.0),
    targetCenter: new THREE.Vector3(0, -0.15, 0),
    animate(dt, now, state) {
      tAcc += dt;
      // Column punch-through drop! Slab drops while column plug remains stationary!
      const dropTarget = state === 'fail' && !result.punching.pass ? -0.24 : 0;
      slabDropRoot.position.y += (dropTarget - slabDropRoot.position.y) * (1 - Math.exp(-6 * dt));

      const pulse = 1.0 + 0.38 * Math.sin(tAcc * 5.6);
      if (punchFail) {
        frustumMat.emissiveIntensity = 0.88 * pulse;
        for (let i = 1; i < glowMats.length; i++) glowMats[i].emissiveIntensity = 1.3 * pulse;
      }
      if (state === 'idle') {
        loadArrowsGroup.position.y = Math.sin(now * 0.0028) * 0.018;
      }
      if (particles && particles.age < 2.2) {
        particles.age += dt;
        const t = particles.age;
        const attr = particles.points.geometry.getAttribute('position');
        for (let i = 0; i < particles.pVel.length; i++) {
          const v = particles.pVel[i];
          attr.setXYZ(i, v.ox + v.vx * t, Math.max(-0.5, v.oy + v.vy * t - 2.4 * t * t * 0.5), v.oz + v.vz * t);
        }
        attr.needsUpdate = true;
        particles.points.material.opacity = Math.max(0, 0.9 * (1 - t / 2.2));
      }
    }
  };
}
