import * as THREE from 'three';
import { makeTextSprite } from './Textures.js';

/**
 * Procedural 3D Solid Slab Builder (BS 8110-1:1997 Section 3.5).
 * Coordinate system: X along short span lx (-lx/2 .. +lx/2),
 *                    Z along long span ly (-ly/2 .. +ly/2),
 *                    Y vertical (0 = soffit, hM = top face).
 */

function buildArrowGeos() {
  const head = new THREE.ConeGeometry(0.052, 0.12, 8);
  head.rotateX(Math.PI);
  head.translate(0, 0.06, 0);
  const shaft = new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6);
  shaft.translate(0, 0.22, 0);
  return { head, shaft };
}

function makeSlabCrackRibbon(points, width = 0.025) {
  const n = points.length;
  const positions = new Float32Array(n * 2 * 3);
  const indices = [];
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const t = i / (n - 1);
    const halfW = width * Math.sin(Math.min(1, t) * Math.PI) * 0.52 + width * 0.12;
    let tx = 1, tz = 0;
    if (i < n - 1) {
      tx = points[i + 1].x - p.x;
      tz = points[i + 1].z - p.z;
    } else if (i > 0) {
      tx = p.x - points[i - 1].x;
      tz = p.z - points[i - 1].z;
    }
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const vi = i * 6;
    positions[vi] = p.x + nx * halfW;
    positions[vi + 1] = p.y;
    positions[vi + 2] = p.z + nz * halfW;
    positions[vi + 3] = p.x - nx * halfW;
    positions[vi + 4] = p.y;
    positions[vi + 5] = p.z - nz * halfW;
    if (i < n - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function jaggedXZ(x0, z0, x1, z1, y, segs = 8, jitter = 0.04, seed = 1) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const env = i === 0 || i === segs ? 0 : Math.sin(t * Math.PI);
    const off = (rand() * 2 - 1) * jitter * env;
    pts.push({ x: x0 + dx * t + nx * off, y, z: z0 + dz * t + nz * off });
  }
  return pts;
}

