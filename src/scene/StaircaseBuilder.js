import * as THREE from 'three';
import { makeTextSprite } from './Textures.js';

/**
 * Procedural 3D Reinforced Concrete Staircase Builder (BS 8110-1:1997 Section 3.10).
 * Shows exact stepped flight + landing waist profile, main bars with SCISSOR/LAPPING
 * crossing detail at the flight-landing re-entrant corner, secondary distribution bars,
 * stepped UDL load arrows, comfort badge (2R+G), and failure deflection/cracks.
 */

function buildArrowGeos() {
  const head = new THREE.ConeGeometry(0.048, 0.11, 8);
  head.rotateX(Math.PI);
  head.translate(0, 0.055, 0);
  const shaft = new THREE.CylinderGeometry(0.014, 0.014, 0.18, 6);
  shaft.translate(0, 0.2, 0);
  return { head, shaft };
}

function makeTubeBar(pts, radius, mat, userData) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.08);
  const geo = new THREE.TubeGeometry(curve, 36, Math.max(0.006, radius), 7, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData = userData;
  return mesh;
}

export function buildStaircaseAssembly(result, textures, { opacity = 0.28, testState = 'idle' } = {}) {
  const root = new THREE.Group();
  root.name = 'staircaseRoot';
  const supports = new THREE.Group();
  supports.name = 'staircaseSupports';

  const inp = result.input;
  const g = result.geometry;
  const Lf = inp.flightLength;
  const Ll = inp.landingLength;
  const Lt = g.L_total;
  const wM = inp.width;
  const waistM = inp.waist / 1000;
  const covM = inp.cover / 1000;
  const numSteps = g.numSteps;
  const totalRise = g.totalRiseM;
  const stepR = totalRise / numSteps;
  const stepG = Lf / numSteps;
  const tanT = totalRise / Lf;
  const cosT = g.cosTheta;
  const sinT = g.sinTheta;
  const waistV = waistM / cosT;

  const xStart = -Lt / 2;
  const xJunc = xStart + Lf;
  const xEnd = xStart + Lt;
  // Exact intersection between sloped soffit and horizontal landing soffit
  const xInt = Math.min(xEnd - 0.15, xJunc + waistM * (1 - cosT) / Math.max(0.05, sinT));
  const yLandSoffit = totalRise - waistM;
  const floorY = -waistV - 0.45;

  // --- Extruded 3D Staircase Profile ---
  const shape = new THREE.Shape();
  shape.moveTo(xStart, -waistV);
  shape.lineTo(xStart, 0);
  // Steps ascending along flight
  for (let i = 0; i < numSteps; i++) {
    const sx = xStart + i * stepG;
    const sy = i * stepR;
    shape.lineTo(sx, sy + stepR);
    shape.lineTo(sx + stepG, sy + stepR);
  }
  // Horizontal landing top surface
  shape.lineTo(xEnd, totalRise);
  // Drop at landing end
  shape.lineTo(xEnd, yLandSoffit);
  // Landing soffit inward to exact re-entrant intersection
  shape.lineTo(xInt, yLandSoffit);
  // Sloped flight soffit back to starter toe
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, { depth: wM, bevelEnabled: false });
  extrudeGeo.translate(0, 0, -wM / 2);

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

  const stairMesh = new THREE.Mesh(extrudeGeo, concreteMat);
  stairMesh.receiveShadow = true;
  stairMesh.renderOrder = 5;
  stairMesh.userData = {
    selectable: true,
    kind: 'concrete',
    title: `درج خرساني (Section 3.10) — ${numSteps} درجة`,
    detail: `R=${inp.riser}mm, G=${inp.going}mm, Waist=${inp.waist}mm | 2R+G=${result.comfort.value.toFixed(0)}mm | θ=${g.slopeDeg.toFixed(1)}°`
  };
  root.add(stairMesh);

  const edgeColor = testState === 'pass' ? 0x34d399 : testState === 'fail' ? 0xf87171 : 0x94a3b8;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(extrudeGeo, 20),
    new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.85 })
  );
  root.add(edges);

  // --- Support Starter Beam (bottom) & Landing Wall/Column (top end) ---
  const supMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ef,
    map: textures.hatchColor,
    roughness: 0.78,
    metalness: 0.06
  });
  supMat.userData.sharedMap = true;

  // Bottom foundation beam under xStart
  const botBeamH = Math.abs(floorY) - waistV;
  const botBeam = new THREE.Mesh(new THREE.BoxGeometry(0.42, Math.max(0.25, botBeamH), wM + 0.35), supMat);
  botBeam.position.set(xStart + 0.14, floorY + Math.max(0.25, botBeamH) / 2, 0);
  botBeam.receiveShadow = true;
  supports.add(botBeam);

  // Upper landing support beam + wall column
  const topWallH = Math.max(0.5, yLandSoffit - floorY);
  const topWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, topWallH, wM + 0.25), supMat);
  topWall.position.set(xEnd - 0.12, floorY + topWallH / 2, 0);
  topWall.castShadow = true;
  topWall.receiveShadow = true;
  supports.add(topWall);

  // --- Main Longitudinal Bars with Scissor/Lapping Detail at Flight–Landing Corner ---
  const mRad = Math.max(0.006, inp.mainDia / 2000);
  const sRad = Math.max(0.0045, inp.secDia / 2000);
  const spM = inp.mainSpacing / 1000;
  const barCount = Math.max(4, Math.min(18, Math.floor((wM - 2 * covM) / spM) + 1));

  const mainFlightMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.flexure.pass ? 0xef4444 : 0xf59e0b,
    emissive: testState === 'fail' && !result.flexure.pass ? 0x7f1d1d : 0x451a03,
    emissiveIntensity: testState === 'fail' && !result.flexure.pass ? 0.65 : 0.2,
    metalness: 0.74,
    roughness: 0.28
  });

  // Scissor crossing bar in contrasting gold-magenta/teal so re-entrant overlap is crystal clear!
  const scissorLandMat = new THREE.MeshStandardMaterial({
    color: 0xe879f9,
    emissive: 0x701a75,
    emissiveIntensity: 0.26,
    metalness: 0.72,
    roughness: 0.28
  });

  const mainBarUd = {
    selectable: true,
    kind: 'stair_main_steel',
    title: `التسليح الرئيسي وتداخل المقص (Scissor Detail): Ø${inp.mainDia} @ ${inp.mainSpacing} mm`,
    detail: `As,prov = ${result.flexure.As_prov.toFixed(0)} mm²/m | المطلوب: ${result.flexure.As_req_gov.toFixed(0)} mm²/m | 0.95fy = ${(0.95 * inp.fy).toFixed(0)} N/mm²`
  };

  // Flight soffit bar: runs up soffit, CROSSES the re-entrant corner into the TOP of the landing!
  const fSoffY = (x) => (x - xStart) * tanT - waistV + covM / cosT + mRad;
  const fTopLandX = Math.min(xEnd - 0.12, xStart + (totalRise - covM - mRad + waistV - covM / cosT - mRad) / tanT);
  const fAnchorEndX = Math.min(xEnd - 0.06, xJunc + Ll * 0.78);
  const flightPtsBase = [
    new THREE.Vector3(xStart + 0.05, fSoffY(xStart + 0.05) + 0.08, 0),
    new THREE.Vector3(xStart + 0.05, fSoffY(xStart + 0.05), 0),
    new THREE.Vector3(xJunc, fSoffY(xJunc), 0),
    new THREE.Vector3(fTopLandX, totalRise - covM - mRad, 0),
    new THREE.Vector3(fAnchorEndX, totalRise - covM - mRad, 0),
    new THREE.Vector3(fAnchorEndX, totalRise - covM - mRad - 0.06, 0)
  ];

  // Landing bottom bar: runs along bottom of landing, CROSSES upward into the TOP waist zone of flight!
  const lapUpX = Math.max(xStart + 0.25, xJunc - 0.72);
  const landPtsBase = [
    new THREE.Vector3(xEnd - 0.06, yLandSoffit + covM + mRad + 0.06, 0),
    new THREE.Vector3(xEnd - 0.06, yLandSoffit + covM + mRad, 0),
    new THREE.Vector3(xJunc + 0.02, yLandSoffit + covM + mRad, 0),
    new THREE.Vector3(lapUpX, Math.max(fSoffY(lapUpX) + 0.04, (lapUpX - xStart) * tanT - covM - mRad), 0)
  ];

  const makePolylineCurve = (pts) => {
    const path = new THREE.CurvePath();
    for (let i = 0; i < pts.length - 1; i++) {
      path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    }
    return path;
  };

  // Share crisp piecewise TubeGeometries across all bars along Z (zero spline overshoot!)
  const flightTubeGeo = new THREE.TubeGeometry(makePolylineCurve(flightPtsBase), 36, mRad, 7, false);
  const landTubeGeo = new THREE.TubeGeometry(makePolylineCurve(landPtsBase), 28, mRad, 7, false);
  const dummy = new THREE.Object3D();
  const instFlight = new THREE.InstancedMesh(flightTubeGeo, mainFlightMat, barCount);
  const instLand = new THREE.InstancedMesh(landTubeGeo, scissorLandMat, barCount);
  for (let i = 0; i < barCount; i++) {
    const z = -wM / 2 + covM + ((wM - 2 * covM) * i) / (barCount - 1);
    dummy.position.set(0, 0, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instFlight.setMatrixAt(i, dummy.matrix);
    dummy.position.set(0, 0, z + 0.012); // slight Z offset so crossing bars are visually distinct
    dummy.updateMatrix();
    instLand.setMatrixAt(i, dummy.matrix);
  }
  instFlight.instanceMatrix.needsUpdate = true;
  instLand.instanceMatrix.needsUpdate = true;
  instFlight.userData = mainBarUd;
  instLand.userData = {
    ...mainBarUd,
    title: 'حديد البسطة المتداخل (Scissor Re-entrant Crossing)',
    detail: 'يعبر فوق ركن الالتقاء لمنع تمزق الغطاء الخرساني تحت قوى المحصلة القُطرية.'
  };
  root.add(instFlight, instLand);

  // Subtle glowing ring highlighting the scissor junction zone
  const ringGeo = new THREE.RingGeometry(0.18, 0.22, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe879f9,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72,
    depthWrite: false
  });
  const jRing = new THREE.Mesh(ringGeo, ringMat);
  jRing.position.set(xJunc + 0.04, yLandSoffit + 0.06, wM / 2 + 0.015);
  root.add(jRing);

  // --- Secondary Distribution Bars (along Z width, InstancedMesh) ---
  const secMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' && !result.secondary.pass ? 0xf97316 : 0x38bdf8,
    metalness: 0.72,
    roughness: 0.3
  });
  const secGeo = new THREE.CylinderGeometry(sRad, sRad, wM - 2 * covM, 6);
  secGeo.rotateX(Math.PI / 2);

  const secPositions = [];
  const secSp = Math.max(0.14, inp.secSpacing / 1000);
  const flightRunSlope = Math.hypot(Lf, totalRise);
  const nSecFlight = Math.max(4, Math.floor(flightRunSlope / secSp));
  for (let i = 0; i <= nSecFlight; i++) {
    const t = i / nSecFlight;
    const x = xStart + 0.1 + t * (Lf - 0.18);
    secPositions.push([x, fSoffY(x) + mRad + sRad]);
  }
  const nSecLand = Math.max(3, Math.floor((Ll - 0.14) / secSp));
  for (let i = 0; i <= nSecLand; i++) {
    const t = i / nSecLand;
    secPositions.push([xJunc + 0.08 + t * (Ll - 0.18), yLandSoffit + covM + mRad * 2 + sRad]);
  }
  const instSec = new THREE.InstancedMesh(secGeo, secMat, secPositions.length);
  secPositions.forEach(([sx, sy], i) => {
    dummy.position.set(sx, sy, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instSec.setMatrixAt(i, dummy.matrix);
  });
  instSec.instanceMatrix.needsUpdate = true;
  instSec.userData = {
    selectable: true,
    kind: 'stair_sec_steel',
    title: `حديد التوزيع الثانوي: Ø${inp.secDia} @ ${inp.secSpacing} mm`,
    detail: `As,sec = ${result.secondary.As_sec_prov.toFixed(0)} mm²/m | المطلوب >= ${result.secondary.As_sec_min.toFixed(0)} mm²/m`
  };
  root.add(instSec);

  // --- Stepped UDL Load Arrows ---
  const { head, shaft } = buildArrowGeos();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: testState === 'fail' ? 0xf87171 : 0x38bdf8,
    emissive: testState === 'fail' ? 0x7f1d1d : 0x0c4a6e,
    emissiveIntensity: 0.42
  });
  const loadArrowsGroup = new THREE.Group();
  const arrPts = [];
  for (let i = 1; i < numSteps; i += Math.max(1, Math.floor(numSteps / 6))) {
    arrPts.push([xStart + (i + 0.5) * stepG, (i + 1) * stepR + 0.05]);
  }
  for (let i = 0; i < 3; i++) {
    arrPts.push([xJunc + 0.25 + (i * (Ll - 0.5)) / 2, totalRise + 0.05]);
  }
  const hInst = new THREE.InstancedMesh(head, arrowMat, arrPts.length);
  const sInst = new THREE.InstancedMesh(shaft, arrowMat, arrPts.length);
  arrPts.forEach(([ax, ay], i) => {
    dummy.position.set(ax, ay, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.85, 0.85, 0.85);
    dummy.updateMatrix();
    hInst.setMatrixAt(i, dummy.matrix);
    sInst.setMatrixAt(i, dummy.matrix);
  });
  hInst.instanceMatrix.needsUpdate = true;
  sInst.instanceMatrix.needsUpdate = true;
  loadArrowsGroup.add(hInst, sInst);
  root.add(loadArrowsGroup);

  // --- Failure Cracks & Deflection Curve ---
  const glowMats = [];
  if (testState === 'fail' && result.crackZones?.length) {
    const crackMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
      side: THREE.DoubleSide
    });
    const shearMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d12,
      emissive: 0xf97316,
      emissiveIntensity: 1.5,
      side: THREE.DoubleSide
    });
    glowMats.push(crackMat, shearMat);

    for (const cz of result.crackZones) {
      if (cz.type === 'stair_flexure') {
        for (const f of [0.35, 0.45, 0.55, 0.65]) {
          const cx = xStart + f * Lf;
          const cy = (cx - xStart) * tanT - waistV;
          const cGeo = new THREE.BoxGeometry(0.032, waistM * 0.72, wM + 0.02);
          const cMesh = new THREE.Mesh(cGeo, crackMat);
          cMesh.position.set(cx, cy + waistM * 0.36, 0);
          cMesh.rotation.z = -Math.atan(tanT) * 0.45;
          cMesh.userData = {
            selectable: true,
            kind: 'crack',
            title: 'شروخ انحناء منتصف القلبة',
            detail: 'العزم يتجاوز قدرة التسليح الرئيسي أو سمك Waist قليل (BS 8110 Cl. 3.10).'
          };
          root.add(cMesh);
        }
      } else if (cz.type === 'stair_shear') {
        const sGeo = new THREE.BoxGeometry(0.036, waistM * 0.9, wM + 0.02);
        const sMesh = new THREE.Mesh(sGeo, shearMat);
        sMesh.position.set(xInt - 0.14, yLandSoffit + waistM * 0.4, 0);
        sMesh.rotation.z = 0.72;
        root.add(sMesh);
      } else if (cz.type === 'deflection') {
        const pts = [];
        const maxDip = Math.min(0.28, 0.12 * Math.max(1, result.deflection.utilization));
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          const x = xStart + t * Lt;
          const yBase = x <= xJunc ? (x - xStart) * tanT - waistV : yLandSoffit;
          pts.push(new THREE.Vector3(x, yBase - maxDip * Math.sin(Math.PI * t), wM / 2 + 0.06));
        }
        const dl = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineDashedMaterial({ color: 0xfacc15, dashSize: 0.16, gapSize: 0.09 })
        );
        dl.computeLineDistances();
        root.add(dl);
      }
    }
  }

  // --- Floating Technical Badges ---
  const comfortOk = result.comfort.pass;
  const comfortBadge = makeTextSprite(
    `2R+G = ${result.comfort.value.toFixed(0)} mm ${comfortOk ? 'OK' : 'FAIL'}`,
    {
      bg: comfortOk ? 'rgba(6, 78, 59, 0.9)' : 'rgba(127, 29, 29, 0.94)',
      border: comfortOk ? '#34d399' : '#f87171',
      fontSize: 28,
      scale: 0.0031
    }
  );
  comfortBadge.position.set(xStart + Lf * 0.48, totalRise * 0.55 + 0.78, 0);
  root.add(comfortBadge);

  const loadBadge = makeTextSprite(`nF=${result.loads.nFlight.toFixed(1)} kN/m2 | θ=${g.slopeDeg.toFixed(1)} deg`, {
    bg: 'rgba(12, 34, 62, 0.9)',
    border: '#38bdf8',
    fontSize: 25,
    scale: 0.0029
  });
  loadBadge.position.set(xJunc + Ll * 0.48, totalRise + 0.44, 0);
  root.add(loadBadge);

  const jBadge = makeTextSprite('Scissor Lap', {
    bg: 'rgba(88, 28, 135, 0.9)',
    border: '#e879f9',
    fontSize: 24,
    scale: 0.0027
  });
  jBadge.position.set(xJunc + 0.08, yLandSoffit - 0.34, wM / 2 + 0.08);
  root.add(jBadge);

  let tAcc = 0;
  return {
    beamGroup: root,
    supportsGroup: supports,
    floorY,
    concreteMat,
    loadArrowsGroup,
    bboxSize: new THREE.Vector3(Lt + 0.9, totalRise + waistV + 1.0, wM + 0.8),
    targetCenter: new THREE.Vector3(0, totalRise * 0.58, 0),
    animate(dt, now, state) {
      tAcc += dt;
      const pulse = 1.0 + 0.35 * Math.sin(tAcc * 5.2);
      for (const m of glowMats) m.emissiveIntensity = 1.2 * pulse;
      if (state === 'idle') {
        loadArrowsGroup.position.y = Math.sin(now * 0.0028) * 0.016;
      }
      // Gentle sag on load test failure
      const targetDip = state === 'fail' && (!result.flexure.pass || !result.deflection.pass) ? -0.08 : 0;
      root.position.y += (targetDip - root.position.y) * (1 - Math.exp(-5 * dt));
    }
  };
}
