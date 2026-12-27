import * as THREE from 'three';
import { makeTextSprite } from './Textures.js';

/**
 * Procedural 3D Reinforced Concrete Beam Builder.
 * Uses InstancedMesh for repeated shear links (stirrups) and distributed load arrows
 * to minimize draw calls on mobile GPUs.
 * Coordinate system: X along span (-L/2 .. +L/2), Y vertical (0 = beam soffit, h = top), Z width (-b/2 .. +b/2).
 */

export function disposeObject3D(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else {
        if (obj.material.map && !obj.material.userData?.sharedMap) obj.material.map.dispose();
        obj.material.dispose();
      }
    }
  });
  while (root.children.length > 0) {
    root.remove(root.children[0]);
  }
}

/**
 * Create a closed rectangular stirrup (link) Extrude/Tube geometry with rounded corners and top 135° hooks.
 */
function buildStirrupGeometry(widthM, heightM, wireRadiusM) {
  const hw = Math.max(0.03, widthM / 2);
  const r = Math.min(0.025, hw * 0.28, heightM * 0.14);

  const pts = [];
  const arc = (cx, cy, startAngle, endAngle, steps = 5) => {
    for (let i = 0; i <= steps; i++) {
      const a = startAngle + ((endAngle - startAngle) * i) / steps;
      pts.push(new THREE.Vector3(0, cy + Math.sin(a) * r, cx + Math.cos(a) * r));
    }
  };

  // Start near top-right corner, go clockwise in ZY plane
  arc(hw - r, heightM - r, Math.PI * 0.5, 0);
  arc(hw - r, r, 0, -Math.PI * 0.5);
  arc(-hw + r, r, -Math.PI * 0.5, -Math.PI);
  arc(-hw + r, heightM - r, Math.PI, Math.PI * 0.5);
  // Close slightly overlapping into a hook inside the cage
  pts.push(new THREE.Vector3(0.004, heightM, hw - r));
  pts.push(new THREE.Vector3(0.008, heightM - 0.045, hw - r - 0.042));

  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.15);
  return new THREE.TubeGeometry(curve, 36, Math.max(0.0038, wireRadiusM), 6, false);
}

/**
 * Create a single longitudinal bar with realistic 90° standard end anchorage hooks.
 */
function buildRebarGeometry(spanM, radiusM, hookDirY, isContinuousGhost = false) {
  const halfL = spanM / 2 - 0.035;
  const r = Math.max(0.0055, radiusM);
  const hookLen = Math.min(0.16, Math.max(0.08, radiusM * 12));

  let pts;
  if (isContinuousGhost) {
    // Extend slightly beyond column supports to indicate continuous reinforcement
    pts = [
      new THREE.Vector3(-halfL - 0.45, 0, 0),
      new THREE.Vector3(halfL + 0.45, 0, 0)
    ];
  } else {
    pts = [
      new THREE.Vector3(-halfL, hookDirY * hookLen, 0),
      new THREE.Vector3(-halfL, hookDirY * 0.025, 0),
      new THREE.Vector3(-halfL + 0.025, 0, 0),
      new THREE.Vector3(halfL - 0.025, 0, 0),
      new THREE.Vector3(halfL, hookDirY * 0.025, 0),
      new THREE.Vector3(halfL, hookDirY * hookLen, 0)
    ];
  }

  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.1);
  return new THREE.TubeGeometry(curve, isContinuousGhost ? 4 : 32, r, 10, false);
}

/**
 * Build 3D arrow geometries (revolved cylinder shaft + cone head, visible from 360°).
 * Tip sits cleanly at y = 0, top of shaft at y = 0.36.
 */
function buildLoadArrowGeometries() {
  const head = new THREE.ConeGeometry(0.058, 0.13, 10);
  head.rotateX(Math.PI); // point downward
  head.translate(0, 0.065, 0);

  const shaft = new THREE.CylinderGeometry(0.017, 0.017, 0.24, 8);
  shaft.translate(0, 0.24, 0);
  return { head, shaft };
}

/**
 * Build supports under beam soffit (y <= 0).
 */
