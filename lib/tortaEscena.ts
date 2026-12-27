// Escena 3D de "Arma tu Torta": dibuja la torta que el cliente va eligiendo.
// Módulo sin React; se carga con import() para no pesar en el resto del sitio.
// Todo es geometría y texturas generadas en el navegador, sin modelos externos.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface EstadoTorta {
  base: string;
  rellenos: string[];
  decoraciones: string[];
  tamanio: string;
  texto: string;
}

export interface EscenaTorta {
  actualizar(estado: EstadoTorta): void;
  girar(radianes: number): void;
  destruir(): void;
}

type Punto = [number, number];

const TAU = Math.PI * 2;
const RADIO: Record<string, number> = { S: 1.0, M: 1.17, L: 1.36, XL: 1.55 };

// Corte abierto hacia la cámara, para que se vean las capas.
const CORTE_CENTRO = 0.34;
const CORTE_MITAD = 0.62;
const A0 = CORTE_CENTRO + CORTE_MITAD;
const A1 = CORTE_CENTRO - CORTE_MITAD + TAU;

export const COLOR_RELLENO: Record<string, string> = {
  'manjar': '#b06a2c',
  'crema-pastelera': '#f3d988',
  'ganache-chocolate': '#40210f',
  'mermelada-guinda': '#7a1024',
  'mermelada-frambuesa': '#b81f42',
  'mermelada-durazno': '#e88f2a',
  'crema-lucuma': '#dc9a45',
  'frutas-conserva': '#f5cd55',
  'mantequilla-mani': '#c08a4c',
  'crema-diplomatica': '#fbf0d4',
};

const BRILLANTES = new Set(['manjar', 'ganache-chocolate', 'mermelada-guinda', 'mermelada-frambuesa', 'mermelada-durazno']);

const BASES: Record<string, { capas: number; espesor: number; relleno: number; irregular: number }> = {
  bizcocho:  { capas: 4,  espesor: 0.215, relleno: 0.085, irregular: 0.012 },
  hojarasca: { capas: 9,  espesor: 0.068, relleno: 0.056, irregular: 0.045 },
  panqueque: { capas: 15, espesor: 0.036, relleno: 0.036, irregular: 0.022 },
};

function azar(semilla: number) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ruido suave y periódico en el ángulo, para bordes hechos a mano.
function ondas(semilla: number, n = 5) {
  const r = azar(semilla);
  const t = Array.from({ length: n }, (_, i) => ({ f: 2 + i * 3 + Math.floor(r() * 3), p: r() * TAU, a: 1 / (i + 1.3) }));
  return (ang: number) => t.reduce((s, o) => s + Math.sin(ang * o.f + o.p) * o.a, 0) / 1.6;
}

