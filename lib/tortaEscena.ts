// Escena 3D de "Arma tu Torta": dibuja la torta que el cliente va eligiendo.
// Módulo sin React; se carga con import() para no pesar en el resto del sitio.
// Todo es geometría y texturas generadas en el navegador, sin modelos externos.
//
// El armado sigue las tortas reales de Galdi (public/images/eventos/cumpleanos*):
// hojarasca con hojuelas por el costado, merengue a soplete en
// bizcocho y panqueque (como la Tres Leches), rosetones grandes en el borde, frutas y chocolate amontonados al centro, blonda.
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
  /** Compila los materiales sin bloquear la página y dibuja recién entonces. */
  preparar(): Promise<void>;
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

const COLOR_RELLENO: Record<string, string> = {
  'manjar': '#7e4a24',
  'crema-pastelera': '#ecd08a',
  'ganache-chocolate': '#33190e',
  'mermelada-guinda': '#5c0d1a',
  'mermelada-frambuesa': '#8e1830',
  'mermelada-durazno': '#cf7f2a',
  'crema-lucuma': '#cf9450',
  'frutas-conserva': '#e9c25a',
  'mantequilla-mani': '#a87440',
  'crema-diplomatica': '#f5e9cf',
};

const BRILLANTES = new Set(['manjar', 'ganache-chocolate', 'mermelada-guinda', 'mermelada-frambuesa', 'mermelada-durazno']);

