"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOKEN_VALIDO = void 0;
exports.vistaPublica = vistaPublica;
exports.buscarPresupuestoPorToken = buscarPresupuestoPorToken;
// Vista pública de un presupuesto (galdi.cl/validar-presupuesto?token=...).
// La colección galdi_presupuestos no tiene lectura pública en firestore.rules:
// guarda RUT, dirección y notas internas. Quien tiene el enlace (o el QR) recibe
// por esta vía SOLO los campos que la página muestra.
const COLECCION = 'galdi_presupuestos';
// Los tokens de /gestion son dos trozos base36 concatenados.
exports.TOKEN_VALIDO = /^[A-Za-z0-9]{8,64}$/;
const CAMPOS_PUBLICOS = [
    'numero', 'cliente', 'telefono', 'email', 'validoHasta', 'formaPago',
    'subtotal', 'descuento', 'iva', 'total', 'conOpciones', 'opciones',
];
const CAMPOS_ITEM = ['descripcion', 'cantidad', 'precioUnit', 'subtotalLinea', 'tipo', 'opcion'];
function elegir(origen, campos) {
    const salida = {};
    for (const c of campos)
        if (origen[c] !== undefined)
            salida[c] = origen[c];
    return salida;
}
function vistaPublica(d) {
    const creadoEn = d.creadoEn;
    return Object.assign(Object.assign({}, elegir(d, CAMPOS_PUBLICOS)), { items: (Array.isArray(d.items) ? d.items : []).map(it => elegir(it, CAMPOS_ITEM)), creadoEn: typeof (creadoEn === null || creadoEn === void 0 ? void 0 : creadoEn.toMillis) === 'function' ? creadoEn.toMillis() : null });
}
// Devuelve null si el token no tiene el formato esperado o no existe.
async function buscarPresupuestoPorToken(db, token) {
    if (typeof token !== 'string' || !exports.TOKEN_VALIDO.test(token))
        return null;
    const snap = await db.collection(COLECCION).where('token', '==', token).limit(1).get();
    return snap.empty ? null : vistaPublica(snap.docs[0].data());
}
//# sourceMappingURL=presupuestos.js.map