// Barre un perfil (r, y) cerrado alrededor del eje, con tapas en el corte.
// Grupo 0 = superficie exterior, grupo 1 = caras del corte.
function barrer(perfil: (ang: number) => Punto[], seg = 110, a0 = A0, a1 = A1) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = perfil(a0).length;
  for (let i = 0; i <= seg; i++) {
    const ang = a0 + ((a1 - a0) * i) / seg;
    const p = perfil(ang);
    let largo = 0;
    for (let j = 0; j <= n; j++) {
      const [r, y] = p[j % n];
      if (j) largo += Math.hypot(r - p[j - 1][0], y - p[j - 1][1]);
      pos.push(Math.sin(ang) * r, y, Math.cos(ang) * r);
      uv.push(ang * 1.1, largo);
    }
  }
  const m = n + 1;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const exterior = idx.length;
  for (const lado of [0, 1]) {
    const ang = lado ? a1 : a0;
    const p = perfil(ang);
    const ini = pos.length / 3;
    for (const [r, y] of p) {
      pos.push(Math.sin(ang) * r, y, Math.cos(ang) * r);
      uv.push(r, y);
    }
    const tri = THREE.ShapeUtils.triangulateShape(p.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const [a, b, c] of tri) {
      if (lado) idx.push(ini + a, ini + c, ini + b);
      else idx.push(ini + a, ini + b, ini + c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.addGroup(0, exterior, 0);
  g.addGroup(exterior, idx.length - exterior, 1);
  g.computeVertexNormals();
  return g;
}

// Disco con canto redondeado.
function perfilDisco(r: number, y0: number, y1: number, canto: number): Punto[] {
  const c = Math.min(canto, (y1 - y0) / 2);
  const p: Punto[] = [[0.001, y0]];
  for (let k = 0; k <= 4; k++) { const t = (k / 4) * (Math.PI / 2); p.push([r - c + Math.sin(t) * c, y0 + c - Math.cos(t) * c]); }
  for (let k = 0; k <= 4; k++) { const t = (k / 4) * (Math.PI / 2); p.push([r - c + Math.cos(t) * c, y1 - c + Math.sin(t) * c]); }
  p.push([0.001, y1]);
  return p;
}

function lienzo(w: number, h: number, pintar: (c: CanvasRenderingContext2D) => void, repetir: [number, number], color = true) {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  pintar(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repetir);
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function texturaMiga(fondo: string, oscuro: string, claro: string, semilla: number, poros: number, repetir: [number, number], estirar = 1) {
  return lienzo(256, 256, c => {
    const r = azar(semilla);
    c.fillStyle = fondo; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < poros; i++) {
      const x = r() * 256, y = r() * 256, s = 0.8 + r() * r() * 5;
      c.globalAlpha = 0.18 + r() * 0.4;
      c.fillStyle = r() < 0.6 ? oscuro : claro;
      for (const dx of [0, -256, 256]) for (const dy of [0, -256, 256]) {
        c.beginPath(); c.ellipse(x + dx, y + dy, s * estirar, s * 0.75, 0, 0, TAU); c.fill();
      }
    }
  }, repetir);
}

function geomRoseta(lobulos: number, giro: number, punta: number, alto: number) {
  const filas = 18, cols = lobulos * 8;
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  for (let i = 0; i <= filas; i++) {
    const t = i / filas;
    const radio = t < 0.18 ? 0.8 + 0.2 * Math.sin((t / 0.18) * Math.PI / 2) : Math.pow(Math.max(0, 1 - (t - 0.18) / 0.82), punta);
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * TAU;
      const surco = Math.pow(Math.abs(Math.cos((a * lobulos) / 2)), 0.7);
      const r = radio * (0.76 + 0.24 * surco);
      const b = a + t * giro;
      pos.push(Math.sin(b) * r, t * alto, Math.cos(b) * r);
      const luz = 0.86 + 0.14 * surco;
      col.push(luz, luz, luz);
    }
  }
  const m = cols + 1;
  for (let i = 0; i < filas; i++) for (let j = 0; j < cols; j++) {
    const a = i * m + j;
    idx.push(a, a + 1, a + m, a + 1, a + m + 1, a + m);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Dora las puntas, como el merengue pasado por soplete.
function dorar(g: THREE.BufferGeometry, alto: number) {
  const p = g.getAttribute('position'), c = g.getAttribute('color') as THREE.BufferAttribute;
  const blanco = new THREE.Color('#ffffff'), tostado = new THREE.Color('#b9793a'), x = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = THREE.MathUtils.smoothstep(p.getY(i) / alto, 0.45, 1) * 0.85;
    x.copy(blanco).lerp(tostado, t).multiplyScalar(c.getX(i));
    c.setXYZ(i, x.r, x.g, x.b);
  }
  return g;
}

function geomFrutilla() {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    pts.push(new THREE.Vector2(Math.max(0.001, Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.72))), 0.8) * 0.5 * (1 - t * 0.12)), (1 - t) * 1.15));
  }
  const g = new THREE.LatheGeometry(pts.reverse(), 20);
  return g;
}

function geomFrambuesa() {
  const partes: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 5; f++) {
    const y = 0.12 + f * 0.17, r = [0.36, 0.42, 0.37, 0.25, 0.06][f], n = [9, 10, 9, 6, 1][f];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + f * 0.4;
      const s = new THREE.IcosahedronGeometry(0.135, 1);
      s.translate(Math.sin(a) * r, y, Math.cos(a) * r);
      partes.push(s);
    }
  }
  return unir(partes);
}

