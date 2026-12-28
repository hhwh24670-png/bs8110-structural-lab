import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createLabTextures } from './Textures.js';
import { buildBeamAssembly, disposeObject3D } from './BeamGeometryBuilder.js';
import { buildSolidSlabAssembly } from './SolidSlabBuilder.js';
import { buildFlatSlabAssembly } from './FlatSlabBuilder.js';
import { buildStaircaseAssembly } from './StaircaseBuilder.js';
import { buildColumnAssembly } from './ColumnBuilder.js';
import { buildPadFoundationAssembly } from './PadFoundationBuilder.js';
import { TrussBridgeController } from './TrussBridgeScene.js';
import { CrackSystem } from './CrackSystem.js';

export class BeamScene {
  constructor(canvas, { onSelect } = {}) {
    this.canvas = canvas;
    this.onSelect = onSelect || (() => {});
    this.textures = createLabTextures();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1220);
    this.scene.fog = new THREE.FogExp2(0x0b1220, 0.042);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.08, 120);
    this.camera.position.set(4.8, 2.5, 6.2);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.085;
    this.controls.minDistance = 1.1;
    this.controls.maxDistance = 24;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.target.set(0, 0.25, 0);
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    };

    // Lighting rig (physical intensities)
    this.hemiLight = new THREE.HemisphereLight(0xcbe2ff, 0x1e293b, 1.35);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff4e0, 2.35);
    this.keyLight.position.set(5, 9, 6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1);
    this.rimLight.position.set(-6, 4, -5);
    this.scene.add(this.rimLight);

    // Subtle lab floor grid
    const floorGeo = new THREE.PlaneGeometry(42, 42);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.textures.floorGrid,
      roughness: 0.92,
      metalness: 0.08
    });
    this.floor = new THREE.Mesh(floorGeo, floorMat);
    this.floor.position.y = -0.77;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    // Pivot container so cantilever tilts around fixed end cleanly
    this.beamPivot = new THREE.Group();
    this.scene.add(this.beamPivot);
    this.supportsHolder = new THREE.Group();
    this.scene.add(this.supportsHolder);

    this.deflectionLine = null;
    this.crackSystem = new CrackSystem();
    this.beamPivot.add(this.crackSystem.group);

    this.assembly = null;
    this.mode = 'beam';
    this.currentResult = null;
    this.opacity = 0.28;
    this.testState = 'idle'; // 'idle' | 'testing' | 'pass' | 'fail'
    this.testElapsed = 0;
    this.shakeTime = 0;
    this.shakeOrigin = new THREE.Vector3();
    this.trussBridge = null;
    this.onTrussUpdate = () => {};

    // Camera transition state
    this.camGoalPos = null;
    this.camGoalTarget = null;
    this.activeView = '3d';

    // Raycaster & pointer tap detection (distinguish click vs drag)
    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2();
    this.pointerDownPos = null;

    this._onPointerDown = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.camGoalPos = null;
      this.camGoalTarget = null;
    };
    this._onPointerUp = (e) => {
      if (!this.pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (dist <= 8) {
        this._handlePick(e.clientX, e.clientY);
      }
    };
    this._onResize = () => this.resize();

    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('resize', this._onResize);

    this.resize();
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop(() => this._tick());
  }

  ensureTrussBridge(onUpdate) {
    if (onUpdate) this.onTrussUpdate = onUpdate;
    if (!this.trussBridge) {
      this.trussBridge = new TrussBridgeController(this.textures, {
        onUpdate: (sum) => this.onTrussUpdate(sum),
        onSelect: (info) => this.onSelect(info)
      });
      this.trussBridge.root.visible = false;
      this.scene.add(this.trussBridge.root);
    }
    return this.trussBridge;
  }

  _handlePick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    if (this.mode === 'truss_bridge' && this.trussBridge) {
      this.trussBridge.handleTap(this.raycaster);
      return;
    }

    const targets = [];
    this.beamPivot.traverse((o) => {
      if (o.isMesh && o.userData?.selectable) targets.push(o);
    });
    this.supportsHolder.traverse((o) => {
      if (o.isMesh && o.userData?.selectable) targets.push(o);
    });
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      const preferred =
        hits.find((h) => h.object.userData.kind === 'crack') ||
        hits.find((h) => h.object.userData.kind !== 'concrete') ||
        hits[0];
      this.onSelect(preferred.object.userData);
    } else {
      this.onSelect(null);
    }
  }

  setOpacity(value) {
    this.opacity = Math.max(0.08, Math.min(0.88, Number(value)));
    if (this.assembly?.concreteMat) {
      this.assembly.concreteMat.opacity = this.opacity;
    }
  }

  updateBeam(result, options = {}) {
    return this.updateModel(result?.mode || this.mode || 'beam', result, options);
  }

  updateModel(mode, result, { keepTestState = false, frameCamera = false } = {}) {
    const m = mode || 'beam';
    this.mode = m;
    this.currentResult = result;

    if (m === 'truss_bridge') {
      this.beamPivot.visible = false;
      this.supportsHolder.visible = false;
      this.floor.visible = false;
      this.crackSystem.clear();
      this._clearDeflectionCurve();
      this.scene.fog = new THREE.FogExp2(0x0b1220, 0.018);
      const tb = this.ensureTrussBridge();
      tb.root.visible = true;
      this.keyLight.shadow.camera.left = -16;
      this.keyLight.shadow.camera.right = 16;
      this.keyLight.shadow.camera.top = 12;
      this.keyLight.shadow.camera.bottom = -12;
      this.keyLight.shadow.camera.far = 48;
      this.keyLight.shadow.camera.updateProjectionMatrix();
      if (frameCamera) this.setView(this.activeView, true);
      return;
    }

    // Standard BS 8110 concrete lab modes
    this.beamPivot.visible = true;
    this.supportsHolder.visible = true;
    this.floor.visible = true;
    this.scene.fog = new THREE.FogExp2(0x0b1220, 0.042);
    if (this.trussBridge) {
      this.scene.remove(this.trussBridge.root);
      this.trussBridge.dispose();
      this.trussBridge = null;
    }

    if (!keepTestState) {
      this.testState = 'idle';
      this.testElapsed = 0;
      this.crackSystem.clear();
      this._clearDeflectionCurve();
      this.beamPivot.rotation.set(0, 0, 0);
      this.beamPivot.position.set(0, 0, 0);
    }

    // Dispose old meshes cleanly across mode switches
    if (this.assembly?.beamGroup) {
      this.beamPivot.remove(this.assembly.beamGroup);
      disposeObject3D(this.assembly.beamGroup);
    }
    disposeObject3D(this.supportsHolder);

    const opts = { opacity: this.opacity, testState: this.testState };
    let built;
    if (m === 'solid_slab') {
      built = buildSolidSlabAssembly(result, this.textures, opts);
    } else if (m === 'flat_slab') {
      built = buildFlatSlabAssembly(result, this.textures, opts);
    } else if (m === 'staircase') {
      built = buildStaircaseAssembly(result, this.textures, opts);
    } else if (m === 'column') {
      built = buildColumnAssembly(result, this.textures, opts);
    } else if (m === 'pad_foundation') {
      built = buildPadFoundationAssembly(result, this.textures, opts);
    } else {
      built = buildBeamAssembly(result, this.textures, opts);
    }
    this.assembly = built;
    this.beamPivot.add(built.beamGroup);
    this.supportsHolder.add(built.supportsGroup);

    // Seat floor at support plinth bottom
    this.floor.position.y = built.floorY;

    // Fit directional light shadow camera tightly to current model footprint
    const spanMax = Math.max(
      result.input?.span || 0,
      result.input?.lx || 0,
      result.input?.ly || 0,
      result.input?.L || 0,
      result.input?.lo || 0,
      result.geometry?.L_total || 0,
      4.5
    );
    const halfSpan = Math.max(5.0, spanMax * 0.85);
    this.keyLight.shadow.camera.left = -halfSpan;
    this.keyLight.shadow.camera.right = halfSpan;
    this.keyLight.shadow.camera.top = halfSpan;
    this.keyLight.shadow.camera.bottom = -halfSpan;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 30;
    this.keyLight.shadow.camera.updateProjectionMatrix();

    if (m === 'beam') {
      if (this.testState === 'fail') {
        this.crackSystem.build(result);
        this.crackSystem.update(0, true);
        this._buildDeflectionCurve(result, 1);
      } else if (this.testState === 'pass') {
        this._buildDeflectionCurve(result, 0.35);
      }
    } else {
      this.crackSystem.clear();
      this._clearDeflectionCurve();
    }

    if (frameCamera) {
      this.setView(this.activeView, true);
    }
  }

  runInspectionAnimation(result, { onComplete } = {}) {
    const m = result?.mode || this.mode || 'beam';
    this.currentResult = result;
    this.testState = 'testing';
    this.testElapsed = 0;
    this.crackSystem.clear();
    this._clearDeflectionCurve();
    this.onTestComplete = onComplete || null;

    // Rebuild with idle visual state during load ramp-up
    this.updateModel(m, result, { keepTestState: true, frameCamera: false });
  }

  applyFinalInspection(result) {
    const m = result?.mode || this.mode || 'beam';
    this.currentResult = result;
    this.testState = result.allPassed ? 'pass' : 'fail';
    this.updateModel(m, result, { keepTestState: true, frameCamera: false });
    if (!result.allPassed) {
      if (m === 'beam') {
        this.crackSystem.build(result);
        this._buildDeflectionCurve(result, 1.0);
      }
      this.shakeTime = 0.32;
      this.shakeOrigin.copy(this.camera.position);
    } else if (m === 'beam') {
      this._buildDeflectionCurve(result, 0.35);
    }
  }

  _clearDeflectionCurve() {
    if (this.deflectionLine) {
      this.scene.remove(this.deflectionLine);
      this.deflectionLine.geometry.dispose();
      this.deflectionLine.material.dispose();
      this.deflectionLine = null;
    }
  }

  _buildDeflectionCurve(result, scaleFactor = 1) {
    this._clearDeflectionCurve();
    const L = result.input.span;
    const hM = result.input.h / 1000;
    const bM = result.input.b / 1000;
    const excess = Math.max(0.45, Math.min(2.2, result.deflection.utilization));
    const maxDip = result.deflection.pass
      ? Math.min(0.08, 0.04 * excess)
      : Math.min(0.32, 0.14 * excess * scaleFactor);

    const pts = [];
    const segs = 40;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = -L / 2 + t * L;
      let dip = 0;
      if (result.input.supportType === 'cantilever') {
        // Exact Euler-Bernoulli cantilever normalized shape: (t^4 - 4t^3 + 6t^2) / 3
        dip = maxDip * ((t ** 4 - 4 * t ** 3 + 6 * t ** 2) / 3);
      } else if (result.input.supportType === 'continuous') {
        // Fixed-fixed normalized shape: 16 * t^2 * (1-t)^2
        dip = maxDip * 16 * t * t * (1 - t) * (1 - t) * 0.72;
      } else {
        // Simply supported sine approximation
        dip = maxDip * Math.sin(Math.PI * t);
      }
      pts.push(new THREE.Vector3(x, hM / 2 - dip, bM / 2 + 0.05));
    }

    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: result.deflection.pass ? 0x34d399 : 0xfacc15,
      dashSize: 0.14,
      gapSize: 0.08,
      transparent: true,
      opacity: 0.92
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    line.renderOrder = 15;
    this.deflectionLine = line;
    this.scene.add(line);
  }

  setView(mode = '3d', instant = false) {
    this.activeView = mode;
    const aspect = Math.max(0.38, this.camera.aspect || 1);
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
    const minTan = Math.min(Math.tan(vFovRad / 2), Math.tan(hFovRad / 2));

    let pos;
    let target;

    if (this.mode === 'solid_slab' || this.mode === 'flat_slab') {
      const lx = this.currentResult?.input?.lx ?? 5.0;
      const ly = this.currentResult?.input?.ly ?? 5.0;
      const maxDim = Math.max(lx, ly);
      const radius = Math.hypot(lx * 0.5, ly * 0.5) + 0.55;
      const fitDist = radius / Math.max(0.24, minTan);
      const dist = Math.max(5.8, fitDist * (aspect < 0.75 ? 1.05 : 0.92));
      target = this.assembly?.targetCenter
        ? this.assembly.targetCenter.clone()
        : new THREE.Vector3(0, this.mode === 'flat_slab' ? -0.15 : 0.1, 0);

      if (mode === 'side') {
        pos = new THREE.Vector3(0, target.y + dist * 0.14, Math.max(6.2, maxDim * 1.15 / Math.tan(hFovRad / 2) * 0.72));
      } else if (mode === 'section') {
        // Plan (top-down) view for slabs!
        pos = new THREE.Vector3(0, Math.max(6.5, (radius / minTan) * 0.96), 0.25);
        target.set(0, 0.08, 0);
      } else if (this.mode === 'flat_slab') {
        // Slightly lower 3/4 iso so column + 1.5d cone + punch-through read dramatically
        pos = new THREE.Vector3(dist * 0.52, target.y + dist * 0.42, dist * 0.74);
      } else {
        // Solid slab high 3/4 iso showing top mesh & torsion corners clearly
        pos = new THREE.Vector3(dist * 0.5, dist * 0.62, dist * 0.68);
      }
      this.controls.maxDistance = Math.max(28, dist * 2.2);
    } else if (this.mode === 'staircase') {
      const Lt = this.currentResult?.geometry?.L_total ?? 4.2;
      const rise = this.currentResult?.geometry?.totalRiseM ?? 2.0;
      const halfW = Lt * 0.5 + 0.75;
      const halfH = rise * 0.5 + 0.95;
      const fitH = halfW / Math.tan(hFovRad / 2);
      const fitV = halfH / Math.tan(vFovRad / 2);
      const dist = Math.max(5.8, Math.max(fitH, fitV) * 1.12);
      target = this.assembly?.targetCenter
        ? this.assembly.targetCenter.clone()
        : new THREE.Vector3(0, rise * 0.45, 0);

      if (mode === 'side') {
        pos = new THREE.Vector3(0, target.y + 0.08, dist * 1.05);
      } else if (mode === 'section') {
        pos = new THREE.Vector3(dist * 0.48, target.y + dist * 0.82, dist * 0.52);
      } else {
        pos = new THREE.Vector3(dist * 0.34, target.y + dist * 0.24, dist * 0.92);
      }
      this.controls.maxDistance = Math.max(28, dist * 2.2);
    } else if (this.mode === 'column') {
      const lo = this.currentResult?.input?.lo ?? 3.4;
      const halfH = lo * 0.5 + 1.85;
      const fitV = halfH / Math.tan(vFovRad / 2);
      const fitH = 2.0 / Math.tan(hFovRad / 2);
      const dist = Math.max(7.2, Math.max(fitV, fitH) * (aspect < 0.75 ? 1.24 : 1.28));
      target = new THREE.Vector3(0.05, lo * 0.62 + 0.55, 0);
      if (mode === 'side') {
        pos = new THREE.Vector3(0, target.y, dist * 1.04);
      } else if (mode === 'section') {
        pos = new THREE.Vector3(0.1, lo + 2.6, 0.35);
        target.set(0, lo * 0.72, 0);
      } else {
        pos = new THREE.Vector3(dist * 0.42, target.y + dist * 0.08, dist * 0.9);
      }
      this.controls.maxDistance = Math.max(30, dist * 2.2);
    } else if (this.mode === 'pad_foundation') {
      const L = this.currentResult?.input?.L ?? 2.4;
      const B = this.currentResult?.input?.B ?? 2.4;
      const radius = Math.hypot(L * 0.5, B * 0.5) + 1.25;
      const fitDist = radius / Math.max(0.24, minTan);
      const dist = Math.max(6.8, fitDist * (aspect < 0.75 ? 1.15 : 1.28));
      target = new THREE.Vector3(0, aspect < 0.75 ? 0.95 : 1.32, 0);
      if (mode === 'side') {
        pos = new THREE.Vector3(0, target.y, dist * 0.96);
      } else if (mode === 'section') {
        pos = new THREE.Vector3(0, dist * 1.08, 0.25);
        target.set(0, 0.1, 0);
      } else {
        pos = new THREE.Vector3(dist * 0.52, target.y + dist * 0.42, dist * 0.72);
      }
      this.controls.maxDistance = Math.max(28, dist * 2.2);
    } else if (this.mode === 'truss_bridge') {
      const halfSpan = 8.4;
      const fitH = halfSpan / Math.tan(hFovRad / 2);
      const fitV = 4.8 / Math.tan(vFovRad / 2);
      const dist = Math.max(12.5, Math.max(fitH, fitV) * 1.06);
      target = new THREE.Vector3(0, 0.65, 0);
      if (mode === 'side') {
        pos = new THREE.Vector3(0, 1.35, dist * 1.02);
      } else if (mode === 'section') {
        pos = new THREE.Vector3(0, dist * 0.95, 1.5);
        target.set(0, 0.0, 0);
      } else {
        pos = new THREE.Vector3(dist * 0.22, Math.max(4.4, dist * 0.26), dist * 0.94);
      }
      this.controls.maxDistance = 42;
    } else {
      // Phase 1 RC Beam framing
      const L = this.currentResult?.input?.span ?? 5.0;
      const hM = (this.currentResult?.input?.h ?? 450) / 1000;
      const requiredHalfW = L * 0.5 + (this.currentResult?.input?.supportType === 'cantilever' ? 0.75 : 0.65);
      const fitDist = requiredHalfW / Math.tan(hFovRad / 2);
      const dist = Math.max(4.6, fitDist * 1.12);
      target = new THREE.Vector3(0, hM * 0.42, 0);

      if (mode === 'side') {
        pos = new THREE.Vector3(0, hM * 0.52, Math.max(5.0, fitDist * 1.08));
      } else if (mode === 'section') {
        pos = new THREE.Vector3(L * 0.5 + 1.45, hM * 0.55, 0.35);
        target.set(L * 0.5 - 0.1, hM * 0.5, 0);
      } else {
        pos = new THREE.Vector3(dist * 0.52, Math.max(1.7, dist * 0.32), dist * 0.88);
      }
      this.controls.maxDistance = 26;
    }

    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.camGoalPos = null;
      this.camGoalTarget = null;
      this.controls.update();
    } else {
      this.camGoalPos = pos;
      this.camGoalTarget = target;
    }
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 52 : 42;
    this.camera.updateProjectionMatrix();
    if (this.currentResult || this.mode === 'truss_bridge') {
      this.setView(this.activeView, true);
    }
  }

  _tick() {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.mode === 'truss_bridge' && this.trussBridge) {
      this.trussBridge.update(dt, now);
    } else {
      // Animated load test ramp-up (~0.65s)
      if (this.testState === 'testing') {
        this.testElapsed += dt;
        const t = Math.min(1, this.testElapsed / 0.65);
        if (this.assembly?.loadArrowsGroup) {
          const press = Math.sin(t * Math.PI) * 0.12;
          this.assembly.loadArrowsGroup.position.y = -press;
        }
        if (t >= 1) {
          if (this.assembly?.loadArrowsGroup) this.assembly.loadArrowsGroup.position.y = 0;
          const cb = this.onTestComplete;
          this.onTestComplete = null;
          this.applyFinalInspection(this.currentResult);
          if (cb) cb(this.currentResult);
        }
      }

      // Subtle deflection tilt animation for cantilever on fail/pass
      if (this.mode === 'beam' && this.currentResult?.input?.supportType === 'cantilever' && (this.testState === 'fail' || this.testState === 'pass')) {
        const targetAngle = this.testState === 'fail' ? -0.045 : -0.009;
        const L = this.currentResult.input.span;
        const cur = this.beamPivot.rotation.z;
        const next = cur + (targetAngle - cur) * (1 - Math.exp(-5 * dt));
        this.beamPivot.rotation.z = next;
        this.beamPivot.position.set(
          -(L / 2) * (1 - Math.cos(next)),
          -(L / 2) * Math.sin(next) * -1,
          0
        );
      } else {
        const f = 1 - Math.exp(-8 * dt);
        this.beamPivot.rotation.z *= 1 - f;
        this.beamPivot.position.multiplyScalar(1 - f);
      }

      if (this.mode === 'beam') {
        this.crackSystem.update(dt);
        if (this.assembly?.loadArrowsGroup && this.testState === 'idle') {
          this.assembly.loadArrowsGroup.position.y = Math.sin(now * 0.0028) * 0.016;
        }
      } else if (this.assembly?.animate) {
        this.assembly.animate(dt, now, this.testState);
      }
    }

    // Camera transition
    if (this.camGoalPos && this.camGoalTarget) {
      const k = 1 - Math.exp(-7 * dt);
      this.camera.position.lerp(this.camGoalPos, k);
      this.controls.target.lerp(this.camGoalTarget, k);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.02) {
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    // Subtle trauma shake on crack snap
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const amp = (this.shakeTime / 0.32) * 0.06;
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  getStats() {
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      webglRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      testState: this.testState
    };
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('resize', this._onResize);
    if (this.trussBridge) this.trussBridge.dispose();
    this.crackSystem.dispose();
    this._clearDeflectionCurve();
    disposeObject3D(this.beamPivot);
    disposeObject3D(this.supportsHolder);
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.textures.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