const BASES: Record<string, { capas: number; espesor: number; relleno: number; onda: number }> = {
  bizcocho:  { capas: 4,  espesor: 0.2,   relleno: 0.075, onda: 0.018 },
  hojarasca: { capas: 9,  espesor: 0.06,  relleno: 0.052, onda: 0.02 },
  panqueque: { capas: 13, espesor: 0.046, relleno: 0.036, onda: 0.017 },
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

// Ruido fractal periódico en 0..1 sobre una grilla n x m.
function ruido(n: number, m: number, fx: number, fy: number, octavas: number, semilla: number) {
  const out = new Float32Array(n * m);
  const r = azar(semilla);
  let amp = 1, total = 0;
  for (let o = 0; o < octavas; o++) {
    const gx = fx << o, gy = fy << o;
    const g = Float32Array.from({ length: gx * gy }, () => r());
    for (let y = 0; y < m; y++) {
      const v = (y / m) * gy, y0 = Math.floor(v), ty = v - y0, sy = ty * ty * (3 - 2 * ty);
      const f0 = (y0 % gy) * gx, f1 = ((y0 + 1) % gy) * gx;
      for (let x = 0; x < n; x++) {
        const u = (x / n) * gx, x0 = Math.floor(u), tx = u - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % gx;
        const a = g[f0 + x0] + (g[f0 + x1] - g[f0 + x0]) * sx, b = g[f1 + x0] + (g[f1 + x1] - g[f1 + x0]) * sx;
        out[y * n + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp; amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

// Barre un perfil (r, y) cerrado alrededor del eje, con tapas en el corte.
// Grupo 0 = superficie exterior, grupo 1 = caras del corte. vCapa reparte la
// textura del corte entre el piso (0) y el techo (1) de cada capa.
function barrer(perfil: (ang: number) => Punto[], seg = 110, a0 = A0, a1 = A1, vCapa?: (j: number, n: number) => number) {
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
      // En las tapas la textura va plana, para que no se junte en el centro
      const an = p[(j + n - 1) % n], si = p[(j + 1) % n];
      if (Math.abs(si[1] - an[1]) < 0.35 * Math.abs(si[0] - an[0])) uv.push(Math.sin(ang) * r * 0.16, Math.cos(ang) * r * 0.55);
      else uv.push(ang / TAU, largo);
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
    p.forEach(([r, y], j) => {
      pos.push(Math.sin(ang) * r, y, Math.cos(ang) * r);
      uv.push(r * 0.8 + lado * 0.37, vCapa ? vCapa(j, n) : y);
    });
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

type Pintor = (i: number, x: number, y: number) => [number, number, number];

// Textura de color pintada pixel a pixel (valores 0..255 en sRGB).
function textura(w: number, h: number, pintar: Pintor, color = true, repetir: [number, number] = [1, 1]) {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  const c = el.getContext('2d')!;
  const im = c.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, p = pintar(i, x / w, 1 - y / h);
    im.data[i * 4] = p[0]; im.data[i * 4 + 1] = p[1]; im.data[i * 4 + 2] = p[2]; im.data[i * 4 + 3] = 255;
  }
  c.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repetir);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function lienzo(w: number, h: number, pintar: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  pintar(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type RGB = [number, number, number];
const mezcla = (a: RGB, b: RGB, t: number): RGB => { const k = Math.min(1, Math.max(0, t)); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };
const paso = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Miga del corte: v = 0 es el piso de la capa y v = 1 el techo, con la corteza dorada.
function migas(tipo: 'bizcocho' | 'hojarasca' | 'panqueque') {
  const w = 512, h = 256;
  const fino = tipo === 'hojarasca' ? ruido(w, h, 14, 40, 3, 3) : ruido(w, h, 120, 22, 2, 4);
  const poros = tipo === 'hojarasca' ? ruido(w, h, 7, 12, 3, 8) : ruido(w, h, tipo === 'bizcocho' ? 84 : 64, tipo === 'bizcocho' ? 16 : 5, 3, 9);
  const manchas = ruido(w, h, 5, 2, 2, 12);
  const col = { bizcocho: { a: [234, 203, 142], b: [186, 138, 76], c: [160, 102, 50] }, hojarasca: { a: [230, 196, 138], b: [152, 100, 50], c: [176, 120, 64] }, panqueque: { a: [228, 194, 128], b: [184, 134, 70], c: [134, 82, 38] } }[tipo] as { a: RGB; b: RGB; c: RGB };
  const alto = (i: number) => (tipo === 'hojarasca' ? paso(0.38, 0.62, fino[i]) * 0.75 + poros[i] * 0.25 : 1 - paso(0.56, 0.72, poros[i]) * 0.8 - (1 - fino[i]) * 0.25);
  const mapa = textura(w, h, (i, _x, v) => {
    let c = mezcla(col.b, col.a, alto(i) * 0.85 + manchas[i] * 0.25);
    const bordeC = tipo === 'bizcocho' ? 0.05 : 0.16;
    const orilla = Math.max(paso(bordeC, 0, v), paso(1 - bordeC, 1, v));
    c = mezcla(c, col.c, orilla * (0.55 + manchas[i] * 0.4));
    return c;
  });
  const relieve = textura(w, h, i => { const k = alto(i) * 255; return [k, k, k]; }, false);
  mapa.wrapT = relieve.wrapT = THREE.ClampToEdgeWrapping;
  return { mapa, relieve };
}

// Rosetón de manga rizada: una estrella que sube en espiral, como en las tortas de Galdi.
function geomRoseton(vueltas: number, lobulos: number, alto: number) {
  const pasos = 72, cols = lobulos * 6;
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  const centro = (t: number) => { const a = t * vueltas * TAU, r = 0.6 * Math.pow(1 - t, 0.85); return new THREE.Vector3(Math.sin(a) * r, 0.26 + Math.pow(t, 1.15) * alto, Math.cos(a) * r); };
  const arriba = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= pasos; i++) {
    const t = i / pasos;
    const p = centro(t), tg = centro(Math.min(1, t + 0.01)).sub(centro(Math.max(0, t - 0.01))).normalize();
    const lado = new THREE.Vector3().crossVectors(tg, arriba).normalize();
    const nor = new THREE.Vector3().crossVectors(lado, tg).normalize();
    const g = 0.42 * Math.min(1, 0.35 + t * 9) * Math.pow(Math.max(0, 1 - Math.pow(t, 2.6)), 0.75);
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * TAU, cresta = Math.pow(Math.abs(Math.cos((a * lobulos) / 2)), 0.7);
      const r = g * (0.6 + 0.4 * cresta), b = a + t * 5;
      const q = p.clone().addScaledVector(lado, Math.cos(b) * r).addScaledVector(nor, Math.sin(b) * r);
      pos.push(q.x, Math.max(-0.02, q.y), q.z);
      const luz = 0.72 + 0.28 * cresta;
      col.push(luz, luz, luz);
    }
  }
  const m = cols + 1;
  for (let i = 0; i < pasos; i++) for (let j = 0; j < cols; j++) {
    const a = i * m + j;
    idx.push(a, a + m, a + 1, a + 1, a + m, a + m + 1);
  }
  return cerrar(pos, idx, col);
}

// Copo de merengue: base ancha, surcos redondos y punta fina levemente doblada.
function geomCopo(lobulos: number, giro: number, alto: number, tostado: number) {
  const filas = 26, cols = lobulos * 7;
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  const nr = ruido(64, 64, 6, 6, 3, 77);
  const claro: RGB = [1, 1, 1], miel: RGB = [0.72, 0.36, 0.1], quemado: RGB = [0.2, 0.07, 0.02];
  for (let i = 0; i <= filas; i++) {
    const t = i / filas;
    const radio = i === filas ? 0 : 0.98 * Math.pow(1 - t, 0.72) * (0.78 + 0.5 * t * (1 - t) * 2) + 0.18 * Math.sin(Math.min(1, t * 5) * Math.PI) * (1 - t);
    const dx = Math.pow(t, 5) * 0.16;
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * TAU, cresta = Math.pow(Math.abs(Math.cos((a * lobulos) / 2)), 0.6);
      const r = radio * (0.72 + 0.28 * cresta), b = a + t * giro;
      pos.push(Math.sin(b) * r + dx, t * alto, Math.cos(b) * r);
      const q = nr[(Math.floor((j / cols) * 63.9) << 6) + Math.floor(t * 63)];
      const k = tostado * paso(0.35, 0.85, t * 0.75 + cresta * 0.3 + (q - 0.5) * 1.1);
      const luz = 0.84 + 0.16 * cresta;
      const c = mezcla(mezcla(claro, miel, k), quemado, paso(0.86, 1, t) * tostado * 0.9);
      col.push(c[0] * luz, c[1] * luz, c[2] * luz);
    }
  }
  const m = cols + 1;
  for (let i = 0; i < filas; i++) for (let j = 0; j < cols; j++) {
    const a = i * m + j;
    idx.push(a, a + 1, a + m, a + 1, a + m + 1, a + m);
  }
  return cerrar(pos, idx, col);
}

function cerrar(pos: number[], idx: number[], col: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Hojuela quebrada: lámina irregular y combada.
function geomHojuela(semilla: number) {
  const r = azar(semilla), n = 9, pos: number[] = [0, 0, 0.1], idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r() * 0.4, l = 0.34 + r() * 0.2;
    pos.push(Math.cos(a) * l * 1.3, Math.sin(a) * l, Math.cos(a * 2 + semilla) * 0.09 + (r() - 0.5) * 0.08);
    idx.push(0, 1 + i, 1 + ((i + 1) % n));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const s = g.toNonIndexed();
  s.computeVertexNormals();
  g.dispose();
  return s;
}

// Rizo de chocolate: cinta enrollada.
function geomRizo(vuelta: number) {
  const n = 14, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * vuelta, r = 0.34 + t * 0.14;
    for (const z of [-0.5, 0.5]) pos.push(Math.cos(a) * r, Math.sin(a) * r, z * (0.75 + 0.25 * Math.sin(t * 9)) + t * 0.25);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const radioFrutilla = (t: number) => Math.max(0.001, 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.72) * (1 - 0.1 * t));

function geomFrutilla(media: boolean) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 22; i++) { const t = i / 22; pts.push(new THREE.Vector2(radioFrutilla(t), t * 1.2)); }
  return new THREE.LatheGeometry(pts, media ? 16 : 28, 0, media ? Math.PI : TAU);
}

// Cara cortada de la media frutilla.
function geomCaraFrutilla() {
  const f = new THREE.Shape();
  for (let i = 0; i <= 22; i++) { const t = i / 22, y = t * 1.2; if (i) f.lineTo(radioFrutilla(t), y); else f.moveTo(radioFrutilla(t), y); }
  for (let i = 22; i >= 0; i--) { const t = i / 22; f.lineTo(-radioFrutilla(t), t * 1.2); }
  const g = new THREE.ShapeGeometry(f);
  g.rotateY(-Math.PI / 2);
  const p = g.getAttribute('position'), uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) + 0.5, p.getY(i) / 1.2);
  return g;
}

function geomFrambuesa() {
  const partes: THREE.BufferGeometry[] = [];
  const n = 44, r = azar(4);
  for (let i = 0; i < n; i++) {
    const v = 1 - (1.86 * (i + 0.5)) / n, a = i * 2.39996, q = Math.sqrt(1 - v * v);
    const s = new THREE.IcosahedronGeometry(0.098 + r() * 0.018, 1);
    const ancho = 0.4 * (1 - 0.22 * v);
    s.translate(Math.sin(a) * q * ancho, 0.46 + v * 0.44, Math.cos(a) * q * ancho);
    partes.push(s);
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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== 'production';
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const escena = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cuarto = new RoomEnvironment();
  const entorno = pmrem.fromScene(cuarto, 0.05);
  escena.environment = entorno.texture;
  escena.environmentIntensity = 0.26;
  cuarto.dispose();
  pmrem.dispose();

  const camara = new THREE.PerspectiveCamera(26, 1, 1, 30);

  // Dos luces con sombra: ventana lateral y cielo. En reposo se mueven entre
  // muestras y se promedian, lo que da sombras blandas y oclusión de verdad.
  const SOL = new THREE.Vector3(-4.4, 4.3, 2.6), CIELO = new THREE.Vector3(1.2, 6, 3);
  function luz(color: string, fuerza: number, pos: THREE.Vector3) {
    const l = new THREE.DirectionalLight(color, fuerza);
    l.position.copy(pos);
    l.target.position.set(0, 0.3, 0);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    const c = l.shadow.camera;
    c.left = c.bottom = -2.4; c.right = c.top = 2.4; c.near = 0.5; c.far = 12;
    l.shadow.radius = 2.5;
    l.shadow.bias = -0.0007;
    l.shadow.normalBias = 0.012;
    escena.add(l, l.target);
    return l;
  }
  const sol = luz('#ffe9cc', 2.75, SOL), cielo = luz('#fff4e8', 1.4, CIELO);

  const giratorio = new THREE.Group();
  escena.add(giratorio);

  // ── Pedestal de loza y blonda ──
  const loza = new THREE.MeshPhysicalMaterial({ color: '#ede3d6', roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 1.6 });
  const perfilPie: Punto[] = [[0.001, 0], [1.72, 0], [1.8, 0.05], [1.86, 0.06], [1.88, 0.035], [1.84, -0.03], [1.68, -0.09], [0.7, -0.14], [0.38, -0.2], [0.27, -0.34], [0.27, -0.48], [0.42, -0.64], [0.78, -0.74], [0.84, -0.79], [0.001, -0.79]];
  const curvaPie = new THREE.SplineCurve(perfilPie.map(([x, y]) => new THREE.Vector2(x, y)).reverse());
  const pie = new THREE.Mesh(new THREE.LatheGeometry(curvaPie.getPoints(90), 96), loza);
  pie.receiveShadow = pie.castShadow = true;
  escena.add(pie);
  const texSombra = lienzo(256, 256, c => {
    const d = c.createRadialGradient(128, 128, 20, 128, 128, 128);
    d.addColorStop(0, 'rgba(92,51,23,0.42)'); d.addColorStop(0.45, 'rgba(92,51,23,0.2)'); d.addColorStop(1, 'rgba(92,51,23,0)');
    c.fillStyle = d; c.fillRect(0, 0, 256, 256);
  });
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 3.9), new THREE.MeshBasicMaterial({ map: texSombra, transparent: true, depthWrite: false }));
  piso.rotation.x = -Math.PI / 2;
  piso.position.set(0.1, -0.81, 0.05);
  escena.add(piso);

  const texBlonda = lienzo(1024, 1024, c => {
    const N = 30;
    c.translate(512, 512);
    c.fillStyle = '#fff';
    c.beginPath();
    for (let i = 0; i <= 720; i++) { const a = (i / 720) * TAU, r = 474 + 32 * Math.abs(Math.sin((a * N) / 2)); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    c.fill();
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < N; i++) {
      c.save(); c.rotate(((i + 0.5) / N) * TAU);
      const o = (x: number, y: number, rx: number, ry: number) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); };
      o(478, 0, 9, 9); o(455, 20, 6, 8); o(455, -20, 6, 8); o(430, 0, 14, 7); o(428, 28, 8, 6); o(400, 14, 7, 9); o(400, -14, 7, 9);
      c.restore();
    }
  });
  const blonda = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: texBlonda, color: '#fffdf8', alphaTest: 0.5, roughness: 0.95 }));
  blonda.rotation.x = -Math.PI / 2;
  blonda.position.y = 0.006;
  blonda.receiveShadow = true;
  escena.add(blonda);
  const BASE_Y = 0.012;
  giratorio.position.y = BASE_Y;

  // ── Materiales ──
  const std = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness: 0.85, ...o });
  const nGrueso = ruido(256, 256, 6, 6, 4, 31), nLiso = ruido(256, 256, 5, 24, 3, 32);
  const relieveRelleno = textura(256, 256, i => { const k = nGrueso[i] * 255; return [k, k, k]; }, false, [2.5, 5]);
  const relieveCrema = textura(256, 256, i => { const k = (nLiso[i] * 0.55 + nGrueso[i] * 0.45) * 255; return [k, k, k]; }, false, [5, 1.3]);
  const relieveBano = textura(256, 256, i => { const k = nGrueso[i] * 255; return [k, k, k]; }, false, [4, 1]);
  const matBase: Record<string, [THREE.Material, THREE.Material]> = {};
  for (const t of ['bizcocho', 'hojarasca', 'panqueque'] as const) {
    const { mapa, relieve } = migas(t);
    matBase[t] = [std({ color: t === 'hojarasca' ? '#cda06a' : '#bd8e5a', bumpMap: relieveBano, bumpScale: 3 }), std({ map: mapa, bumpMap: relieve, bumpScale: t === 'panqueque' ? 2 : 4, roughness: 0.95 })];
  }
  const matRelleno: Record<string, THREE.Material> = {};
  for (const [id, color] of Object.entries(COLOR_RELLENO)) {
    const b = BRILLANTES.has(id);
    matRelleno[id] = std({ color, roughness: b ? 0.3 : 0.6, clearcoat: b ? 0.5 : 0, clearcoatRoughness: 0.3, bumpMap: relieveRelleno, bumpScale: id.startsWith('mermelada') || id === 'mantequilla-mani' ? 6 : 2.5 });
  }

  const matCrema = (color: string) => std({ color, vertexColors: true, roughness: 0.55, sheen: 0.3, sheenColor: new THREE.Color('#fff3e0') });
  const matCubierta = (color: string) => std({ color, roughness: 0.6, bumpMap: relieveCrema, bumpScale: 2.2 });
  const cremas: Record<string, { mat: THREE.Material; bano: THREE.Material; geom: THREE.BufferGeometry }> = {
    'chantilly': { mat: matCrema('#fffaf0'), bano: matCubierta('#fdf6ea'), geom: geomRoseton(2, 8, 0.66) },
    'crema-diplomatica-deco': { mat: matCrema('#f6e6bf'), bano: matCubierta('#f5e5c0'), geom: geomRoseton(1.5, 10, 0.56) },
    'merengue': { mat: matCrema('#fffdf8'), bano: matCubierta('#fffaf2'), geom: geomCopo(8, 0.8, 1.12, 0.03) },
  };
  const gCopoTostado = geomCopo(8, 1.1, 1.05, 1);
  const gPerla = geomCopo(8, 1.2, 0.95, 0), gPerlaTostada = geomCopo(8, 1.2, 0.95, 0.9);
  const matMigada = matCubierta('#e0c190');
  const matMoka = matCubierta('#d3a673');
  const matManjar = std({ color: '#8a5028', vertexColors: true, roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.3 });

  // Merengue a soplete: el dorado marca las crestas que deja la espátula.
  const nTost = ruido(1024, 256, 11, 6, 5, 41), nVeta = ruido(1024, 256, 9, 30, 5, 42);
  // Surcos de peineta en una franja del costado, con la cresta más tostada
  const surcos = (i: number, v: number) => paso(0.28, 0.36, v) * paso(0.62, 0.52, v) * paso(0.38, 0.52, nVeta[i]) * paso(0.35, 0.95, Math.sin(v * 120 + nTost[i] * 3));
  const quemado = (i: number, v: number) => paso(0.36, 0.74, nTost[i]) * (0.22 + 0.95 * paso(0.4, 0.7, nVeta[i])) + surcos(i, v) * 0.6;
  const texTostada = textura(1024, 256, (i, _x, v) => {
    const k = quemado(i, v);
    return mezcla(mezcla([255, 249, 238], [212, 160, 98], paso(0.04, 0.6, k)), [138, 80, 38], paso(0.6, 1.15, k));
  });
  const relTostada = textura(1024, 256, (i, _x, v) => { const k = (0.45 + 0.2 * surcos(i, v) + (nVeta[i] - 0.5) * 0.6) * 255; return [k, k, k]; }, false);
  const matTostada = std({ map: texTostada, bumpMap: relTostada, bumpScale: 2.6, roughness: 0.62 });

  const banos: Record<string, THREE.Material> = {
    'ganache': std({ color: '#32180d', roughness: 0.27, envMapIntensity: 1.3, clearcoat: 0.5, clearcoatRoughness: 0.22, bumpMap: relieveBano, bumpScale: 1.6 }),
    'manjar-deco': std({ color: '#8a5028', roughness: 0.27, envMapIntensity: 1.3, clearcoat: 0.5, clearcoatRoughness: 0.22, bumpMap: relieveBano, bumpScale: 1.6 }),
  };
  const matGanacheEspatula = std({ color: '#40200f', roughness: 0.36, envMapIntensity: 1.2, clearcoat: 0.3, clearcoatRoughness: 0.35, bumpMap: relieveBano, bumpScale: 1.2 });

  // Hojuelas, chocolate y frutas
  const gHojuelas = [1, 2, 3].map(geomHojuela);
  const mHojuela = std({ color: '#ffffff', roughness: 0.9 });
  const gRizos = [geomRizo(3.6), geomRizo(5.2), geomRizo(2.2)], gTrozo = geomTrozo();
  const mChoco = std({ color: '#2e170d', roughness: 0.42, clearcoat: 0.15, clearcoatRoughness: 0.4 });
  const gFrutilla = geomFrutilla(false), gMedia = geomFrutilla(true), gCara = geomCaraFrutilla(), gFrambuesa = geomFrambuesa();
  const semilla = (x: number, v: number) => {
    const fila = v * 11, f = Math.floor(fila), u = x * 14 + (f % 2) * 0.5;
    return Math.hypot((u - Math.floor(u) - 0.5) * 1.5, fila - f - 0.5);
  };
  const nFr = ruido(256, 256, 8, 5, 3, 61);
  const mFrutilla = std({
    map: textura(256, 256, (i, x, v) => {
      const d = semilla(x, v);
      if (d < 0.13) return [226, 178, 92];
      return mezcla([120, 8, 12], mezcla([184, 18, 22], [212, 60, 40], paso(0.82, 1, v) * 0.8 + (nFr[i] - 0.5) * 0.7), paso(0.12, 0.32, d));
    }),
    bumpMap: textura(256, 256, (_i, x, v) => { const d = semilla(x, v), k = (d < 0.12 ? 0.5 : paso(0.1, 0.42, d)) * 255; return [k, k, k]; }, false),
    bumpScale: 4, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.25,
  });
  const mCara = std({
    map: textura(256, 256, (i, x, v) => {
      const r = radioFrutilla(v), q = Math.abs(x - 0.5) / Math.max(0.02, r);
      const fibra = 0.5 + 0.5 * Math.sin(Math.atan2(v - 0.55, x - 0.5) * 46);
      let c = mezcla([250, 214, 190], [226, 92, 70], paso(0.12, 0.75, q) * (0.75 + fibra * 0.25) + (nFr[i] - 0.5) * 0.4);
      c = mezcla(c, [186, 18, 24], paso(0.78, 0.97, q));
      return mezcla(c, [255, 236, 218], paso(0.2, 0.02, q) * paso(0.05, 0.25, v) * paso(0.95, 0.7, v) * 0.7);
    }),
    roughness: 0.32, clearcoat: 0.4,
  });
  const mFrambuesa = std({ color: '#8f1026', roughness: 0.46, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color('#d8707c') });
  const gHoja = (() => {
    const g = new THREE.PlaneGeometry(1, 1, 8, 10), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const v = p.getY(i) + 0.5, x = p.getX(i) * 2;
      const an = 0.34 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(v, 0.8))), 0.8) * (1 + 0.06 * Math.sin(v * 60));
      p.setXYZ(i, x * an, v, Math.abs(x) * 0.1 - v * v * 0.25 + 0.03 * Math.sin(v * 22 - Math.abs(x) * 5));
    }
    g.computeVertexNormals();
    return g;
  })();
  const mHoja = std({ color: '#3f7a2c', roughness: 0.55 });
  const mPalo = std({ color: '#d0a56b', roughness: 0.7 });
  const mCuerda = std({ color: '#a5824f', roughness: 0.95 });

  // ── Animación por piezas ──
  interface Pieza { grupo: THREE.Group; clave: string; t0: number; dur: number; efecto: 'cae' | 'brota' | 'crece' }
  let piezas: Pieza[] = [];
  let pendiente = 0;
  let muestra = 0;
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

  function instancias(g: THREE.BufferGeometry, m: THREE.Material, matrices: THREE.Matrix4[], colores?: THREE.Color[]) {
    const x = new THREE.InstancedMesh(g, m, matrices.length);
    matrices.forEach((mt, i) => { x.setMatrixAt(i, mt); if (colores) x.setColorAt(i, colores[i]); });
    x.castShadow = x.receiveShadow = true;
    x.frustumCulled = false;
    return x;
  }

  type Escala = number | [number, number, number];
  const matriz = (x: number, y: number, z: number, s: Escala, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s));

  // Distancia desde un punto de la torta hasta las caras del corte (0 si está en el hueco).
  function holgura(r: number, a: number) {
    const rel = Math.abs(((a - CORTE_CENTRO + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (rel < CORTE_MITAD) return 0;
    return r * Math.sin(Math.min(Math.PI / 2, rel - CORTE_MITAD));
  }

  // Cubre el costado con piezas pequeñas pegadas a la crema.
  function costado(R: number, H: number, cantidad: number, poner: (a: number, y: number, r: () => number) => void, semilla: number) {
    const r = azar(semilla);
    for (let i = 0; i < cantidad; i++) poner(A0 + 0.015 + (A1 - A0 - 0.03) * ((i * 0.61803399 + r() * 0.02) % 1), H * ((i + r()) / cantidad), r);
  }

  interface Plano { clave: string; efecto: Pieza['efecto']; crear: () => THREE.Group }

  // Describe todas las piezas de la torta. La clave decide qué se reconstruye.
  function planificar(e: EstadoTorta): Plano[] {
    const R = RADIO[e.tamanio] ?? RADIO.M;
    const b = BASES[e.base] ?? BASES.bizcocho;
    const plan: Plano[] = [];
    const H = b.capas * b.espesor + (b.capas - 1) * b.relleno;

    // Límites ondulados que comparten cada capa y su relleno, para que calcen.
    const limite = (k: number, r: number, a: number) => {
      const i = k >> 1, y = i * (b.espesor + b.relleno) + (k % 2) * b.espesor;
      if (k === 0 || k === 2 * b.capas - 1) return y;
      return y + b.onda * (0.55 * Math.sin(r * 5.1 + k * 1.9 + a * 2) + 0.45 * Math.sin(r * 11.7 - k * 2.6 + a * 3));
    };
    const NR = 14;
    const estrato = (k: number, a: number, radio: number, panza: number): Punto[] => {
      const p: Punto[] = [];
      for (let q = 0; q <= NR; q++) { const r = 0.001 + (radio * q) / NR; p.push([r, limite(k, r, a)]); }
      const y0 = limite(k, radio, a), y1 = limite(k + 1, radio, a);
      for (let q = 1; q <= 4; q++) { const t = q / 5; p.push([radio + Math.sin(t * Math.PI) * panza, y0 + (y1 - y0) * t]); }
      for (let q = NR; q >= 0; q--) { const r = 0.001 + (radio * q) / NR; p.push([r, limite(k + 1, r, a)]); }
      return p;
    };
    const vEstrato = (j: number) => (j <= NR ? 0.02 : j >= NR + 5 ? 0.98 : (j - NR) / 5);

    for (let i = 0; i < b.capas; i++) {
      plan.push({
        clave: `capa-${e.base}-${i}-${R}`, efecto: 'cae', crear: () => {
          const g = new THREE.Group(), o = ondas(i * 17 + 5, 6);
          g.add(malla(barrer(a => estrato(i * 2, a, R - 0.035 + o(a) * 0.012, 0.014), 90, A0, A1, vEstrato), matBase[e.base] ?? matBase.bizcocho));
          return g;
        },
      });
      if (i < b.capas - 1) {
        const id = e.rellenos.length ? e.rellenos[i % e.rellenos.length] : 'crema-diplomatica';
        const vacio = !e.rellenos.length;
        plan.push({
          clave: `rell-${e.base}-${i}-${vacio ? 'nada' : id}-${R}`, efecto: 'crece', crear: () => {
            const g = new THREE.Group(), o = ondas(i * 13 + 71, 7), m = matRelleno[id];
            // Sobresale apenas del corte, como cuando el cuchillo arrastra el relleno
            const d = vacio ? 0 : 0.007;
            g.add(malla(barrer(a => estrato(i * 2 + 1, a, R - 0.04 + o(a) * 0.014, vacio ? 0 : 0.02), 90, A0 - d, A1 + d), [m, m]));
            if (id === 'frutas-conserva' && b.relleno > 0.045) {
              const rnd = azar(i + 90), ms: THREE.Matrix4[] = [], cs: THREE.Color[] = [];
              for (const a of [A0 - 0.004, A1 + 0.004]) for (let k = 0; k < 8; k++) {
                const r = R * (0.1 + 0.84 * ((k + rnd() * 0.7) / 8));
                ms.push(matriz(Math.sin(a) * r, (limite(i * 2 + 1, r, a) + limite(i * 2 + 2, r, a)) / 2, Math.cos(a) * r, [0.05, b.relleno * 1.1, 0.07 + rnd() * 0.05], 0, a, rnd() * 0.6));
                cs.push(new THREE.Color(rnd() < 0.5 ? '#f0c548' : '#e2882c'));
              }
              g.add(instancias(gTrozo, mHojuela, ms, cs));
            }
            return g;
          },
        });
      }
    }

    const idsCrema = e.decoraciones.filter(d => cremas[d]);
    const idsBano = e.decoraciones.filter(d => banos[d]);
    const frutas = e.decoraciones.includes('frutas-frescas'), choco = e.decoraciones.includes('trozos-chocolate');
    const hojarasca = e.base === 'hojarasca';
    const soplete = idsCrema[0] === 'merengue' && !hojarasca;
    const espatula = !idsCrema.length && idsBano[0] === 'ganache' && !hojarasca;
    const chocoCostado = choco && !idsCrema.length && !idsBano.length && !hojarasca;
    const vestida = e.decoraciones.length > 0;
    const techo = vestida ? H + 0.05 : H, borde = vestida ? R + 0.035 : R;

    if (vestida) {
      const tipo = soplete ? 'soplete' : espatula ? 'espatula' : idsCrema[0] ?? (idsBano[0] === 'manjar-deco' ? 'manjar' : 'lisa');
      const m = soplete ? matTostada : espatula ? matGanacheEspatula : hojarasca && !idsCrema.length ? matMigada : idsCrema.length ? cremas[idsCrema[0]].bano : tipo === 'manjar' ? matMoka : cremas.chantilly.bano;
      plan.push({
        clave: `cubierta-${tipo}-${e.base}-${R}`, efecto: 'crece', crear: () => {
          const g = new THREE.Group(), o = ondas(44, 6), o2 = ondas(9, 4);
          const relieve = (a: number, y: number) => {
            if (soplete) return 0.009 * Math.sin(y * 120) * paso(0.28, 0.36, y) * paso(0.62, 0.52, y) + 0.018 * o2(a + y * 1.3);
            if (espatula) { const u = a * 2.3 + y * 1.6, d = u - Math.floor(u); return 0.03 * paso(0, 0.12, d) * (1 - d) + 0.008 * Math.sin(y * 40 + a * 6) * (1 - d); }
            return 0.006 * o2(a + y * 0.8) + 0.0025 * Math.sin(a * 90 + o(a) * 3);
          };
          const cima = (a: number, r: number) => (espatula ? 0.016 * Math.sin(r * 34 + a * 1.0) * paso(0, 0.2, r) + 0.008 * o(a) * r : soplete ? 0.022 * Math.sin(a * 9 + r * 4 + o(a) * 2) * paso(0.05, 0.5, r) : 0.003 * Math.sin(r * 20 + o(a)));
          g.add(malla(barrer(a => {
            const p: Punto[] = [[R - 0.045, 0.0]];
            const N = soplete ? 150 : 34;
            for (let k = 0; k <= N; k++) { const y = (k / N) * (techo - 0.05); p.push([borde + relieve(a, y), y]); }
            const re = relieve(a, techo - 0.05);
            for (let k = 1; k <= 4; k++) { const t = (k / 4) * (Math.PI / 2); p.push([borde - 0.05 + Math.cos(t) * (0.05 + re), techo - 0.05 + Math.sin(t) * 0.05]); }
            const NT = 22;
            for (let k = 1; k <= NT; k++) { const r = Math.max(0.001, (borde - 0.05) * (1 - k / NT)); p.push([r, techo + cima(a, r)]); }
            p.push([0.001, H - 0.004], [R - 0.045, H - 0.004]);
            return p;
          }, 240), hojarasca ? [m, cremas['crema-diplomatica-deco'].bano] : [m, m]));
          return g;
        },
      });
    }

    if (vestida && hojarasca) plan.push({
      clave: `hojuelas-${R}`, efecto: 'crece', crear: () => {
        const g = new THREE.Group();
        const ms: THREE.Matrix4[][] = [[], [], []], cs: THREE.Color[][] = [[], [], []];
        const tonos = ['#e2c08c', '#d8b078', '#ecd2a4', '#d0a56c', '#e9cfa2', '#c08f58', '#e2c08e'];
        costado(R, H, Math.round(3400 * R), (a, y, r) => {
          const k = Math.floor(r() * 3), s = 0.022 + Math.pow(r(), 4) * 0.115, sale = 0.002 + r() * 0.026;
          ms[k].push(matriz(Math.sin(a) * (borde + sale), Math.max(0.02, y), Math.cos(a) * (borde + sale), s, (r() - 0.5) * 1.1, a + (r() - 0.5), r() * TAU));
          cs[k].push(new THREE.Color(tonos[Math.floor(r() * tonos.length)]).multiplyScalar(0.85 + r() * 0.2));
        }, 71);
        const r = azar(72);
        for (let i = 0; i < 46; i++) {
          const a = A0 + (A1 - A0) * r(), d = borde + 0.06 + Math.pow(r(), 2) * 0.2, k = i % 3, s = 0.02 + r() * 0.045;
          ms[k].push(matriz(Math.sin(a) * d, 0.012, Math.cos(a) * d, s, Math.PI / 2 + (r() - 0.5) * 0.6, r() * TAU, 0));
          cs[k].push(new THREE.Color(tonos[i % tonos.length]));
        }
        gHojuelas.forEach((h, k) => g.add(instancias(h, mHojuela, ms[k], cs[k])));
        return g;
      },
    });

    if (chocoCostado) plan.push({
      clave: `choco-costado-${R}-${H}`, efecto: 'crece', crear: () => {
        const g = new THREE.Group(), ms: THREE.Matrix4[] = [];
        costado(R, H, Math.round(1500 * R), (a, y, r) => {
          const s = 0.03 + r() * 0.06;
          ms.push(matriz(Math.sin(a) * (borde + 0.01), Math.max(0.015, y), Math.cos(a) * (borde + 0.01), [s * 1.5, s * 0.5, s * 0.35], (r() - 0.5) * 1.2, a + (r() - 0.5) * 0.9, r() * TAU));
        }, 73);
        g.add(instancias(gTrozo, mChoco, ms));
        return g;
      },
    });

    idsBano.forEach((id, n) => {
      if (espatula && id === 'ganache') return;
      const extra = (hojarasca ? 0.03 : 0) + (espatula ? 0.03 : 0);
      const y0 = techo + n * 0.014, Rb = borde + 0.004 + n * 0.012 + extra;
      plan.push({
        clave: `bano-${id}-${n}-${y0.toFixed(3)}-${Rb.toFixed(3)}`, efecto: 'crece', crear: () => {
          const g = new THREE.Group(), r = azar(n ? 15 : 8);
          const N = Math.round((n ? 15 : 24) * R / 1.17), tope = hojarasca ? 0.22 : 0.72;
          const gotas = Array.from({ length: N }, (_, i) => ({ a: A0 + ((A1 - A0) * (i + 0.5 + (r() - 0.5) * 0.7)) / N, l: 0.06 + Math.pow(r(), 1.7) * tope, w: 0.03 + r() * 0.017 }));
          const caida = (a: number) => {
            let l = 0.075 + 0.02 * Math.sin(a * 9) + 0.014 * Math.sin(a * 23), gordo = 0;
            for (const q of gotas) {
              const d = Math.abs(a - q.a) * R / q.w;
              if (d < 3.4) { const f = Math.exp(-Math.pow(d, 4) * 0.4); l = Math.max(l, 0.075 + q.l * f + 0.05 * Math.exp(-d * d * 0.35)); gordo = Math.max(gordo, Math.exp(-d * d * 0.9)); }
            }
            return [Math.min(l, H - 0.08), gordo];
          };
          g.add(malla(barrer(a => {
            const [L, f] = caida(a), cuerpo = 0.014 + 0.02 * f, punta = 0.018 + 0.03 * f;
            const p: Punto[] = [[0.001, y0 - 0.002], [Rb - 0.06, y0 - 0.002], [Rb - 0.006, y0 - 0.05], [Rb - 0.006, y0 - L]];
            for (let k = 1; k <= 7; k++) { const t = (k / 7) * Math.PI * 0.5; p.push([Rb + Math.sin(t) * punta, y0 - L - Math.cos(t) * 0.02 + Math.sin(t) * 0.03]); }
            for (let k = 1; k <= 7; k++) { const t = k / 7; p.push([Rb + punta + (cuerpo - punta) * paso(0, 0.45, t), y0 - L + 0.03 + (L - 0.09) * t]); }
            for (let k = 1; k <= 5; k++) { const t = (k / 5) * (Math.PI / 2); p.push([Rb - 0.06 + Math.cos(t) * (0.06 + cuerpo), y0 - 0.05 + Math.sin(t) * 0.085]); }
            for (let k = 1; k <= 6; k++) p.push([(Rb - 0.06) * (1 - k / 6) + 0.001, y0 + 0.034]);
            return p;
          }, 640), [banos[id], banos[id]]));
          return g;
        },
      });
    });
    const conBano = idsBano.length - (espatula ? 1 : 0);
    const cima = techo + (conBano > 0 ? 0.034 + (conBano - 1) * 0.014 : 0);

    // ── Borde de rosetones y cordón inferior ──
    const soloManjar = !idsCrema.length && idsBano.includes('manjar-deco');
    const anillos: { id: string; geom: THREE.BufferGeometry; perla: THREE.BufferGeometry; mat: THREE.Material }[] = idsCrema.map(id => ({
      id, mat: cremas[id].mat,
      geom: id === 'merengue' && soplete ? gCopoTostado : cremas[id].geom,
      perla: soplete ? gPerlaTostada : gPerla,
    }));
    if (soloManjar) anillos.push({ id: 'manjar', geom: cremas.chantilly.geom, perla: gPerla, mat: matManjar });
    const s0 = soplete ? 0.145 : 0.245;
    const rAnillo = borde - s0 * (soplete ? 0.7 : 0.72);
    const centroLibre = !frutas && !choco && !conBano;
    anillos.forEach((c, k) => plan.push({
      clave: `rosetas-${c.id}-${k}-${anillos.length}-${soplete}-${cima.toFixed(3)}-${R}-${centroLibre}-${hojarasca}`, efecto: 'brota', crear: () => {
        const g = new THREE.Group(), rnd = azar(k + 5), ms: THREE.Matrix4[] = [], ps: THREE.Matrix4[] = [];
        const ring = (r: number, s: number, apriete: number) => {
          const margen = (s * 0.92) / r, n = Math.max(3, Math.round(((A1 - A0 - margen * 2) * r) / (s * apriete)) + 1);
          for (let i = 0; i < n; i++) {
            if (i % anillos.length !== k) continue;
            const a = A0 + margen + ((A1 - A0 - margen * 2) * i) / (n - 1);
            ms.push(matriz(Math.sin(a) * r, cima - 0.012, Math.cos(a) * r, s * (0.95 + rnd() * 0.1), (rnd() - 0.5) * 0.12, a + rnd() * 0.5, (rnd() - 0.5) * 0.12));
          }
        };
        ring(rAnillo, s0, soplete ? 1.72 : 1.78);
        // El merengue blanco cubre toda la tapa; el dorado lleva un copo al centro
        if (centroLibre && idsCrema[0] === 'merengue' && !soplete) for (let r = rAnillo - s0 * 1.6; r > 0.3; r -= s0 * 1.6) ring(r, s0, 1.8);
        if (soplete && centroLibre && k === 0) {
          const a = CORTE_CENTRO + Math.PI;
          ms.push(matriz(Math.sin(a) * 0.36, cima - 0.02, Math.cos(a) * 0.36, 0.33, 0.1, 0.4, 0));
        }
        g.add(instancias(c.geom, c.mat, ms));
        if (!hojarasca) {
          const sp = 0.085, n = Math.round(((A1 - A0) * borde) / (sp * 1.62));
          for (let i = 0; i < n; i++) {
            if (i % anillos.length !== k) continue;
            const a = A0 + 0.06 + ((A1 - A0 - 0.12) * i) / (n - 1);
            ps.push(matriz(Math.sin(a) * (borde + 0.035), 0, Math.cos(a) * (borde + 0.035), sp * (0.95 + rnd() * 0.1), 0, rnd() * TAU));
          }
          g.add(instancias(c.perla, c.mat, ps));
        }
        return g;
      },
    }));

    // ── Centro: frutas y chocolate amontonados ──
    const radioCentro = anillos.length ? rAnillo - s0 * 0.95 : borde * 0.74;
    if (choco) plan.push({
      clave: `choco-${cima.toFixed(3)}-${R}-${anillos.length > 0}-${frutas}`, efecto: 'cae', crear: () => {
        const g = new THREE.Group(), r = azar(57);
        const rizos: THREE.Matrix4[][] = [[], [], []], lascas: THREE.Matrix4[] = [];
        const total = Math.round(420 * radioCentro * radioCentro);
        for (let i = 0; i < total * 2.2; i++) {
          const d = radioCentro * Math.sqrt(r()), a = r() * TAU;
          if (holgura(d, a) < 0.05) continue;
          const alto = 0.1 * (1 - Math.pow(d / radioCentro, 3)) * r();
          const x = Math.sin(a) * d, z = Math.cos(a) * d;
          if (i < total) { const s = 0.05 + r() * 0.055; rizos[i % 3].push(matriz(x, cima + 0.025 + alto, z, [s, s, s * 2], (r() - 0.5) * 1.4, r() * TAU, r() * TAU)); }
          else { const s = 0.025 + Math.pow(r(), 3) * 0.12; lascas.push(matriz(x, cima + 0.012 + alto * 0.7, z, [s * 1.5, s * 0.22, s], (r() - 0.5) * 1.5, r() * TAU, (r() - 0.5) * 1.2)); }
        }
        // Algunos trozos grandes de tableta, a medio enterrar
        for (let i = 0; i < 40 * radioCentro; i++) {
          const d = radioCentro * 0.9 * Math.sqrt(r()), a = i * 2.4;
          if (holgura(d, a) < 0.13) continue;
          const s = 0.12 + r() * 0.07;
          lascas.push(matriz(Math.sin(a) * d, cima + 0.07, Math.cos(a) * d, [s, s * 0.75, s], (r() - 0.5) * 0.9, r() * TAU, (r() - 0.5) * 0.9));
        }
        gRizos.forEach((h, k) => g.add(instancias(h, mChoco, rizos[k])));
        g.add(instancias(gTrozo, mChoco, lascas));
        return g;
      },
    });
    if (frutas) plan.push({
      clave: `frutas-${cima.toFixed(3)}-${R}-${anillos.length > 0}-${choco}`, efecto: 'cae', crear: () => {
        const g = new THREE.Group(), r = azar(33);
        const Rf = choco ? radioCentro * 0.72 : radioCentro;
        const fr: THREE.Matrix4[] = [], me: THREE.Matrix4[] = [], fb: THREE.Matrix4[] = [], ho: THREE.Matrix4[] = [], cs: THREE.Color[] = [];
        const base = cima + (choco ? 0.05 : 0);
        for (let piso2 = 0; piso2 < 2; piso2++) {
          const Rp = Rf - piso2 * 0.22, y = base + piso2 * 0.13;
          const n = Math.round((Rp * Rp) / 0.0125);
          for (let i = 0; i < n; i++) {
            const d = Rp * Math.sqrt((i + 0.35) / n), a = i * 2.39996 + piso2;
            if (holgura(d, a) < 0.12 + piso2 * 0.06) continue;
            const x = Math.sin(a) * d + (r() - 0.5) * 0.03, z = Math.cos(a) * d + (r() - 0.5) * 0.03, q = r();
            if (q < 0.16) {
              // Media frutilla recostada, mostrando la pulpa
              const s = 0.27 + r() * 0.05;
              const m = matriz(x, y + 0.05, z, s, 0, r() * TAU, 0).multiply(new THREE.Matrix4().makeRotationZ(-0.95 - r() * 0.5)).multiply(new THREE.Matrix4().makeTranslation(0, -0.4, 0));
              me.push(m);
            } else if (q < 0.27) fr.push(matriz(x, y + 0.14, z, 0.25 + r() * 0.05, 1.2 + r() * 0.9, r() * TAU, (r() - 0.5) * 0.5).multiply(new THREE.Matrix4().makeTranslation(0, -0.5, 0)));
            else {
              fb.push(matriz(x, y - 0.01, z, 0.19 + r() * 0.03, (r() - 0.5) * 1.5, r() * TAU, (r() - 0.5) * 1.5));
              cs.push(new THREE.Color().setHSL(0.975 + r() * 0.02, 0.1, 0.72 + r() * 0.28));
            }
          }
        }
        for (let i = 0; i < 6; i++) {
          const a = 2.6 + (i % 3) * 0.75 - (i > 2 ? 1.9 : 0), c = i > 2 ? [-Rf * 0.42, Rf * 0.42] : [Rf * 0.2, -Rf * 0.34];
          ho.push(matriz(c[0], base + 0.27, c[1], 0.18 + r() * 0.04, 1.05 + r() * 0.25, a + i * 0.5, 0));
        }
        g.add(instancias(gFrutilla, mFrutilla, fr), instancias(gMedia, mFrutilla, me), instancias(gCara, mCara, me), instancias(gFrambuesa, mFrambuesa, fb, cs), instancias(gHoja, mHoja, ho));
        return g;
      },
    });

    const texto = e.texto.trim();
    if (texto) plan.push({ clave: `colgante-${texto}-${cima.toFixed(3)}-${R}`, efecto: 'cae', crear: () => colgante(texto, cima, R) });
    return plan;
  }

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
      const pieza: Pieza = { grupo, clave: pl.clave, efecto: pl.efecto, dur: 520, t0: ahora + nuevas++ * (primera ? 35 : 22) };
      if (sinMovimiento) pieza.t0 = -1e6;
      return pieza;
    });
    previas.forEach(p => limpiar(p.grupo));
    blonda.scale.setScalar(Math.min(1.76, (RADIO[e.tamanio] ?? RADIO.M) + 0.4));
    pedir();
  }

  // ── Imagen final: promedio de muestras cuando la torta está quieta ──
  const MUESTRAS = 40, MUESTRAS_LENTO = 14;
  let anterior = 0, lentos = 0;
  const opcionesRT = { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  const rtUna = new THREE.WebGLRenderTarget(2, 2, opcionesRT);
  const rtSuma = new THREE.WebGLRenderTarget(2, 2, { ...opcionesRT, depthBuffer: false });
  const camPlana = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vert = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const matMezcla = new THREE.ShaderMaterial({
    uniforms: { t: { value: rtUna.texture } }, vertexShader: vert,
    fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ gl_FragColor = min(texture2D(t, u), vec4(12.0)); }',
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending,
    blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
    blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.OneMinusConstantAlphaFactor,
  });
  const matFinal = new THREE.ShaderMaterial({
    uniforms: { t: { value: rtSuma.texture } }, vertexShader: vert, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    fragmentShader: `uniform sampler2D t; varying vec2 u;
      void main(){ vec4 c = texture2D(t, u); gl_FragColor = vec4(c.rgb / max(c.a, 1e-4), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * c.a, c.a); }`,
  });
  const cuadrado = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matMezcla);
  cuadrado.frustumCulled = false;
  const puedeSumar = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');

  const halton = (i: number, base: number) => { let f = 1, r = 0; for (let k = i; k > 0; k = Math.floor(k / base)) { f /= base; r += f * (k % base); } return r; };
  const tamano = new THREE.Vector2();

  function luces(i: number) {
    sol.position.copy(SOL);
    cielo.position.copy(CIELO);
    if (!i) return;
    const a = halton(i, 2) * TAU, r = Math.sqrt(halton(i, 3)) * 1.25;
    sol.position.add(new THREE.Vector3(Math.cos(a) * r * 0.8, Math.sin(a) * r, Math.cos(a) * r * 0.8));
    const b = halton(i, 5) * TAU, q = Math.sqrt(halton(i, 7)) * 0.96;
    // Cúpula cargada hacia el frente, que es de donde mira el cliente
    cielo.position.set(Math.cos(b) * q * 6.5, Math.sqrt(1 - q * q) * 6.5 + 0.3, Math.sin(b) * q * 6.5 + 1.6);
  }

  function acumular() {
    const i = muestra + 1;
    luces(i);
    renderer.getDrawingBufferSize(tamano);
    camara.setViewOffset(tamano.x, tamano.y, halton(i, 2) - 0.5, halton(i, 3) - 0.5, tamano.x, tamano.y);
    renderer.setRenderTarget(rtUna);
    renderer.render(escena, camara);
    camara.clearViewOffset();
    matMezcla.blendAlpha = 1 / i;
    cuadrado.material = matMezcla;
    renderer.autoClear = false;
    renderer.setRenderTarget(rtSuma);
    renderer.render(cuadrado, camPlana);
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
    muestra = i;
    if (i >= 8) { cuadrado.material = matFinal; renderer.render(cuadrado, camPlana); }
  }

  function encuadrar() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(tamano);
    rtUna.setSize(tamano.x, tamano.y);
    rtSuma.setSize(tamano.x, tamano.y);
    camara.aspect = w / h;
    // Que quepan el pedestal a lo ancho y el colgante a lo alto
    const tv = Math.tan(THREE.MathUtils.degToRad(camara.fov / 2));
    const dist = Math.max(1.62 / tv, 2.0 / (tv * camara.aspect));
    const alza = 0.36;
    camara.position.set(0, 0.5 + Math.sin(alza) * dist, Math.cos(alza) * dist);
    camara.lookAt(0, 0.5, 0);
    camara.updateProjectionMatrix();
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
      g.position.y = p.efecto === 'cae' ? (1 - s) * 0.9 : 0;
      const e = p.efecto === 'crece' ? 0.82 + 0.18 * s : p.efecto === 'brota' ? 0.9 + 0.1 * s + Math.sin(t * Math.PI) * 0.03 : 1;
      g.scale.set(e, 1, e);
    }
    const falta = anguloMeta - angulo;
    if (Math.abs(falta) > 0.0008) { angulo = sinMovimiento ? anguloMeta : angulo + falta * 0.16; vivo = true; }
    giratorio.rotation.y = angulo;
    if (vivo) muestra = 0;
    if (vivo || !muestra || !puedeSumar) {
      luces(0);
      renderer.render(escena, camara);
    }
    if (vivo) return seguir();
    // En equipos lentos se conforma con menos muestras
    if (muestra > 1) lentos += ahora - anterior > 70 ? 1 : -1;
    lentos = Math.min(8, Math.max(0, lentos));
    anterior = ahora;
    const meta = lentos > 5 ? MUESTRAS_LENTO : MUESTRAS;
    if (puedeSumar && muestra < meta) {
      acumular();
      if (muestra < meta) seguir();
    }
  }

  let preparada = false, destruida = false;
  function seguir() {
    if (preparada && !pendiente) pendiente = requestAnimationFrame(cuadro);
  }

  function pedir() {
    muestra = 0;
    seguir();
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
    async preparar() {
      const compilar = async () => {
        // Un juego de programas para la pantalla y otro para la suma de muestras
        const lista = renderer.compileAsync(escena, camara);
        if (!puedeSumar) return lista;
        renderer.setRenderTarget(rtUna);
        const suma = renderer.compileAsync(escena, camara);
        renderer.setRenderTarget(null);
        await Promise.all([lista, suma]);
      };
      await compilar();
      if (destruida) return;
      // La torta inicial aparece armada, igual que la imagen que reemplaza
      piezas.forEach(p => { p.t0 = -1e6; });
      preparada = true;
      pedir();
    },
    girar(rad) { anguloMeta += rad; pedir(); },
    destruir() {
      destruida = true;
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
      rtUna.dispose();
      rtSuma.dispose();
      renderer.dispose();
    },
  };
}
