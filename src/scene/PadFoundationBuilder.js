import * as THREE from 'three';
import { makeTextSprite } from './Textures.js';

/**
 * Procedural 3D Isolated Pad Foundation Builder (BS 8110-1:1997 Section 3.11 & Cl. 3.3.1.4).
 * Shows soil strata, blinding layer (40mm vs 75mm soil cover), translucent footing with hooked
 * bottom rebar mesh, column starter dowels, 1.0d beam shear & 1.5d punching shear planes,
 * plus soil settlement / column punch-through animations on failure!
 */

function makeHookedBarGeo(spanM, hookH, radiusM) {
  const half = spanM / 2;
  const pts = [
    new THREE.Vector3(-half, hookH, 0),
    new THREE.Vector3(-half, 0, 0),
    new THREE.Vector3(half, 0, 0),
    new THREE.Vector3(half, hookH, 0)
  ];
  const path = new THREE.CurvePath();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  return new THREE.TubeGeometry(path, 16, Math.max(0.007, radiusM), 6, false);
}

export function buildPadFoundationAssembly(result, textures, { opacity = 0.28, testState = 'idle' } = {}) {
  const root = new THREE.Group();
  root.name = 'padRoot';
  const baseDropGroup = new THREE.Group();
  baseDropGroup.name = 'padBaseDrop';
  const colDropGroup = new THREE.Group();
  colDropGroup.name = 'padColDrop';
  const supports = new THREE.Group();
  supports.name = 'padSoilFixed';

  const inp = result.input;
  const L = inp.L;
  const B = inp.B;
  const hM = inp.h / 1000;
  const cxM = inp.cx / 1000;
  const cyM = inp.cy / 1000;
  const covM = inp.cover / 1000;
  const dxM = result.d.dx / 1000;
  const dAvgM = result.d.avg / 1000;

  const blindH = inp.hasBlinding ? 0.08 : 0;
  const soilH = 0.72;
  const floorY = -(blindH + soilH);

  const soilFail = testState === 'fail' && !result.soilOk;
  const punchFail = testState === 'fail' && !result.punching.pass;

  // --- Soil Strata Block (fixed beneath footing) ---
  const soilGeo = new THREE.BoxGeometry(L + 1.4, soilH, B + 1.4);
  const soilMat = new THREE.MeshStandardMaterial({
    color: soilFail ? 0x7c2d12 : 0x574233,
    roughness: 0.96,
    metalness: 0.02
  });
  const soilMesh = new THREE.Mesh(soilGeo, soilMat);
  soilMesh.position.set(0, -blindH - soilH / 2, 0);
  soilMesh.receiveShadow = true;
  soilMesh.userData = {
    selectable: true,
    kind: 'soil',
    title: `التربة (${inp.hasBlinding ? 'فوق نظافة Blinding' : 'بدون نظافة — غطاء >= 75mm'})`,
    detail: `إجهاد SLS: ${result.loads.p_sls.toFixed(1)} kN/m² | qa = ${inp.qa} kN/m²`
  };
  supports.add(soilMesh);

  // Subtle side strata stripes
  const soilEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(soilGeo),
    new THREE.LineBasicMaterial({ color: soilFail ? 0xf97316 : 0x78716c, transparent: true, opacity: 0.6 })
  );
  soilEdge.position.copy(soilMesh.position);
  supports.add(soilEdge);

  // --- Concrete Blinding Layer (only when hasBlinding === true, Cl. 3.3.1.4) ---
  if (inp.hasBlinding) {
    const blindGeo = new THREE.BoxGeometry(L + 0.24, blindH, B + 0.24);
    const blindMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.88,
      metalness: 0.02
    });
    const blindMesh = new THREE.Mesh(blindGeo, blindMat);
    blindMesh.position.set(0, -blindH / 2, 0);
    blindMesh.receiveShadow = true;
    supports.add(blindMesh);
  } else if (!result.cover.pass || soilFail) {
    // Glowing warning frame marking original datum when touching raw soil or settling
    const warnFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(L + 0.08, 0.03, B + 0.08)),
      new THREE.LineBasicMaterial({ color: soilFail ? 0xf97316 : 0xf59e0b })
    );
    warnFrame.position.set(0, 0.015, 0);
    supports.add(warnFrame);
  }

  // Upward soil reaction arrows beneath footing
  const dummy = new THREE.Object3D();
  const sArrMat = new THREE.MeshStandardMaterial({
    color: soilFail ? 0xef4444 : 0x10b981,
    emissive: soilFail ? 0x7f1d1d : 0x064e3b,
    emissiveIntensity: 0.45
  });
  const sHead = new THREE.ConeGeometry(0.055, 0.13, 8);
  sHead.translate(0, 0.065, 0);
  const sShaft = new THREE.CylinderGeometry(0.016, 0.016, 0.2, 6);
  sShaft.translate(0, -0.09, 0);
  const sH = new THREE.InstancedMesh(sHead, sArrMat, 9);
  const sS = new THREE.InstancedMesh(sShaft, sArrMat, 9);
  let idx = 0;
  for (const fx of [-0.36, 0, 0.36]) {
    for (const fz of [-0.36, 0, 0.36]) {
      dummy.position.set(fx * L, -blindH - 0.14, fz * B);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sH.setMatrixAt(idx, dummy.matrix);
      sS.setMatrixAt(idx, dummy.matrix);
      idx++;
    }
  }
  sH.instanceMatrix.needsUpdate = true;
  sS.instanceMatrix.needsUpdate = true;
  supports.add(sH, sS);

  // --- Translucent Concrete Pad Footing ---
  const padGeo = new THREE.BoxGeometry(L, hM, B);
  const concTint = testState === 'pass' ? 0x9fd8c4 : testState === 'fail' ? 0xd9a9a4 : 0xc8d2de;
  const concreteMat = new THREE.MeshPhysicalMaterial({
    color: concTint,
    map: textures.concreteColor,
    bumpMap: textures.concreteBump,
    bumpScale: 0.008,
    roughness: 0.62,
    metalness: 0.04,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  concreteMat.userData.sharedMap = true;

  const padMesh = new THREE.Mesh(padGeo, concreteMat);
  padMesh.position.set(0, hM / 2, 0);
  padMesh.renderOrder = 5;
  padMesh.userData = {
    selectable: true,
    kind: 'concrete',
    title: `قاعدة منفصلة ${L.toFixed(1)}×${B.toFixed(1)}×${inp.h} mm`,
    detail: `الغطاء: ${inp.cover} mm (المطلوب >= ${result.cover.requiredCover} mm) | C${inp.fcu}`
  };
  baseDropGroup.add(padMesh);

  const edgeColor = testState === 'pass' ? 0x34d399 : testState === 'fail' ? 0xf87171 : 0x94a3b8;
  const padEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(padGeo),
    new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.88 })
  );
  padEdges.position.copy(padMesh.position);
  baseDropGroup.add(padEdges);

  // --- Bottom Hooked Rebar Mesh (X and Y U-bars!) ---
  const rX = Math.max(0.008, inp.barDiaX / 2000);
  const rY = Math.max(0.007, inp.barDiaY / 2000);
  const hookH = Math.max(0.12, hM - covM * 2 - 0.06);
  const xMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexX.pass ? 0xef4444 : 0xf59e0b,
    emissive: 0x451a03,
    emissiveIntensity: 0.2,
    metalness: 0.74,
    roughness: 0.28
  });
  const yMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexY.pass ? 0xef4444 : 0x38bdf8,
    emissive: 0x082f49,
    emissiveIntensity: 0.2,
    metalness: 0.74,
    roughness: 0.3
  });

  // X bars (spaced along Z)
  const spX = inp.barSpacingX / 1000;
  const cntX = Math.max(4, Math.min(24, Math.floor((B - 2 * covM) / spX) + 1));
  const geoBarX = makeHookedBarGeo(L - 2 * covM, hookH, rX);
  const instX = new THREE.InstancedMesh(geoBarX, xMat, cntX);
  for (let i = 0; i < cntX; i++) {
    const z = -(B - 2 * covM) / 2 + ((B - 2 * covM) * i) / (cntX - 1);
    dummy.position.set(0, covM + rX, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instX.setMatrixAt(i, dummy.matrix);
  }
  instX.instanceMatrix.needsUpdate = true;
  instX.userData = {
    selectable: true,
    kind: 'pad_rebar_x',
    title: `تسليح القاعدة X: Ø${inp.barDiaX} @ ${inp.barSpacingX} mm`,
    detail: `As,prov = ${result.flexX.As_prov.toFixed(0)} mm²/m | المطلوب: ${result.flexX.As_req_gov.toFixed(0)} mm²/m`
  };
  baseDropGroup.add(instX);

  // Y bars (rotated 90° around Y, spaced along X)
  const spY = inp.barSpacingY / 1000;
  const cntY = Math.max(4, Math.min(24, Math.floor((L - 2 * covM) / spY) + 1));
  const geoBarY = makeHookedBarGeo(B - 2 * covM, hookH - 0.015, rY);
  geoBarY.rotateY(Math.PI / 2);
  const instY = new THREE.InstancedMesh(geoBarY, yMat, cntY);
  for (let i = 0; i < cntY; i++) {
    const x = -(L - 2 * covM) / 2 + ((L - 2 * covM) * i) / (cntY - 1);
    dummy.position.set(x, covM + rX * 2 + rY, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instY.setMatrixAt(i, dummy.matrix);
  }
  instY.instanceMatrix.needsUpdate = true;
  instY.userData = {
    selectable: true,
    kind: 'pad_rebar_y',
    title: `تسليح القاعدة Y: Ø${inp.barDiaY} @ ${inp.barSpacingY} mm`,
    detail: `As,prov = ${result.flexY.As_prov.toFixed(0)} mm²/m | المطلوب: ${result.flexY.As_req_gov.toFixed(0)} mm²/m`
  };
  baseDropGroup.add(instY);

  // --- Critical 1.0d Beam Shear Planes (Cl. 3.11.3.3) ---
  const beamPlaneX = cxM / 2 + dxM;
  if (beamPlaneX < L / 2 - 0.04) {
    const pColor = result.beamShear.pass ? 0xfbbf24 : 0xf97316;
    const pMat = new THREE.MeshBasicMaterial({
      color: pColor,
      transparent: true,
      opacity: testState === 'fail' && !result.beamShear.pass ? 0.36 : 0.14,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const pGeo = new THREE.PlaneGeometry(B + 0.04, hM + 0.04);
    pGeo.rotateY(Math.PI / 2);
    for (const sgn of [-1, 1]) {
      const plane = new THREE.Mesh(pGeo, pMat);
      plane.position.set(sgn * beamPlaneX, hM / 2, 0);
      plane.renderOrder = 9;
      baseDropGroup.add(plane);
    }
  }

  // --- Critical 1.5d Punching Shear Perimeter Box (Cl. 3.11.3.4) ---
  const pSideX = Math.min(L, result.punching.sideX15);
  const pSideZ = Math.min(B, result.punching.sideY15);
  const punchColor = punchFail ? 0xef4444 : result.punching.pass ? 0x10b981 : 0x22d3ee;
  const pPerimPts = [
    new THREE.Vector3(-pSideX / 2, hM + 0.015, -pSideZ / 2),
    new THREE.Vector3(pSideX / 2, hM + 0.015, -pSideZ / 2),
    new THREE.Vector3(pSideX / 2, hM + 0.015, pSideZ / 2),
    new THREE.Vector3(-pSideX / 2, hM + 0.015, pSideZ / 2),
    new THREE.Vector3(-pSideX / 2, hM + 0.015, -pSideZ / 2)
  ];
  const pLoop = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pPerimPts),
    new THREE.LineBasicMaterial({ color: punchColor })
  );
  baseDropGroup.add(pLoop);

  const pWallGeo = new THREE.BoxGeometry(pSideX, hM, pSideZ);
  const pWallMat = new THREE.MeshBasicMaterial({
    color: punchColor,
    transparent: true,
    opacity: punchFail ? 0.28 : 0.1,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const pWall = new THREE.Mesh(pWallGeo, pWallMat);
  pWall.position.set(0, hM / 2, 0);
  pWall.renderOrder = 8;
  pWall.userData = {
    selectable: true,
    kind: 'pad_punch',
    title: 'محيط القص الثاقب 1.5d (Cl. 3.11.3.4)',
    detail: `v1 = ${result.punching.v1.toFixed(2)} vs vc = ${result.punching.vcAvg.toFixed(2)} N/mm² | 1.0d vx=${result.beamShear.vx.toFixed(2)}`
  };
  baseDropGroup.add(pWall);

  // --- Column Neck & Starter Dowel Bars (moves down into pad on punching fail!) ---
  const neckH = 1.05;
  const colMat = new THREE.MeshStandardMaterial({
    color: punchFail ? 0xfca5a5 : 0xdbe4ef,
    map: textures.hatchColor,
    roughness: 0.72,
    metalness: 0.08
  });
  colMat.userData.sharedMap = true;
  const neck = new THREE.Mesh(new THREE.BoxGeometry(cxM, neckH, cyM), colMat);
  neck.position.set(0, hM + neckH / 2, 0);
  neck.castShadow = true;
  neck.receiveShadow = true;
  colDropGroup.add(neck);

  // 4 starter L-dowels running inside column neck down to footing mat
  const dowelMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.78, roughness: 0.25 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const dx = sx * (cxM / 2 - 0.05);
      const dz = sz * (cyM / 2 - 0.05);
      const pts = [
        new THREE.Vector3(dx, hM + neckH * 0.75, dz),
        new THREE.Vector3(dx, covM + 0.04, dz),
        new THREE.Vector3(dx + sx * 0.28, covM + 0.04, dz)
      ];
      const path = new THREE.CurvePath();
      path.add(new THREE.LineCurve3(pts[0], pts[1]));
      path.add(new THREE.LineCurve3(pts[1], pts[2]));
      colDropGroup.add(new THREE.Mesh(new THREE.TubeGeometry(path, 12, 0.011, 6, false), dowelMat));
    }
  }

  // Load arrow on top of column neck
  const loadArrowsGroup = new THREE.Group();
  const topArrMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' ? 0xf87171 : 0x38bdf8,
    emissive: testState === 'fail' ? 0x7f1d1d : 0x0c4a6e,
    emissiveIntensity: 0.45
  });
  const tH = new THREE.ConeGeometry(0.11, 0.25, 10);
  tH.rotateX(Math.PI); tH.translate(0, 0.125, 0);
  const tS = new THREE.CylinderGeometry(0.036, 0.036, 0.5, 8);
  tS.translate(0, 0.48, 0);
  loadArrowsGroup.add(new THREE.Mesh(tH, topArrMat), new THREE.Mesh(tS, topArrMat));
  loadArrowsGroup.position.set(0, hM + neckH + 0.06, 0);
  colDropGroup.add(loadArrowsGroup);

  // Badges
  const topBadge = makeTextSprite(`N_uls = ${result.loads.N_uls.toFixed(0)} kN | p=${result.loads.p_sls.toFixed(0)}/${inp.qa} kN/m2`, {
    bg: soilFail || punchFail ? 'rgba(127, 29, 29, 0.92)' : 'rgba(12, 34, 62, 0.9)',
    border: soilFail || punchFail ? '#f87171' : '#38bdf8',
    fontSize: 27,
    scale: 0.003
  });
  topBadge.position.set(0, hM + neckH + 0.95, 0);
  colDropGroup.add(topBadge);

  const dimBadge = makeTextSprite(`${L.toFixed(1)}x${B.toFixed(1)}x${inp.h}mm | ${inp.hasBlinding ? 'Blinding 40+' : 'Soil 75+'}`, {
    fontSize: 25,
    scale: 0.0028,
    border: result.cover.pass ? '#34d399' : '#f59e0b'
  });
  dimBadge.position.set(0, -0.05, B / 2 + 0.48);
  root.add(dimBadge);

  root.add(baseDropGroup, colDropGroup);

  return {
    beamGroup: root,
    supportsGroup: supports,
    floorY,
    concreteMat,
    loadArrowsGroup,
    bboxSize: new THREE.Vector3(L + 1.5, hM + neckH + soilH + 1.2, B + 1.5),
    targetCenter: new THREE.Vector3(0, hM * 0.65, 0),
    animate(dt, now, state) {
      // Soil failure settles footing + soil strata below original y=0 datum so hooked rebar stays fully visible!
      const baseTarget = state === 'fail' && soilFail ? -0.18 : 0;
      const colTarget = baseTarget + (state === 'fail' && punchFail ? -0.22 : 0);
      const kBase = 1 - Math.exp(-5 * dt);
      baseDropGroup.position.y += (baseTarget - baseDropGroup.position.y) * kBase;
      colDropGroup.position.y += (colTarget - colDropGroup.position.y) * (1 - Math.exp(-6 * dt));
      soilMesh.position.y = -blindH - soilH / 2 + baseDropGroup.position.y;
      soilEdge.position.y = soilMesh.position.y;
      sH.position.y = baseDropGroup.position.y;
      sS.position.y = baseDropGroup.position.y;
      if (state === 'idle') {
        loadArrowsGroup.position.y = hM + neckH + 0.06 + Math.sin(now * 0.0028) * 0.018;
      }
    }
  };
}
