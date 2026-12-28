import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { analyzeTrussBridge } from '../core/trussEngine.js';
import { makeTextSprite } from './Textures.js';
import { soundEngine } from '../core/audio.js';

/**
 * Interactive 3D Steel Truss Bridge Mode over a Canyon Valley.
 * Combines:
 *  - Real-time Direct Stiffness Method (DSM) structural solver for live Tension (Red) / Compression (Green) colors
 *  - Easy touch/pointer editor (Add Node on snap grid, Add Member, Delete, Toggle Pin/Roller Support)
 *  - Moving 3D Truck Load Test across the deck
 *  - Realistic cannon-es rigid-body physics collapse (fixed 1/60s timestep, bounded accumulator, max 4 substeps)
 */

const DECK_Z_HALF = 1.42;
const VALLEY_Y = -4.6;
const FIXED_DT = 1 / 60;
const MAX_SUBSTEPS = 4;

export class TrussBridgeController {
  constructor(textures, { onUpdate, onSelect } = {}) {
    this.textures = textures;
    this.onUpdate = onUpdate || (() => {});
    this.onSelect = onSelect || (() => {});

    this.root = new THREE.Group();
    this.root.name = 'trussBridgeRoot';
    this.envGroup = new THREE.Group();
    this.bridgeGroup = new THREE.Group();
    this.gridGroup = new THREE.Group();
    this.truckGroup = new THREE.Group();
    this.collapseGroup = new THREE.Group();
    this.root.add(this.envGroup, this.bridgeGroup, this.gridGroup, this.truckGroup, this.collapseGroup);

    this.truss = { nodes: [], members: [] };
    this.analysis = null;
    this.truckWeightKN = 180;
    this.editTool = 'view'; // 'view' | 'add_node' | 'add_member' | 'delete' | 'support'
    this.pendingNodeId = null;

    // Simulation state: 'idle' | 'running' | 'warning' | 'collapsed' | 'passed'
    this.simState = 'idle';
    this.truckX = -7.6;
    this.warnTimer = 0;
    this.wheelMeshes = [];
    this.truckBadge = null;
    this.nextNodeNum = 20;
    this.nextMemberNum = 40;

    // Interactive lookup arrays
    this.nodeMeshes = [];
    this.memberMeshes = [];
    this.memberPairMap = new Map(); // id -> { front, back, mat }
    this.gridPlane = null;

    // cannon-es Physics World
    this.world = null;
    this.physicsBodies = []; // [{ body, mesh }]
    this.physicsAcc = 0;

    // River shimmer
    this.riverMesh = null;

    this._buildValleyEnvironment();
    this._buildTruck();
    this._buildSnapGrid();
  }

