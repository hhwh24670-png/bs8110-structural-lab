import * as THREE from 'three';

/**
 * 3D Structural Crack & Failure VFX System.
 * Renders crisp jagged crack ribbons directly on front/back faces of the RC beam
 * at the exact physical failure zones dictated by BS 8110-1:1997:
 *  - Flexural cracks: vertical jagged cracks opening from tension face (midspan bottom or support top)
 *  - Diagonal shear cracks: ~45° jagged shear tension fissures near high-shear supports
 *  - Compression crushing: spalling shards / fractured patch on compression zone
 *  - Excessive deflection gauge: dashed original beam axis + delta marker
 *  - Corrosion warning: glowing amber/rust alert strip along poorly covered rebar edge
 */

function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    }
  });
  while (group.children.length > 0) {
    group.remove(group.children[0]);
  }
}

/**
 * Build a tapered jagged crack ribbon BufferGeometry in the XY plane facing +Z.
 */
function buildCrackRibbonGeometry(points, baseWidth = 0.016) {
  const n = points.length;
  const positions = new Float32Array(n * 2 * 3);
  const indices = [];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const t = i / (n - 1);
    // Widest at crack mouth (t=0), tapering sharply to hairline tip (t=1)
    const halfW = baseWidth * (1 - Math.pow(t, 0.8)) * 0.5;

    let tx = 0;
    let ty = 1;
    if (i < n - 1) {
      tx = points[i + 1].x - p.x;
      ty = points[i + 1].y - p.y;
    } else if (i > 0) {
      tx = p.x - points[i - 1].x;
      ty = p.y - points[i - 1].y;
    }
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;

    const vi = i * 6;
    positions[vi + 0] = p.x + nx * halfW;
    positions[vi + 1] = p.y + ny * halfW;
    positions[vi + 2] = 0;

    positions[vi + 3] = p.x - nx * halfW;
    positions[vi + 4] = p.y - ny * halfW;
    positions[vi + 5] = 0;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeJaggedPath(startX, startY, endX, endY, segments = 8, jitter = 0.025, seed = 1) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const dx = endX - startX;
  const dy = endY - startY;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const env = i === 0 || i === segments ? 0 : Math.sin(t * Math.PI);
    const offset = (rand() * 2 - 1) * jitter * env;
    pts.push({
      x: startX + dx * t + nx * offset,
      y: startY + dy * t + ny * offset
    });
  }
  return pts;
}

