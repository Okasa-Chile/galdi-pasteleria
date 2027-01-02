// Pruebas de functions/src/instagram.ts con Meta y Firestore simulados.
// Uso: node --experimental-strip-types --no-warnings --test scripts/probar-instagram.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { procesarCola, validarCola } from '../functions/src/instagram.ts';

const HORA = Date.parse('2027-01-05T11:00:00-03:00');
const pub = (extra = {}) => ({
  id: '2027-01-05-torta', fecha: '2027-01-05T11:00:00-03:00', texto: 'Hola',
  imagenes: [{ archivo: '2027-01-05/torta.jpg', alt: 'Torta' }], ...extra,
});

function armar({ modo = 'activo', pubs = [pub()], ahora = HORA + 60000, falla = () => null, cuentaId, usuario = 'galdi_banqueteria' } = {}) {
  const docs = new Map(), llamadas = [], avisos = [];
  let n = 0;
  const ref = id => ({ id, set: async d => void docs.set(id, d) });
  const json = (d, status = 200) => new Response(JSON.stringify(d), { status });
  const e = {
    docs, llamadas, avisos, reloj: ahora,
    deps: {
      token: 'SECRETO', ahora: () => e.reloj, esperar: async () => {},
      avisar: async (a, t) => void avisos.push(`${a} ${t}`),
      db: {
        collection: () => ({ doc: ref }),
        runTransaction: fn => fn({
          get: async r => ({ exists: docs.has(r.id), data: () => docs.get(r.id) }),
          set: (r, d) => void docs.set(r.id, d),
        }),
      },
      pedir: async (url, op = {}) => {
        if (url.endsWith('cola.json')) return json({ modo, cuentaId, publicaciones: pubs });
        const ruta = url.split('/v26.0/')[1].split('?')[0];
        const params = op.body ? Object.fromEntries(op.body) : {};
        llamadas.push({ ruta, params, url, auth: op.headers.Authorization });
        const f = falla(ruta, llamadas);
        if (f) return json({ error: { message: f, code: 1 } }, 400);
        if (ruta === 'me/assigned_instagram_accounts') return json({ data: [{ id: '9', username: 'okasa.cl' }, { id: '77', username: usuario }] });
        if (ruta.endsWith('/media')) return json({ id: `c${++n}` });
        if (ruta.endsWith('/media_publish')) return json({ id: 'm1' });
        if (/^\d+$/.test(ruta)) return json({ username: usuario });
        return json({ status_code: 'FINISHED' });
      },
    },
  };
  e.publicadas = () => llamadas.filter(l => l.ruta.endsWith('/media_publish')).length;
  return e;
}

test('publica una vez, en la cuenta de Galdi, y no repite', async () => {
  const e = armar();
  await procesarCola(e.deps); await procesarCola(e.deps);
  assert.equal(e.publicadas(), 1);
  assert.equal(e.llamadas.find(l => l.params.image_url).ruta, '77/media');
  assert.equal(e.docs.get('2027-01-05-torta').estado, 'publicada');
  assert.ok(e.llamadas.every(l => !l.url.includes('SECRETO') && l.auth === 'Bearer SECRETO'));
});

test('no publica antes de la hora ni en pausa', async () => {
  for (const e of [armar({ ahora: HORA - 60000 }), armar({ modo: 'pausa' })]) {
    await procesarCola(e.deps);
    assert.equal(e.llamadas.length, 0);
  }
});

test('carrusel: hijos en orden y texto solo en el contenedor', async () => {
  const e = armar({ pubs: [pub({ imagenes: [{ archivo: 'a.jpg' }, { archivo: 'b.jpg' }] })] });
  await procesarCola(e.deps);
  const c = e.llamadas.filter(l => l.ruta === '77/media').map(l => l.params);
  assert.equal(c[0].caption, undefined);
  assert.deepEqual(c[2], { media_type: 'CAROUSEL', children: 'c1,c2', caption: 'Hola' });
});

test('modo prueba procesa sin publicar, y luego activo sí publica', async () => {
  const o = { modo: 'prueba', ahora: HORA - 86400000 };
  const e = armar(o);
  await procesarCola(e.deps);
  assert.equal(e.publicadas(), 0);
  assert.equal(e.docs.get('2027-01-05-torta').estado, 'probada');
  const f = armar();
  f.docs.set('2027-01-05-torta', e.docs.get('2027-01-05-torta'));
  await procesarCola(f.deps);
  assert.equal(f.publicadas(), 1);
});

test('una prueba fallida no bloquea la publicación real', async () => {
  const e = armar();
  e.docs.set('2027-01-05-torta', { estado: 'fallida', intentos: 3, actualizadoMs: 0, prueba: true });
  await procesarCola(e.deps);
  assert.equal(e.publicadas(), 1);
});

test('falla antes de publicar: tres intentos y un aviso', async () => {
  const e = armar({ falla: r => r === '77/media' && 'imagen mala' });
  for (let i = 0; i < 5; i++) await procesarCola(e.deps);
  assert.equal(e.llamadas.filter(l => l.ruta === '77/media').length, 3);
  assert.equal(e.avisos.length, 1);
});

test('falla al publicar: no reintenta y avisa', async () => {
  const e = armar({ falla: r => r.endsWith('media_publish') && 'timeout' });
  await procesarCola(e.deps); await procesarCola(e.deps);
  assert.equal(e.publicadas(), 1);
  assert.equal(e.docs.get('2027-01-05-torta').estado, 'revisar');
  assert.equal(e.avisos.length, 1);
});

test('corte a mitad: respeta el bloqueo; si publicaba, no repite', async () => {
  const e = armar();
  e.docs.set('2027-01-05-torta', { estado: 'publicando', intentos: 1, actualizadoMs: e.reloj });
  await procesarCola(e.deps);
  assert.equal(e.avisos.length, 0);
  e.reloj += 30 * 60000;
  await procesarCola(e.deps);
  assert.equal(e.publicadas(), 0);
  assert.equal(e.avisos.length, 1);
});

test('atrasada más de 6 horas: no publica y avisa una vez', async () => {
  const e = armar({ ahora: HORA + 7 * 3600000 });
  await procesarCola(e.deps); await procesarCola(e.deps);
  assert.equal(e.publicadas(), 0);
  assert.equal(e.avisos.length, 1);
});

test('nunca publica en otra cuenta', async () => {
  for (const e of [armar({ usuario: 'otra' }), armar({ usuario: 'otra', cuentaId: '77' })]) {
    await procesarCola(e.deps);
    assert.equal(e.publicadas(), 0);
  }
});

test('valida la cola', () => {
  const v = (p, m = 'activo') => () => validarCola({ modo: m, publicaciones: [].concat(p) });
  assert.doesNotThrow(v(pub()));
  for (const malo of [
    pub({ fecha: '2027-01-05T11:00:00' }), pub({ id: '../x' }), pub({ imagenes: [] }),
    pub({ imagenes: [{ archivo: 'https://x/y.jpg' }] }), pub({ imagenes: [{ archivo: 'a.webp' }] }),
    pub({ texto: 'x'.repeat(2201) }), [pub(), pub()],
  ]) assert.throws(v(malo));
  assert.throws(v(pub(), 'otro'));
});
