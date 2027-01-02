"use strict";
// Publicador de Instagram de Galdi (API de Meta, graph.facebook.com).
//
// La cola vive en la rama `instagram-cola` de este repositorio: cola.json más
// las imágenes JPEG. La función la lee por HTTPS, publica lo que ya llegó a su
// hora y guarda el estado en Firestore (galdi_instagram/{id}), de modo que una
// publicación nunca sale dos veces aunque siga en la cola.
//
// Regla de seguridad: si algo falla ANTES de pedir la publicación, se
// reintenta; si falla DURANTE, no se reintenta (pudo haberse publicado) y se
// avisa por correo para revisarlo a mano.
Object.defineProperty(exports, "__esModule", { value: true });
exports.USUARIO_INSTAGRAM = exports.COLA_BASE = void 0;
exports.validarCola = validarCola;
exports.procesarCola = procesarCola;
exports.COLA_BASE = 'https://raw.githubusercontent.com/Okasa-Chile/galdi-pasteleria/instagram-cola/';
exports.USUARIO_INSTAGRAM = 'galdi_banqueteria';
const GRAPH = 'https://graph.facebook.com/v26.0';
const COLECCION = 'galdi_instagram';
const MAX_ATRASO_MS = 6 * 60 * 60 * 1000;
const MAX_INTENTOS = 3;
const BLOQUEO_MS = 20 * 60 * 1000;
const MAX_IMAGENES = 10;
const MAX_TEXTO = 2200;
const ESPERA_CONTENEDOR_MS = 15000;
const MAX_CONSULTAS = 12;
function validarCola(dato) {
    var _a, _b;
    const cola = dato;
    if (!cola || !['activo', 'prueba', 'pausa'].includes(cola.modo)) {
        throw new Error('cola.json: modo debe ser activo, prueba o pausa');
    }
    if (!Array.isArray(cola.publicaciones))
        throw new Error('cola.json: falta publicaciones');
    if (cola.cuentaId !== undefined && !/^\d+$/.test(cola.cuentaId)) {
        throw new Error('cola.json: cuentaId debe ser numérico');
    }
    const ids = new Set();
    for (const p of cola.publicaciones) {
        if (!/^[a-z0-9-]{3,80}$/.test((_a = p === null || p === void 0 ? void 0 : p.id) !== null && _a !== void 0 ? _a : ''))
            throw new Error(`cola.json: id inválido (${p === null || p === void 0 ? void 0 : p.id})`);
        if (ids.has(p.id))
            throw new Error(`cola.json: id repetido (${p.id})`);
        ids.add(p.id);
        // Sin zona horaria, el servidor (UTC) publicaría tres o cuatro horas antes.
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?[+-]\d{2}:\d{2}$/.test(p.fecha) || Number.isNaN(Date.parse(p.fecha))) {
            throw new Error(`${p.id}: fecha debe ser ISO con zona horaria`);
        }
        if (typeof p.texto !== 'string' || p.texto.length > MAX_TEXTO)
            throw new Error(`${p.id}: texto inválido o muy largo`);
        if (!Array.isArray(p.imagenes) || p.imagenes.length < 1 || p.imagenes.length > MAX_IMAGENES) {
            throw new Error(`${p.id}: debe tener entre 1 y ${MAX_IMAGENES} imágenes`);
        }
        for (const i of p.imagenes) {
            if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.jpe?g$/.test((_b = i === null || i === void 0 ? void 0 : i.archivo) !== null && _b !== void 0 ? _b : '')) {
                throw new Error(`${p.id}: imagen inválida (${i === null || i === void 0 ? void 0 : i.archivo}); solo JPEG`);
            }
        }
    }
    return cola;
}
async function graph(deps, metodo, ruta, params) {
    var _a, _b;
    const q = new URLSearchParams(params);
    // El token va en la cabecera y no en la URL, para que no quede en los logs.
    const respuesta = await deps.pedir(metodo === 'GET' ? `${GRAPH}/${ruta}?${q}` : `${GRAPH}/${ruta}`, {
        method: metodo,
        headers: { Authorization: `Bearer ${deps.token}` },
        body: metodo === 'POST' ? q : undefined,
        signal: AbortSignal.timeout(30000),
    });
    const datos = (await respuesta.json());
    const error = datos.error;
    if (!respuesta.ok || error) {
        throw new Error(`Meta respondió ${respuesta.status}: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : 'sin detalle'} (código ${(_b = error === null || error === void 0 ? void 0 : error.code) !== null && _b !== void 0 ? _b : '-'})`);
    }
    return datos;
}
async function resolverCuenta(deps, cola) {
    var _a;
    if (cola.cuentaId) {
        const cuenta = await graph(deps, 'GET', cola.cuentaId, { fields: 'username' });
        if (cuenta.username !== exports.USUARIO_INSTAGRAM) {
            throw new Error(`cuentaId corresponde a @${cuenta.username}, no a @${exports.USUARIO_INSTAGRAM}`);
        }
        return cola.cuentaId;
    }
    const r = await graph(deps, 'GET', 'me/assigned_instagram_accounts', { fields: 'id,username' });
    const cuenta = (_a = r.data) === null || _a === void 0 ? void 0 : _a.find(c => c.username === exports.USUARIO_INSTAGRAM);
    if (!cuenta)
        throw new Error(`el permiso de Meta no incluye a @${exports.USUARIO_INSTAGRAM}`);
    return cuenta.id;
}
async function esperarListo(deps, contenedor) {
    for (let i = 0; i < MAX_CONSULTAS; i++) {
        const { status_code: estado } = await graph(deps, 'GET', contenedor, { fields: 'status_code' });
        if (estado === 'FINISHED')
            return;
        if (estado !== 'IN_PROGRESS')
            throw new Error(`Meta no pudo procesar la imagen (${estado})`);
        await deps.esperar(ESPERA_CONTENEDOR_MS);
    }
    throw new Error('Meta tardó demasiado en procesar la imagen');
}
async function crearContenedor(deps, cuenta, p) {
    const crear = async (params) => {
        const { id } = await graph(deps, 'POST', `${cuenta}/media`, params);
        if (typeof id !== 'string')
            throw new Error('Meta no devolvió el contenedor');
        await esperarListo(deps, id);
        return id;
    };
    const imagen = (i) => (Object.assign({ image_url: exports.COLA_BASE + i.archivo }, (i.alt ? { alt_text: i.alt } : {})));
    if (p.imagenes.length === 1)
        return crear(Object.assign(Object.assign({}, imagen(p.imagenes[0])), { caption: p.texto }));
    const hijos = [];
    for (const i of p.imagenes)
        hijos.push(await crear(Object.assign(Object.assign({}, imagen(i)), { is_carousel_item: 'true' })));
    return crear({ media_type: 'CAROUSEL', children: hijos.join(','), caption: p.texto });
}
// Decide en una transacción si esta ejecución se queda con la publicación.
async function tomarTurno(deps, p, prueba) {
    const ahora = deps.ahora();
    return deps.db.runTransaction(async (tx) => {
        var _a;
        const ref = deps.db.collection(COLECCION).doc(p.id);
        const snap = await tx.get(ref);
        const guardado = snap.exists ? snap.data() : null;
        // Lo que pasó en modo prueba no cuenta al publicar de verdad.
        const previo = (guardado === null || guardado === void 0 ? void 0 : guardado.prueba) && !prueba ? null : guardado;
        const guardar = (estado, intentos, error) => tx.set(ref, Object.assign({ estado, intentos, actualizadoMs: ahora, prueba }, (error ? { error } : {})));
        if (previo) {
            if (['publicada', 'revisar', 'vencida'].includes(previo.estado))
                return { accion: 'saltar' };
            if (previo.estado === 'probada')
                return { accion: 'saltar' };
            if (previo.estado === 'fallida' && previo.intentos >= MAX_INTENTOS)
                return { accion: 'saltar' };
            const enCurso = previo.estado === 'preparando' || previo.estado === 'publicando';
            if (enCurso && ahora - previo.actualizadoMs < BLOQUEO_MS)
                return { accion: 'saltar' };
            if (previo.estado === 'publicando') {
                const motivo = 'La ejecución se cortó mientras publicaba. Revisar en Instagram si salió.';
                guardar('revisar', previo.intentos, motivo);
                return { accion: 'avisar', motivo };
            }
        }
        const intentos = (_a = previo === null || previo === void 0 ? void 0 : previo.intentos) !== null && _a !== void 0 ? _a : 0;
        if (ahora - Date.parse(p.fecha) > MAX_ATRASO_MS) {
            const motivo = 'Pasaron más de 6 horas de su hora y no se publicó.';
            guardar('vencida', intentos, motivo);
            return { accion: 'avisar', motivo };
        }
        if (intentos >= MAX_INTENTOS) {
            const motivo = 'Se cortó tres veces antes de publicar.';
            guardar('fallida', intentos, motivo);
            return { accion: 'avisar', motivo };
        }
        guardar('preparando', intentos + 1);
        return { accion: 'publicar', intentos: intentos + 1 };
    });
}
async function procesarCola(deps) {
    const resultado = {};
    const respuesta = await deps.pedir(`${exports.COLA_BASE}cola.json`, { signal: AbortSignal.timeout(15000) });
    if (respuesta.status === 404)
        return resultado; // todavía no hay cola
    if (!respuesta.ok)
        throw new Error(`No se pudo leer la cola (HTTP ${respuesta.status})`);
    const cola = validarCola(await respuesta.json());
    if (cola.modo === 'pausa')
        return resultado;
    const prueba = cola.modo === 'prueba';
    // En modo prueba se revisan todas las pendientes sin esperar su hora.
    const pendientes = cola.publicaciones.filter(p => {
        const fecha = Date.parse(p.fecha);
        return prueba ? fecha > deps.ahora() : fecha <= deps.ahora();
    });
    let cuenta = null;
    for (const p of pendientes) {
        const turno = await tomarTurno(deps, p, prueba);
        if (turno.accion === 'saltar')
            continue;
        if (turno.accion === 'avisar') {
            await deps.avisar(`Instagram de Galdi: revisar ${p.id}`, turno.motivo);
            continue;
        }
        const ref = deps.db.collection(COLECCION).doc(p.id);
        const guardar = async (estado, extra = {}) => {
            await ref.set(Object.assign({ estado, intentos: turno.intentos, actualizadoMs: deps.ahora(), prueba }, extra));
            resultado[p.id] = estado;
        };
        let publicando = false;
        try {
            cuenta = cuenta !== null && cuenta !== void 0 ? cuenta : (await resolverCuenta(deps, cola));
            const contenedor = await crearContenedor(deps, cuenta, p);
            if (prueba) {
                await guardar('probada');
                continue;
            }
            await guardar('publicando');
            publicando = true;
            const { id } = await graph(deps, 'POST', `${cuenta}/media_publish`, { creation_id: contenedor });
            await guardar('publicada', { mediaId: String(id) });
        }
        catch (err) {
            const error = err.message;
            await guardar(publicando ? 'revisar' : 'fallida', { error });
            if (publicando) {
                await deps.avisar(`Instagram de Galdi: revisar ${p.id}`, `Falló al publicar y no se reintentará, porque pudo haber salido. Revisar en Instagram.\n\n${error}`);
            }
            else if (turno.intentos >= MAX_INTENTOS) {
                await deps.avisar(`Instagram de Galdi: no salió ${p.id}`, `Falló ${MAX_INTENTOS} veces antes de publicar.\n\n${error}`);
            }
        }
    }
    return resultado;
}
//# sourceMappingURL=instagram.js.map