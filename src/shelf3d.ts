import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';

export interface ShelfItemMeta {
  id: string;
  kind: 'album' | 'book';
  title: string;
  note: string;
  excerpt: string;
  tracks: string[];
  imgEl: HTMLImageElement | null;
}

const DISC = {
  radius: 1.0,
  hole: 0.136,
  hub: 0.235,
  thickness: 0.018,
  edgeBleed: 0.018,
  hubMatrixWidth: 0.38,
};

const BOOK = {
  width: 1.3,
  height: 1.95,
  depth: 0.13,
};

const LAYOUT = {
  fov: 34.6,
  camDist: 4.7,
  rotX: -31.5,
  rotY: -31,
  hoverTilt: 0.045,
  flowLean: 0.055,
  flowLeanMax: 0.28,
  flowBank: 0.3,
  flowDip: 0.015,
  flowDipMax: 0.085,
};

const degToRad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function createStudioEnvironment(renderer: THREE.WebGLRenderer, isDim: boolean): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(isDim ? 0x050909 : 0x3b4242);

  const addPanel = (
    color: number,
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Balanced studio environment: crisp metallic & rim reflections without blinding front glare
  addPanel(isDim ? 0xcad8d6 : 0xe4e7e5, 14, 1.2, [0, 7.2, -1.5]);
  addPanel(isDim ? 0xa9bab7 : 0xf2eee5, 7.5, 2.4, [6.2, 4.2, 2.0]);
  addPanel(isDim ? 0x5ca49d : 0xc6dff5, 6.5, 3.8, [-6.8, 1.5, 2.4]);
  addPanel(isDim ? 0x4fb3bf : 0x6cb5ff, 13, 1.8, [0, 2.8, -6.5]);
  addPanel(isDim ? 0x0f1919 : 0x7e8380, 18, 9, [0, -5.8, 1.2]);
  // Negative-fill flags for rich contrast on silver hub and iridescent back
  addPanel(0x040707, 16, 4.8, [0, 0.2, 6.8]);
  addPanel(0x060a0a, 5, 10, [6.8, -1.2, 0.5]);
  addPanel(0x060a0a, 5, 10, [-6.8, -1.5, -1.2]);

  const rt = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return rt.texture;
}

function createDiscProceduralMaps() {
  // 1. Subtle silkscreen print roughness map for the front of the disc
  const frCanvas = document.createElement('canvas');
  frCanvas.width = 512;
  frCanvas.height = 512;
  const fctx = frCanvas.getContext('2d')!;
  fctx.fillStyle = '#9e9e9e';
  fctx.fillRect(0, 0, 512, 512);
  const fImg = fctx.getImageData(0, 0, 512, 512);
  for (let i = 0; i < fImg.data.length; i += 4) {
    const px = (i / 4) % 512;
    const py = Math.floor(i / 4 / 512);
    const dx = px - 256;
    const dy = py - 256;
    const r = Math.hypot(dx, dy);
    const ring = Math.sin(r * 0.9) * 5;
    const grain = (Math.random() - 0.5) * 18;
    const v = clamp(Math.round(150 + ring + grain), 105, 198);
    fImg.data[i] = v;
    fImg.data[i + 1] = v;
    fImg.data[i + 2] = v;
    fImg.data[i + 3] = 255;
  }
  fctx.putImageData(fImg, 0, 0);
  const frontRough = new THREE.CanvasTexture(frCanvas);
  frontRough.needsUpdate = true;

  // 2. Optical diffraction back normal + radial roughness maps
  const bnCanvas = document.createElement('canvas');
  bnCanvas.width = 512;
  bnCanvas.height = 512;
  const bnCtx = bnCanvas.getContext('2d')!;
  const bnImg = bnCtx.createImageData(512, 512);

  const silverCanvas = document.createElement('canvas');
  silverCanvas.width = silverCanvas.height = 512;
  const silver = silverCanvas.getContext('2d')!;
  const spectrum = silver.createConicGradient(-.38, 256, 256);
  for (let side=0;side<2;side++) {
    const colors = ['#8a93a0','#c0c2cb','#d3e9fe','#adede1','#fffad9','#ffd2e2','#afaacb','#f9faff','#8a93a0'];
    colors.forEach((color,i) => spectrum.addColorStop((side+i/(colors.length-1))/2,color));
  }
  silver.fillStyle = spectrum;
  silver.fillRect(0,0,512,512);
  const silverTex = new THREE.CanvasTexture(silverCanvas);
  silverTex.colorSpace = THREE.SRGBColorSpace;

  const brCanvas = document.createElement('canvas');
  brCanvas.width = 512;
  brCanvas.height = 512;
  const brCtx = brCanvas.getContext('2d')!;
  const brImg = brCtx.createImageData(512, 512);

  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const idx = (y * 512 + x) * 4;
      const dx = x - 256;
      const dy = y - 256;
      const r = Math.hypot(dx, dy) + 1e-4;
      const a = Math.atan2(dy, dx);
      // Radial diffraction fan + fine concentric optical tracks
      const fan = Math.sin(a * 6) * 0.45 + Math.cos(a * 14 + r * 0.03) * 0.25;
      const tracks = Math.sin(r * 2.1) * 0.35;
      const nx = (dx / r) * tracks * 0.28 - (dy / r) * fan * 0.22;
      const ny = (dy / r) * tracks * 0.28 + (dx / r) * fan * 0.22;
      bnImg.data[idx] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      bnImg.data[idx + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      bnImg.data[idx + 2] = 248;
      bnImg.data[idx + 3] = 255;

      const roughVal = clamp(
        Math.round(52 + Math.abs(Math.sin(a * 2 + 0.4)) * 34 + Math.sin(r * 1.4) * 8),
        28,
        118
      );
      brImg.data[idx] = roughVal;
      brImg.data[idx + 1] = roughVal;
      brImg.data[idx + 2] = roughVal;
      brImg.data[idx + 3] = 255;
    }
  }
  bnCtx.putImageData(bnImg, 0, 0);
  brCtx.putImageData(brImg, 0, 0);

  const backNormal = new THREE.CanvasTexture(bnCanvas);
  backNormal.needsUpdate = true;
  const backRough = new THREE.CanvasTexture(brCanvas);
  backRough.needsUpdate = true;

  // 3. Soft radial drop shadow texture
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 256;
  shCanvas.height = 256;
  const sctx = shCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(6, 12, 12, 0.34)');
  grad.addColorStop(0.45, 'rgba(6, 12, 12, 0.14)');
  grad.addColorStop(1, 'rgba(6, 12, 12, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 256, 256);
  const shadowTex = new THREE.CanvasTexture(shCanvas);
  shadowTex.needsUpdate = true;

  return { frontRough, backNormal, backRough, shadowTex, silverTex };
}

