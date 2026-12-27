import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createLabTextures } from './Textures.js';
import { buildBeamAssembly, disposeObject3D } from './BeamGeometryBuilder.js';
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
    this.currentResult = null;
    this.opacity = 0.28;
    this.testState = 'idle'; // 'idle' | 'testing' | 'pass' | 'fail'
    this.testElapsed = 0;
    this.shakeTime = 0;
    this.shakeOrigin = new THREE.Vector3();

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

  _handlePick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const targets = [];
    this.beamPivot.traverse((o) => {
      if (o.isMesh && o.userData?.selectable) targets.push(o);
    });
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      // Prefer cracks / rebar / links over translucent concrete shell when clicking through it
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

  updateBeam(result, { keepTestState = false, frameCamera = false } = {}) {
    this.currentResult = result;
    if (!keepTestState) {
      this.testState = 'idle';
      this.testElapsed = 0;
      this.crackSystem.clear();
      this._clearDeflectionCurve();
      this.beamPivot.rotation.set(0, 0, 0);
      this.beamPivot.position.set(0, 0, 0);
    }

    // Dispose old beam meshes cleanly
    if (this.assembly?.beamGroup) {
      this.beamPivot.remove(this.assembly.beamGroup);
      disposeObject3D(this.assembly.beamGroup);
    }
    disposeObject3D(this.supportsHolder);

    const built = buildBeamAssembly(result, this.textures, {
      opacity: this.opacity,
      testState: this.testState
    });
    this.assembly = built;
    this.beamPivot.add(built.beamGroup);
    this.supportsHolder.add(built.supportsGroup);

    // Seat floor at support plinth bottom
    this.floor.position.y = built.floorY;

    // Fit directional light shadow camera tightly to current span
    const halfSpan = Math.max(4.5, result.input.span * 0.78);
    this.keyLight.shadow.camera.left = -halfSpan;
    this.keyLight.shadow.camera.right = halfSpan;
    this.keyLight.shadow.camera.top = halfSpan;
    this.keyLight.shadow.camera.bottom = -halfSpan;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 26;
    this.keyLight.shadow.camera.updateProjectionMatrix();

    if (this.testState === 'fail') {
      this.crackSystem.build(result);
      this.crackSystem.update(0, true);
      this._buildDeflectionCurve(result, 1);
    } else if (this.testState === 'pass') {
      this._buildDeflectionCurve(result, 0.35);
    }

    if (frameCamera) {
      this.setView(this.activeView, true);
    }
  }

  runInspectionAnimation(result, { onComplete } = {}) {
    this.currentResult = result;
    this.testState = 'testing';
    this.testElapsed = 0;
    this.crackSystem.clear();
    this._clearDeflectionCurve();
    this.onTestComplete = onComplete || null;

    // Rebuild with idle color during load ramp-up
    this.updateBeam(result, { keepTestState: true, frameCamera: false });
  }

  applyFinalInspection(result) {
    this.currentResult = result;
    this.testState = result.allPassed ? 'pass' : 'fail';
    this.updateBeam(result, { keepTestState: true, frameCamera: false });
    if (!result.allPassed) {
      this.crackSystem.build(result);
      this.shakeTime = 0.32;
      this.shakeOrigin.copy(this.camera.position);
      this._buildDeflectionCurve(result, 1.0);
    } else {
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
    const L = this.currentResult?.input?.span ?? 5.0;
    const hM = (this.currentResult?.input?.h ?? 450) / 1000;
    const aspect = Math.max(0.38, this.camera.aspect || 1);
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    // Ensure full beam width (L + support margins) fits inside horizontal FOV on both mobile portrait and desktop
    const requiredHalfW = L * 0.5 + (this.currentResult?.input?.supportType === 'cantilever' ? 0.75 : 0.65);
    const fitDist = requiredHalfW / Math.tan(hFovRad / 2);
    const dist = Math.max(4.6, fitDist * 1.12);
    const target = new THREE.Vector3(0, hM * 0.42, 0);

    let pos;
    if (mode === 'side') {
      pos = new THREE.Vector3(0, hM * 0.52, Math.max(5.0, fitDist * 1.08));
    } else if (mode === 'section') {
      pos = new THREE.Vector3(L * 0.5 + 1.45, hM * 0.55, 0.35);
      target.set(L * 0.5 - 0.1, hM * 0.5, 0);
    } else {
      // 3D hero three-quarter angle
      pos = new THREE.Vector3(dist * 0.52, Math.max(1.7, dist * 0.32), dist * 0.88);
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
    // Slight responsive FOV tweak for narrow portrait phones so beam fits cleanly
    this.camera.fov = w < h ? 52 : 42;
    this.camera.updateProjectionMatrix();
    if (this.currentResult) {
      this.setView(this.activeView, true);
    }
  }

  _tick() {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    // Animated load test ramp-up (~0.65s)
    if (this.testState === 'testing') {
      this.testElapsed += dt;
      const t = Math.min(1, this.testElapsed / 0.65);
      if (this.assembly?.loadArrowsGroup) {
        const press = Math.sin(t * Math.PI) * 0.1;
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
    if (this.currentResult?.input?.supportType === 'cantilever' && (this.testState === 'fail' || this.testState === 'pass')) {
      const targetAngle = this.testState === 'fail' ? -0.045 : -0.009;
      const L = this.currentResult.input.span;
      // Rotate around left wall pivot (-L/2, 0, 0)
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

    // Crack growth & pulse
    this.crackSystem.update(dt);

    // Subtle idle breathing bob on load arrows
    if (this.assembly?.loadArrowsGroup && this.testState === 'idle') {
      this.assembly.loadArrowsGroup.position.y = Math.sin(now * 0.0028) * 0.016;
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