export class CrackSystem {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'crackSystem';
    this.crackMeshes = [];
    this.glowMaterials = [];
    this.progress = 0;
    this.active = false;
    this.pulseTime = 0;
    this.particles = null;
  }

  clear() {
    disposeGroup(this.group);
    this.crackMeshes = [];
    this.glowMaterials = [];
    this.particles = null;
    this.active = false;
    this.progress = 0;
  }

  /**
   * Build 3D cracks matching the evaluated BS 8110 crackZones.
   * Beam spans from x = -L/2 to +L/2, y = 0 (bottom) to hM (top), z = -bM/2 to +bM/2.
   */
  build(result) {
    this.clear();
    if (!result || !result.crackZones || result.crackZones.length === 0) return;

    const L = result.input.span;
    const bM = result.input.b / 1000;
    const hM = result.input.h / 1000;
    const halfB = bM / 2 + 0.004;

    const addDualFaceCrack = (pts, width, colorHex, emissiveHex, userData) => {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: emissiveHex,
        emissiveIntensity: 1.5,
        roughness: 0.4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        depthWrite: false
      });
      this.glowMaterials.push(mat);

      const geo = buildCrackRibbonGeometry(pts, width);
      for (const side of [1, -1]) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.z = side * halfB;
        mesh.userData = userData;
        mesh.scale.set(1, 0.001, 1);
        mesh.renderOrder = 12;
        this.group.add(mesh);
        this.crackMeshes.push({ mesh, originY: pts[0].y, originX: pts[0].x });
      }
      // Also attach a crisp core hairline inside the beam depth for X-ray drama
      const core = new THREE.Mesh(geo, mat);
      core.position.z = 0;
      core.scale.set(1, 0.001, 1);
      core.userData = userData;
      core.renderOrder = 11;
      this.group.add(core);
      this.crackMeshes.push({ mesh: core, originY: pts[0].y, originX: pts[0].x });
    };

    const addCrushPatch = (cx, cy, width, height, userData) => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xd93829,
        emissive: 0xef4444,
        emissiveIntensity: 0.9,
        roughness: 0.85,
        transparent: true,
        opacity: 0.82
      });
      this.glowMaterials.push(mat);
      const shardGeo = new THREE.DodecahedronGeometry(Math.min(0.032, height * 0.4), 0);
      const inst = new THREE.InstancedMesh(shardGeo, mat, 10);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 10; i++) {
        const rx = ((i % 5) / 4 - 0.5) * width;
        const rz = (i < 5 ? -0.35 : 0.35) * bM;
        dummy.position.set(cx + rx, cy, rz);
        dummy.rotation.set(i * 0.8, i * 1.1, i * 0.5);
        dummy.scale.setScalar(0.6 + (i % 3) * 0.3);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.userData = userData;
      this.group.add(inst);
    };

    let seed = 101;
    const spallCenters = [];

    for (const cz of result.crackZones) {
      const sev = cz.severity || 0.7;

      if (cz.type === 'flexural') {
        const label = {
          selectable: true,
          kind: 'crack',
          title: 'شروخ انحناء (Flexural Cracks)',
          detail: `فشل عزم انحناء عند ${cz.clause} — زِد تسليح الشد As أو عمق الكمرة h.`
        };
        if (cz.zone === 'midspan_bottom') {
          const offsets = [-0.14, -0.07, 0, 0.07, 0.14];
          offsets.forEach((f, idx) => {
            const x0 = f * L;
            const hCrack = hM * (0.48 + (idx === 2 ? 0.24 : idx === 1 || idx === 3 ? 0.14 : 0.02)) * (0.65 + 0.35 * sev);
            const pts = makeJaggedPath(x0, 0, x0 + (f * 0.08), hCrack, 8, 0.022, seed++);
            addDualFaceCrack(pts, 0.024 * (0.8 + 0.35 * sev), 0x7f1d1d, 0xef4444, label);
            spallCenters.push([x0, 0.02, 0]);
          });
        } else if (cz.zone === 'left_support_top') {
          // Cantilever hogging cracks at top near fixed end
          const offsets = [0.03, 0.09, 0.15, 0.22];
          offsets.forEach((f, idx) => {
            const x0 = -L / 2 + f * L;
            const hCrack = hM * (0.72 - idx * 0.1) * (0.7 + 0.3 * sev);
            const pts = makeJaggedPath(x0, hM, x0 + 0.03, hM - hCrack, 8, 0.022, seed++);
            addDualFaceCrack(pts, 0.024 * (0.85 + 0.3 * sev), 0x7f1d1d, 0xef4444, label);
            spallCenters.push([x0, hM - 0.01, 0]);
          });
        } else if (cz.zone === 'supports_top') {
          // Continuous beam hogging cracks above both supports
          for (const dir of [-1, 1]) {
            [0.03, 0.09, 0.15].forEach((f, idx) => {
              const x0 = dir * (L / 2 - f * L);
              const hCrack = hM * (0.66 - idx * 0.11) * (0.7 + 0.3 * sev);
              const pts = makeJaggedPath(x0, hM, x0 - dir * 0.02, hM - hCrack, 8, 0.02, seed++);
              addDualFaceCrack(pts, 0.022 * (0.85 + 0.3 * sev), 0x7f1d1d, 0xef4444, label);
              spallCenters.push([x0, hM - 0.01, 0]);
            });
          }
        }
      } else if (cz.type === 'compression_crush') {
        const label = {
          selectable: true,
          kind: 'crack',
          title: 'سحق خرسانة منطقة الضغط (Compression Failure)',
          detail: `تجاوز K > K' = 0.156 بدون تسليح ضغط كافٍ (${cz.clause}).`
        };
        if (cz.zone === 'midspan_top') {
          addCrushPatch(0, hM + 0.008, Math.min(0.9, L * 0.2), hM * 0.22, label);
          spallCenters.push([0, hM, 0]);
        } else if (cz.zone === 'left_support_bottom') {
          addCrushPatch(-L / 2 + 0.25, -0.006, 0.5, hM * 0.2, label);
          spallCenters.push([-L / 2 + 0.25, 0, 0]);
        } else {
          addCrushPatch(-L / 2 + 0.3, -0.006, 0.5, hM * 0.2, label);
          addCrushPatch(L / 2 - 0.3, -0.006, 0.5, hM * 0.2, label);
        }
      } else if (cz.type === 'shear') {
        const label = {
          selectable: true,
          kind: 'crack',
          title: 'شروخ قص مائلة 45° (Diagonal Shear Cracks)',
          detail: `نقص مقاومة القص أو تباعد الكانات كبير (${cz.clause}). قلل sv أو زِد قطر الكانات/أبعاد المقطع.`
        };
        const sides = cz.zone === 'left_support' ? [-1] : [-1, 1];
        for (const side of sides) {
          for (let k = 0; k < 2; k++) {
            const xStart = side * (L / 2 - 0.14 - k * 0.26);
            const run = Math.min(hM * 0.85, L * 0.18);
            const xEnd = xStart - side * run;
            const yStart = hM * 0.08;
            const yEnd = hM * (0.86 - k * 0.12);
            const pts = makeJaggedPath(xStart, yStart, xEnd, yEnd, 9, 0.024, seed++);
            addDualFaceCrack(pts, 0.028 * (0.8 + 0.35 * sev), 0x7c2d12, 0xf97316, label);
            spallCenters.push([(xStart + xEnd) / 2, hM * 0.45, 0]);
          }
        }
      } else if (cz.type === 'deflection') {
        // Dashed original horizontal reference line showing excessive deflection
        const linePts = [
          new THREE.Vector3(-L / 2, hM + 0.015, bM / 2 + 0.025),
          new THREE.Vector3(L / 2, hM + 0.015, bM / 2 + 0.025)
        ];
        const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
        const lineMat = new THREE.LineDashedMaterial({
          color: 0xfacc15,
          dashSize: 0.18,
          gapSize: 0.1
        });
        const line = new THREE.Line(lineGeo, lineMat);
        line.computeLineDistances();
        line.userData = {
          selectable: true,
          kind: 'crack',
          title: 'ترخيم زائد (Deflection Exceeded)',
          detail: 'النسبة الفعلية L/d أكبر من المسموح في BS 8110 Tables 3.9–3.11.'
        };
        this.group.add(line);
      } else if (cz.type === 'corrosion') {
        // Amber rust warning halo strips along lower & upper corners indicating inadequate cover/durability
        const stripGeo = new THREE.BoxGeometry(L * 0.96, 0.018, 0.018);
        const stripMat = new THREE.MeshStandardMaterial({
          color: 0xd97706,
          emissive: 0xb45309,
          emissiveIntensity: 1.2,
          transparent: true,
          opacity: 0.72
        });
        this.glowMaterials.push(stripMat);
        for (const sy of [0.02, hM - 0.02]) {
          for (const sz of [-bM / 2 - 0.005, bM / 2 + 0.005]) {
            const strip = new THREE.Mesh(stripGeo, stripMat);
            strip.position.set(0, sy, sz);
            strip.userData = {
              selectable: true,
              kind: 'crack',
              title: 'خطر تآكل الحديد — الغطاء الخرساني غير كافٍ',
              detail: 'مخالف لمتطلبات المتانة في BS 8110-1:1997 Table 3.3.'
            };
            this.group.add(strip);
          }
        }
      }
    }

    // Small dust/spall debris particles burst at crack origins
    if (spallCenters.length > 0) {
      const count = Math.min(90, spallCenters.length * 10);
      const positions = new Float32Array(count * 3);
      const velocities = [];
      for (let i = 0; i < count; i++) {
        const c = spallCenters[i % spallCenters.length];
        positions[i * 3 + 0] = c[0] + (Math.random() - 0.5) * 0.25;
        positions[i * 3 + 1] = c[1];
        positions[i * 3 + 2] = (Math.random() > 0.5 ? 1 : -1) * (bM / 2 + 0.02);
        velocities.push({
          vx: (Math.random() - 0.5) * 0.55,
          vy: 0.25 + Math.random() * 0.6,
          vz: (Math.random() - 0.5) * 0.6,
          ox: positions[i * 3 + 0],
          oy: positions[i * 3 + 1],
          oz: positions[i * 3 + 2]
        });
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const pMat = new THREE.PointsMaterial({
        color: 0xe2e8f0,
        size: 0.028,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      });
      const points = new THREE.Points(pGeo, pMat);
      this.group.add(points);
      this.particles = { points, velocities, age: 0 };
    }

    this.active = true;
    this.progress = 0;
  }

  update(dt, immediate = false) {
    if (!this.active) return;
    if (immediate) this.progress = 1;
    else this.progress = Math.min(1, this.progress + dt * 2.2);

    this.pulseTime += dt;
    const ease = 1 - Math.pow(1 - this.progress, 3);
    const pulse = 1.0 + 0.35 * Math.sin(this.pulseTime * 5.0);

    for (const item of this.crackMeshes) {
      item.mesh.scale.set(1, Math.max(0.001, ease), 1);
      // Keep base anchored at originY when scaling
      item.mesh.position.y = item.originY * (1 - ease);
    }

    for (const mat of this.glowMaterials) {
      mat.emissiveIntensity = 1.15 * pulse;
    }

    if (this.particles && this.particles.age < 2.0) {
      this.particles.age += dt;
      const t = this.particles.age;
      const attr = this.particles.points.geometry.getAttribute('position');
      for (let i = 0; i < this.particles.velocities.length; i++) {
        const v = this.particles.velocities[i];
        attr.setXYZ(
          i,
          v.ox + v.vx * t,
          Math.max(-0.5, v.oy + v.vy * t - 2.6 * t * t * 0.5),
          v.oz + v.vz * t
        );
      }
      attr.needsUpdate = true;
      this.particles.points.material.opacity = Math.max(0, 0.85 * (1 - t / 2.0));
    }
  }

  dispose() {
    this.clear();
  }
}