function createLatheSmooth(points: THREE.Vector2[], segments: number): THREE.LatheGeometry {
  const geo = new THREE.LatheGeometry(points, segments);
  geo.computeVertexNormals();
  const normals = geo.getAttribute('normal');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < points.length; i++) {
    const seam = segments * points.length + i;
    a.fromBufferAttribute(normals, i).add(b.fromBufferAttribute(normals, seam)).normalize();
    normals.setXYZ(i, a.x, a.y, a.z);
    normals.setXYZ(seam, a.x, a.y, a.z);
  }
  normals.needsUpdate = true;
  return geo;
}

function createHubRingLathe(
  rInner: number,
  rOuter: number,
  thickness: number,
  ripple: number,
  segments: number
): THREE.LatheGeometry {
  const half = thickness / 2;
  const inner = Math.max(0.002, rInner);
  const span = Math.max(1e-4, rOuter - inner);
  const sample = (step: number): [number, number] => {
    const t = step / 5;
    return [inner + span * t, half * (1 - ripple) + half * ripple * (0.6 + 0.4 * Math.cos(t * Math.PI * 3))];
  };
  const pts: THREE.Vector2[] = [new THREE.Vector2(inner, -half), new THREE.Vector2(inner, half)];
  for (let s = 0; s <= 5; s++) {
    const [x, y] = sample(s);
    pts.push(new THREE.Vector2(x, y));
  }
  pts.push(new THREE.Vector2(rOuter, half * 0.92), new THREE.Vector2(rOuter, -half * 0.92));
  for (let s = 5; s >= 0; s--) {
    const [x, y] = sample(s);
    pts.push(new THREE.Vector2(x, -y));
  }
  return createLatheSmooth(pts, segments);
}

function createDiscGeometries() {
  const outerPrint = DISC.radius - DISC.edgeBleed;
  const makeFace = () => {
    const g = new THREE.RingGeometry(DISC.hub, outerPrint, 180, 1);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) / DISC.radius) * 0.5 + 0.5, (pos.getY(i) / DISC.radius) * 0.5 + 0.5);
    }
    uv.needsUpdate = true;
    return g;
  };

  const halfT = DISC.thickness / 2;
  const bevel = Math.min(DISC.thickness * 0.45, 0.006);
  const edge = createLatheSmooth(
    [
      new THREE.Vector2(outerPrint, halfT),
      new THREE.Vector2(DISC.radius - bevel, halfT),
      new THREE.Vector2(DISC.radius, halfT - bevel),
      new THREE.Vector2(DISC.radius, -halfT + bevel),
      new THREE.Vector2(DISC.radius - bevel, -halfT),
      new THREE.Vector2(outerPrint, -halfT),
    ],
    180
  );

  const hubSpan = DISC.hub - DISC.hole;
  const frostOuter = DISC.hole + hubSpan * 0.34;
  const matrixOuter = frostOuter + hubSpan * DISC.hubMatrixWidth;
  const hubThick = DISC.thickness * 1.04;

  const hub = createHubRingLathe(matrixOuter, DISC.hub, hubThick, 0.22, 128);
  const matrix = createHubRingLathe(frostOuter, matrixOuter, hubThick * 0.88, 0.12, 96);
  const frost = createHubRingLathe(DISC.hole, frostOuter, hubThick * 0.96, 0.38, 96);
  const pick = new THREE.CircleGeometry(DISC.radius, 32);

  return { front: makeFace(), back: makeFace(), edge, hub, matrix, frost, pick };
}

