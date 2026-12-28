import * as THREE from 'three';
import { makeTextSprite } from './Textures.js';

/**
 * Procedural 3D Reinforced Concrete Column Builder (BS 8110-1:1997 Section 3.8).
 * Features translucent concrete shell, symmetric vertical bars & horizontal links,
 * end-condition caps (Conditions 1–4, Braced vs Unbraced), smooth buckling bow animation,
 * and concrete crushing spall shards!
 */

function makeRectLinkGeo(wX, wZ, wireR) {
  const hx = Math.max(0.04, wX / 2);
  const hz = Math.max(0.04, wZ / 2);
  const r = Math.min(0.02, hx * 0.25, hz * 0.25);
  const pts = [];
  const arc = (cx, cz, a0, a1) => {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + ((a1 - a0) * i) / 4;
      pts.push(new THREE.Vector3(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r));
    }
  };
  arc(hx - r, hz - r, 0, Math.PI * 0.5);
  arc(-hx + r, hz - r, Math.PI * 0.5, Math.PI);
  arc(-hx + r, -hz + r, Math.PI, Math.PI * 1.5);
  arc(hx - r, -hz + r, Math.PI * 1.5, Math.PI * 2);
  pts.push(new THREE.Vector3(hx - r, 0, hz - r + r));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.1);
  return new THREE.TubeGeometry(curve, 28, Math.max(0.0042, wireR), 6, true);
}

/**
 * Normalized buckling displacement shape along y in [0, lo].
 */
function buckleShape(t, isBraced, topEnd) {
  if (!isBraced && topEnd === 4) {
    // Cantilever mode: fixed base, free top sway
    return 1 - Math.cos(t * Math.PI * 0.5);
  }
  if (!isBraced) {
    // Unbraced lateral sway (S-curve + top drift)
    return 0.55 * (1 - Math.cos(t * Math.PI)) + 0.45 * Math.sin(t * Math.PI);
  }
  // Braced column sinusoidal bow
  return Math.sin(t * Math.PI);
}