  _buildValleyEnvironment() {
    // 1. Terraced canyon cliffs (Left & Right)
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.94, metalness: 0.04 });
    const dirtMat = new THREE.MeshStandardMaterial({ color: 0x44403c, roughness: 0.96 });
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.9 });
    const abutMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ef,
      map: this.textures.hatchColor,
      roughness: 0.78
    });
    abutMat.userData.sharedMap = true;

    for (const side of [-1, 1]) {
      // Main cliff block
      const cliff = new THREE.Mesh(new THREE.BoxGeometry(10.5, 5.2, 16), rockMat);
      cliff.position.set(side * 11.4, -2.75, 0);
      cliff.receiveShadow = true;
      cliff.castShadow = true;
      this.envGroup.add(cliff);

      // Stepped ledge toward gorge
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.3, 14), dirtMat);
      ledge.position.set(side * 6.9, -3.4, 0);
      ledge.receiveShadow = true;
      this.envGroup.add(ledge);

      // Top plateau grass road apron
      const topGrass = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.24, 16.1), grassMat);
      topGrass.position.set(side * 11.4, -0.05, 0);
      topGrass.receiveShadow = true;
      this.envGroup.add(topGrass);

      // Asphalt approach road
      const road = new THREE.Mesh(
        new THREE.BoxGeometry(10.2, 0.28, DECK_Z_HALF * 2.05),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
      );
      road.position.set(side * 11.2, -0.02, 0);
      road.receiveShadow = true;
      this.envGroup.add(road);

      // Concrete abutment pier at x = ±6.15
      const abut = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.35, DECK_Z_HALF * 2.35), abutMat);
      abut.position.set(side * 6.15, -0.82, 0);
      abut.castShadow = true;
      abut.receiveShadow = true;
      this.envGroup.add(abut);
    }

    // Distant canyon backdrop wall (atmospheric depth)
    const farWall = new THREE.Mesh(
      new THREE.BoxGeometry(38, 12, 3),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.98 })
    );
    farWall.position.set(0, -1.5, -13);
    this.envGroup.add(farWall);

    // Canyon river floor & water surface
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.5, 22),
      new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.98 })
    );
    bed.position.set(0, VALLEY_Y - 0.35, 0);
    bed.receiveShadow = true;
    this.envGroup.add(bed);

    this.riverMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 22),
      new THREE.MeshPhysicalMaterial({
        color: 0x0369a1,
        emissive: 0x0c4a6e,
        emissiveIntensity: 0.25,
        roughness: 0.18,
        metalness: 0.28,
        transparent: true,
        opacity: 0.84
      })
    );
    this.riverMesh.rotation.x = -Math.PI / 2;
    this.riverMesh.position.set(0, VALLEY_Y + 0.08, 0);
    this.envGroup.add(this.riverMesh);
  }

  _buildTruck() {
    this.truckGroup.clear();
    this.wheelMeshes = [];

    const cabMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.4 });
    const bedMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.48, metalness: 0.28 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.65 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.8, roughness: 0.3 });

    // Cargo bed (rear)
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.95, 1.38), bedMat);
    bed.position.set(-0.55, 0.88, 0);
    bed.castShadow = true;
    this.truckGroup.add(bed);

    // Cab (front facing +X)
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.95, 1.32), cabMat);
    cab.position.set(1.08, 0.84, 0);
    cab.castShadow = true;
    this.truckGroup.add(cab);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 1.18), glassMat);
    glass.position.set(1.56, 1.02, 0);
    this.truckGroup.add(glass);

    // Chassis bar
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(3.25, 0.18, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.45 })
    );
    chassis.position.set(0.05, 0.35, 0);
    this.truckGroup.add(chassis);

    // 4 wheels
    const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14);
    wGeo.rotateX(Math.PI / 2);
    const rGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.24, 10);
    rGeo.rotateX(Math.PI / 2);

    for (const wx of [-1.05, 1.05]) {
      for (const wz of [-0.66, 0.66]) {
        const wg = new THREE.Group();
        wg.position.set(wx, 0.32, wz);
        wg.add(new THREE.Mesh(wGeo, wheelMat), new THREE.Mesh(rGeo, rimMat));
        this.truckGroup.add(wg);
        this.wheelMeshes.push(wg);
      }
    }

    this._updateTruckBadge();
    this.truckGroup.position.set(this.truckX, 0.12, 0);
  }

  _updateTruckBadge() {
    if (this.truckBadge) {
      this.truckGroup.remove(this.truckBadge);
      this.truckBadge.material.map?.dispose();
      this.truckBadge.material.dispose();
    }
    this.truckBadge = makeTextSprite(`${this.truckWeightKN} kN`, {
      bg: 'rgba(120, 53, 15, 0.94)',
      border: '#fbbf24',
      fontSize: 30,
      scale: 0.0062
    });
    this.truckBadge.position.set(0, 2.22, 0);
    this.truckGroup.add(this.truckBadge);
  }

  _buildSnapGrid() {
    this.gridGroup.clear();
    const lines = [];
    for (let x = -6; x <= 6; x += 1) {
      lines.push(new THREE.Vector3(x, 0, DECK_Z_HALF + 0.02), new THREE.Vector3(x, 4.5, DECK_Z_HALF + 0.02));
    }
    for (let y = 0; y <= 4.5; y += 0.5) {
      lines.push(new THREE.Vector3(-6, y, DECK_Z_HALF + 0.02), new THREE.Vector3(6, y, DECK_Z_HALF + 0.02));
    }
    const gridLines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(lines),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32 })
    );
    this.gridGroup.add(gridLines);

    // Invisible tap target plane strictly in the front truss plane (z = DECK_Z_HALF)
    this.gridPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(13.5, 5.5),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    );
    this.gridPlane.position.set(0, 2.25, DECK_Z_HALF);
    this.gridGroup.add(this.gridPlane);
    this.gridGroup.visible = false;
  }

  setTruss(trussData, truckWeightKN = null) {
    this.truss = {
      nodes: trussData.nodes.map((n) => ({ ...n })),
      members: trussData.members.map((m) => ({ ...m }))
    };
    if (truckWeightKN !== null) this.setTruckWeight(truckWeightKN);
    this.nextNodeNum = this.truss.nodes.length + 10;
    this.nextMemberNum = this.truss.members.length + 20;
    this.resetSimulation();
  }

  setTruckWeight(w) {
    this.truckWeightKN = Math.max(40, Math.min(480, Number(w) || 180));
    this._updateTruckBadge();
    if (this.simState === 'idle') {
      this._solveAndColor(0);
    }
    this.onUpdate(this.getSummary());
  }

  setEditTool(tool) {
    this.editTool = tool;
    this.pendingNodeId = null;
    this.gridGroup.visible = tool === 'add_node';
    if (this.simState === 'collapsed' || this.simState === 'passed') {
      this.resetSimulation();
    }
    this._rebuildVisualBridge();
    this.onUpdate(this.getSummary());
  }

  resetSimulation() {
    this._clearPhysics();
    this.collapseGroup.clear();
    this.bridgeGroup.visible = true;
    this.truckGroup.visible = true;
    this.simState = 'idle';
    this.truckX = -7.6;
    this.warnTimer = 0;
    this.truckGroup.position.set(this.truckX, 0.12, 0);
    this.truckGroup.rotation.set(0, 0, 0);
    this._rebuildVisualBridge();
    this._solveAndColor(0); // Show preview static stresses at midspan
    this.onUpdate(this.getSummary());
  }

  runTest() {
    this.resetSimulation();
    this.editTool = 'view';
    this.gridGroup.visible = false;
    this.analysis = analyzeTrussBridge(this.truss, { truckWeightKN: this.truckWeightKN, truckCenterX: -5.5 });
    if (!this.analysis.stable) {
      soundEngine.crack();
      this._triggerPhysicsCollapse();
      this.onUpdate(this.getSummary());
      return;
    }
    soundEngine.loadTest();
    this.simState = 'running';
    this.truckX = -7.8;
    this.onUpdate(this.getSummary());
  }

  _clearBridgeVisuals() {
    this.bridgeGroup.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else if (!o.material.userData?.sharedMap) o.material.dispose();
      }
    });
    this.bridgeGroup.clear();
    this.nodeMeshes = [];
    this.memberMeshes = [];
    this.memberPairMap.clear();
  }

  _rebuildVisualBridge() {
    this._clearBridgeVisuals();
    const nodeMap = new Map(this.truss.nodes.map((n) => [n.id, n]));

    // Roadway deck slabs spanning deck nodes (bottom chord y <= 0.45)
    const deckNodes = this.truss.nodes
      .filter((n) => Math.abs(n.y) <= 0.45)
      .sort((a, b) => a.x - b.x);
    if (deckNodes.length >= 2) {
      const roadMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.12 });
      const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
      for (let i = 0; i < deckNodes.length - 1; i++) {
        const na = deckNodes[i];
        const nb = deckNodes[i + 1];
        const segLen = Math.hypot(nb.x - na.x, nb.y - na.y);
        if (segLen < 0.2) continue;
        const deck = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.08, 0.16, DECK_Z_HALF * 2.02), roadMat);
        deck.position.set((na.x + nb.x) / 2, (na.y + nb.y) / 2 + 0.04, 0);
        deck.receiveShadow = true;
        deck.castShadow = true;
        this.bridgeGroup.add(deck);
        // Yellow centerline dashes
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(segLen * 0.45, 0.02, 0.12), stripeMat);
        stripe.position.set((na.x + nb.x) / 2, (na.y + nb.y) / 2 + 0.13, 0);
        this.bridgeGroup.add(stripe);
      }
    }

    // Steel truss members (front +Z and mirrored back -Z + cross tie struts!)
    for (const m of this.truss.members) {
      const na = nodeMap.get(m.a);
      const nb = nodeMap.get(m.b);
      if (!na || !nb) continue;
      const dx = nb.x - na.x;
      const dy = nb.y - na.y;
      const L = Math.hypot(dx, dy);
      if (L < 0.08) continue;

      const mat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        emissive: 0x0f172a,
        emissiveIntensity: 0.18,
        metalness: 0.65,
        roughness: 0.32
      });
      const thick = m.areaM2 && m.areaM2 < 0.0012 ? 0.09 : 0.15;
      const geo = new THREE.BoxGeometry(L, thick, thick);
      const ang = Math.atan2(dy, dx);
      const mx = (na.x + nb.x) / 2;
      const my = (na.y + nb.y) / 2;

      const front = new THREE.Mesh(geo, mat);
      front.position.set(mx, my, DECK_Z_HALF);
      front.rotation.z = ang;
      front.castShadow = true;
      front.userData = { selectable: true, kind: 'truss_member', id: m.id };

      const back = new THREE.Mesh(geo, mat);
      back.position.set(mx, my, -DECK_Z_HALF);
      back.rotation.z = ang;
      back.castShadow = true;

      this.bridgeGroup.add(front, back);
      this.memberMeshes.push(front);
      this.memberPairMap.set(m.id, { front, back, mat, m, na, nb, L, ang, thick });
    }

    // Transverse steel cross-ties between front and back trusses at every node
    const crossGeo = new THREE.BoxGeometry(0.11, 0.11, DECK_Z_HALF * 2);
    const crossMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.35 });
    const pinGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.24, 12);
    pinGeo.rotateX(Math.PI / 2);

    const supMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.8, roughness: 0.25 });

    for (const nd of this.truss.nodes) {
      const cross = new THREE.Mesh(crossGeo, crossMat);
      cross.position.set(nd.x, nd.y, 0);
      this.bridgeGroup.add(cross);

      const isSelected = nd.id === this.pendingNodeId;
      const nMat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0xfacc15 : nd.support === 'pin' ? 0x38bdf8 : nd.support === 'roller' ? 0x2dd4bf : 0xe2e8f0,
        emissive: isSelected ? 0x854d0e : 0x0f172a,
        emissiveIntensity: isSelected ? 0.8 : 0.15,
        metalness: 0.78,
        roughness: 0.28
      });

      const nFront = new THREE.Mesh(pinGeo, nMat);
      nFront.position.set(nd.x, nd.y, DECK_Z_HALF);
      nFront.userData = { selectable: true, kind: 'truss_node', id: nd.id };
      const nBack = new THREE.Mesh(pinGeo, nMat);
      nBack.position.set(nd.x, nd.y, -DECK_Z_HALF);
      this.bridgeGroup.add(nFront, nBack);
      this.nodeMeshes.push(nFront);

      // Visual Pin triangle or Roller cylinders underneath supported nodes
      if (nd.support === 'pin') {
        const tri = new THREE.Shape();
        tri.moveTo(0, 0); tri.lineTo(-0.24, -0.34); tri.lineTo(0.24, -0.34); tri.closePath();
        const tGeo = new THREE.ExtrudeGeometry(tri, { depth: 0.34, bevelEnabled: false });
        tGeo.translate(0, 0, -0.17);
        for (const z of [-DECK_Z_HALF, DECK_Z_HALF]) {
          const w = new THREE.Mesh(tGeo, supMat);
          w.position.set(nd.x, nd.y, z);
          this.bridgeGroup.add(w);
        }
      } else if (nd.support === 'roller') {
        const rGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.32, 12);
        rGeo.rotateX(Math.PI / 2);
        for (const z of [-DECK_Z_HALF, DECK_Z_HALF]) {
          const r = new THREE.Mesh(rGeo, supMat);
          r.position.set(nd.x, nd.y - 0.15, z);
          this.bridgeGroup.add(r);
        }
      }
    }
  }

  _solveAndColor(truckCenterX) {
    this.analysis = analyzeTrussBridge(this.truss, {
      truckWeightKN: this.truckWeightKN,
      truckCenterX
    });
    if (!this.analysis.stable) return this.analysis;

    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.014);
    for (const mr of this.analysis.memberResults) {
      const entry = this.memberPairMap.get(mr.id);
      if (!entry) continue;
      const u = mr.utilization;
      if (mr.type === 'zero') {
        entry.mat.color.setHex(0x94a3b8);
        entry.mat.emissive.setHex(0x0f172a);
        entry.mat.emissiveIntensity = 0.15;
      } else if (mr.type === 'compression') {
        // Green for compression -> flashing lime/amber warning above 80%
        if (u >= 0.8) {
          entry.mat.color.setHex(pulse > 0.5 ? 0xfacc15 : 0x10b981);
          entry.mat.emissive.setHex(0x065f46);
          entry.mat.emissiveIntensity = 0.55 + 0.65 * pulse;
        } else {
          entry.mat.color.setHex(0x10b981);
          entry.mat.emissive.setHex(0x064e3b);
          entry.mat.emissiveIntensity = 0.15 + u * 0.45;
        }
      } else {
        // Red for tension -> flashing crimson/yellow warning above 80%
        if (u >= 0.8) {
          entry.mat.color.setHex(pulse > 0.5 ? 0xfacc15 : 0xef4444);
          entry.mat.emissive.setHex(0x7f1d1d);
          entry.mat.emissiveIntensity = 0.6 + 0.7 * pulse;
        } else {
          entry.mat.color.setHex(0xef4444);
          entry.mat.emissive.setHex(0x7f1d1d);
          entry.mat.emissiveIntensity = 0.15 + u * 0.45;
        }
      }
    }
    return this.analysis;
  }

  _clearPhysics() {
    if (this.world) {
      for (const item of this.physicsBodies) {
        this.world.removeBody(item.body);
      }
      this.world = null;
    }
    this.physicsBodies = [];
    this.physicsAcc = 0;
  }

  _triggerPhysicsCollapse() {
    this.simState = 'collapsed';
    this.bridgeGroup.visible = false;
    this.truckGroup.visible = false;
    this.collapseGroup.clear();
    this._clearPhysics();

    // Initialize fresh cannon-es rigid-body world (threejs-physics fixed timestep!)
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    world.allowSleep = true;
    world.broadphase = new CANNON.SAPBroadphase(world);
    this.world = world;

    const addStaticBox = (w, h, d, x, y, z) => {
      const body = new CANNON.Body({
        type: CANNON.Body.STATIC,
        shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)),
        position: new CANNON.Vec3(x, y, z)
      });
      world.addBody(body);
    };

    // Static canyon colliders matching visual environment
    addStaticBox(10.5, 5.2, 16, -11.4, -2.75, 0);
    addStaticBox(10.5, 5.2, 16, 11.4, -2.75, 0);
    addStaticBox(0.9, 1.35, 3.6, -6.15, -0.82, 0);
    addStaticBox(0.9, 1.35, 3.6, 6.15, -0.82, 0);
    addStaticBox(36, 0.5, 22, 0, VALLEY_Y - 0.35, 0);

    const failedSet = new Set(this.analysis?.failedMemberIds || []);

    // Spawn falling dynamic steel members (front + back)
    for (const entry of this.memberPairMap.values()) {
      const isFailed = failedSet.has(entry.m.id);
      const color = isFailed ? 0xfacc15 : entry.mat.color.getHex();
      const dMat = new THREE.MeshStandardMaterial({
        color,
        emissive: isFailed ? 0xb91c1c : 0x1e293b,
        emissiveIntensity: isFailed ? 0.65 : 0.15,
        metalness: 0.68,
        roughness: 0.34
      });
      const mGeo = new THREE.BoxGeometry(entry.L, entry.thick, entry.thick);
      const mx = (entry.na.x + entry.nb.x) / 2;
      const my = (entry.na.y + entry.nb.y) / 2;

      for (const z of [-DECK_Z_HALF, DECK_Z_HALF]) {
        const mesh = new THREE.Mesh(mGeo, dMat);
        mesh.castShadow = true;
        this.collapseGroup.add(mesh);

        const body = new CANNON.Body({
          mass: 18,
          shape: new CANNON.Box(new CANNON.Vec3(entry.L / 2, entry.thick / 2, entry.thick / 2)),
          position: new CANNON.Vec3(mx, my, z),
          angularDamping: 0.25,
          linearDamping: 0.08
        });
        body.quaternion.setFromEuler(0, 0, entry.ang);
        // Kick outward slightly if near failed zone so collapse looks explosive & natural!
        const kick = isFailed ? 1.8 : 0.5;
        body.velocity.set((Math.random() - 0.5) * kick, isFailed ? 1.2 : -0.4, (Math.random() - 0.5) * 0.9);
        body.angularVelocity.set((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 2.2);
        world.addBody(body);
        this.physicsBodies.push({ body, mesh });
      }
    }

    // Spawn falling roadway deck planks
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
    for (let x = -4.5; x <= 4.5; x += 3.0) {
      const pGeo = new THREE.BoxGeometry(2.85, 0.16, DECK_Z_HALF * 1.9);
      const pMesh = new THREE.Mesh(pGeo, deckMat);
      pMesh.castShadow = true;
      this.collapseGroup.add(pMesh);
      const body = new CANNON.Body({
        mass: 35,
        shape: new CANNON.Box(new CANNON.Vec3(1.425, 0.08, DECK_Z_HALF * 0.95)),
        position: new CANNON.Vec3(x, 0.04, 0)
      });
      body.velocity.set(0, -0.5, (Math.random() - 0.5) * 0.3);
      body.angularVelocity.set(0.2, 0.1, (x < 0 ? -0.9 : 0.9));
      world.addBody(body);
      this.physicsBodies.push({ body, mesh: pMesh });
    }

    // Spawn tumbling dynamic truck body!
    const tMesh = this.truckGroup.clone(true);
    tMesh.visible = true;
    tMesh.position.set(0, 0, 0);
    // Offset child visuals slightly so center of mass matches chassis box
    const tWrap = new THREE.Group();
    tWrap.add(tMesh);
    tMesh.position.set(0, -0.65, 0);
    this.collapseGroup.add(tWrap);

    const truckBody = new CANNON.Body({
      mass: 85,
      shape: new CANNON.Box(new CANNON.Vec3(1.65, 0.68, 0.72)),
      position: new CANNON.Vec3(this.truckX, 0.85, 0),
      angularDamping: 0.2
    });
    truckBody.velocity.set(1.6, 0.3, 0.15);
    truckBody.angularVelocity.set(0.18, 0.08, -0.75);
    world.addBody(truckBody);
    this.physicsBodies.push({ body: truckBody, mesh: tWrap });

    soundEngine.crack();
    this.onUpdate(this.getSummary());
  }

  handleTap(raycaster) {
    if (this.simState === 'running' || this.simState === 'warning') return false;

    if (this.editTool === 'add_node') {
      const hits = raycaster.intersectObject(this.gridPlane, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const gx = Math.round(Math.max(-6, Math.min(6, pt.x)) * 2) / 2;
        const gy = Math.round(Math.max(0, Math.min(4.5, pt.y)) * 2) / 2;
        const exists = this.truss.nodes.some((n) => Math.hypot(n.x - gx, n.y - gy) < 0.35);
        if (!exists) {
          this.truss.nodes.push({ id: `N${this.nextNodeNum++}`, x: gx, y: gy, support: 'none' });
          soundEngine.tick();
          this._rebuildVisualBridge();
          this._solveAndColor(0);
          this.onUpdate(this.getSummary());
          return true;
        }
      }
      return false;
    }

    if (this.editTool === 'add_member') {
      const hits = raycaster.intersectObjects(this.nodeMeshes, false);
      if (hits.length > 0) {
        const clickedId = hits[0].object.userData.id;
        soundEngine.tick();
        if (!this.pendingNodeId) {
          this.pendingNodeId = clickedId;
        } else if (this.pendingNodeId !== clickedId) {
          const dup = this.truss.members.some(
            (m) =>
              (m.a === this.pendingNodeId && m.b === clickedId) ||
              (m.b === this.pendingNodeId && m.a === clickedId)
          );
          if (!dup) {
            this.truss.members.push({ id: `M${this.nextMemberNum++}`, a: this.pendingNodeId, b: clickedId });
          }
          this.pendingNodeId = null;
        } else {
          this.pendingNodeId = null;
        }
        this._rebuildVisualBridge();
        this._solveAndColor(0);
        this.onUpdate(this.getSummary());
        return true;
      }
      return false;
    }

    if (this.editTool === 'delete') {
      const mHits = raycaster.intersectObjects(this.memberMeshes, false);
      if (mHits.length > 0) {
        const id = mHits[0].object.userData.id;
        this.truss.members = this.truss.members.filter((m) => m.id !== id);
        soundEngine.tick();
        this._rebuildVisualBridge();
        this._solveAndColor(0);
        this.onUpdate(this.getSummary());
        return true;
      }
      const nHits = raycaster.intersectObjects(this.nodeMeshes, false);
      if (nHits.length > 0) {
        const id = nHits[0].object.userData.id;
        this.truss.nodes = this.truss.nodes.filter((n) => n.id !== id);
        this.truss.members = this.truss.members.filter((m) => m.a !== id && m.b !== id);
        soundEngine.tick();
        this._rebuildVisualBridge();
        this._solveAndColor(0);
        this.onUpdate(this.getSummary());
        return true;
      }
      return false;
    }

    if (this.editTool === 'support') {
      const nHits = raycaster.intersectObjects(this.nodeMeshes, false);
      if (nHits.length > 0) {
        const id = nHits[0].object.userData.id;
        const nd = this.truss.nodes.find((n) => n.id === id);
        if (nd) {
          nd.support = nd.support === 'none' ? 'pin' : nd.support === 'pin' ? 'roller' : 'none';
          soundEngine.tick();
          this._rebuildVisualBridge();
          this._solveAndColor(0);
          this.onUpdate(this.getSummary());
          return true;
        }
      }
      return false;
    }

    // View/Inspect mode: pick member force tooltip
    const mHits = raycaster.intersectObjects(this.memberMeshes, false);
    if (mHits.length > 0) {
      const id = mHits[0].object.userData.id;
      const mr = this.analysis?.memberResults?.find((r) => r.id === id);
      if (mr) {
        const lbl = mr.type === 'compression' ? 'ضغط (Compression)' : mr.type === 'tension' ? 'شد (Tension)' : 'صفر';
        this.onSelect({
          title: `عنصر فولاذي ${id} — ${lbl}`,
          detail: `القوة: ${Math.abs(mr.forceKN).toFixed(1)} kN | الإجهاد: ${Math.abs(mr.stressMPa).toFixed(0)} MPa | الاستغلال: ${(mr.utilization * 100).toFixed(0)}%`
        });
        return true;
      }
    }
    this.onSelect(null);
    return false;
  }

  update(dt, now) {
    // Subtle canyon river sheen
    if (this.riverMesh) {
      this.riverMesh.material.emissiveIntensity = 0.22 + 0.08 * Math.sin(now * 0.002);
    }

    if (this.simState === 'running') {
      const speed = 2.6;
      this.truckX += speed * dt;
      this.truckGroup.position.x = this.truckX;
      for (const w of this.wheelMeshes) w.rotation.z -= (speed * dt) / 0.32;

      const res = this._solveAndColor(this.truckX);
      if (!res.stable || !res.allSafe) {
        this.simState = 'warning';
        this.warnTimer = 0.42;
        this.onUpdate(this.getSummary());
      } else if (this.truckX >= 7.8) {
        this.simState = 'passed';
        soundEngine.pass();
        this.onUpdate(this.getSummary());
      }
    } else if (this.simState === 'warning') {
      this.warnTimer -= dt;
      this._solveAndColor(this.truckX); // pulse failed member colors!
      if (this.warnTimer <= 0) {
        this._triggerPhysicsCollapse();
      }
    } else if (this.simState === 'collapsed' && this.world) {
      // Fixed-timestep physics loop (threejs-physics skill compliance!)
      this.physicsAcc = Math.min(0.1, this.physicsAcc + dt);
      let substeps = 0;
      while (this.physicsAcc >= FIXED_DT && substeps < MAX_SUBSTEPS) {
        this.world.step(FIXED_DT);
        this.physicsAcc -= FIXED_DT;
        substeps++;
      }
      for (const item of this.physicsBodies) {
        item.mesh.position.set(item.body.position.x, item.body.position.y, item.body.position.z);
        item.mesh.quaternion.set(
          item.body.quaternion.x,
          item.body.quaternion.y,
          item.body.quaternion.z,
          item.body.quaternion.w
        );
      }
    }
  }

  getSummary() {
    return {
      simState: this.simState,
      editTool: this.editTool,
      truckWeightKN: this.truckWeightKN,
      nodeCount: this.truss.nodes.length,
      memberCount: this.truss.members.length,
      stable: this.analysis?.stable ?? true,
      reason: this.analysis?.reason ?? null,
      maxUtilPct: this.analysis ? Math.round(this.analysis.maxUtil * 100) : 0,
      maxDeflMm: this.analysis?.maxDeflMm ?? 0,
      failedCount: this.analysis?.failedMemberIds?.length ?? 0,
      allSafe: this.analysis?.allSafe ?? true
    };
  }

  dispose() {
    this._clearPhysics();
    this._clearBridgeVisuals();
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m.userData?.sharedMap) {
            if (m.map && !m.userData?.sharedMap) m.map.dispose();
            m.dispose();
          }
        }
      }
    });
  }
}
