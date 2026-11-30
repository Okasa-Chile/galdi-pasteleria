/**
 * Pan de Pascua: constantes de la página estacional /pan-de-pascua-maipu.
 * Único lugar donde se editan precios y plazos.
 * Si un valor es null la interfaz no lo muestra (ver app/pan-de-pascua-maipu).
 */

// Precio del formato de 1 kg, en CLP.
export const PRECIO_1000: number | null = 12000;

// Precio del formato de 500 g, en CLP. Si fuera null se muestra "Consultar precio"
// con enlace a WhatsApp, sin botón de carrito.
export const PRECIO_500: number | null = 7000;

// Último día para encargar (inclusive) y días mínimos de anticipación.
export const FECHA_LIMITE = '2026-12-20';
export const ANTICIPACION_DIAS = 5;

// Último día (inclusive, hora de Chile) en que la portada muestra el slide, la línea
// y el botón de Pan de Pascua (components/Hero.tsx). Después solo se ocultan.
export const FIN_TEMPORADA_HOME = '2026-12-25';

export function temporadaHomeVigente(ahora: Date = new Date()): boolean {
  const hoy = ahora.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }); // AAAA-MM-DD
  return hoy <= FIN_TEMPORADA_HOME;
}

export const WHATSAPP_NUMERO = '56990991011';
export const WHATSAPP_VISIBLE = '+56 9 9099 1011';
export const INSTAGRAM_URL = 'https://www.instagram.com/galdi_banqueteria/';
export const URL_PAGINA = 'https://galdi.cl/pan-de-pascua-maipu';

export const formatoPrecio = (n: number) => '$' + Math.round(n).toLocaleString('es-CL');

export const waUrl = (texto: string) =>
  `https://wa.me/${WHATSAPP_NUMERO}?text=${encodeURIComponent(texto)}`;

export type Formato = '1 kg' | '500 g';