export function buildColumnAssembly(result, textures, { opacity = 0.28, testState = 'idle' } = {}) {
  const root = new THREE.Group();
  root.name = 'columnRoot';
  const supports = new THREE.Group();
  supports.name = 'columnSupports';

  const inp = result.input;
  const hM = inp.h / 1000; // Depth in X (bending plane)
  const bM = inp.b / 1000; // Width in Z
  const lo = inp.lo;
  const covM = inp.cover / 1000;
  const linkDiaM = inp.linkDia / 1000;
  const barDiaM = inp.barDia / 1000;
  const floorY = -0.38;

  const isBuckleFail = testState === 'fail' && (result.failureMode === 'buckling' || result.failureMode === 'unstable');
  const isCrushFail = testState === 'fail' && result.failureMode === 'crushing';

  // --- Base Pedestal & End Condition Caps ---
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ef,
    map: textures.hatchColor,
    roughness: 0.78,
    metalness: 0.06
  });
  capMat.userData.sharedMap = true;

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.75, roughness: 0.3 });

  // Bottom foundation block (Condition 1 = big fixed footing, 2 = medium, 3 = pin wedge)
  const baseH = Math.abs(floorY);
  if (result.effBotEnd === 3) {
    const tri = new THREE.Shape();
    tri.moveTo(0, 0); tri.lineTo(-0.22, -0.24); tri.lineTo(0.22, -0.24); tri.closePath();
    const pGeo = new THREE.ExtrudeGeometry(tri, { depth: bM + 0.14, bevelEnabled: false });
    pGeo.translate(0, 0, -(bM + 0.14) / 2);
    const pin = new THREE.Mesh(pGeo, steelMat);
    pin.position.set(0, 0, 0);
    supports.add(pin);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(hM + 0.65, 0.14, bM + 0.65), capMat);
    plinth.position.set(0, floorY + 0.07, 0);
    supports.add(plinth);
  } else {
    const w = result.effBotEnd === 1 ? hM + 0.78 : hM + 0.5;
    const d = result.effBotEnd === 1 ? bM + 0.78 : bM + 0.5;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w, baseH, d), capMat);
    plinth.position.set(0, -baseH / 2, 0);
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    supports.add(plinth);
  }

  // Braced lateral shear-wall indicator brace rod if Braced
  if (inp.isBraced) {
    const braceMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 });
    const braceLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-hM / 2 - 0.68, floorY + 0.08, 0),
        new THREE.Vector3(-hM / 2 - 0.68, lo, 0),
        new THREE.Vector3(-hM / 2 - 0.06, lo, 0)
      ]),
      braceMat
    );
    supports.add(braceLine);
    // Diagonal bracing struts icon
    const wallPost = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, lo + Math.abs(floorY), Math.max(0.28, bM * 0.7)),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14, depthWrite: false })
    );
    wallPost.position.set(-hM / 2 - 0.76, (lo + floorY) / 2, 0);
    supports.add(wallPost);
  }

  // --- Subdivided Concrete Shell (so buckling smoothly bends the column!) ---
  const segY = 20;
  const colGeo = new THREE.BoxGeometry(hM, lo, bM, 1, segY, 1);
  colGeo.translate(0, lo / 2, 0);
  const basePos = colGeo.attributes.position.array.slice();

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

  const colMesh = new THREE.Mesh(colGeo, concreteMat);
  colMesh.renderOrder = 5;
  colMesh.userData = {
    selectable: true,
    kind: 'concrete',
    title: `عمود خرساني ${inp.b}×${inp.h} mm (${result.isSlender ? 'نحيف Slender' : 'قصير Short'})`,
    detail: `lo = ${lo.toFixed(1)} m | le = ${result.leM.toFixed(2)} m (β=${result.beta}) | Nuz = ${result.Nuz_kN.toFixed(0)} kN`
  };
  root.add(colMesh);

  const edgeColor = testState === 'pass' ? 0x34d399 : testState === 'fail' ? 0xf87171 : 0x94a3b8;
  const edgeGeo = new THREE.EdgesGeometry(colGeo);
  const edgeBasePos = edgeGeo.attributes.position.array.slice();
  const colEdges = new THREE.LineSegments(
    edgeGeo,
    new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.84 })
  );
  root.add(colEdges);

  // Top cap beam/plate rides on top of the column
  const topCapGroup = new THREE.Group();
  topCapGroup.position.set(0, lo, 0);
  if (result.effTopEnd === 1) {
    const tBeam = new THREE.Mesh(new THREE.BoxGeometry(hM + 0.62, 0.24, bM + 0.16), capMat);
    tBeam.position.set(0, 0.12, 0);
    topCapGroup.add(tBeam);
  } else if (result.effTopEnd === 2) {
    const tSlab = new THREE.Mesh(new THREE.BoxGeometry(hM + 0.56, 0.12, bM + 0.42), capMat);
    tSlab.position.set(0, 0.06, 0);
    topCapGroup.add(tSlab);
  } else if (result.effTopEnd === 3) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(hM + 0.12, 0.04, bM + 0.12), steelMat);
    plate.position.set(0, 0.02, 0);
    topCapGroup.add(plate);
  } else {
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(hM + 0.08, 0.05, bM + 0.08), steelMat);
    fPlate.position.set(0, 0.025, 0);
    topCapGroup.add(fPlate);
  }
  root.add(topCapGroup);

  // --- Symmetric Vertical Reinforcement Bars ---
  const barMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.momentOk ? 0xef4444 : 0xf59e0b,
    emissive: testState === 'fail' && !result.momentOk ? 0x7f1d1d : 0x451a03,
    emissiveIntensity: testState === 'fail' && !result.momentOk ? 0.65 : 0.18,
    metalness: 0.76,
    roughness: 0.26
  });

  const barCoords = [];
  const perFace = inp.barCount / 2;
  const xOff = Math.max(0.03, hM / 2 - covM - linkDiaM - barDiaM / 2);
  const zSpan = Math.max(0.04, bM - 2 * (covM + linkDiaM + barDiaM / 2));
  for (let i = 0; i < perFace; i++) {
    const z = perFace === 1 ? 0 : -zSpan / 2 + (zSpan * i) / (perFace - 1);
    barCoords.push([-xOff, z]);
    barCoords.push([xOff, z]);
  }

  const barMeshList = [];
  const barR = Math.max(0.008, barDiaM / 2);
  const barGeoBase = new THREE.CylinderGeometry(barR, barR, lo - 0.04, 7, segY);
  barGeoBase.translate(0, lo / 2, 0);
  const barOrigY = barGeoBase.attributes.position.array.slice();
  // Create individual bars only once or share morphed geometry!
  // Sharing ONE morphed geometry works because every vertical bar bows identically in X!
  for (const [bx, bz] of barCoords) {
    const mesh = new THREE.Mesh(barGeoBase, barMat);
    mesh.position.set(bx, 0, bz);
    mesh.userData = {
      selectable: true,
      kind: 'col_rebar',
      title: `حديد رأسي: ${inp.barCount}Ø${inp.barDia} (${result.rhoPct.toFixed(2)}%)`,
      detail: `Asc = ${result.Asc.toFixed(0)} mm² | الحد المسموح: 0.4% إلى 6.0% | fy = ${inp.fy} N/mm²`
    };
    root.add(mesh);
    barMeshList.push(mesh);
  }

  // --- Horizontal Column Tie Links (InstancedMesh) ---
  const svM = inp.linkSpacing / 1000;
  const linkCount = Math.max(3, Math.floor((lo - 0.16) / svM) + 1);
  const linkW = hM - 2 * covM - linkDiaM;
  const linkD = bM - 2 * covM - linkDiaM;
  const linkGeo = makeRectLinkGeo(linkW, linkD, linkDiaM / 2);
  const linkMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.links.pass ? 0xf97316 : 0x94a3b8,
    metalness: 0.78,
    roughness: 0.3
  });
  const linkInst = new THREE.InstancedMesh(linkGeo, linkMat, linkCount);
  const linkYPositions = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < linkCount; i++) {
    const y = 0.08 + ((lo - 0.16) * i) / (linkCount - 1);
    linkYPositions.push(y);
    dummy.position.set(0, y, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    linkInst.setMatrixAt(i, dummy.matrix);
  }
  linkInst.instanceMatrix.needsUpdate = true;
  linkInst.userData = {
    selectable: true,
    kind: 'col_links',
    title: `كانات العمود: Ø${inp.linkDia} @ ${inp.linkSpacing} mm`,
    detail: `الحد الأدنى للقطر >= ${result.links.minLinkDia} mm | أقصى تباعد <= ${Math.floor(result.links.maxLinkSpacing)} mm`
  };
  root.add(linkInst);

  // --- Axial Load N Arrow + Moment M Arc ---
  const loadArrowsGroup = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' ? 0xf87171 : 0x38bdf8,
    emissive: testState === 'fail' ? 0x7f1d1d : 0x0c4a6e,
    emissiveIntensity: 0.5
  });
  const aHead = new THREE.ConeGeometry(0.11, 0.24, 12);
  aHead.rotateX(Math.PI);
  aHead.translate(0, 0.12, 0);
  const aShaft = new THREE.CylinderGeometry(0.036, 0.036, 0.55, 8);
  aShaft.translate(0, 0.51, 0);
  const arrowMesh = new THREE.Group();
  arrowMesh.add(new THREE.Mesh(aHead, arrowMat), new THREE.Mesh(aShaft, arrowMat));
  arrowMesh.position.set(0, 0.28, 0);
  loadArrowsGroup.add(arrowMesh);

  // Curved bending moment arrow around Z
  if (inp.M_kNm > 0 || result.M_add_kNm > 0) {
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.018, 6, 20, Math.PI * 1.15),
      new THREE.MeshStandardMaterial({ color: 0xe879f9, emissive: 0x701a75, emissiveIntensity: 0.5 })
    );
    torus.position.set(0.08, 0.42, bM / 2 + 0.14);
    torus.rotation.z = -0.5;
    loadArrowsGroup.add(torus);
  }
  topCapGroup.add(loadArrowsGroup);

  // --- Crushing Spall Shards & Vertical Splitting Cracks (on axial crushing fail) ---
  const crushMats = [];
  if (isCrushFail) {
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xd93829,
      emissive: 0xef4444,
      emissiveIntensity: 1.4,
      roughness: 0.85
    });
    crushMats.push(shardMat);
    const shardGeo = new THREE.DodecahedronGeometry(0.048, 0);
    const shards = new THREE.InstancedMesh(shardGeo, shardMat, 22);
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2;
      const rad = Math.max(hM, bM) * 0.58 + (i % 3) * 0.05;
      dummy.position.set(Math.cos(ang) * rad, lo * (0.42 + (i % 5) * 0.045), Math.sin(ang) * rad);
      dummy.rotation.set(i, i * 1.3, i * 0.7);
      dummy.scale.setScalar(0.75 + (i % 3) * 0.3);
      dummy.updateMatrix();
      shards.setMatrixAt(i, dummy.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
    root.add(shards);

    // Glowing vertical crush crack ribbons on front/back faces
    for (const sx of [-0.07, 0.07]) {
      const cMesh = new THREE.Mesh(new THREE.BoxGeometry(0.025, lo * 0.48, bM + 0.02), shardMat);
      cMesh.position.set(sx, lo * 0.5, 0);
      root.add(cMesh);
    }
  }

  // --- Original Unbuckled Axis Dashed Reference Line ---
  if (isBuckleFail) {
    const refLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, bM / 2 + 0.04),
        new THREE.Vector3(0, lo, bM / 2 + 0.04)
      ]),
      new THREE.LineDashedMaterial({ color: 0xfacc15, dashSize: 0.16, gapSize: 0.09 })
    );
    refLine.computeLineDistances();
    root.add(refLine);
  }

  // --- Floating Technical Badges ---
  const clsBadge = makeTextSprite(
    `${result.isSlender ? 'SLENDER' : 'SHORT'}  |  β=${result.beta.toFixed(2)}  |  le=${result.leM.toFixed(2)} m`,
    {
      bg: isBuckleFail ? 'rgba(127, 29, 29, 0.94)' : 'rgba(12, 34, 62, 0.92)',
      border: isBuckleFail ? '#f87171' : '#38bdf8',
      fontSize: 27,
      scale: 0.0031
    }
  );
  clsBadge.position.set(hM * 0.5 + 0.72, lo * 0.56, 0);
  root.add(clsBadge);

  const loadBadge = makeTextSprite(
    `N=${inp.N_kN.toFixed(0)} kN | Mtot=${result.M_total_kNm.toFixed(0)} kN·m`,
    {
      bg: testState === 'fail' ? 'rgba(127, 29, 29, 0.92)' : 'rgba(10, 18, 32, 0.9)',
      border: testState === 'fail' ? '#f87171' : '#e879f9',
      fontSize: 26,
      scale: 0.003
    }
  );
  loadBadge.position.set(0, lo + 1.18, 0);
  root.add(loadBadge);

  // Smooth buckling deformation updater
  const applyBow = (amp) => {
    // 1. Concrete shell
    const cArr = colGeo.attributes.position.array;
    for (let i = 0; i < cArr.length; i += 3) {
      const y = basePos[i + 1];
      cArr[i] = basePos[i] + amp * buckleShape(y / lo, inp.isBraced, result.effTopEnd);
    }
    colGeo.attributes.position.needsUpdate = true;

    // 2. Wireframe edges
    const eArr = edgeGeo.attributes.position.array;
    for (let i = 0; i < eArr.length; i += 3) {
      const y = edgeBasePos[i + 1];
      eArr[i] = edgeBasePos[i] + amp * buckleShape(y / lo, inp.isBraced, result.effTopEnd);
    }
    edgeGeo.attributes.position.needsUpdate = true;

    // 3. Rebar (shared morphed CylinderGeometry!)
    const bArr = barGeoBase.attributes.position.array;
    for (let i = 0; i < bArr.length; i += 3) {
      const y = barOrigY[i + 1];
      bArr[i] = barOrigY[i] + amp * buckleShape(y / lo, inp.isBraced, result.effTopEnd);
    }
    barGeoBase.attributes.position.needsUpdate = true;

    // 4. Tie links follow bowed axis
    for (let i = 0; i < linkCount; i++) {
      const y = linkYPositions[i];
      const dx = amp * buckleShape(y / lo, inp.isBraced, result.effTopEnd);
      dummy.position.set(dx, y, 0);
      dummy.rotation.set(0, 0, -amp * 0.25 * Math.cos((y / lo) * Math.PI));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      linkInst.setMatrixAt(i, dummy.matrix);
    }
    linkInst.instanceMatrix.needsUpdate = true;

    // 5. Top cap follows top deflection
    const topDx = amp * buckleShape(1, inp.isBraced, result.effTopEnd);
    topCapGroup.position.x = topDx;
  };

  let curAmp = isBuckleFail ? 0.02 : 0;
  let tAcc = 0;

  return {
    beamGroup: root,
    supportsGroup: supports,
    floorY,
    concreteMat,
    loadArrowsGroup,
    bboxSize: new THREE.Vector3(hM + 2.2, lo + 1.8, bM + 1.6),
    targetCenter: new THREE.Vector3(0.15, lo * 0.5, 0),
    animate(dt, now, state) {
      tAcc += dt;
      if (isBuckleFail) {
        const targetAmp = 0.34 + 0.025 * Math.sin(tAcc * 3.8);
        curAmp += (targetAmp - curAmp) * (1 - Math.exp(-4.5 * dt));
        applyBow(curAmp);
      } else if (curAmp !== 0) {
        curAmp *= 1 - (1 - Math.exp(-7 * dt));
        applyBow(curAmp);
      }
      if (isCrushFail) {
        const pulse = 1.0 + 0.4 * Math.sin(tAcc * 6.0);
        for (const m of crushMats) m.emissiveIntensity = 1.2 * pulse;
        colMesh.scale.y = 0.965;
      }
      if (state === 'idle') {
        loadArrowsGroup.position.y = Math.sin(now * 0.0028) * 0.02;
      }
    }
  };
}