export function buildSolidSlabAssembly(result, textures, { opacity = 0.28, testState = 'idle' } = {}) {
  const root = new THREE.Group();
  root.name = 'solidSlabRoot';
  const supports = new THREE.Group();
  supports.name = 'solidSlabSupports';
  const crackGroup = new THREE.Group();
  crackGroup.name = 'solidSlabCracks';

  const inp = result.input;
  const lx = inp.lx;
  const ly = inp.ly;
  const hM = inp.h / 1000;
  const covM = inp.cover / 1000;
  const floorY = -0.52;

  // --- Perimeter Edge Beams & Continuous Continuation Ghosts ---
  const beamW = 0.22;
  const beamH = Math.abs(floorY);
  const supportMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ef,
    map: textures.hatchColor,
    roughness: 0.78,
    metalness: 0.06
  });
  supportMat.userData.sharedMap = true;

  const contStripMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    depthWrite: false
  });
  const contEdgeMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 });

  const edgeSpecs = [
    { key: 'top', x: 0, z: -ly / 2, w: lx + beamW, d: beamW, gx: 0, gz: -ly / 2 - 0.34, gw: lx, gd: 0.52 },
    { key: 'bottom', x: 0, z: ly / 2, w: lx + beamW, d: beamW, gx: 0, gz: ly / 2 + 0.34, gw: lx, gd: 0.52 },
    { key: 'left', x: -lx / 2, z: 0, w: beamW, d: ly + beamW, gx: -lx / 2 - 0.34, gz: 0, gw: 0.52, gd: ly },
    { key: 'right', x: lx / 2, z: 0, w: beamW, d: ly + beamW, gx: lx / 2 + 0.34, gz: 0, gw: 0.52, gd: ly }
  ];

  for (const e of edgeSpecs) {
    const isDisc = Boolean(result.discEdges[e.key]);
    const geo = new THREE.BoxGeometry(e.w, beamH, e.d);
    const mesh = new THREE.Mesh(geo, supportMat);
    mesh.position.set(e.x, -beamH / 2, e.z);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    supports.add(mesh);

    if (!isDisc) {
      // Continuous edge continuation indicator slab stub
      const gGeo = new THREE.BoxGeometry(e.gw, hM, e.gd);
      const gMesh = new THREE.Mesh(gGeo, contStripMat);
      gMesh.position.set(e.gx, hM / 2, e.gz);
      supports.add(gMesh);
      const gEdges = new THREE.LineSegments(new THREE.EdgesGeometry(gGeo), contEdgeMat);
      gEdges.position.copy(gMesh.position);
      supports.add(gEdges);
    }
  }

  // --- Translucent Slab Shell ---
  const slabGeo = new THREE.BoxGeometry(lx, hM, ly);
  const concTint = testState === 'pass' ? 0x9fd8c4 : testState === 'fail' ? 0xd9a9a4 : 0xc8d2de;
  const concreteMat = new THREE.MeshPhysicalMaterial({
    color: concTint,
    map: textures.concreteColor,
    bumpMap: textures.concreteBump,
    bumpScale: 0.008,
    roughness: 0.6,
    metalness: 0.04,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  concreteMat.userData.sharedMap = true;

  const slabMesh = new THREE.Mesh(slabGeo, concreteMat);
  slabMesh.name = 'slabConcreteShell';
  slabMesh.position.set(0, hM / 2, 0);
  slabMesh.receiveShadow = true;
  slabMesh.renderOrder = 5;
  slabMesh.userData = {
    selectable: true,
    kind: 'concrete',
    title: `بلاطة مصمتة ${result.isOneWay ? 'اتجاه واحد' : 'اتجاهين'} (${result.tableRef})`,
    detail: `الأبعاد: ${lx.toFixed(1)}×${ly.toFixed(1)} m | السمك h = ${inp.h} mm | C${inp.fcu} | الغطاء: ${inp.cover} mm`
  };
  root.add(slabMesh);

  const edgeColor = testState === 'pass' ? 0x34d399 : testState === 'fail' ? 0xf87171 : 0x94a3b8;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(slabGeo),
    new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.85 })
  );
  edges.position.copy(slabMesh.position);
  root.add(edges);

  // --- Bottom Rebar Mesh (InstancedMesh: 1 draw call per direction) ---
  const dummy = new THREE.Object3D();
  const sRad = Math.max(0.0055, inp.shortDia / 2000);
  const lRad = Math.max(0.005, inp.longDia / 2000);
  const tRad = Math.max(0.005, inp.topDia / 2000);

  const shortMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexX.pass ? 0xef4444 : 0xf59e0b,
    emissive: testState === 'fail' && !result.flexX.pass ? 0x7f1d1d : 0x451a03,
    emissiveIntensity: testState === 'fail' && !result.flexX.pass ? 0.7 : 0.16,
    metalness: 0.74,
    roughness: 0.28
  });

  const longMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.isOneWay && !result.flexY.pass ? 0xef4444 : 0x38bdf8,
    emissive: testState === 'fail' && !result.isOneWay && !result.flexY.pass ? 0x7f1d1d : 0x082f49,
    emissiveIntensity: testState === 'fail' && !result.isOneWay && !result.flexY.pass ? 0.65 : 0.18,
    metalness: 0.74,
    roughness: 0.3
  });

  // Short-span X bars (spaced along Z)
  const spX = inp.shortSpacing / 1000;
  const countX = Math.max(4, Math.min(44, Math.floor((ly - 0.16) / spX) + 1));
  const barXGeo = new THREE.CylinderGeometry(sRad, sRad, lx - 2 * covM, 6);
  barXGeo.rotateZ(Math.PI / 2);
  const instX = new THREE.InstancedMesh(barXGeo, shortMat, countX);
  const yShort = Math.min(hM - 0.02, covM + sRad);
  for (let i = 0; i < countX; i++) {
    const zPos = -(ly - 0.16) / 2 + ((ly - 0.16) * i) / (countX - 1);
    dummy.position.set(0, yShort, zPos);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instX.setMatrixAt(i, dummy.matrix);
  }
  instX.instanceMatrix.needsUpdate = true;
  instX.userData = {
    selectable: true,
    kind: 'rebar_x',
    title: `تسليح الاتجاه القصير (lx): Ø${inp.shortDia} @ ${inp.shortSpacing} mm`,
    detail: `As,prov = ${result.flexX.As_prov.toFixed(0)} mm²/m | المطلوب: ${result.flexX.As_req_gov.toFixed(0)} mm²/m | msx = ${result.moments.msxPos.toFixed(1)} kN·m/m`
  };
  root.add(instX);

  // Long-span Y bars (along Z, spaced along X)
  const spY = inp.longSpacing / 1000;
  const countY = Math.max(4, Math.min(40, Math.floor((lx - 0.16) / spY) + 1));
  const barYGeo = new THREE.CylinderGeometry(lRad, lRad, ly - 2 * covM, 6);
  barYGeo.rotateX(Math.PI / 2);
  const instY = new THREE.InstancedMesh(barYGeo, longMat, countY);
  const yLong = Math.min(hM - 0.015, covM + sRad * 2 + lRad);
  for (let i = 0; i < countY; i++) {
    const xPos = -(lx - 0.16) / 2 + ((lx - 0.16) * i) / (countY - 1);
    dummy.position.set(xPos, yLong, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instY.setMatrixAt(i, dummy.matrix);
  }
  instY.instanceMatrix.needsUpdate = true;
  instY.userData = {
    selectable: true,
    kind: 'rebar_y',
    title: `تسليح الاتجاه الطويل (ly): Ø${inp.longDia} @ ${inp.longSpacing} mm`,
    detail: `As,prov = ${result.flexY.As_prov.toFixed(0)} mm²/m | المطلوب: ${result.flexY.As_req_gov.toFixed(0)} mm²/m | msy = ${result.moments.msyPos.toFixed(1)} kN·m/m`
  };
  root.add(instY);

  // --- Top Hogging Reinforcement Along Continuous Edges ---
  const topMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexTop.pass ? 0xf97316 : 0x2dd4bf,
    emissive: testState === 'fail' && !result.flexTop.pass ? 0x7c2d12 : 0x134e4a,
    emissiveIntensity: testState === 'fail' && !result.flexTop.pass ? 0.65 : 0.2,
    metalness: 0.72,
    roughness: 0.3
  });
  const yTop = Math.max(hM * 0.62, hM - covM - tRad);
  const spT = inp.topSpacing / 1000;
  const hogLenX = Math.min(lx * 0.3, 1.15);
  const hogLenY = Math.min(ly * 0.3, 1.15);

  const addHoggingEdgeX = (edgeSign) => {
    const cnt = Math.max(4, Math.min(30, Math.floor((ly - 0.22) / spT) + 1));
    const g = new THREE.CylinderGeometry(tRad, tRad, hogLenX, 6);
    g.rotateZ(Math.PI / 2);
    const inst = new THREE.InstancedMesh(g, topMat, cnt);
    for (let i = 0; i < cnt; i++) {
      const z = -(ly - 0.22) / 2 + ((ly - 0.22) * i) / (cnt - 1);
      dummy.position.set(edgeSign * (lx / 2 - hogLenX / 2 - covM), yTop, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.userData = {
      selectable: true,
      kind: 'rebar_top',
      title: `حديد عزم سالب علوي: Ø${inp.topDia} @ ${inp.topSpacing} mm`,
      detail: `فوق الحافة المستمرة — As,prov = ${result.flexTop.As_prov.toFixed(0)} mm²/m`
    };
    root.add(inst);
  };
  const addHoggingEdgeZ = (edgeSign) => {
    const cnt = Math.max(4, Math.min(30, Math.floor((lx - 0.22) / spT) + 1));
    const g = new THREE.CylinderGeometry(tRad, tRad, hogLenY, 6);
    g.rotateX(Math.PI / 2);
    const inst = new THREE.InstancedMesh(g, topMat, cnt);
    for (let i = 0; i < cnt; i++) {
      const x = -(lx - 0.22) / 2 + ((lx - 0.22) * i) / (cnt - 1);
      dummy.position.set(x, yTop - 0.008, edgeSign * (ly / 2 - hogLenY / 2 - covM));
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.userData = {
      selectable: true,
      kind: 'rebar_top',
      title: `حديد عزم سالب علوي: Ø${inp.topDia} @ ${inp.topSpacing} mm`,
      detail: `فوق الحافة المستمرة — As,prov = ${result.flexTop.As_prov.toFixed(0)} mm²/m`
    };
    root.add(inst);
  };

  if (!result.discEdges.left) addHoggingEdgeX(-1);
  if (!result.discEdges.right) addHoggingEdgeX(1);
  if (!result.discEdges.top) addHoggingEdgeZ(-1);
  if (!result.discEdges.bottom) addHoggingEdgeZ(1);

  // --- Corner Torsion Reinforcement Mats (Cl. 3.5.3.5) ---
  if (result.needsTorsionCorners) {
    const matSize = Math.max(0.55, result.torsionMatLengthM);
    const torsionMat = new THREE.MeshStandardMaterial({
      color: 0xe879f9,
      emissive: 0x86198f,
      emissiveIntensity: 0.65,
      metalness: 0.65,
      roughness: 0.25
    });
    const cornerCoords = {
      TL: [-lx / 2 + matSize / 2 + 0.04, -ly / 2 + matSize / 2 + 0.04],
      TR: [lx / 2 - matSize / 2 - 0.04, -ly / 2 + matSize / 2 + 0.04],
      BL: [-lx / 2 + matSize / 2 + 0.04, ly / 2 - matSize / 2 - 0.04],
      BR: [lx / 2 - matSize / 2 - 0.04, ly / 2 - matSize / 2 - 0.04]
    };

    const tBarGeo = new THREE.CylinderGeometry(0.007, 0.007, matSize, 6);
    const barsPerAxis = 5;

    for (const c of result.corners) {
      if (c.dCount < 1) continue;
      const [cx, cz] = cornerCoords[c.id];
      const padGeo = new THREE.BoxGeometry(matSize, hM + 0.008, matSize);
      const padColor = inp.torsionProvided ? 0xd946ef : 0xf97316;
      const padOutline = new THREE.LineSegments(
        new THREE.EdgesGeometry(padGeo),
        new THREE.LineBasicMaterial({ color: padColor, transparent: true, opacity: inp.torsionProvided ? 0.72 : 0.92 })
      );
      padOutline.position.set(cx, hM / 2, cz);
      padOutline.userData = {
        selectable: true,
        kind: 'torsion_mat',
        title: inp.torsionProvided ? `شبكة حديد اللي (Torsion Mat - ${c.id})` : `⚠️ حديد لي مفقود (${c.id})`,
        detail: `الطول: lx/5 = ${result.torsionMatLengthM.toFixed(2)} m | المطلوب: >= ${result.torsionReqFull.toFixed(0)} mm²/m (Cl. 3.5.3.5)`
      };
      root.add(padOutline);

      if (inp.torsionProvided) {
        // Build top and bottom orthogonal grids inside corner square
        const totalBars = barsPerAxis * 2 * 2;
        const instT = new THREE.InstancedMesh(tBarGeo, torsionMat, totalBars);
        let idx = 0;
        for (const yL of [covM + 0.024, hM - covM - 0.01]) {
          for (let b = 0; b < barsPerAxis; b++) {
            const off = -matSize * 0.44 + (matSize * 0.88 * b) / (barsPerAxis - 1);
            // X-running bar
            dummy.position.set(cx, yL, cz + off);
            dummy.rotation.set(0, 0, Math.PI / 2);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            instT.setMatrixAt(idx++, dummy.matrix);
            // Z-running bar
            dummy.position.set(cx + off, yL + 0.006, cz);
            dummy.rotation.set(Math.PI / 2, 0, 0);
            dummy.updateMatrix();
            instT.setMatrixAt(idx++, dummy.matrix);
          }
        }
        instT.instanceMatrix.needsUpdate = true;
        instT.userData = padOutline.userData;
        root.add(instT);
      } else {
        // Highlight missing zone with warning translucent tint patch on top face
        const warnGeo = new THREE.PlaneGeometry(matSize, matSize);
        warnGeo.rotateX(-Math.PI / 2);
        const warnPatch = new THREE.Mesh(
          warnGeo,
          new THREE.MeshBasicMaterial({
            color: testState === 'fail' ? 0xef4444 : 0xf97316,
            transparent: true,
            opacity: testState === 'fail' ? 0.28 : 0.16,
            side: THREE.DoubleSide,
            depthWrite: false
          })
        );
        warnPatch.position.set(cx, hM + 0.006, cz);
        warnPatch.userData = padOutline.userData;
        root.add(warnPatch);
      }
    }
  }

  // --- Distributed UDL Load Arrows Grid (2 draw calls) ---
  const { head, shaft } = buildArrowGeos();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' ? 0xf87171 : 0x38bdf8,
    emissive: testState === 'fail' ? 0x7f1d1d : 0x0c4a6e,
    emissiveIntensity: 0.42,
    roughness: 0.35
  });
  const loadArrowsGroup = new THREE.Group();
  const nxArr = 4;
  const nzArr = Math.max(3, Math.round(4 * (ly / lx)));
  const totalArr = Math.min(24, nxArr * nzArr);
  const hInst = new THREE.InstancedMesh(head, arrowMat, totalArr);
  const sInst = new THREE.InstancedMesh(shaft, arrowMat, totalArr);
  let aIdx = 0;
  for (let ix = 0; ix < nxArr && aIdx < totalArr; ix++) {
    for (let iz = 0; iz < nzArr && aIdx < totalArr; iz++) {
      const px = -lx * 0.36 + (lx * 0.72 * ix) / (nxArr - 1);
      const pz = -ly * 0.36 + (ly * 0.72 * iz) / Math.max(1, nzArr - 1);
      dummy.position.set(px, hM + 0.08, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.85, 0.85, 0.85);
      dummy.updateMatrix();
      hInst.setMatrixAt(aIdx, dummy.matrix);
      sInst.setMatrixAt(aIdx, dummy.matrix);
      aIdx++;
    }
  }
  hInst.instanceMatrix.needsUpdate = true;
  sInst.instanceMatrix.needsUpdate = true;
  loadArrowsGroup.add(hInst, sInst);
  root.add(loadArrowsGroup);

  // --- Floating Dimension & Table Sprites ---
  const topBadge = makeTextSprite(`wu = ${result.loads.wu.toFixed(1)} kN/m²  |  ${result.tableRef}`, {
    bg: testState === 'fail' ? 'rgba(127, 29, 29, 0.9)' : 'rgba(12, 34, 62, 0.9)',
    border: testState === 'fail' ? '#f87171' : '#38bdf8',
    fontSize: 28,
    scale: 0.0031
  });
  topBadge.position.set(0, hM + 0.62, 0);
  root.add(topBadge);

  const dimXBadge = makeTextSprite(`lx = ${lx.toFixed(1)} m`, {
    fontSize: 26,
    scale: 0.0029,
    border: 'rgba(245, 158, 11, 0.7)'
  });
  dimXBadge.position.set(0, -0.18, ly / 2 + 0.56);
  root.add(dimXBadge);

  const dimYBadge = makeTextSprite(`ly = ${ly.toFixed(1)} m`, {
    fontSize: 26,
    scale: 0.0029,
    border: 'rgba(56, 189, 248, 0.7)'
  });
  dimYBadge.position.set(lx / 2 + 0.62, -0.18, 0);
  root.add(dimYBadge);

  // --- Cracks & Yield Lines (shown on fail) ---
  const glowMats = [];
  if (testState === 'fail' && result.crackZones?.length) {
    const addCrackLine = (pts, width, colorHex, emissiveHex, userData) => {
      const m = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: emissiveHex,
        emissiveIntensity: 1.5,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
        depthWrite: false
      });
      glowMats.push(m);
      const mesh = new THREE.Mesh(makeSlabCrackRibbon(pts, width), m);
      mesh.renderOrder = 14;
      mesh.userData = userData;
      crackGroup.add(mesh);
    };

    let seed = 211;
    for (const cz of result.crackZones) {
      if (cz.type === 'corner_torsion') {
        const ud = {
          selectable: true,
          kind: 'crack',
          title: 'شروخ لي مائلة عند الزوايا (Corner Torsion Cracks)',
          detail: 'مخالفة BS 8110 Cl. 3.5.3.5 — يجب وضع شبكات حديد لي علوية وسفلية بطول lx/5 عند الزوايا غير المستمرة.'
        };
        const mLen = Math.max(0.65, result.torsionMatLengthM * 1.15);
        for (const c of result.corners) {
          if (c.dCount < 1) continue;
          const sx = c.id.includes('L') ? -1 : 1;
          const sz = c.id.includes('T') ? -1 : 1;
          const x0 = sx * (lx / 2 - mLen * 0.95);
          const z0 = sz * (ly / 2 - 0.12);
          const x1 = sx * (lx / 2 - 0.12);
          const z1 = sz * (ly / 2 - mLen * 0.95);
          addCrackLine(jaggedXZ(x0, z0, x1, z1, hM + 0.015, 10, 0.05, seed++), 0.048, 0x86198f, 0xe879f9, ud);
          addCrackLine(jaggedXZ(x0, z0, x1, z1, -0.012, 10, 0.05, seed++), 0.042, 0x86198f, 0xe879f9, ud);
        }
      } else if (cz.type === 'flexural_slab') {
        const ud = {
          selectable: true,
          kind: 'crack',
          title: 'شروخ انحناء خطوط الخضوع (Flexural Yield-Line Cracks)',
          detail: 'العزم التصميمي msx/msy يتجاوز قدرة التسليح — قلل التباعد أو ارفع السمك h.'
        };
        if (result.isOneWay) {
          for (const dxOff of [-0.25, 0, 0.25]) {
            addCrackLine(jaggedXZ(dxOff, -ly * 0.42, dxOff, ly * 0.42, 0.008, 12, 0.05, seed++), 0.045, 0x7f1d1d, 0xef4444, ud);
          }
        } else {
          // Envelope yield line on soffit + visible through X-ray
          const ridge = Math.max(0.25, (ly - lx) * 0.45);
          addCrackLine(jaggedXZ(0, -ridge, 0, ridge, hM * 0.2, 8, 0.045, seed++), 0.048, 0x7f1d1d, 0xef4444, ud);
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              addCrackLine(jaggedXZ(0, sz * ridge, sx * lx * 0.45, sz * ly * 0.45, hM * 0.18, 9, 0.045, seed++), 0.04, 0x7f1d1d, 0xef4444, ud);
            }
          }
        }
      } else if (cz.type === 'hogging_edge') {
        const ud = {
          selectable: true,
          kind: 'crack',
          title: 'شروخ عزم سالب فوق الحافة المستمرة',
          detail: 'نقص التسليح العلوي فوق الحواف المقيدة.'
        };
        if (!result.discEdges.left) addCrackLine(jaggedXZ(-lx / 2 + 0.06, -ly * 0.42, -lx / 2 + 0.06, ly * 0.42, hM + 0.015, 10, 0.04, seed++), 0.04, 0x7c2d12, 0xf97316, ud);
        if (!result.discEdges.top) addCrackLine(jaggedXZ(-lx * 0.42, -ly / 2 + 0.06, lx * 0.42, -ly / 2 + 0.06, hM + 0.015, 10, 0.04, seed++), 0.04, 0x7c2d12, 0xf97316, ud);
      } else if (cz.type === 'slab_shear') {
        const ud = {
          selectable: true,
          kind: 'crack',
          title: 'شروخ قص عند الحواف (Table 3.16)',
          detail: 'v > vc — زِد سمك البلاطة h أو رتبة الخرسانة fcu.'
        };
        addCrackLine(jaggedXZ(-lx / 2 + 0.18, -ly * 0.35, -lx / 2 + 0.18, ly * 0.35, hM * 0.5, 10, 0.04, seed++), 0.046, 0x7c2d12, 0xf97316, ud);
      } else if (cz.type === 'deflection') {
        // Dashed bowed deflection profiles crossing center
        const maxDip = Math.min(0.28, 0.11 * Math.max(1, result.deflection.utilization));
        const ptsX = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          ptsX.push(new THREE.Vector3(-lx / 2 + t * lx, hM + 0.01 - maxDip * Math.sin(Math.PI * t), 0));
        }
        const ptsZ = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          ptsZ.push(new THREE.Vector3(0, hM + 0.01 - maxDip * Math.sin(Math.PI * t), -ly / 2 + t * ly));
        }
        const dMat = new THREE.LineDashedMaterial({ color: 0xfacc15, dashSize: 0.18, gapSize: 0.1 });
        for (const pts of [ptsX, ptsZ]) {
          const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), dMat);
          l.computeLineDistances();
          crackGroup.add(l);
        }
      } else if (cz.type === 'corrosion') {
        const sGeo = new THREE.BoxGeometry(lx * 0.96, 0.025, 0.025);
        const sMat = new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0xb45309, emissiveIntensity: 1.1 });
        glowMats.push(sMat);
        for (const sz of [-ly / 2, ly / 2]) {
          const m = new THREE.Mesh(sGeo, sMat);
          m.position.set(0, 0.02, sz);
          crackGroup.add(m);
        }
      }
    }
  }
  root.add(crackGroup);

  const bboxSize = new THREE.Vector3(lx + 1.2, hM + 1.1, ly + 1.2);
  let tAcc = 0;
  return {
    beamGroup: root,
    supportsGroup: supports,
    floorY,
    concreteMat,
    loadArrowsGroup,
    bboxSize,
    targetCenter: new THREE.Vector3(0, hM * 0.4, 0),
    animate(dt, now, state) {
      tAcc += dt;
      const pulse = 1.0 + 0.35 * Math.sin(tAcc * 5.2);
      for (const m of glowMats) m.emissiveIntensity = 1.2 * pulse;
      if (state === 'idle') {
        loadArrowsGroup.position.y = Math.sin(now * 0.0028) * 0.018;
      }
      // Subtle sag feel on deflection fail
      const targetY = state === 'fail' && !result.deflection.pass ? -0.055 : 0;
      root.position.y += (targetY - root.position.y) * (1 - Math.exp(-5 * dt));
    }
  };
}