function buildSupports(supportType, L, bM, hM, textures) {
  const group = new THREE.Group();
  group.name = 'supports';

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.72,
    roughness: 0.32
  });
  const baseConcMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ef,
    map: textures.hatchColor,
    roughness: 0.78,
    metalness: 0.06
  });
  baseConcMat.userData.sharedMap = true;

  const plinthH = 0.55;

  if (supportType === 'cantilever') {
    // Massive fixed concrete wall clamping x = -L/2
    const wallW = 0.58;
    const wallH = hM + 1.35;
    const wallD = Math.max(0.85, bM + 0.55);
    const wallGeo = new THREE.BoxGeometry(wallW, wallH, wallD);
    const wall = new THREE.Mesh(wallGeo, baseConcMat);
    wall.position.set(-L / 2 - wallW / 2 + 0.02, hM / 2 - 0.18, 0);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Anchor plate at wall face
    const plateGeo = new THREE.BoxGeometry(0.03, hM + 0.2, bM + 0.22);
    const plate = new THREE.Mesh(plateGeo, steelMat);
    plate.position.set(-L / 2 + 0.005, hM / 2, 0);
    group.add(plate);

    const floorY = wall.position.y - wallH / 2;
    group.userData.floorY = floorY;
    return group;
  }

  if (supportType === 'continuous') {
    // Concrete column stubs at both ends + subtle ghost continuation beam segments
    const colW = 0.36;
    const colH = 0.95;
    const colD = Math.max(0.42, bM + 0.12);
    const colGeo = new THREE.BoxGeometry(colW, colH, colD);

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(colGeo, baseConcMat);
      col.position.set(side * (L / 2), -colH / 2, 0);
      col.castShadow = true;
      col.receiveShadow = true;
      group.add(col);

      // Ghost continuation stub
      const ghostGeo = new THREE.BoxGeometry(0.65, hM, bM);
      const ghostMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        transparent: true,
        opacity: 0.18,
        depthWrite: false
      });
      const ghost = new THREE.Mesh(ghostGeo, ghostMat);
      ghost.position.set(side * (L / 2 + colW / 2 + 0.32), hM / 2, 0);
      group.add(ghost);

      const ghostEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghostGeo),
        new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 })
      );
      ghostEdges.position.copy(ghost.position);
      group.add(ghostEdges);
    }

    group.userData.floorY = -colH;
    return group;
  }

  // Simply supported: Pin support (left) + Roller support (right) on testing plinths
  const makePlinth = (x) => {
    const pGeo = new THREE.BoxGeometry(0.48, plinthH, Math.max(0.55, bM + 0.25));
    const plinth = new THREE.Mesh(pGeo, baseConcMat);
    plinth.position.set(x, -0.22 - plinthH / 2, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);
  };

  // Bearing plates
  const plateGeo = new THREE.BoxGeometry(0.24, 0.025, Math.max(0.32, bM + 0.06));
  const leftPlate = new THREE.Mesh(plateGeo, steelMat);
  leftPlate.position.set(-L / 2, -0.0125, 0);
  const rightPlate = new THREE.Mesh(plateGeo, steelMat);
  rightPlate.position.set(L / 2, -0.0125, 0);
  group.add(leftPlate, rightPlate);

  // Pin wedge (left)
  const triShape = new THREE.Shape();
  triShape.moveTo(0, 0);
  triShape.lineTo(-0.13, -0.195);
  triShape.lineTo(0.13, -0.195);
  triShape.closePath();
  const pinGeo = new THREE.ExtrudeGeometry(triShape, { depth: Math.max(0.24, bM), bevelEnabled: false });
  pinGeo.translate(0, 0, -Math.max(0.24, bM) / 2);
  const pin = new THREE.Mesh(pinGeo, steelMat);
  pin.position.set(-L / 2, -0.025, 0);
  pin.castShadow = true;
  group.add(pin);
  makePlinth(-L / 2);

  // Roller cylinders (right)
  const cylGeo = new THREE.CylinderGeometry(0.065, 0.065, Math.max(0.26, bM + 0.02), 16);
  cylGeo.rotateX(Math.PI / 2);
  for (const dz of [-0.075, 0.075]) {
    const roller = new THREE.Mesh(cylGeo, steelMat);
    roller.position.set(L / 2 + dz, -0.09, 0);
    roller.castShadow = true;
    group.add(roller);
  }
  const basePlateGeo = new THREE.BoxGeometry(0.32, 0.04, Math.max(0.34, bM + 0.08));
  const rBase = new THREE.Mesh(basePlateGeo, steelMat);
  rBase.position.set(L / 2, -0.2, 0);
  group.add(rBase);
  makePlinth(L / 2);

  group.userData.floorY = -0.22 - plinthH;
  return group;
}