function createBookPageTexture(isDim: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isDim ? '#2b3434' : '#eae6dc';
  ctx.fillRect(0, 0, 128, 512);
  for (let x = 0; x < 128; x += 3) {
    ctx.fillStyle =
      x % 6 === 0
        ? isDim
          ? 'rgba(0,0,0,0.28)'
          : 'rgba(60,55,45,0.12)'
        : isDim
          ? 'rgba(255,255,255,0.05)'
          : 'rgba(255,255,255,0.35)';
    ctx.fillRect(x, 0, 1.5, 512);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawCoverToCanvas(
  canvas: HTMLCanvasElement,
  imgEl: HTMLImageElement | null,
  item: ShelfItemMeta
) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#141a1a';
  ctx.fillRect(0, 0, w, h);

  if (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
    const iw = imgEl.naturalWidth;
    const ih = imgEl.naturalHeight;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(imgEl, (w - dw) / 2, (h - dh) / 2, dw, dh);
    // Tiny catalogue imprint running around the printed rim.
    if (item.kind === 'album') {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.font = '500 10px "Helvetica Neue", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 3;
      for (const [angle, text] of [[0, 'EASON  /  PERSONAL ARCHIVE'], [Math.PI, item.title + '   •   ' + item.note]] as const) {
        const letters = Array.from(text.toUpperCase());
        ctx.save();
        ctx.rotate(angle - (letters.length - 1) * .012);
        for (const letter of letters) {
          ctx.fillText(letter, 0, -w * .467);
          ctx.rotate(.024);
        }
        ctx.restore();
      }
      ctx.restore();
    }
    // Subtle book spine crease highlight on left edge for books
    if (item.kind === 'book') {
      const grad = ctx.createLinearGradient(0, 0, w * 0.075, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.32)');
      grad.addColorStop(0.24, 'rgba(255,255,255,0.22)');
      grad.addColorStop(0.45, 'rgba(0,0,0,0.18)');
      grad.addColorStop(0.7, 'rgba(255,255,255,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w * 0.075, h);
    }
    return;
  }

  // Fallback editorial cover
  ctx.fillStyle = '#deddda';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#152b2b';
  ctx.font = `italic 600 ${Math.round(w * 0.075)}px "Times New Roman", "Songti SC", serif`;
  ctx.fillText(item.title, w * 0.1, h * 0.35, w * 0.8);
  ctx.font = `${Math.round(w * 0.036)}px "Helvetica Neue", "PingFang SC", sans-serif`;
  ctx.globalAlpha = 0.7;
  ctx.fillText(item.note, w * 0.1, h * 0.45, w * 0.8);
  ctx.globalAlpha = 1;
}

function createBookBackTexture(item: ShelfItemMeta, isDim: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 1152;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isDim ? '#1b2626' : '#e3e1dc';
  ctx.fillRect(0, 0, c.width, c.height);

  // Fine paper border
  ctx.strokeStyle = isDim ? 'rgba(217,222,218,0.18)' : 'rgba(21,43,43,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, c.width - 84, c.height - 84);

  const ink = isDim ? '#dce2de' : '#152b2b';
  ctx.fillStyle = ink;
  ctx.font = '24px "Courier New", monospace';
  ctx.globalAlpha = 0.62;
  ctx.fillText('EA–001 · EDITION BACK', 84, 126);

  ctx.globalAlpha = 1;
  ctx.font = 'italic 600 62px "Times New Roman", "Songti SC", serif';
  ctx.fillText(item.title, 84, 224, c.width - 168);

  ctx.font = '28px "Helvetica Neue", "PingFang SC", sans-serif';
  ctx.globalAlpha = 0.72;
  ctx.fillText(item.note, 84, 280, c.width - 168);

  // Rule
  ctx.globalAlpha = 0.25;
  ctx.fillRect(84, 326, c.width - 168, 2);

  // Wrapped quote
  ctx.globalAlpha = 0.9;
  ctx.font = 'italic 34px "Times New Roman", "Songti SC", serif';
  const text = item.excerpt ? `“${item.excerpt}”` : 'Eason Personal Archive';
  const maxW = c.width - 168;
  let line = '';
  let y = 415;
  for (const ch of text) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, 84, y);
      line = ch;
      y += 58;
      if (y > 880) break;
    } else {
      line = test;
    }
  }
  if (line && y <= 880) ctx.fillText(line, 84, y);

  // Barcode at bottom right
  ctx.globalAlpha = 0.72;
  const bars = [2, 4, 2, 1, 5, 2, 3, 1, 4, 2, 2, 5, 1, 3, 2, 4, 2, 1, 3, 2];
  let bx = c.width - 260;
  for (let i = 0; i < bars.length; i++) {
    const bw = bars[i] * 3;
    if (i % 2 === 0) ctx.fillRect(bx, c.height - 170, bw, 68);
    bx += bw + 4;
  }
  ctx.font = '22px "Courier New", monospace';
  ctx.fillText('PERSONAL ARCHIVE', 84, c.height - 116);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBookSpineTexture(item: ShelfItemMeta, isDim: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isDim ? '#1e3030' : '#254242';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.save();
  ctx.translate(64, 512);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#e7e9e4';
  ctx.font = 'italic 600 34px "Times New Roman", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(item.title, 0, 0, 760);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface ShelfEntry {
  meta: ShelfItemMeta;
  group: THREE.Group;
  spin: THREE.Group;
  pickMesh: THREE.Mesh;
  shadow: THREE.Mesh;
  frontMat?: THREE.MeshPhysicalMaterial;
  bookBackMat?: THREE.MeshPhysicalMaterial;
  bookPageMat?: THREE.MeshStandardMaterial;
  bookSpineMat?: THREE.MeshStandardMaterial;
  coverTex: THREE.CanvasTexture;
  hover: number;
  spinX: number;
  spinY: number;
  targetSpinY: number;
  fresh: boolean;
}

export interface Shelf3DController {
  setFilter(filter: 'all' | 'album' | 'book', focusId?: string): void;
  setActive(active: boolean): void;
  step(dir: number): void;
  goToIndex(idx: number): void;
  syncToId(id: string): void;
  toggleFlip(): boolean;
  unflip(): boolean;
  isFlipped(): boolean;
  getCurrent(): ShelfItemMeta | null;
  openCurrent(): void;
  resize(): void;
  updateTheme(isDim: boolean): void;
}