function unir(partes: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = [];
  for (const p of partes) {
    const g = p.index ? p.toNonIndexed() : p;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

function geomTrozo() {
  const g = new THREE.BoxGeometry(1, 0.6, 0.8, 1, 1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(p.getX(i) * 7.1 + p.getY(i) * 13.7 + p.getZ(i) * 23.3);
    p.setXYZ(i, p.getX(i) + h * 0.09, p.getY(i) + h * 0.06, p.getZ(i) - h * 0.09);
  }
  const s = g.toNonIndexed();
  s.computeVertexNormals();
  g.dispose();
  return s;
}

export function crearEscena(canvas: HTMLCanvasElement, sinMovimiento = false): EscenaTorta {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const escena = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cuarto = new RoomEnvironment();
  const entorno = pmrem.fromScene(cuarto, 0.05);
  escena.environment = entorno.texture;
  escena.environmentIntensity = 0.42;
  cuarto.dispose();
  pmrem.dispose();

  const camara = new THREE.PerspectiveCamera(26, 1, 0.1, 40);

  const sol = new THREE.DirectionalLight('#fff0dc', 2.35);
  sol.position.set(-4.2, 4.6, 3.0);
  sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024);
  sol.shadow.camera.left = sol.shadow.camera.bottom = -2.8;
  sol.shadow.camera.right = sol.shadow.camera.top = 2.8;
  sol.shadow.camera.far = 14;
  sol.shadow.radius = 5;
  sol.shadow.bias = -0.0006;
  sol.shadow.normalBias = 0.02;
  escena.add(sol);
  const relleno = new THREE.DirectionalLight('#ffd9c4', 0.5);
  relleno.position.set(4, 2, 3);
  escena.add(relleno);

  const giratorio = new THREE.Group();
  escena.add(giratorio);

  // ── Pedestal de loza ──
  const loza = new THREE.MeshPhysicalMaterial({ color: '#fffaf3', roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  const perfilPie: Punto[] = [[0.001, 0], [1.76, 0], [1.83, 0.035], [1.85, 0.02], [1.83, -0.03], [1.7, -0.075], [0.7, -0.13], [0.34, -0.2], [0.24, -0.36], [0.25, -0.5], [0.42, -0.64], [0.8, -0.72], [0.86, -0.77], [0.001, -0.77]];
  const pie = new THREE.Mesh(new THREE.LatheGeometry(perfilPie.map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 96), loza);
  pie.receiveShadow = pie.castShadow = true;
  escena.add(pie);
  // Sombra de contacto suave: un degradado, no una sombra calculada.
  const texSombra = lienzo(256, 256, c => {
    const d = c.createRadialGradient(128, 128, 20, 128, 128, 128);
    d.addColorStop(0, 'rgba(92,51,23,0.42)'); d.addColorStop(0.45, 'rgba(92,51,23,0.2)'); d.addColorStop(1, 'rgba(92,51,23,0)');
    c.fillStyle = d; c.fillRect(0, 0, 256, 256);
  }, [1, 1]);
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 3.9), new THREE.MeshBasicMaterial({ map: texSombra, transparent: true, depthWrite: false, toneMapped: false }));
  piso.rotation.x = -Math.PI / 2;
  piso.position.set(0.1, -0.79, 0.05);
  escena.add(piso);

  // ── Materiales de las bases ──
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, ...o });
  const migaBiz = texturaMiga('#f0d08c', '#c99548', '#fbe8b8', 3, 900, [1.6, 1.6]);
  const migaHoj = texturaMiga('#e2ae62', '#a8682a', '#f8dca0', 7, 1100, [1.1, 3.2], 5);
  const migaPan = texturaMiga('#f2d391', '#d19a4e', '#fcecc0', 11, 500, [1.2, 3], 3);
  const matBase: Record<string, [THREE.Material, THREE.Material]> = {
    bizcocho: [std({ map: migaBiz, color: '#e6cdb0', bumpMap: migaBiz, bumpScale: 1.2 }), std({ map: migaBiz, bumpMap: migaBiz, bumpScale: 2 })],
    hojarasca: [std({ map: migaHoj, color: '#e6cfae', bumpMap: migaHoj, bumpScale: 3 }), std({ map: migaHoj, bumpMap: migaHoj, bumpScale: 3 })],
    panqueque: [std({ map: migaPan, color: '#d9b48c' }), std({ map: migaPan })],
  };
  const matRelleno: Record<string, THREE.Material> = {};
  for (const [id, color] of Object.entries(COLOR_RELLENO)) {
    matRelleno[id] = new THREE.MeshPhysicalMaterial({
      color, side: THREE.DoubleSide,
      roughness: BRILLANTES.has(id) ? 0.24 : 0.55,
      clearcoat: BRILLANTES.has(id) ? 0.6 : 0.1, clearcoatRoughness: 0.25,
    });
  }
  const crudo = std({ color: '#f6e6c6', roughness: 0.7 });

  // ── Materiales y piezas de las decoraciones ──
  const matCrema = (color: string) => new THREE.MeshPhysicalMaterial({ color, side: THREE.DoubleSide, vertexColors: true, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color('#fff3e0') });
  const cremas: Record<string, { mat: THREE.Material; bano: THREE.Material; geom: THREE.BufferGeometry; r: number }> = {
    'chantilly': { mat: matCrema('#fffdf8'), bano: std({ color: '#fffdf8', roughness: 0.55 }), geom: geomRoseta(7, 1.5, 0.75, 1.15), r: 0.165 },
    'crema-diplomatica-deco': { mat: matCrema('#faebc6'), bano: std({ color: '#faebc6', roughness: 0.55 }), geom: geomRoseta(9, 2.6, 0.55, 0.85), r: 0.18 },
    'merengue': { mat: matCrema('#fffefb'), bano: std({ color: '#ffffff', roughness: 0.6, map: texturaTostada() }), geom: dorar(geomRoseta(6, 0.5, 0.95, 1.75), 1.75), r: 0.165 },
  };
  const banos: Record<string, THREE.Material> = {
    'ganache': new THREE.MeshPhysicalMaterial({ color: '#3a1c0e', side: THREE.DoubleSide, roughness: 0.3, envMapIntensity: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.22 }),
    'manjar-deco': new THREE.MeshPhysicalMaterial({ color: '#b56a28', side: THREE.DoubleSide, roughness: 0.3, envMapIntensity: 0.6, clearcoat: 0.45, clearcoatRoughness: 0.22 }),
  };
  const gFrutilla = geomFrutilla(), gFrambuesa = geomFrambuesa(), gArandano = new THREE.SphereGeometry(0.5, 16, 12), gTrozo = geomTrozo();
  const gHoja = new THREE.ConeGeometry(0.42, 0.2, 6, 1, true);
  const texSemillas = lienzo(128, 128, c => {
    c.fillStyle = '#c91f2b'; c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#f0c65a';
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { c.beginPath(); c.ellipse(x * 16 + (y % 2 ? 12 : 4), y * 16 + 8, 1.5, 2.8, 0, 0, TAU); c.fill(); }
  }, [2, 1]);
  const mFrutilla = new THREE.MeshPhysicalMaterial({ map: texSemillas, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3, side: THREE.DoubleSide });
  const mHoja = std({ color: '#6f9142' });
  const mFrambuesa = new THREE.MeshPhysicalMaterial({ color: '#b9183f', roughness: 0.4, clearcoat: 0.4 });
  const mArandano = std({ color: '#35406f', roughness: 0.55 });
  const mTrozo = new THREE.MeshPhysicalMaterial({ color: '#40210f', roughness: 0.4, clearcoat: 0.3 });
  const mPalo = std({ color: '#d9b27c' });
  const mCuerda = std({ color: '#b08d5a' });

  function texturaTostada() {
    return lienzo(512, 256, c => {
      const r = azar(21);
      c.fillStyle = '#fffdf8'; c.fillRect(0, 0, 512, 256);
      c.filter = 'blur(3px)';
      for (let i = 0; i < 60; i++) {
        const y = r() * 256, x = r() * 512, w = 60 + r() * 190;
        c.strokeStyle = r() < 0.5 ? '#c98f4c' : '#e3bb7e';
        c.globalAlpha = 0.16 + r() * 0.34;
        c.lineWidth = 2 + r() * 8;
        for (const dx of [0, -512]) { c.beginPath(); c.moveTo(x + dx, y); c.quadraticCurveTo(x + dx + w / 2, y + (r() - 0.5) * 16, x + dx + w, y); c.stroke(); }
      }
    }, [0.45, 0.8]);
  }

  // ── Animación por piezas ──
  interface Pieza { grupo: THREE.Group; clave: string; t0: number; dur: number; desde: number; efecto: 'cae' | 'brota' | 'crece' }
  let piezas: Pieza[] = [];
  let pendiente = 0;
  let sucio = true;
  let angulo = 0, anguloMeta = 0;

  function limpiar(g: THREE.Object3D) {
    g.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.userData.propia) m.geometry.dispose();
      if (m.userData.materialPropio) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.map?.dispose(); mat.dispose();
      }
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
    });
    g.removeFromParent();
  }

  function malla(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], propia = true) {
    const x = new THREE.Mesh(g, m);
    x.castShadow = x.receiveShadow = true;
    x.userData.propia = propia;
    return x;
  }

  function instancias(g: THREE.BufferGeometry, m: THREE.Material, matrices: THREE.Matrix4[]) {
    const x = new THREE.InstancedMesh(g, m, matrices.length);
    matrices.forEach((mt, i) => x.setMatrixAt(i, mt));
    x.castShadow = x.receiveShadow = true;
    return x;
  }

  const matriz = (x: number, y: number, z: number, s: number | [number, number, number], rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s));

  interface Plano { clave: string; efecto: Pieza['efecto']; crear: () => THREE.Group }

  // Describe todas las piezas de la torta. La clave decide qué se reconstruye.
  function planificar(e: EstadoTorta): Plano[] {
    const R = RADIO[e.tamanio] ?? RADIO.M;
    const b = BASES[e.base] ?? BASES.bizcocho;
    const plan: Plano[] = [];
    let y = 0;
    for (let i = 0; i < b.capas; i++) {
      const y0 = y, y1 = y + b.espesor;
      plan.push({
        clave: `capa-${e.base}-${i}-${R}`, efecto: 'cae', crear: () => {
          const g = new THREE.Group();
          const o = ondas(i * 17 + 5, 6), v = ondas(i * 31 + 2, 4);
          g.add(malla(barrer(a => perfilDisco(R - 0.03 + o(a) * b.irregular, y0, y1, 0.03).map(([r, yy]) => [r, yy + v(a) * b.irregular * 0.12 * (r / R)] as Punto)), matBase[e.base] ?? matBase.bizcocho));
          return g;
        },
      });
      y = y1;
      if (i < b.capas - 1) {
        const id = e.rellenos.length ? e.rellenos[i % e.rellenos.length] : '';
        const r0 = y, r1 = y + b.relleno;
        plan.push({
          clave: `rell-${e.base}-${i}-${id}-${R}`, efecto: 'crece', crear: () => {
            const g = new THREE.Group();
            const o = ondas(i * 13 + 71, 7);
            const m = id ? matRelleno[id] : crudo;
            const sale = id ? 0.0 : -0.05;
            g.add(malla(barrer(a => perfilDisco(R - 0.02 + sale + o(a) * 0.016, r0 - 0.004, r1 + 0.004, 0.05)), [m, m]));
            if (id === 'frutas-conserva' && b.relleno > 0.05) {
              // Trozos de fruta asomados en la cara del corte
              const rnd = azar(i + 90), ms: THREE.Matrix4[] = [];
              for (const a of [A0 + 0.01, A1 - 0.01]) for (let k = 0; k < 6; k++) {
                const r = R * (0.12 + 0.8 * ((k + rnd() * 0.6) / 6));
                ms.push(matriz(Math.sin(a) * r, (r0 + r1) / 2, Math.cos(a) * r, [0.075, b.relleno * 0.8, 0.05], 0, a, rnd()));
              }
              g.add(instancias(gTrozo, matRelleno[k2(i)], ms));
            }
            return g;
          },
        });
        y = r1;
      }
    }

    const H = y;
    const idsCrema = e.decoraciones.filter(d => cremas[d]);
    const idsBano = e.decoraciones.filter(d => banos[d]);
    const idsSolido = e.decoraciones.filter(d => d === 'frutas-frescas' || d === 'trozos-chocolate');
    let techo = H, borde = R;

    if (idsCrema.length) {
      const c = cremas[idsCrema[0]];
      const merengue = idsCrema[0] === 'merengue';
      techo = H + 0.055; borde = R + 0.045;
      plan.push({
        clave: `cubierta-${idsCrema[0]}-${e.base}-${R}`, efecto: 'crece', crear: () => {
          const g = new THREE.Group();
          const o = ondas(44, 6);
          const amp = merengue ? 0.02 : 0.006;
          g.add(malla(barrer(a => {
            const p: Punto[] = [[R - 0.05, 0.0]];
            const N = 26;
            for (let k = 0; k <= N; k++) {
              const yy = (k / N) * (techo - 0.05);
              p.push([borde + Math.sin(yy * 30 + o(a) * 2.2) * amp + o(a + yy) * 0.006, yy]);
            }
            for (let k = 1; k <= 4; k++) { const t = (k / 4) * (Math.PI / 2); p.push([borde - 0.05 + Math.cos(t) * 0.05, techo - 0.05 + Math.sin(t) * 0.05]); }
            p.push([0.001, techo], [0.001, H + 0.002], [R - 0.05, H + 0.002]);
            return p;
          }, 160), [c.bano, c.bano]));
          return g;
        },
      });
    }

    idsBano.forEach((id, n) => {
      const y0 = techo + n * 0.012, Rb = borde + 0.004 + n * 0.012;
      plan.push({
        clave: `bano-${id}-${n}-${y0.toFixed(3)}-${Rb.toFixed(3)}`, efecto: 'crece', crear: () => {
          const g = new THREE.Group();
          const r = azar(n ? 15 : 8);
          const N = n ? 13 : 21;
          const gotas = Array.from({ length: N }, (_, i) => ({ a: A0 + ((A1 - A0) * (i + 0.5 + (r() - 0.5) * 0.55)) / N, l: 0.12 + r() * (n ? 0.3 : 0.5), w: 0.045 + r() * 0.022 }));
          const largo = (a: number) => {
            let l = 0.07 + 0.02 * Math.sin(a * 9);
            for (const q of gotas) { const d = Math.abs(a - q.a) * R / q.w; if (d < 2.4) l = Math.max(l, 0.07 + q.l * Math.exp(-Math.pow(d, 4) * 0.35)); }
            return Math.min(l, H - 0.1);
          };
          g.add(malla(barrer(a => {
            const L = largo(a), gr = 0.022 + Math.min(0.022, L * 0.05);
            const p: Punto[] = [[0.001, y0 - 0.002], [Rb - 0.05, y0 - 0.002], [Rb - 0.004, y0 - 0.05], [Rb - 0.004, y0 - L]];
            for (let k = 0; k <= 5; k++) { const t = (k / 5) * Math.PI * 0.5; p.push([Rb + Math.sin(t) * (gr * 1.25), y0 - L - Math.cos(t) * gr * 0.9 + 0.01]); }
            for (let k = 1; k <= 5; k++) p.push([Rb + gr * (1.25 - 0.35 * (k / 5)), y0 - L + 0.01 + (L - 0.05) * (k / 5)]);
            for (let k = 1; k <= 4; k++) { const t = (k / 4) * (Math.PI / 2); p.push([Rb - 0.05 + Math.cos(t) * (0.05 + gr * 0.9), y0 - 0.04 + Math.sin(t) * 0.075]); }
            p.push([0.001, y0 + 0.035]);
            return p;
          }, 460), [banos[id], banos[id]]));
          return g;
        },
      });
    });
    const cima = techo + (idsBano.length ? 0.033 + (idsBano.length - 1) * 0.012 : 0);

    if (idsCrema.length) {
      const total = Math.round((R * 5.4) / 0.36) * 1;
      idsCrema.forEach((id, k) => plan.push({
        clave: `rosetas-${id}-${k}-${idsCrema.length}-${cima.toFixed(3)}-${R}`, efecto: 'brota', crear: () => {
          const g = new THREE.Group();
          const c = cremas[id], ms: THREE.Matrix4[] = [], rnd = azar(k + 5);
          const rr = borde - 0.185, margen = 0.19 / rr;
          for (let i = 0; i < total; i++) {
            if (i % idsCrema.length !== k) continue;
            const a = A0 + margen + ((A1 - A0 - margen * 2) * i) / (total - 1);
            ms.push(matriz(Math.sin(a) * rr, cima - 0.01, Math.cos(a) * rr, c.r * (0.95 + rnd() * 0.1), 0, rnd() * TAU));
          }
          // Cordón pequeño en la base
          const pq = Math.round(R * 34);
          for (let i = 0; i < pq; i++) {
            if (i % idsCrema.length !== k) continue;
            const a = A0 + 0.05 + ((A1 - A0 - 0.1) * i) / (pq - 1);
            ms.push(matriz(Math.sin(a) * (borde + 0.02), 0, Math.cos(a) * (borde + 0.02), c.r * 0.46, 0, rnd() * TAU));
          }
          g.add(instancias(c.geom, c.mat, ms));
          return g;
        },
      }));
    }

    idsSolido.forEach((id, k) => plan.push({
      clave: `solido-${id}-${k}-${idsSolido.length}-${cima.toFixed(3)}-${R}-${idsCrema.length > 0}`, efecto: 'cae', crear: () => {
        const g = new THREE.Group();
        const rnd = azar(id === 'frutas-frescas' ? 33 : 57);
        const max = idsCrema.length ? borde - 0.44 : borde - 0.2;
        // Reparto en espiral, sin pisar el corte
        const puntos: Punto[] = [];
        const total = Math.round(20 * max * max * (idsCrema.length ? 1.5 : 1.15)) + 8;
        for (let i = 0; i < total * 2 && puntos.length < total; i++) {
          const r = 0.13 + (max - 0.13) * Math.sqrt((i + 0.5) / (total * 1.25)), a = i * 2.39996;
          if (r > max) break;
          const rel = ((a - CORTE_CENTRO + Math.PI) % TAU + TAU) % TAU - Math.PI;
          if (Math.abs(rel) < CORTE_MITAD || r * Math.sin(Math.min(Math.PI / 2, Math.abs(rel) - CORTE_MITAD)) < 0.11) continue;
          puntos.push([Math.sin(a) * r, Math.cos(a) * r]);
        }
        const mios = puntos.filter((_, i) => idsSolido.length === 1 || i % 2 === k);
        if (id === 'frutas-frescas') {
          const fr: THREE.Matrix4[] = [], ho: THREE.Matrix4[] = [], fb: THREE.Matrix4[] = [], ar: THREE.Matrix4[] = [];
          mios.forEach(([x, z], i) => {
            const ry = rnd() * TAU;
            if (i % 3 === 0) {
              const m = matriz(x, cima - 0.01, z, 0.25 + rnd() * 0.05, (rnd() - 0.5) * 0.5, ry, (rnd() - 0.5) * 0.5);
              fr.push(m);
            } else if (i % 3 === 1) fb.push(matriz(x, cima - 0.015, z, 0.215, (rnd() - 0.5) * 0.5, ry, (rnd() - 0.5) * 0.5));
            else for (let q = 0; q < 2; q++) ar.push(matriz(x + (rnd() - 0.5) * 0.16, cima + 0.055, z + (rnd() - 0.5) * 0.16, 0.13 + rnd() * 0.02));
            if (i % 4 === 0) ho.push(matriz(x + 0.1, cima + 0.02, z + 0.08, 0.17, 0.5, ry, 0.4));
          });
          g.add(instancias(gFrutilla, mFrutilla, fr), instancias(gFrambuesa, mFrambuesa, fb), instancias(gArandano, mArandano, ar), instancias(gHoja, mHoja, ho));
        } else {
          const ms: THREE.Matrix4[] = [];
          mios.forEach(([x, z]) => {
            const s = 0.13 + rnd() * 0.09;
            ms.push(matriz(x, cima + s * 0.3, z, s, (rnd() - 0.5) * 1.1, rnd() * TAU, (rnd() - 0.5) * 1.1));
            for (let q = 0; q < 2; q++) { const c = 0.03 + rnd() * 0.035; ms.push(matriz(x + (rnd() - 0.5) * 0.2, cima + 0.015, z + (rnd() - 0.5) * 0.2, c, rnd(), rnd() * TAU, rnd())); }
          });
          g.add(instancias(gTrozo, mTrozo, ms));
        }
        return g;
      },
    }));

    const texto = e.texto.trim();
    if (texto) plan.push({ clave: `colgante-${texto}-${cima.toFixed(3)}-${R}`, efecto: 'cae', crear: () => colgante(texto, cima, R) });
    return plan;
  }

  const k2 = (i: number) => (i % 2 ? 'mermelada-durazno' : 'crema-pastelera');

  // Colgante de letras entre dos brochetas, como los que arma Galdi.
  function colgante(texto: string, y: number, R: number) {
    const g = new THREE.Group();
    const letras = [...texto.toUpperCase()];
    const ancho = Math.max(1.5, R * 1.4), alto = 0.8, z = -R * 0.36;
    for (const s of [-1, 1]) {
      const palo = malla(new THREE.CylinderGeometry(0.014, 0.014, alto + 0.12, 8), mPalo);
      palo.position.set((s * ancho) / 2, y + (alto + 0.12) / 2 - 0.12, z);
      g.add(palo);
      const bola = malla(new THREE.SphereGeometry(0.035, 12, 10), mPalo);
      bola.position.set((s * ancho) / 2, y + alto, z);
      g.add(bola);
    }
    const panza = 0.15;
    const cuerda = (t: number) => new THREE.Vector3((t - 0.5) * ancho, y + alto - 0.05 - panza * (1 - Math.pow(2 * t - 1, 2)), z + 0.02);
    g.add(malla(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => cuerda(i / 12))), 40, 0.008, 5), mCuerda));
    const paso = Math.min(0.23, (ancho * 0.94) / letras.length);
    const colores = ['#c4704f', '#5c3317', '#d4a853'];
    let visibles = 0;
    letras.forEach((l, i) => {
      if (l === ' ') return;
      const t = 0.5 + ((i - (letras.length - 1) / 2) * paso) / ancho;
      const el = document.createElement('canvas');
      el.width = 96; el.height = 128;
      const c = el.getContext('2d')!;
      c.fillStyle = colores[visibles++ % 3];
      c.beginPath(); c.roundRect(2, 2, 92, 124, 16); c.fill();
      c.fillStyle = '#fffaf3';
      c.font = '600 84px Jost, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(l, 48, 70);
      const tex = new THREE.CanvasTexture(el);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const ficha = malla(new THREE.PlaneGeometry(paso * 0.88, paso * 1.17), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 }));
      ficha.userData.materialPropio = true;
      const p = cuerda(t);
      ficha.position.set(p.x, p.y - paso * 0.5, p.z + 0.012);
      ficha.rotation.z = (t - 0.5) * 0.35;
      g.add(ficha);
    });
    return g;
  }

  function actualizar(e: EstadoTorta) {
    const plan = planificar(e);
    const previas = new Map(piezas.map(p => [p.clave, p]));
    const ahora = performance.now();
    const primera = piezas.length === 0;
    let nuevas = 0;
    piezas = plan.map(pl => {
      const vieja = previas.get(pl.clave);
      if (vieja) { previas.delete(pl.clave); return vieja; }
      const grupo = pl.crear();
      giratorio.add(grupo);
      const pieza: Pieza = { grupo, clave: pl.clave, efecto: pl.efecto, desde: 0.9, dur: 520, t0: ahora + nuevas++ * (primera ? 35 : 22) };
      if (sinMovimiento) pieza.t0 = -1e6;
      return pieza;
    });
    previas.forEach(p => limpiar(p.grupo));
    pedir();
  }

  function encuadrar() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camara.aspect = w / h;
    // Que quepan el pedestal a lo ancho y el colgante a lo alto
    const tv = Math.tan(THREE.MathUtils.degToRad(camara.fov / 2));
    const dist = Math.max(1.62 / tv, 1.98 / (tv * camara.aspect));
    const alza = 0.33;
    camara.position.set(0, 0.5 + Math.sin(alza) * dist, Math.cos(alza) * dist);
    camara.lookAt(0, 0.5, 0);
    camara.updateProjectionMatrix();
    sucio = true;
    pedir();
  }

  function cuadro(ahora: number) {
    pendiente = 0;
    let vivo = false;
    for (const p of piezas) {
      const t = THREE.MathUtils.clamp((ahora - p.t0) / p.dur, 0, 1);
      if (t < 1) vivo = true;
      const s = 1 - Math.pow(1 - t, 3);
      const g = p.grupo;
      g.visible = t > 0;
      g.position.y = p.efecto === 'cae' ? (1 - s) * p.desde : 0;
      const e = p.efecto === 'crece' ? 0.82 + 0.18 * s : p.efecto === 'brota' ? 0.9 + 0.1 * s + Math.sin(t * Math.PI) * 0.03 : 1;
      g.scale.set(e, 1, e);
    }
    if (Math.abs(anguloMeta - angulo) > 0.0008) { angulo += (anguloMeta - angulo) * (sinMovimiento ? 1 : 0.16); vivo = true; }
    giratorio.rotation.y = angulo;
    if (vivo || sucio) renderer.render(escena, camara);
    sucio = false;
    if (vivo) pedir(false);
  }

  function pedir(marcar = true) {
    if (marcar) sucio = true;
    if (!pendiente) pendiente = requestAnimationFrame(cuadro);
  }

  // Arrastre horizontal para girar; el vertical queda para el scroll.
  let arrastre: { id: number; x: number } | null = null;
  const abajo = (ev: PointerEvent) => { arrastre = { id: ev.pointerId, x: ev.clientX }; canvas.setPointerCapture(ev.pointerId); };
  const mueve = (ev: PointerEvent) => {
    if (!arrastre || ev.pointerId !== arrastre.id) return;
    anguloMeta += ((ev.clientX - arrastre.x) / Math.max(canvas.clientWidth, 1)) * 4.2;
    arrastre.x = ev.clientX;
    pedir();
  };
  const arriba = () => { arrastre = null; };
  canvas.addEventListener('pointerdown', abajo);
  canvas.addEventListener('pointermove', mueve);
  canvas.addEventListener('pointerup', arriba);
  canvas.addEventListener('pointercancel', arriba);
  const recuperado = () => pedir();
  canvas.addEventListener('webglcontextrestored', recuperado);

  const ro = new ResizeObserver(encuadrar);
  ro.observe(canvas);
  encuadrar();

  return {
    actualizar,
    girar(rad) { anguloMeta += rad; pedir(); },
    destruir() {
      cancelAnimationFrame(pendiente);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', abajo);
      canvas.removeEventListener('pointermove', mueve);
      canvas.removeEventListener('pointerup', arriba);
      canvas.removeEventListener('pointercancel', arriba);
      canvas.removeEventListener('webglcontextrestored', recuperado);
      piezas.forEach(p => limpiar(p.grupo));
      piezas = [];
      entorno.dispose();
      renderer.dispose();
    },
  };
}
