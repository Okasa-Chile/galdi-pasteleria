"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicarInstagram = exports.validarPresupuesto = exports.calcularCostoDelivery = exports.flowConfirmar = exports.flowCrearOrden = exports.placesReviews = void 0;
const https_1 = require("firebase-functions/v2/https");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const crypto = require("crypto");
const deliveryPricing_1 = require("./deliveryPricing");
const pedidos_1 = require("./pedidos");
const presupuestos_1 = require("./presupuestos");
const instagram_1 = require("./instagram");
const PLACE_ID = 'ChIJf7l5N6LDYpYR6uNj83Fqd9g';
const ALLOWED_ORIGINS = [
    'https://galdi.cl',
    'https://www.galdi.cl',
    'https://galdi-web.web.app',
    'http://localhost:3000',
];
// Caché diario de reseñas en Firestore (galdi_cache/resenas). La función escribe con el Admin SDK,
// por eso no requiere cambios en firestore.rules. Solo se consulta a Google si el caché no existe
// o tiene 24 h o más; si Google falla se sirve el último caché disponible, aunque esté vencido.
const RESENAS_CACHE_COLECCION = 'galdi_cache';
const RESENAS_CACHE_DOC = 'resenas';
const RESENAS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
async function consultarResenasGoogle(apiKey) {
    var _a, _b, _c;
    const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${PLACE_ID}&fields=reviews&language=es&key=${apiKey}`;
    const response = await (0, pedidos_1.conTimeout)(fetch(url), 10000);
    if (!response.ok)
        throw new Error(`Places respondió HTTP ${response.status}`);
    const data = (await response.json());
    // Places devuelve HTTP 200 con status de error (REQUEST_DENIED, OVER_QUERY_LIMIT, ...).
    if (data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
        throw new Error(`Places respondió status ${(_a = data.status) !== null && _a !== void 0 ? _a : 'desconocido'}`);
    }
    return ((_c = (_b = data.result) === null || _b === void 0 ? void 0 : _b.reviews) !== null && _c !== void 0 ? _c : []).slice(0, 5);
}
exports.placesReviews = (0, https_1.onRequest)({ region: 'us-central1', cors: ALLOWED_ORIGINS, invoker: 'public', secrets: ['PLACES_API_KEY'] }, async (req, res) => {
    var _a;
    let cache = null;
    let docRef = null;
    let serverTs = null;
    try {
        const { db, serverTs: ts } = await obtenerDb();
        serverTs = ts;
        docRef = db.collection(RESENAS_CACHE_COLECCION).doc(RESENAS_CACHE_DOC);
        const snap = await (0, pedidos_1.conTimeout)(docRef.get(), 8000);
        if (snap.exists) {
            const d = snap.data();
            if (Array.isArray(d.resenas) && d.actualizadoEn) {
                cache = { resenas: d.resenas, actualizadoEn: d.actualizadoEn.toMillis() };
            }
        }
    }
    catch (err) {
        console.error('[placesReviews] no se pudo leer el caché de Firestore:', err.message);
    }
    if (cache && Date.now() - cache.actualizadoEn < RESENAS_CACHE_TTL_MS) {
        const edadH = ((Date.now() - cache.actualizadoEn) / 3600000).toFixed(1);
        console.log(`[placesReviews] CACHE HIT: sirve desde Firestore (edad ${edadH} h), sin consultar a Google`);
        res.set('Cache-Control', 'public, max-age=86400');
        res.json(cache.resenas);
        return;
    }
    const apiKey = (_a = process.env.PLACES_API_KEY) === null || _a === void 0 ? void 0 : _a.trim();
    if (!apiKey) {
        console.error('[placesReviews] PLACES_API_KEY no configurada');
        if (cache) {
            console.warn('[placesReviews] sirve caché vencido por falta de API key');
            res.set('Cache-Control', 'public, max-age=3600');
            res.json(cache.resenas);
            return;
        }
        res.status(500).json({ error: 'API key not configured' });
        return;
    }
    try {
        const resenas = await consultarResenasGoogle(apiKey);
        console.log(`[placesReviews] CACHE ${cache ? 'VENCIDO' : 'AUSENTE'}: consultó a Google (${resenas.length} reseñas) y actualizó galdi_cache/resenas`);
        if (docRef) {
            try {
                await docRef.set({ resenas, actualizadoEn: serverTs, fuente: 'places-api' });
            }
            catch (err) {
                console.error('[placesReviews] no se pudo guardar el caché:', err.message);
            }
        }
        res.set('Cache-Control', 'public, max-age=86400');
        res.json(resenas);
    }
    catch (err) {
        console.error('[placesReviews] falló la consulta a Google:', err.message);
        if (cache) {
            const edadH = ((Date.now() - cache.actualizadoEn) / 3600000).toFixed(1);
            console.warn(`[placesReviews] sirve el último caché disponible (edad ${edadH} h)`);
            res.set('Cache-Control', 'public, max-age=3600');
            res.json(cache.resenas);
            return;
        }
        res.status(500).json({ error: 'Error fetching reviews' });
    }
});
// ─── Flow ─────────────────────────────────────────────────────────────────────
const FLOW_API_URL = 'https://www.flow.cl/api';
function firmarFlow(params, secret) {
    const keys = Object.keys(params).sort();
    const cadena = keys.map(k => `${k}${params[k]}`).join('');
    return crypto.createHmac('sha256', secret).update(cadena).digest('hex');
}
async function obtenerDb() {
    const { initializeApp, getApps } = await Promise.resolve().then(() => require('firebase-admin/app'));
    if (getApps().length === 0)
        initializeApp();
    const { getFirestore, FieldValue } = await Promise.resolve().then(() => require('firebase-admin/firestore'));
    return { db: getFirestore(), serverTs: FieldValue.serverTimestamp() };
}
exports.flowCrearOrden = (0, https_1.onRequest)({ region: 'us-central1', cors: ALLOWED_ORIGINS, invoker: 'public', secrets: ['FLOW_API_KEY', 'FLOW_SECRET_KEY'] }, async (req, res) => {
    var _a, _b;
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Método no permitido' });
        return;
    }
    try {
        const apiKey = (_a = process.env.FLOW_API_KEY) === null || _a === void 0 ? void 0 : _a.trim();
        const secret = (_b = process.env.FLOW_SECRET_KEY) === null || _b === void 0 ? void 0 : _b.trim();
        if (!apiKey || !secret) {
            res.status(500).json({ error: 'Credenciales Flow no configuradas' });
            return;
        }
        const { orden, monto, email, descripcion } = req.body;
        // Guardar el pedido completo ANTES de crear la orden en Flow. Si falla no
        // se bloquea la venta: se registra el error y se sigue.
        try {
            const { db, serverTs } = await obtenerDb();
            await (0, pedidos_1.conTimeout)((0, pedidos_1.guardarPedidoPendiente)(db, serverTs, { orden, monto, email, body: req.body }), 4000);
        }
        catch (dbErr) {
            console.error('[flowCrearOrden] Error guardando pedido pendiente (se continúa con Flow):', dbErr);
        }
        const params = {
            apiKey,
            commerceOrder: orden,
            subject: descripcion,
            currency: 'CLP',
            amount: String(monto),
            email,
            urlConfirmation: 'https://us-central1-galdi-web.cloudfunctions.net/flowConfirmar',
            urlReturn: 'https://galdi.cl/pago-exitoso',
        };
        params.s = firmarFlow(params, secret);
        const form = new URLSearchParams(params);
        const response = await fetch(`${FLOW_API_URL}/payment/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
        });
        const data = await response.json();
        if (!data.url || !data.token) {
            res.status(502).json({ error: 'Flow no retornó URL', detalle: data });
            return;
        }
        res.json({ urlPago: `${data.url}?token=${data.token}`, token: data.token });
    }
    catch (err) {
        res.status(500).json({ error: 'Error interno', detalle: String(err) });
    }
});
exports.flowConfirmar = (0, https_1.onRequest)({ region: 'us-central1', cors: ALLOWED_ORIGINS, invoker: 'public', secrets: ['FLOW_API_KEY', 'FLOW_SECRET_KEY', 'ZOHO_USER', 'ZOHO_PASS'] }, async (req, res) => {
    var _a, _b, _c, _d, _e, _f;
    try {
        const apiKey = (_a = process.env.FLOW_API_KEY) === null || _a === void 0 ? void 0 : _a.trim();
        const secret = (_b = process.env.FLOW_SECRET_KEY) === null || _b === void 0 ? void 0 : _b.trim();
        if (!apiKey || !secret) {
            res.status(500).json({ error: 'Credenciales Flow no configuradas' });
            return;
        }
        const token = req.body.token || req.query.token;
        if (!token) {
            res.status(400).json({ error: 'Token no recibido' });
            return;
        }
        const params = { apiKey, token };
        params.s = firmarFlow(params, secret);
        const response = await fetch(`${FLOW_API_URL}/payment/getStatus?${new URLSearchParams(params)}`, { method: 'GET' });
        const pago = await response.json();
        if (pago.status === 2) {
            console.log('✅ Pago confirmado:', pago.commerceOrder, pago.amount, pago.email);
            // Marcar como pagado el pedido guardado en flowCrearOrden (o crearlo si no existe)
            let pedidoPrevio;
            try {
                const { db, serverTs } = await obtenerDb();
                pedidoPrevio = await (0, pedidos_1.registrarPagoConfirmado)(db, serverTs, pago);
                console.log('[flowConfirmar] Pedido guardado:', pago.commerceOrder);
            }
            catch (dbErr) {
                console.error('[flowConfirmar] Error guardando pedido:', dbErr);
            }
            try {
                const nodemailer = await Promise.resolve().then(() => require('nodemailer'));
                const transporter = nodemailer.createTransport({
                    host: 'smtp.zoho.com',
                    port: 465,
                    secure: true,
                    auth: {
                        user: process.env.ZOHO_USER,
                        pass: process.env.ZOHO_PASS,
                    },
                });
                const descripcion = (_c = pago.commerceOrder) !== null && _c !== void 0 ? _c : 'sin referencia';
                const monto = (_e = (_d = pago.amount) === null || _d === void 0 ? void 0 : _d.toLocaleString('es-CL')) !== null && _e !== void 0 ? _e : '0';
                await transporter.sendMail({
                    from: '"Galdi Pastelería" <ventas@galdi.cl>',
                    to: 'ventas@galdi.cl, ingridgalvezd@gmail.com, jacquelinegalvezd@gmail.com, claudioferrarila@gmail.com',
                    subject: `🛒 Nuevo pedido confirmado — ${descripcion}`,
                    text: `Se confirmó un nuevo pedido en galdi.cl\n\nOrden: ${descripcion}\nMonto: $${monto} CLP\nEmail cliente: ${(_f = pago.email) !== null && _f !== void 0 ? _f : 'no registrado'}\n${(0, pedidos_1.detalleParaCorreo)(pedidoPrevio)}\nRevisa el panel en galdi.cl/gestion`,
                });
                console.log('[flowConfirmar] Email de notificación enviado.');
            }
            catch (mailErr) {
                console.error('[flowConfirmar] Error enviando email:', mailErr);
            }
        }
        res.json({ ok: true, status: pago.status });
    }
    catch (err) {
        res.status(500).json({ error: 'Error interno', detalle: String(err) });
    }
});
// ─── Delivery: RADIO EN LÍNEA RECTA ───────────────────────────────────────────
//
// Se geocodifica la dirección (una sola llamada a Google, Geocoding API) para
// obtener lat/lng. El precio sale de calcularCostoDespacho() en
// deliveryPricing.ts: distancia Haversine a ORIGEN_GALDI → banda de precio. NO
// se llama a Distance Matrix — el modelo por ruta se abandonó (ver el comentario
// de cabecera de deliveryPricing.ts).
//
// La comuna se lee de address_components del mismo resultado de Geocoding SOLO
// para logging y para mostrarla en el pedido — no interviene en el precio.
//
// Contrato de respuesta:
// - Éxito (dentro del radio): { km, costoDelivery, requiereCotizacionManual: false, comuna }
//   `km` es la distancia en LÍNEA RECTA (no de ruta). `comuna` puede ser null.
// - Fuera del radio (>31,1 km): { km, costoDelivery: null, requiereCotizacionManual: true, motivo: 'fuera_de_radio', comuna }
//   No hay despacho automático; se coordina y cotiza por WhatsApp.
// - Dirección no ubicada:    HTTP 422 { error }  — culpa del input, bloquea hasta corregir
// - Falla de infraestructura (red, timeout, cuota, Google caído, etc.):
//                            HTTP 200 { km: null, costoDelivery: null, requiereCotizacionManual: true, motivo: 'error_infraestructura' }
//   El detalle real del error se loguea server-side y NUNCA se expone al cliente.
//   Este caso es HTTP 200 (no un error) a propósito: el checkout no debe tratarlo
//   como fallo bloqueante — debe dejar avanzar el pedido con el despacho a coordinar
//   por WhatsApp. Un fallo nuestro de infraestructura no puede bloquear una venta.
const ERROR_DIRECCION_NO_UBICADA = 'No pudimos ubicar esa dirección, verifica que esté completa (calle, número, comuna).';
const TIMEOUT_MS = 8000;
// extraerComuna() vive en ./deliveryPricing. Prioriza
// administrative_area_level_3 sobre locality — ver el comentario allí, con el
// caso "Av. Apoquindo 4501" (locality:"Santiago", admin3:"Las Condes"). Solo
// para logging/recibo; no decide precio.
function respuestaFallbackInfraestructura(res) {
    res.json({ km: null, costoDelivery: null, requiereCotizacionManual: true, motivo: 'error_infraestructura' });
}
// CORS (arriba) solo gobierna el navegador: no detiene curl, scripts ni
// llamadas servidor-a-servidor (lo comprobé yo mismo diagnosticando este
// endpoint). Esta función consume cuota de Google Maps por request, así que
// además exige el header Origin y lo valida server-side contra la misma
// lista — defensa mínima contra martilleo directo del endpoint.
function origenPermitido(origin) {
    return !!origin && ALLOWED_ORIGINS.includes(origin);
}
exports.calcularCostoDelivery = (0, https_1.onRequest)({ region: 'us-central1', cors: ALLOWED_ORIGINS, invoker: 'public', secrets: ['GOOGLE_MAPS_API_KEY_GALDI'], maxInstances: 5 }, async (req, res) => {
    var _a, _b, _c, _d;
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Método no permitido' });
        return;
    }
    if (!origenPermitido(req.headers.origin)) {
        res.status(403).json({ error: 'Origen no autorizado' });
        return;
    }
    const direccion = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.direccion) !== null && _b !== void 0 ? _b : '').trim();
    if (!direccion) {
        res.status(400).json({ error: 'Falta la dirección.' });
        return;
    }
    try {
        const apiKey = (_c = process.env.GOOGLE_MAPS_API_KEY_GALDI) === null || _c === void 0 ? void 0 : _c.trim();
        if (!apiKey) {
            console.error('[calcularCostoDelivery] GOOGLE_MAPS_API_KEY_GALDI no configurada');
            respuestaFallbackInfraestructura(res);
            return;
        }
        // a) Geocoding: dirección → coordenadas
        const geoUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(direccion)}&region=cl&language=es&components=country:CL&key=${apiKey}`;
        let geoData;
        try {
            const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
            geoData = await geoRes.json();
        }
        catch (fetchErr) {
            console.error('[calcularCostoDelivery] Error de red en Geocoding API:', fetchErr);
            respuestaFallbackInfraestructura(res);
            return;
        }
        if (geoData.status === 'ZERO_RESULTS') {
            res.status(422).json({ error: ERROR_DIRECCION_NO_UBICADA });
            return;
        }
        if (geoData.status !== 'OK') {
            console.error('[calcularCostoDelivery] Geocoding status no-OK:', geoData.status, geoData.error_message);
            respuestaFallbackInfraestructura(res);
            return;
        }
        const primerResultado = (_d = geoData.results) === null || _d === void 0 ? void 0 : _d[0];
        if (!primerResultado || primerResultado.partial_match) {
            res.status(422).json({ error: ERROR_DIRECCION_NO_UBICADA });
            return;
        }
        const destino = primerResultado.geometry.location;
        const comuna = (0, deliveryPricing_1.extraerComuna)(primerResultado.address_components);
        // b) Banda de precio por distancia en LÍNEA RECTA (ver deliveryPricing.ts).
        //    Sin llamada a Distance Matrix: el modelo por ruta se abandonó.
        const { km, costo, fueraDeRadio, banda } = (0, deliveryPricing_1.calcularCostoDespacho)(destino);
        console.log(`[calcularCostoDelivery] km=${km.toFixed(2)} comuna="${comuna !== null && comuna !== void 0 ? comuna : ''}" banda="${banda}" costo=${costo}`);
        if (fueraDeRadio) {
            res.json({
                km, costoDelivery: null, requiereCotizacionManual: true,
                motivo: 'fuera_de_radio', comuna: comuna !== null && comuna !== void 0 ? comuna : null,
            });
            return;
        }
        res.json({
            km, costoDelivery: costo, requiereCotizacionManual: false, comuna: comuna !== null && comuna !== void 0 ? comuna : null,
        });
    }
    catch (err) {
        console.error('[calcularCostoDelivery] Error inesperado:', err);
        respuestaFallbackInfraestructura(res);
    }
});
// ─── Presupuestos: vista pública por token ────────────────────────────────────
exports.validarPresupuesto = (0, https_1.onRequest)({ region: 'us-central1', cors: ALLOWED_ORIGINS, invoker: 'public' }, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.method !== 'GET') {
        res.status(405).json({ error: 'Método no permitido' });
        return;
    }
    try {
        const { db } = await obtenerDb();
        const presupuesto = await (0, pedidos_1.conTimeout)((0, presupuestos_1.buscarPresupuestoPorToken)(db, req.query.token), 8000);
        if (!presupuesto) {
            res.status(404).json({ error: 'Presupuesto no encontrado' });
            return;
        }
        res.json(presupuesto);
    }
    catch (err) {
        console.error('[validarPresupuesto] error:', err.message);
        res.status(500).json({ error: 'Error interno' });
    }
});
// ─── Instagram: publicación programada ────────────────────────────────────────
exports.publicarInstagram = (0, scheduler_1.onSchedule)({
    region: 'us-central1',
    schedule: 'every 30 minutes',
    timeZone: 'America/Santiago',
    timeoutSeconds: 540,
    maxInstances: 1,
    retryCount: 0,
    secrets: ['META_INSTAGRAM_TOKEN', 'ZOHO_USER', 'ZOHO_PASS'],
}, async () => {
    var _a;
    const token = (_a = process.env.META_INSTAGRAM_TOKEN) === null || _a === void 0 ? void 0 : _a.trim();
    if (!token) {
        console.error('[publicarInstagram] META_INSTAGRAM_TOKEN no configurado');
        return;
    }
    const { db } = await obtenerDb();
    const resultado = await (0, instagram_1.procesarCola)({
        db: db,
        token,
        ahora: () => Date.now(),
        pedir: fetch,
        esperar: ms => new Promise(listo => setTimeout(listo, ms)),
        avisar: async (asunto, texto) => {
            console.error(`[publicarInstagram] ${asunto}: ${texto}`);
            try {
                const nodemailer = await Promise.resolve().then(() => require('nodemailer'));
                const transporter = nodemailer.createTransport({
                    host: 'smtp.zoho.com',
                    port: 465,
                    secure: true,
                    auth: { user: process.env.ZOHO_USER, pass: process.env.ZOHO_PASS },
                });
                await transporter.sendMail({
                    from: '"Galdi Pastelería" <ventas@galdi.cl>',
                    to: 'claudioferrarila@gmail.com',
                    subject: asunto,
                    text: texto,
                });
            }
            catch (mailErr) {
                console.error('[publicarInstagram] no se pudo enviar el aviso:', mailErr.message);
            }
        },
    });
    console.log('[publicarInstagram] resultado:', JSON.stringify(resultado));
});
//# sourceMappingURL=index.js.map