/**
 * Rebuild the entire 3D RC Beam assembly according to the latest BS 8110 evaluation.
 */
export function buildBeamAssembly(result, textures, { opacity = 0.28, testState = 'idle' } = {}) {
  const root = new THREE.Group();
  root.name = 'rcBeamRoot';

  const inp = result.input;
  const L = inp.span;
  const bM = inp.b / 1000;
  const hM = inp.h / 1000;
  const covM = inp.cover / 1000;
  const linkDiaM = inp.linkDia / 1000;

  // Concrete outer shell (semi-transparent architectural X-ray)
  const concreteGeo = new THREE.BoxGeometry(L, hM, bM);
  const concreteTint =
    testState === 'pass' ? 0x9fd8c4 : testState === 'fail' ? 0xd9a9a4 : 0xc8d2de;

  const concreteMat = new THREE.MeshPhysicalMaterial({
    color: concreteTint,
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

  const beamMesh = new THREE.Mesh(concreteGeo, concreteMat);
  beamMesh.name = 'concreteShell';
  beamMesh.position.set(0, hM / 2, 0);
  beamMesh.receiveShadow = true;
  beamMesh.renderOrder = 5;
  beamMesh.userData = {
    selectable: true,
    kind: 'concrete',
    title: `خرسانة C${inp.fcu} (${inp.b}×${inp.h} mm)`,
    detail: `الغطاء الخرساني: ${inp.cover} mm | بيئة التعرض: ${inp.exposure} | البحر: ${L.toFixed(1)} m`
  };
  root.add(beamMesh);

  // Blueprint edge outline for razor-sharp readability
  const edgesGeo = new THREE.EdgesGeometry(concreteGeo);
  const edgesColor =
    testState === 'pass' ? 0x34d399 : testState === 'fail' ? 0xf87171 : 0x94a3b8;
  const edgesMat = new THREE.LineBasicMaterial({
    color: edgesColor,
    transparent: true,
    opacity: 0.85
  });
  const edges = new THREE.LineSegments(edgesGeo, edgesMat);
  edges.position.copy(beamMesh.position);
  root.add(edges);

  // --- Longitudinal Reinforcement Cage ---
  const rebarGroup = new THREE.Group();
  rebarGroup.name = 'rebarCage';

  const tensionColor =
    testState === 'fail' && !result.flexurePass
      ? 0xef4444
      : testState === 'pass'
        ? 0xfbbf24
        : 0xf59e0b;

  const tensionMat = new THREE.MeshStandardMaterial({
    color: tensionColor,
    emissive: testState === 'fail' && !result.flexurePass ? 0x7f1d1d : 0x3a2000,
    emissiveIntensity: testState === 'fail' && !result.flexurePass ? 0.65 : 0.18,
    metalness: 0.72,
    roughness: 0.28,
    bumpMap: textures.rebarBump,
    bumpScale: 0.006
  });
  tensionMat.userData.sharedMap = true;

  const compMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x082f49,
    emissiveIntensity: 0.2,
    metalness: 0.72,
    roughness: 0.3,
    bumpMap: textures.rebarBump,
    bumpScale: 0.005
  });
  compMat.userData.sharedMap = true;

  const isCantilever = inp.supportType === 'cantilever';
  const isContinuous = inp.supportType === 'continuous';

  // Main tension steel bars (bottom for simple/continuous; TOP for cantilever!)
  const tensionGeo = buildRebarGeometry(
    L,
    inp.tensionDia / 2000,
    isCantilever ? -1 : 1,
    isContinuous
  );
  for (const layer of result.tensionLayout.layers) {
    const yM = isCantilever ? hM - layer.yFromFace / 1000 : layer.yFromFace / 1000;
    for (const xMm of layer.xPositions) {
      const zM = xMm / 1000;
      const bar = new THREE.Mesh(tensionGeo, tensionMat);
      bar.position.set(0, yM, zM);
      bar.castShadow = true;
      bar.userData = {
        selectable: true,
        kind: 'tension_steel',
        title: `تسليح الشد الرئيسي (As): ${inp.tensionCount}Ø${inp.tensionDia}`,
        detail: `المساحة المتوفرة: ${result.As_tension.toFixed(0)} mm² | العمق الفعال d = ${result.d.toFixed(0)} mm | fy = ${inp.fy} N/mm²`
      };
      rebarGroup.add(bar);
    }
  }

  // Opposite-face / Compression steel bars (top for simple/continuous; bottom for cantilever)
  if (inp.compCount > 0) {
    const compGeo = buildRebarGeometry(
      L,
      inp.compDia / 2000,
      isCantilever ? 1 : -1,
      isContinuous
    );
    for (const layer of result.compLayout.layers) {
      const yM = isCantilever ? layer.yFromFace / 1000 : hM - layer.yFromFace / 1000;
      for (const xMm of layer.xPositions) {
        const zM = xMm / 1000;
        const bar = new THREE.Mesh(compGeo, compMat);
        bar.position.set(0, yM, zM);
        bar.castShadow = true;
        bar.userData = {
          selectable: true,
          kind: 'comp_steel',
          title: isContinuous
            ? `التسليح العلوي (المساند): ${inp.compCount}Ø${inp.compDia}`
            : `تسليح الضغط (As'): ${inp.compCount}Ø${inp.compDia}`,
          detail: `المساحة المتوفرة: ${result.As_comp.toFixed(0)} mm² | d' = ${result.dPrime.toFixed(0)} mm`
        };
        rebarGroup.add(bar);
      }
    }
  }
  root.add(rebarGroup);

  // --- Shear Links / Stirrups (InstancedMesh: 1 draw call!) ---
  const linkW = bM - 2 * covM - linkDiaM;
  const linkH = hM - 2 * covM - linkDiaM;
  const stirrupGeo = buildStirrupGeometry(linkW, linkH, linkDiaM / 2);
  const linkColor =
    testState === 'fail' && !result.shear.pass
      ? 0xf97316
      : testState === 'pass'
        ? 0x34d399
        : 0xcbd5e1;
  const stirrupMat = new THREE.MeshStandardMaterial({
    color: linkColor,
    emissive: testState === 'fail' && !result.shear.pass ? 0x7c2d12 : 0x0f172a,
    emissiveIntensity: testState === 'fail' && !result.shear.pass ? 0.55 : 0.12,
    metalness: 0.78,
    roughness: 0.32
  });

  const svM = inp.linkSpacing / 1000;
  const margin = 0.08;
  const usable = Math.max(0.1, L - margin * 2);
  const linkCount = Math.max(2, Math.floor(usable / svM) + 1);

  const stirrupInst = new THREE.InstancedMesh(stirrupGeo, stirrupMat, linkCount);
  stirrupInst.name = 'shearLinks';
  stirrupInst.castShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < linkCount; i++) {
    const xPos = -usable / 2 + (usable * i) / (linkCount - 1);
    dummy.position.set(xPos, covM + linkDiaM / 2, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stirrupInst.setMatrixAt(i, dummy.matrix);
  }
  stirrupInst.instanceMatrix.needsUpdate = true;
  stirrupInst.computeBoundingSphere();
  stirrupInst.userData = {
    selectable: true,
    kind: 'links',
    title: `الكانات (Links): ${inp.linkLegs}-legs Ø${inp.linkDia} @ ${inp.linkSpacing} mm`,
    detail: `Asv/sv = ${result.shear.Asv_sv_prov.toFixed(2)} mm²/mm | المطلوب >= ${result.shear.Asv_sv_req.toFixed(2)} | الحد الأقصى للتباعد: ${Math.floor(result.shear.sv_max)} mm`
  };
  root.add(stirrupInst);

  // Additional inner legs visual if 4 or 6 legs
  if (inp.linkLegs >= 4) {
    const innerGeo = new THREE.CylinderGeometry(linkDiaM * 0.45, linkDiaM * 0.45, linkH, 6);
    const innerLegsCount = linkCount * (inp.linkLegs - 2);
    const innerInst = new THREE.InstancedMesh(innerGeo, stirrupMat, innerLegsCount);
    let idx = 0;
    const cols = inp.linkLegs - 2;
    for (let i = 0; i < linkCount; i++) {
      const xPos = -usable / 2 + (usable * i) / (linkCount - 1);
      for (let c = 0; c < cols; c++) {
        const zPos = -linkW * 0.25 + (cols > 1 ? (linkW * 0.5 * c) / (cols - 1) : linkW * 0.25);
        dummy.position.set(xPos, covM + linkDiaM / 2 + linkH / 2, zPos);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        innerInst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    innerInst.instanceMatrix.needsUpdate = true;
    innerInst.computeBoundingSphere();
    root.add(innerInst);
  }

  // --- Distributed Load Arrows (3D Cone + Cylinder InstancedMeshes: 2 draw calls!) ---
  const arrowCount = Math.max(5, Math.min(17, Math.round(L * 2.2)));
  const { head: headGeo, shaft: shaftGeo } = buildLoadArrowGeometries();
  const arrowScale = 0.8 + Math.min(0.65, result.loads.wu / 120);
  const arrowMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' ? 0xf87171 : 0x38bdf8,
    emissive: testState === 'fail' ? 0x7f1d1d : 0x0c4a6e,
    emissiveIntensity: 0.48,
    roughness: 0.32,
    metalness: 0.25
  });

  const loadArrowsGroup = new THREE.Group();
  loadArrowsGroup.name = 'loadArrowsGroup';

  const headsInst = new THREE.InstancedMesh(headGeo, arrowMat, arrowCount);
  const shaftsInst = new THREE.InstancedMesh(shaftGeo, arrowMat, arrowCount);
  for (let i = 0; i < arrowCount; i++) {
    const xPos = -L / 2 + 0.18 + ((L - 0.36) * i) / (arrowCount - 1);
    dummy.position.set(xPos, hM + 0.04, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(arrowScale, arrowScale, arrowScale);
    dummy.updateMatrix();
    headsInst.setMatrixAt(i, dummy.matrix);
    shaftsInst.setMatrixAt(i, dummy.matrix);
  }
  headsInst.instanceMatrix.needsUpdate = true;
  shaftsInst.instanceMatrix.needsUpdate = true;
  headsInst.computeBoundingSphere();
  shaftsInst.computeBoundingSphere();
  loadArrowsGroup.add(headsInst, shaftsInst);

  // Top tie bar connecting UDL arrows
  const barTopGeo = new THREE.BoxGeometry(L - 0.32, 0.028 * arrowScale, 0.036 * arrowScale);
  const barTop = new THREE.Mesh(barTopGeo, arrowMat);
  barTop.position.set(0, hM + 0.04 + 0.36 * arrowScale, 0);
  loadArrowsGroup.add(barTop);
  root.add(loadArrowsGroup);

  // Crisp load pill sprite above beam (sleek CAD scale)
  const loadBadge = makeTextSprite(`wu = ${result.loads.wu.toFixed(1)} kN/m`, {
    bg: testState === 'fail' ? 'rgba(127, 29, 29, 0.92)' : 'rgba(12, 34, 62, 0.9)',
    border: testState === 'fail' ? '#f87171' : '#38bdf8',
    color: '#f8fafc',
    fontSize: 30,
    scale: 0.0033
  });
  loadBadge.position.set(0, hM + 0.04 + 0.36 * arrowScale + 0.24, 0);
  root.add(loadBadge);

  // Span dimension label below soffit
  const dimGroup = new THREE.Group();
  const dimY = -0.5;
  const linePts = [
    new THREE.Vector3(-L / 2, dimY, bM / 2 + 0.18),
    new THREE.Vector3(L / 2, dimY, bM / 2 + 0.18)
  ];
  const dimLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(linePts),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
  );
  dimGroup.add(dimLine);
  const spanBadge = makeTextSprite(`L = ${L.toFixed(1)} m  |  ${inp.b}×${inp.h} mm`, {
    bg: 'rgba(10, 17, 30, 0.88)',
    border: 'rgba(148, 163, 184, 0.45)',
    color: '#e2e8f0',
    fontSize: 28,
    scale: 0.0031
  });
  spanBadge.position.set(0, dimY - 0.17, bM / 2 + 0.18);
  dimGroup.add(spanBadge);
  root.add(dimGroup);

  // Supports (not deflected)
  const supports = buildSupports(inp.supportType, L, bM, hM, textures);

  return {
    beamGroup: root,
    supportsGroup: supports,
    floorY: supports.userData.floorY ?? -0.77,
    concreteMat,
    loadArrowsGroup,
    loadBadge,
    baseLoadY: hM + 0.04
  };
}
