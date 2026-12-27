import * as THREE from 'three';

/**
 * Procedural PBR CanvasTexture generator (100% free, zero external network assets).
 * Sets SRGBColorSpace on color/albedo maps and leaves data maps (bump/roughness) linear.
 */
export function createLabTextures() {
  // 1. Concrete albedo + aggregate speckle
  const concCanvas = document.createElement('canvas');
  concCanvas.width = 512;
  concCanvas.height = 512;
  const cCtx = concCanvas.getContext('2d');
  cCtx.fillStyle = '#aeb7c2';
  cCtx.fillRect(0, 0, 512, 512);

  // Subtle formwork banding
  for (let y = 0; y < 512; y += 64) {
    cCtx.fillStyle = y % 128 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    cCtx.fillRect(0, y, 512, 64);
  }
  // Fine aggregate speckles (deterministic pseudo-random)
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 0.6 + rand() * 2.2;
    const v = 135 + Math.floor(rand() * 75);
    cCtx.fillStyle = `rgba(${v},${v + 4},${v + 8},0.22)`;
    cCtx.fillRect(x, y, r, r);
  }
  // Tiny pores
  for (let i = 0; i < 600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    cCtx.fillStyle = 'rgba(40,50,62,0.18)';
    cCtx.beginPath();
    cCtx.arc(x, y, 0.7 + rand() * 1.4, 0, Math.PI * 2);
    cCtx.fill();
  }

  const concreteColor = new THREE.CanvasTexture(concCanvas);
  concreteColor.colorSpace = THREE.SRGBColorSpace;
  concreteColor.wrapS = THREE.RepeatWrapping;
  concreteColor.wrapT = THREE.RepeatWrapping;
  concreteColor.repeat.set(3, 1);

  const concreteBump = new THREE.CanvasTexture(concCanvas);
  concreteBump.wrapS = THREE.RepeatWrapping;
  concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.repeat.set(3, 1);

  // 2. Ribbed rebar bump texture (diagonal deformations)
  const ribCanvas = document.createElement('canvas');
  ribCanvas.width = 256;
  ribCanvas.height = 256;
  const rCtx = ribCanvas.getContext('2d');
  rCtx.fillStyle = '#555';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.strokeStyle = '#efefef';
  rCtx.lineWidth = 10;
  for (let y = -256; y < 512; y += 28) {
    rCtx.beginPath();
    rCtx.moveTo(0, y);
    rCtx.lineTo(128, y + 20);
    rCtx.lineTo(256, y);
    rCtx.stroke();
  }
  const rebarBump = new THREE.CanvasTexture(ribCanvas);
  rebarBump.wrapS = THREE.RepeatWrapping;
  rebarBump.wrapT = THREE.RepeatWrapping;
  rebarBump.repeat.set(1, 24);

  // 3. Engineering Blueprint Lab Floor Grid
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 512;
  floorCanvas.height = 512;
  const fCtx = floorCanvas.getContext('2d');
  fCtx.fillStyle = '#0d1524';
  fCtx.fillRect(0, 0, 512, 512);

  // Minor grid (0.25m lines)
  fCtx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  fCtx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += 64) {
    fCtx.beginPath();
    fCtx.moveTo(i, 0);
    fCtx.lineTo(i, 512);
    fCtx.stroke();
    fCtx.beginPath();
    fCtx.moveTo(0, i);
    fCtx.lineTo(512, i);
    fCtx.stroke();
  }
  // Major grid (1m lines)
  fCtx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  fCtx.lineWidth = 2.5;
  fCtx.strokeRect(0, 0, 512, 512);
  fCtx.beginPath();
  fCtx.moveTo(256, 0);
  fCtx.lineTo(256, 512);
  fCtx.moveTo(0, 256);
  fCtx.lineTo(512, 256);
  fCtx.stroke();

  const floorGrid = new THREE.CanvasTexture(floorCanvas);
  floorGrid.colorSpace = THREE.SRGBColorSpace;
  floorGrid.wrapS = THREE.RepeatWrapping;
  floorGrid.wrapT = THREE.RepeatWrapping;
  floorGrid.repeat.set(16, 16);
  floorGrid.anisotropy = 4;

  // 4. Hatched fixed-wall concrete texture (brightened so MeshStandardMaterial color stays visible)
  const hatchCanvas = document.createElement('canvas');
  hatchCanvas.width = 256;
  hatchCanvas.height = 256;
  const hCtx = hatchCanvas.getContext('2d');
  hCtx.fillStyle = '#5c6f87';
  hCtx.fillRect(0, 0, 256, 256);
  hCtx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  hCtx.lineWidth = 8;
  for (let i = -256; i < 512; i += 32) {
    hCtx.beginPath();
    hCtx.moveTo(i, 0);
    hCtx.lineTo(i + 256, 256);
    hCtx.stroke();
  }
  const hatchColor = new THREE.CanvasTexture(hatchCanvas);
  hatchColor.colorSpace = THREE.SRGBColorSpace;
  hatchColor.wrapS = THREE.RepeatWrapping;
  hatchColor.wrapT = THREE.RepeatWrapping;
  hatchColor.repeat.set(2, 2);

  return {
    concreteColor,
    concreteBump,
    rebarBump,
    floorGrid,
    hatchColor,
    dispose() {
      concreteColor.dispose();
      concreteBump.dispose();
      rebarBump.dispose();
      floorGrid.dispose();
      hatchColor.dispose();
    }
  };
}

/**
 * Create a crisp floating canvas sprite label (for dimensions / force badges / crack notes).
 */
export function makeTextSprite(text, {
  bg = 'rgba(11, 18, 32, 0.88)',
  border = 'rgba(56, 189, 248, 0.55)',
  color = '#f1f5f9',
  fontSize = 34,
  scale = 0.0042
} = {}) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, Segoe UI, Tahoma, sans-serif`;
  const metrics = ctx.measureText(text);
  const padX = 28;
  const padY = 16;
  canvas.width = Math.max(128, Math.ceil(metrics.width + padX * 2));
  canvas.height = Math.ceil(fontSize + padY * 2);

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  roundRect(ctx, 4, 4, canvas.width - 8, canvas.height - 8, 16);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 ${fontSize}px system-ui, -apple-system, Segoe UI, Tahoma, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