export function mountShelf3D(
  canvas: HTMLCanvasElement,
  items: ShelfItemMeta[],
  callbacks: {
    onActiveChange: (item: ShelfItemMeta, index: number, total: number) => void;
    onFlipChange: (flipped: boolean) => void;
    onListChange: (list: ShelfItemMeta[]) => void;
    onOpen: (id: string) => void;
  },
  initialFilter: 'all' | 'album' | 'book'
): Shelf3DController | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  RectAreaLightUniformsLib.init();
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const isDimNow = () => document.documentElement.dataset.theme === 'dim';
  let dim = isDimNow();
  renderer.toneMappingExposure = dim ? 0.96 : 1.02;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(dim ? 0x17191a : 0xf4f4f4, 10, 18);
  let envTex = createStudioEnvironment(renderer, dim);
  scene.environment = envTex;
  scene.environmentIntensity = dim ? 1.15 : 1.25;

  const camera = new THREE.PerspectiveCamera(LAYOUT.fov, 1, 0.1, 100);
  camera.position.set(0, 0, LAYOUT.camDist);
  camera.lookAt(0, 0, 0);

  // Soft studio lighting without harsh specular glare across the front artwork
  const ambient = new THREE.AmbientLight(0xffffff, dim ? 0.52 : 0.68);
  const keyLight = new THREE.DirectionalLight(0xfffaf0, dim ? 0.55 : 0.62);
  keyLight.position.set(3.5, 4.5, 6.5);
  const fillLight = new THREE.DirectionalLight(0xe4f0ff, dim ? 0.28 : 0.34);
  fillLight.position.set(-5.5, -1.5, 4.5);
  const rimLight = new THREE.DirectionalLight(0x58a8ff, dim ? 1.05 : 0.9);
  rimLight.position.set(0, 3.2, -6);
  const topStrip = new THREE.RectAreaLight(0xffffff, dim ? 0.8 : 0.95, 7.5, 0.45);
  topStrip.position.set(0, 4.8, -2.2);
  topStrip.lookAt(0, 0, 0);
  scene.add(ambient, keyLight, fillLight, rimLight, topStrip);

  const row = new THREE.Group();
  scene.add(row);

  const discGeos = createDiscGeometries();
  const maps = createDiscProceduralMaps();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // Shared physical disc materials (crystal-clear polycarbonate hub + shimmering iridescent optical back)
  const discBackMat = new THREE.MeshPhysicalMaterial({
    map: maps.silverTex,
    emissiveMap: maps.silverTex,
    emissive: 0xffffff,
    emissiveIntensity: .25,
    roughness: 0.28,
    metalness: .66,
    roughnessMap: maps.backRough,
    clearcoat: 0.45,
    clearcoatRoughness: 0.05,
    iridescence: 1.0,
    iridescenceIOR: 1.88,
    iridescenceThicknessRange: [150, 920],
    normalMap: maps.backNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMapIntensity: 1.9,
  });

  const discEdgeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#d9dfe3'),
    roughness: 0.06,
    metalness: 0.68,
    clearcoat: 0.95,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.9,
    side: THREE.DoubleSide,
  });

  const discHubMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#a5a6b1'),
    roughness: 0.08,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.2,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const discMatrixMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#a3a1b2'),
    roughness: 0.42,
    metalness: 0.42,
    clearcoat: 0.9,
    clearcoatRoughness: 0.06,
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
  });

  const discFrostMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#e2e8ec'),
    roughness: 0.42,
    metalness: 0.12,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const pickMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, depthWrite: false });
  const shadowGeo = new THREE.PlaneGeometry(2.15, 0.55);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: maps.shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: dim ? 0.55 : 0.42,
  });
  const bookGeo = new THREE.BoxGeometry(BOOK.width, BOOK.height, BOOK.depth);
  const bookPickGeo = new THREE.PlaneGeometry(BOOK.width, BOOK.height);
  let sharedPageTex = createBookPageTexture(dim);

  // Build 3D objects for every item
  const allEntries: ShelfEntry[] = items.map((meta) => {
    const group = new THREE.Group();
    const spin = new THREE.Group();
    group.add(spin);

    const coverCanvas = document.createElement('canvas');
    coverCanvas.width = meta.kind === 'album' ? 1024 : 840;
    coverCanvas.height = meta.kind === 'album' ? 1024 : 1260;
    drawCoverToCanvas(coverCanvas, meta.imgEl, meta);
    const coverTex = new THREE.CanvasTexture(coverCanvas);
    coverTex.colorSpace = THREE.SRGBColorSpace;
    coverTex.anisotropy = maxAniso;
    coverTex.needsUpdate = true;

    if (meta.imgEl && (!meta.imgEl.complete || meta.imgEl.naturalWidth === 0)) {
      meta.imgEl.addEventListener(
        'load',
        () => {
          drawCoverToCanvas(coverCanvas, meta.imgEl, meta);
          coverTex.needsUpdate = true;
          wake();
        },
        { once: true }
      );
    }

    let pickMesh: THREE.Mesh;
    let frontMat: THREE.MeshPhysicalMaterial | undefined;
    let bookBackMat: THREE.MeshPhysicalMaterial | undefined;
    let bookPageMat: THREE.MeshStandardMaterial | undefined;
    let bookSpineMat: THREE.MeshStandardMaterial | undefined;

    if (meta.kind === 'album') {
      frontMat = new THREE.MeshPhysicalMaterial({
        map: coverTex,
        roughness: 0.58,
        roughnessMap: maps.frontRough,
        metalness: 0.04,
        clearcoat: 0.14,
        clearcoatRoughness: 0.42,
        envMapIntensity: 0.45,
      });

      const frontMesh = new THREE.Mesh(discGeos.front, frontMat);
      frontMesh.position.z = DISC.thickness / 2 + 0.0007;
      const backMesh = new THREE.Mesh(discGeos.back, discBackMat);
      backMesh.position.z = -DISC.thickness / 2 - 0.0007;
      backMesh.rotation.y = Math.PI;

      const edgeMesh = new THREE.Mesh(discGeos.edge, discEdgeMat);
      const hubMesh = new THREE.Mesh(discGeos.hub, discHubMat);
      const matrixMesh = new THREE.Mesh(discGeos.matrix, discMatrixMat);
      const frostMesh = new THREE.Mesh(discGeos.frost, discFrostMat);
      for (const m of [edgeMesh, hubMesh, matrixMesh, frostMesh]) {
        m.rotation.x = Math.PI / 2;
      }
      spin.add(frontMesh, backMesh, edgeMesh, hubMesh, matrixMesh, frostMesh);
      pickMesh = new THREE.Mesh(discGeos.pick, pickMat);
    } else {
      frontMat = new THREE.MeshPhysicalMaterial({
        map: coverTex,
        roughness: 0.46,
        roughnessMap: maps.frontRough,
        metalness: 0.06,
        clearcoat: 0.28,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.9,
      });
      bookBackMat = new THREE.MeshPhysicalMaterial({
        map: createBookBackTexture(meta, dim),
        roughness: 0.62,
        metalness: 0.03,
        clearcoat: 0.14,
        envMapIntensity: 0.75,
      });
      bookPageMat = new THREE.MeshStandardMaterial({
        map: sharedPageTex,
        roughness: 0.88,
        metalness: 0.0,
      });
      bookSpineMat = new THREE.MeshStandardMaterial({
        map: createBookSpineTexture(meta, dim),
        roughness: 0.54,
        metalness: 0.05,
      });

      // BoxGeometry material order: +x (pages), -x (spine), +y (pages), -y (pages), +z (front), -z (back)
      const mesh = new THREE.Mesh(bookGeo, [
        bookPageMat,
        bookSpineMat,
        bookPageMat,
        bookPageMat,
        frontMat,
        bookBackMat,
      ]);
      spin.add(mesh);
      pickMesh = new THREE.Mesh(bookPickGeo, pickMat);
    }

    pickMesh.position.z = 0.08;
    pickMesh.userData.entryId = meta.id;
    group.add(pickMesh);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.visible = false;

    row.add(group);
    return {
      meta,
      group,
      spin,
      pickMesh,
      shadow,
      frontMat,
      bookBackMat,
      bookPageMat,
      bookSpineMat,
      coverTex,
      hover: 0,
      spinX: 0,
      spinY: 0,
      targetSpinY: 0,
      fresh: true,
    };
  });

  // State
  let activeEntries: ShelfEntry[] = [...allEntries];
  let isStageActive = false;
  let position = 0;
  let targetPos = 0;
  let velocity = 0;
  let flow = 0;
  let hoveredIdx = -1;
  let tiltX = 0;
  let tiltY = 0;
  let lastReportedId = '';
  let flippedId = '';
  let rafId = 0;
  let lastTime = performance.now();
  let wheelTimer = 0;
  let wheelStartInt = 0;
  let wheelMoved = false;

  // Drag state ('spin' when dragging active disc/book, 'scroll' when dragging stage)
  let dragging = false;
  let dragMode: 'scroll' | 'spin' = 'scroll';
  let spinDragEntry: ShelfEntry | null = null;
  let spinStartX = 0;
  let spinStartY = 0;
  let spinLastY = 0;
  let spinVelY = 0;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartPos = 0;
  let dragLastDistance = 0;
  let dragVertical = false;
  let dragLastT = 0;
  let dragVel = 0;

  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2(9, 9);
  const reducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const clampPos = (p: number) => clamp(p, 0, Math.max(0, activeEntries.length - 1));
  const activeIdx = () => Math.round(clampPos(position));

  let compact = false;
  function updateCameraAndRow() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || 560;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    compact = (w <= 760 || w <= h) && !(h <= 550 && w > h);
    // Keep the disc centre at the same height, independently of its projected rim.
    camera.position.set(0, 0, LAYOUT.camDist);
    camera.updateProjectionMatrix();
    const scale = compact ? Math.min(0.88, 1.04 * w / h) : Math.min(1, .81 * w / h);
    row.position.y = compact ? .017 : .052;
    row.scale.setScalar(scale);
  }

  function reportActive(force = false) {
    if (!activeEntries.length) return;
    const idx = activeIdx();
    const entry = activeEntries[idx];
    if (!force && entry.meta.id === lastReportedId) return;
    if (flippedId && flippedId !== entry.meta.id) {
      unflip();
    }
    lastReportedId = entry.meta.id;
    callbacks.onActiveChange(entry.meta, idx, activeEntries.length);
  }

  function setFlippedForCurrent(next: boolean): boolean {
    const entry = activeEntries[activeIdx()];
    if (!entry) return false;
    flippedId = next ? entry.meta.id : '';
    activeEntries.forEach((e) => {
      const halfTurns = Math.round(e.spinY / Math.PI);
      const wantOdd = e.meta.id === flippedId;
      const isOdd = Math.abs(halfTurns % 2) === 1;
      e.targetSpinY = (isOdd === wantOdd ? halfTurns : halfTurns + 1) * Math.PI;
    });
    callbacks.onFlipChange(Boolean(flippedId));
    wake();
    return Boolean(flippedId);
  }

  function unflip(): boolean {
    if (!flippedId) return false;
    setFlippedForCurrent(false);
    return true;
  }

  function poseAll(dt: number, snap = false): number {
    const n = activeEntries.length;
    if (!n) return 0;
    const lean = clamp(
      Math.sign(flow) * Math.sqrt(Math.abs(flow)) * LAYOUT.flowLean,
      -LAYOUT.flowLeanMax,
      LAYOUT.flowLeanMax
    );
    const dip = Math.min(LAYOUT.flowDipMax, Math.abs(flow) * LAYOUT.flowDip);

    let energy = 0;

    for (let i = 0; i < n; i++) {
      const entry = activeEntries[i];
      const d = i - position;
      const absD = Math.abs(d);
      const isBook = entry.meta.kind === 'book';
      const offset = Math.min(1,absD);
      const ease = offset * offset * (3 - 2 * offset);
      // On desktop the line recedes to the left. On phones the neighbours
      // drop below the centre and shrink to two small, tappable previews.
      const lateral = compact || isBook ? 0 : clamp(d, -1, 1);
      const x = compact ? d * 1.4 : d * (isBook ? 1.54 : 1.69);
      const y = (compact ? -.68 * ease : d * .532) - dip;
      const z = compact ? 0 : clamp(d * .8, -2, 1.55);
      let rotX = degToRad(isBook ? -13 : LAYOUT.rotX + Math.min(0, lateral) * 9);
      let rotY = degToRad(isBook ? -22 : LAYOUT.rotY - lateral * 16) + lean;
      const rotZ = (isBook ? .065 : 0) - lean * LAYOUT.flowBank;
      const scale = (compact ? 1 - .63 * ease : 1 - .06 * Math.abs(lateral)) * (isBook ? .86 : 1);

      const isHov = hoveredIdx === i && !dragging && !reducedMotion() ? 1 : 0;
      entry.hover += (isHov - entry.hover) * Math.min(1, dt * 10);
      if (entry.hover > 0.001) {
        rotX += entry.hover * LAYOUT.hoverTilt * tiltY;
        rotY += entry.hover * LAYOUT.hoverTilt * tiltX;
      }

      const followRate = clamp((dragging ? 16 : 11.5) - absD * 1.1, 6.5, 16);
      const alpha = snap || reducedMotion() ? 1 : Math.min(1, dt * followRate);
      const g = entry.group;

      if (entry.fresh || snap) {
        g.position.set(x, y, z);
        g.rotation.set(rotX, rotY, rotZ);
        g.scale.setScalar(scale);
        entry.fresh = false;
      } else {
        g.position.x += (x - g.position.x) * alpha;
        g.position.y += (y - g.position.y) * alpha;
        g.position.z += (z - g.position.z) * alpha;
        g.rotation.x += (rotX - g.rotation.x) * alpha;
        g.rotation.y += (rotY - g.rotation.y) * alpha;
        g.rotation.z += (rotZ - g.rotation.z) * alpha;
        const s = g.scale.x + (scale - g.scale.x) * alpha;
        g.scale.setScalar(s);
      }

      // Smooth 3D flip rotation (follows mouse directly during spin-drag, snaps smoothly on release)
      const spinningThis = dragging && dragMode === 'spin' && spinDragEntry === entry;
      if (!spinningThis) {
        const spinAlpha = snap || reducedMotion() ? 1 : Math.min(1, dt * 4.8);
        entry.spinY += (entry.targetSpinY - entry.spinY) * spinAlpha;
        entry.spinX += (0 - entry.spinX) * Math.min(1, dt * 5.2);
        if (Math.abs(entry.spinX) < 0.0005) entry.spinX = 0;
      }
      entry.spin.rotation.x = entry.spinX;
      entry.spin.rotation.y = entry.spinY;

      g.visible = absD < 4;
      g.renderOrder = Math.round(500 + g.position.z * 10 - i * 0.01);

      energy +=
        Math.abs(x - g.position.x) +
        Math.abs(y - g.position.y) +
        Math.abs(z - g.position.z) +
        Math.abs(rotX - g.rotation.x) +
        Math.abs(rotY - g.rotation.y) +
        Math.abs(scale - g.scale.x) +
        Math.abs(entry.spinX) +
        Math.abs(entry.targetSpinY - entry.spinY) +
        Math.abs(isHov - entry.hover);
    }

    return energy;
  }

  // Project the actual moving silhouette so the pen strokes line up even
  // during a resize. Each pass has its own uneven radius and open ends.
  const ink = document.getElementById('shelf-ink')!;
  const strokes = [...ink.querySelectorAll('path')];
  const point = new THREE.Vector3();
  function updateInk() {
    const entry = activeEntries[activeIdx()];
    const draw = entry && !compact && !dragging && hoveredIdx === activeIdx()
      && Math.abs(position - targetPos) < .04 && Math.abs(entry.spinY-entry.targetSpinY)<.1;
    ink.classList.toggle('draw', Boolean(draw));
    if (!draw) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    strokes.forEach((stroke, pass) => {
      let path = '';
      for (let j=0; j<=144; j++) {
        const t = j/144;
        const a = 3.55 + pass * .86 + t * (6.01 - pass * .36);
        const radius = 1.064 + pass * .032 + .02 * Math.sin(5*a+pass*3)
          + .013 * Math.sin(9*a+pass) + .006 * Math.sin(17*a);
        let x = Math.cos(a), y = Math.sin(a);
        if (entry.meta.kind === 'book') {
          const length = Math.pow(x ** 18 + y ** 18, 1/18);
          x *= BOOK.width / (2 * length);
          y *= BOOK.height / (2 * length);
        }
        point.set(x*radius,y*radius,entry.meta.kind === 'book' ? BOOK.depth/2 : 0);
        point.applyMatrix4(entry.group.matrixWorld).project(camera);
        path += (j ? 'L' : 'M') + ((point.x+1)*w/2).toFixed(1) + ' ' + ((1-point.y)*h/2).toFixed(1);
      }
      stroke.setAttribute('d',path);
    });
  }

  function frame(now: number) {
    rafId = 0;
    if (!isStageActive) return;

    const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
    lastTime = now;

    const prevPos = position;
    if (!dragging) {
      if (reducedMotion()) {
        position = targetPos;
        velocity = 0;
      } else {
        const force = (targetPos - position) * 95;
        velocity = (velocity + force * dt) * Math.exp(-12 * dt);
        position += velocity * dt;
        if (Math.abs(targetPos - position) < 0.0006 && Math.abs(velocity) < 0.001) {
          position = targetPos;
          velocity = 0;
        }
      }
    }

    const instVel = (position - prevPos) / dt;
    flow += (instVel - flow) * Math.min(1, dt * 10);
    if (Math.abs(flow) < 0.001) flow = 0;

    const energy = poseAll(dt, false);
    reportActive(false);
    renderer.render(scene, camera);
    updateInk();

    const stillMoving =
      dragging ||
      Math.abs(targetPos - position) > 0.0006 ||
      Math.abs(velocity) > 0.001 ||
      Math.abs(flow) > 0.002 ||
      energy > 0.0025;

    if (stillMoving) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function wake() {
    if (!isStageActive) return;
    if (!rafId) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  }

  function pickAt(clientX: number, clientY: number): number {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return -1;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const meshes = activeEntries.filter(e => e.group.visible).map(e => e.pickMesh);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return -1;
    const hitId = hits[0].object.userData.entryId;
    return activeEntries.findIndex((e) => e.meta.id === hitId);
  }

  // Wheel / trackpad scrolling (smooth + magnetic snap)
  const onWheel = (e: WheelEvent) => {
    if (!isStageActive || dragging) return;
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (e.ctrlKey) return;
    const delta = horizontal ? e.deltaX : e.deltaY;
    if (Math.abs(delta) < 1 || !activeEntries.length) return;
    e.preventDefault();
    if (!wheelTimer) {
      wheelStartInt = Math.round(targetPos);
      wheelMoved = false;
    }
    const stepDelta = clamp(delta * 0.0032, -0.45, 0.45);
    targetPos = clampPos(targetPos + stepDelta);
    if (Math.abs(targetPos - wheelStartInt) > 0.11) wheelMoved = true;
    if (flippedId) unflip();
    wake();
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      let snapped = Math.round(targetPos);
      if (wheelMoved && snapped === wheelStartInt) {
        snapped = wheelStartInt + (targetPos > wheelStartInt ? 1 : -1);
      }
      targetPos = clampPos(snapped);
      wheelTimer = 0;
      wake();
    }, 125);
  };

  // Pointer drag (active disc/book -> 3D flip with mouse; page background -> slide shelf), hover tilt & click
  const onPointerDown = (e: PointerEvent) => {
    if (!isStageActive || e.button !== 0 || !e.isPrimary) return;
    resetWheel();
    dragging = true;
    dragMoved = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    dragStartPos = position;
    dragLastDistance = 0;
    dragLastT = performance.now();
    dragVel = 0;

    const hit = pickAt(e.clientX, e.clientY);
    const cur = activeIdx();
    if (hit >= 0 && hit === cur && !compact) {
      dragMode = 'spin';
      spinDragEntry = activeEntries[hit];
      spinStartX = spinDragEntry.spinX;
      spinStartY = spinDragEntry.spinY;
      spinLastY = spinDragEntry.spinY;
      spinVelY = 0;
    } else {
      dragMode = 'scroll';
      spinDragEntry = null;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isStageActive || !e.isPrimary) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      tiltX = clamp(((e.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1);
      tiltY = clamp(((e.clientY - rect.top) / rect.height - 0.5) * 2, -1, 1);
    }

    if (dragging) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;

      if (dragMode === 'spin' && spinDragEntry) {
        if (!dragMoved && Math.hypot(dx, dy) > 5) {
          dragMoved = true;
          canvas.classList.add('is-dragging');
        }
        if (dragMoved) {
          const now = performance.now();
          const dt = Math.max(0.008, (now - dragLastT) / 1000);
          const sens = Math.PI / Math.max(320, Math.min(480, rect.width * 0.34));
          const nextY = spinStartY + dx * sens;
          const nextX = clamp(spinStartX + dy * sens * 0.4, -0.55, 0.55);
          spinVelY = (nextY - spinLastY) / dt;
          spinLastY = nextY;
          dragLastT = now;
          spinDragEntry.spinY = nextY;
          spinDragEntry.targetSpinY = nextY;
          spinDragEntry.spinX = nextX;
          wake();
        }
        return;
      }

      if (!dragMoved) dragVertical = compact && Math.abs(dy) > Math.abs(dx);
      const distance = dragVertical ? dy : dx;
      if (!dragMoved && Math.abs(distance) > 6) {
        dragMoved = true;
        canvas.classList.add('is-dragging');
        if (flippedId) unflip();
      }
      if (dragMoved) {
        const now = performance.now();
        const dt = Math.max(8, now - dragLastT);
        const unit = Math.max(150, Math.min(280, rect.width * 0.22));
        dragVel = (distance - dragLastDistance) / dt;
        dragLastDistance = distance;
        dragLastT = now;
        const raw = dragStartPos - distance / unit;
        // Soft elastic resistance past ends
        const maxIdx = Math.max(0, activeEntries.length - 1);
        if (raw < 0) position = raw * 0.28;
        else if (raw > maxIdx) position = maxIdx + (raw - maxIdx) * 0.28;
        else position = raw;
        targetPos = clampPos(position);
        velocity = 0;
        wake();
      }
      return;
    }

    if (e.pointerType === 'mouse') {
      const hit = pickAt(e.clientX, e.clientY);
      if (hit !== hoveredIdx) {
        hoveredIdx = hit;
        wake();
        canvas.style.cursor = hit >= 0 ? 'pointer' : 'grab';
      }
      if (hit >= 0) wake();
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!dragging || !e.isPrimary) return;
    const modeWas = dragMode;
    const entryWas = spinDragEntry;
    dragging = false;
    dragMode = 'scroll';
    spinDragEntry = null;
    canvas.classList.remove('is-dragging');

    if (dragMoved || e.type === 'pointercancel') {
      if (modeWas === 'spin' && entryWas) {
        const recent = performance.now() - dragLastT < 110;
        const flick = recent ? clamp(spinVelY * 0.1, -1.1, 1.1) : 0;
        const snappedHalfTurns = Math.round((entryWas.spinY + flick) / Math.PI);
        entryWas.targetSpinY = snappedHalfTurns * Math.PI;
        const nowFlipped = Math.abs(snappedHalfTurns % 2) === 1;
        flippedId = nowFlipped ? entryWas.meta.id : '';
        callbacks.onFlipChange(nowFlipped);
        wake();
        dragMoved = false;
        return;
      }
      const throwSteps = performance.now()-dragLastT > 90 ? 0 : clamp(-dragVel * .42, -.8, .8);
      targetPos = clampPos(Math.round(position + throwSteps));
      wake();
      dragMoved = false;
      return;
    }

    // Genuine click (not drag)
    const hit = pickAt(e.clientX, e.clientY);
    if (hit < 0) { targetPos = Math.round(targetPos); wake(); return; }
    const cur = activeIdx();
    if (hit !== cur) {
      if (flippedId) unflip();
      targetPos = hit;
      wake();
    } else if (flippedId === activeEntries[hit].meta.id) {
      unflip();
    } else {
      callbacks.onOpen(activeEntries[hit].meta.id);
    }
  };

  const onPointerLeave = () => {
    if (hoveredIdx !== -1) {
      hoveredIdx = -1;
      canvas.style.cursor = 'grab';
      wake();
    }
  };

  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);

  function resetWheel() {
    clearTimeout(wheelTimer);
    wheelTimer = 0;
  }

  function setFilter(filter: 'all' | 'album' | 'book', focusId?: string) {
    unflip();
    resetWheel();
    hoveredIdx = -1;
    ink.classList.remove('draw');
    activeEntries = [];
    allEntries.forEach((entry) => {
      const show = filter === 'all' || entry.meta.kind === filter;
      entry.group.visible = show;
      entry.fresh = true;
      entry.spinX = 0;
      entry.spinY = 0;
      entry.targetSpinY = 0;
      entry.spin.rotation.set(0, 0, 0);
      if (show) activeEntries.push(entry);
    });
    let startIdx = 0;
    if (focusId) {
      const idx = activeEntries.findIndex((e) => e.meta.id === focusId);
      if (idx >= 0) startIdx = idx;
    }
    position = startIdx;
    targetPos = startIdx;
    velocity = 0;
    flow = 0;
    lastReportedId = '';
    callbacks.onListChange(activeEntries.map((e) => e.meta));
    updateCameraAndRow();
    poseAll(0.016, true);
    reportActive(true);
    if (isStageActive) renderer.render(scene, camera);
  }

  function updateTheme(nextDim: boolean) {
    if (nextDim === dim) return;
    dim = nextDim;
    renderer.toneMappingExposure = dim ? 0.96 : 1.02;
    scene.fog = new THREE.Fog(dim ? 0x17191a : 0xf4f4f4, 10, 18);
    const oldEnv = envTex;
    envTex = createStudioEnvironment(renderer, dim);
    scene.environment = envTex;
    scene.environmentIntensity = dim ? 1.15 : 1.25;
    oldEnv.dispose();

    ambient.intensity = dim ? 0.52 : 0.68;
    keyLight.intensity = dim ? 0.55 : 0.62;
    fillLight.intensity = dim ? 0.28 : 0.34;
    rimLight.intensity = dim ? 1.05 : 0.9;
    topStrip.intensity = dim ? 0.8 : 0.95;
    shadowMat.opacity = dim ? 0.55 : 0.42;

    const oldPage = sharedPageTex;
    sharedPageTex = createBookPageTexture(dim);
    allEntries.forEach((entry) => {
      if (entry.meta.kind === 'book') {
        if (entry.bookPageMat) {
          entry.bookPageMat.map = sharedPageTex;
          entry.bookPageMat.needsUpdate = true;
        }
        if (entry.bookBackMat) {
          entry.bookBackMat.map?.dispose();
          entry.bookBackMat.map = createBookBackTexture(entry.meta, dim);
          entry.bookBackMat.needsUpdate = true;
        }
        if (entry.bookSpineMat) {
          entry.bookSpineMat.map?.dispose();
          entry.bookSpineMat.map = createBookSpineTexture(entry.meta, dim);
          entry.bookSpineMat.needsUpdate = true;
        }
      }
    });
    oldPage.dispose();
    wake();
  }

  const controller: Shelf3DController = {
    setFilter,
    setActive(active: boolean) {
      isStageActive = active;
      if (active) {
        updateCameraAndRow();
        poseAll(0.016, true);
        renderer.render(scene, camera);
        wake();
      } else {
        resetWheel();
        targetPos = Math.round(targetPos);
        hoveredIdx = -1;
        ink.classList.remove('draw');
        dragging = false;
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    step(dir: number) {
      if (!activeEntries.length) return;
      resetWheel();
      unflip();
      const next = Math.round(targetPos) + dir;
      if (next < 0) targetPos = activeEntries.length - 1;
      else if (next >= activeEntries.length) targetPos = 0;
      else targetPos = next;
      wake();
    },
    goToIndex(idx: number) {
      if (!activeEntries.length) return;
      resetWheel();
      unflip();
      targetPos = clampPos(idx);
      wake();
    },
    syncToId(id: string) {
      const idx = activeEntries.findIndex((e) => e.meta.id === id);
      if (idx >= 0) {
        unflip();
        position = idx;
        targetPos = idx;
        velocity = 0;
        lastReportedId = '';
        poseAll(0.016, true);
        reportActive(true);
        if (isStageActive) renderer.render(scene, camera);
      }
    },
    toggleFlip() {
      return setFlippedForCurrent(!flippedId);
    },
    unflip,
    isFlipped() {
      return Boolean(flippedId);
    },
    getCurrent() {
      return activeEntries[activeIdx()]?.meta || null;
    },
    openCurrent() {
      const cur = activeEntries[activeIdx()];
      if (cur) callbacks.onOpen(cur.meta.id);
    },
    resize() {
      if (!isStageActive) return;
      updateCameraAndRow();
      poseAll(0.016, true);
      renderer.render(scene, camera);
      updateInk();
    },
    updateTheme,
  };

  setFilter(initialFilter);
  return controller;
}
