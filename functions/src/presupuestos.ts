import type { Firestore } from 'firebase-admin/firestore';

// Vista pública de un presupuesto (galdi.cl/validar-presupuesto?token=...).
// La colección galdi_presupuestos no tiene lectura pública en firestore.rules:
// guarda RUT, dirección y notas internas. Quien tiene el enlace (o el QR) recibe
// por esta vía SOLO los campos que la página muestra.

const COLECCION = 'galdi_presupuestos';

// Los tokens de /gestion son dos trozos base36 concatenados.
export const TOKEN_VALIDO = /^[A-Za-z0-9]{8,64}$/;

const CAMPOS_PUBLICOS = [
  'numero', 'cliente', 'telefono', 'email', 'validoHasta', 'formaPago',
  'subtotal', 'descuento', 'iva', 'total', 'conOpciones', 'opciones',
] as const;

const CAMPOS_ITEM = ['descripcion', 'cantidad', 'precioUnit', 'subtotalLinea', 'tipo', 'opcion'] as const;

function elegir(origen: Record<string, unknown>, campos: readonly string[]): Record<string, unknown> {
  const salida: Record<string, unknown> = {};
  for (const c of campos) if (origen[c] !== undefined) salida[c] = origen[c];
  return salida;
}

export function vistaPublica(d: Record<string, unknown>): Record<string, unknown> {
  const creadoEn = d.creadoEn as { toMillis?: () => number } | undefined;
  return {
    ...elegir(d, CAMPOS_PUBLICOS),
    items: (Array.isArray(d.items) ? d.items : []).map(it => elegir(it as Record<string, unknown>, CAMPOS_ITEM)),
    creadoEn: typeof creadoEn?.toMillis === 'function' ? creadoEn.toMillis() : null,
  };
}

// Devuelve null si el token no tiene el formato esperado o no existe.
export async function buscarPresupuestoPorToken(
  db: Firestore,
  token: unknown,
): Promise<Record<string, unknown> | null> {
  if (typeof token !== 'string' || !TOKEN_VALIDO.test(token)) return null;
  const snap = await db.collection(COLECCION).where('token', '==', token).limit(1).get();
  return snap.empty ? null : vistaPublica(snap.docs[0].data());
}
