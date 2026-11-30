'use client';

import { useState } from 'react';
import Image from 'next/image';
import Header from '@/components/Header';
import CalcularDespachoWidget from '@/components/CalcularDespachoWidget';
import { PEDIDO_MINIMO_DELIVERY } from '@/lib/deliveryPricing';
import {
  PRECIO_1000, PRECIO_500, ANTICIPACION_DIAS,
  WHATSAPP_VISIBLE, INSTAGRAM_URL, formatoPrecio, waUrl, type Formato,
} from '@/lib/panDePascua';

const WA_EMPRESAS = 'Hola, quiero cotizar Pan de Pascua para mi empresa o equipo (pedido de volumen).';
const WA_FORMATO = (f: Formato) => `Hola, quiero encargar Pan de Pascua de ${f}`;

type FormatoDef = {
  id: Formato; titulo: string; alt: string; precio: number | null; gramos: string; recorte: boolean;
};
const FORMATOS: FormatoDef[] = [
  { id: '1 kg', titulo: 'Pan de Pascua 1 kg', alt: 'Pan de Pascua Galdi de 1 kg con almendras y nueces', precio: PRECIO_1000, gramos: '1.000 g', recorte: false },
  { id: '500 g', titulo: 'Pan de Pascua 500 g', alt: 'Pan de Pascua Galdi con almendras y nueces (foto de portada, referencial)', precio: PRECIO_500, gramos: '500 g', recorte: true },
];

const OCASIONES = [
  { titulo: 'Mesa de Navidad', src: '/pan-de-pascua/pan-de-pascua-cortado-miga-nueces-almendras.webp', alt: 'Pan de Pascua cortado: se ve la miga con nueces y almendras', texto: 'Para compartir en la cena y la sobremesa.', href: waUrl('Hola, quiero encargar Pan de Pascua para la mesa de Navidad'), cta: 'Encargar' },
  { titulo: 'Para regalar', src: '/pan-de-pascua/pan-de-pascua-envuelto-para-regalar.webp', alt: 'Dos panes de Pascua envueltos en celofán con moño, junto al árbol de Navidad', pos: '50% 50%', texto: 'Envuelto y listo para entregar.', href: waUrl('Hola, quiero encargar Pan de Pascua para regalar'), cta: 'Encargar' },
  { titulo: 'Empresas y equipos', src: '/pan-de-pascua/pan-de-pascua-moldes-listos-para-horno.webp', alt: 'Moldes de Pan de Pascua listos para el horno', texto: 'Pedidos de volumen: cotiza por WhatsApp.', href: waUrl(WA_EMPRESAS), cta: 'Cotizar por WhatsApp' },
];

const FAQS: { q: string; a: React.ReactNode }[] = [
  { q: '¿Hasta cuándo puedo encargar?', a: `Recibimos pedidos con al menos ${ANTICIPACION_DIAS} días de anticipación y hasta el 20 de diciembre de 2026.` },
  { q: '¿Dónde retiro mi pedido?', a: 'El retiro es gratuito en el local de Galdi en Maipú.' },
  { q: '¿Hacen despacho a domicilio?', a: <>Sí, para pedidos desde {formatoPrecio(PEDIDO_MINIMO_DELIVERY)} (por ejemplo, dos panes de 1 kg o un pan de 1 kg y uno de 500 g). El retiro en nuestro local no tiene monto mínimo. Calcula el costo de despacho con tu dirección:<div style={{ marginTop: 14 }}><CalcularDespachoWidget /></div></> },
  { q: '¿Qué alérgenos contiene?', a: 'Contiene gluten y frutos secos (almendras y nueces). Nuestra cocina no es libre de gluten.' },
  { q: '¿Qué ingredientes lleva?', a: 'Lo horneamos sin premezclas ni bases industriales, con fruta confitada, almendras y nueces.' },
  { q: '¿Cotizan pedidos para empresas?', a: 'Sí. Los pedidos de volumen se cotizan por WhatsApp.' },
];

const serif = 'var(--font-serif)';
const sans = 'var(--font-sans)';

function agregarAlCarrito(f: FormatoDef) {
  if (f.precio == null) return;
  try {
    const raw = sessionStorage.getItem('galdi_carrito');
    const items: Array<{ nombre: string; nombreVisible: string; talla?: string; precio: number; cantidad: number; unidad: string }> = raw ? JSON.parse(raw) : [];
    const ex = items.find(i => i.nombre === f.titulo);
    if (ex) ex.cantidad += 1;
    else items.push({ nombre: f.titulo, nombreVisible: f.titulo, precio: f.precio, cantidad: 1, unidad: 'un' });
    sessionStorage.setItem('galdi_carrito', JSON.stringify(items));
    window.dispatchEvent(new Event('galdi:carrito-actualizado'));
  } catch { /* nada */ }
}

function Tarjeta({ f }: { f: FormatoDef }) {
  const [agregado, setAgregado] = useState(false);
  return (
    <article style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', overflow: 'hidden', background: '#0e0a08' }}>
        <Image src="/pan-de-pascua/pan-de-pascua-galdi-maipu.webp" alt={f.alt} fill sizes="(max-width: 700px) 100vw, 560px"
          style={{ objectFit: 'cover', objectPosition: '72% 50%', ...(f.recorte ? { transform: 'scale(1.5)', transformOrigin: '75% 70%' } : {}) }} />
      </div>
      <h3 style={{ margin: '6px 0 0', fontFamily: serif, fontWeight: 500, fontSize: 26, color: '#1a0f0a' }}>{f.titulo}</h3>
      {f.precio != null ? (
        <p style={{ margin: 0, fontSize: 18, fontWeight: 500, color: '#7a2a1f' }}>{formatoPrecio(f.precio)}</p>
      ) : (
        <p style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>
          <a href={waUrl(WA_FORMATO(f.id))} target="_blank" rel="noopener noreferrer" style={{ color: '#7a2a1f' }}>Consultar precio</a>
        </p>
      )}
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.8, color: '#6b4a36' }}>
        <li>Peso: {f.gramos}</li>
        <li>Sin premezclas ni bases industriales</li>
        <li>Retiro en Maipú o despacho</li>
      </ul>
      {f.precio != null ? (
        <button type="button" onClick={() => { agregarAlCarrito(f); setAgregado(true); }}
          style={{ alignSelf: 'flex-start', minHeight: 44, padding: '0 28px', background: '#7a2a1f', color: '#fffdf9', border: 0, cursor: 'pointer', fontFamily: sans, fontSize: 14, letterSpacing: '0.08em' }}>
          Agregar al carrito
        </button>
      ) : (
        <a href={waUrl(WA_FORMATO(f.id))} target="_blank" rel="noopener noreferrer"
          style={{ alignSelf: 'flex-start', minHeight: 44, padding: '0 28px', display: 'inline-flex', alignItems: 'center', background: '#7a2a1f', color: '#fffdf9', textDecoration: 'none', fontSize: 14, letterSpacing: '0.08em' }}>
          Encargar por WhatsApp
        </a>
      )}
      <p role="status" style={{ margin: 0, minHeight: 22, fontSize: 14, color: '#6b4a36' }}>
        {agregado && <>Agregado. <a href="/carrito" style={{ color: '#7a2a1f' }}>Ver carrito →</a></>}
      </p>
    </article>
  );
}

export default function PanDePascuaCliente() {
  return (
    <>
      <Header />
      <style>{`
        .pp-h1 { font-size: clamp(2.6rem, 9vw, 6.5rem); }
        .pp-franja { font-size: clamp(1.05rem, 3.4vw, 1.9rem); }
        .pp-hero-img { object-position: 78% 50%; }
        @media (max-width: 700px) { .pp-hero-img { object-position: 80% 50%; } .pp-hero-veil { background: linear-gradient(to bottom, rgba(14,10,8,.55), rgba(14,10,8,.25) 55%, rgba(14,10,8,.7)); } }
        @media (min-width: 701px) { .pp-hero-veil { background: linear-gradient(to right, rgba(14,10,8,.75), rgba(14,10,8,0) 60%); } }
        .pp-main a:focus-visible, .pp-main button:focus-visible, .pp-main summary:focus-visible { outline: 2px solid #7a2a1f; outline-offset: 3px; }
        .pp-hero a:focus-visible { outline-color: #fffdf9; }
        .pp-faq summary { cursor: pointer; list-style: none; min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .pp-faq summary::-webkit-details-marker { display: none; }
        .pp-faq summary::after { content: '+'; font-size: 24px; color: #7a2a1f; }
        .pp-faq details[open] summary::after { content: '–'; }
      `}</style>
      <main className="pp-main" style={{ width: '100%', background: '#fffdf9', color: '#2d1810', fontFamily: sans, paddingTop: 76 }}>

        <section className="pp-hero" style={{ position: 'relative', background: '#0e0a08', minHeight: 'min(700px, 90vh)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Image src="/pan-de-pascua/pan-de-pascua-galdi-maipu.webp" alt="Pan de Pascua Galdi con almendras y nueces" fill priority sizes="100vw" className="pp-hero-img" style={{ objectFit: 'cover' }} />
          <div className="pp-hero-veil" style={{ position: 'absolute', inset: 0 }} />
          <p className="pp-franja" style={{ position: 'relative', margin: 0, padding: '30px 5% 0', fontFamily: serif, color: '#fffdf9' }}>
            Pedidos hasta el 20 de diciembre &nbsp;|&nbsp; Retiro gratis en nuestro local de Maipú
          </p>
          <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 40, padding: '60px 5% 80px', maxWidth: 700 }}>
            <h1 className="pp-h1" style={{ margin: 0, fontFamily: serif, fontWeight: 400, lineHeight: 1.0, color: '#fffdf9', letterSpacing: '-0.01em' }}>
              Una tradición <em>de</em> Navidad.
            </h1>
            <a href="#formatos" onClick={(e) => { e.preventDefault(); document.getElementById('formatos')?.scrollIntoView({ behavior: 'smooth' }); }}
              style={{ alignSelf: 'flex-start', background: '#7a2a1f', color: '#fffdf9', padding: '0 48px', fontSize: 15, letterSpacing: '0.14em', textDecoration: 'none', minHeight: 64, display: 'inline-flex', alignItems: 'center' }}>
              Encargar ahora ›
            </a>
          </div>
        </section>

        <section style={{ maxWidth: 820, margin: '0 auto', padding: '72px 5%', textAlign: 'center' }}>
          <p style={{ margin: 0, fontFamily: serif, fontSize: 'clamp(1.35rem, 3.4vw, 1.7rem)', lineHeight: 1.55, color: '#2d1810' }}>
            Horneamos nuestro Pan de Pascua por encargo, en la cocina de Galdi en Maipú. <em>Sin premezclas ni bases industriales.</em>
          </p>
        </section>

        <section id="formatos" style={{ maxWidth: 1160, margin: '0 auto', padding: '0 5% 80px', scrollMarginTop: 90 }}>
          <h2 style={{ margin: '0 0 28px', fontFamily: serif, fontWeight: 500, fontSize: 40, color: '#1a0f0a' }}>Los más pedidos</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 32 }}>
            {FORMATOS.map(f => <Tarjeta key={f.id} f={f} />)}
          </div>
        </section>

        <section style={{ background: '#f6ede1', padding: '80px 5%' }}>
          <div style={{ maxWidth: 1160, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 32 }}>
            <h2 style={{ margin: 0, textAlign: 'center', fontFamily: serif, fontWeight: 500, fontSize: 40, color: '#1a0f0a' }}>Para cada ocasión</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 20 }}>
              {OCASIONES.map(o => (
                <article key={o.titulo} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Image src={o.src} alt={o.alt} width={900} height={1117} sizes="(max-width: 700px) 100vw, 380px" style={{ width: '100%', height: 'auto', aspectRatio: '4 / 5', objectFit: 'cover', objectPosition: ('pos' in o ? o.pos : undefined), display: 'block' }} />
                  <h3 style={{ margin: 0, fontFamily: serif, fontWeight: 500, fontSize: 24, color: '#1a0f0a' }}>{o.titulo}</h3>
                  <p style={{ margin: 0, fontSize: 15, color: '#6b4a36' }}>{o.texto}</p>
                  <a href={o.href} target="_blank" rel="noopener noreferrer" style={{ color: '#7a2a1f', fontSize: 14, minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>{o.cta} →</a>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="pp-faq" style={{ maxWidth: 820, margin: '0 auto', padding: '80px 5%' }}>
          <h2 style={{ margin: '0 0 24px', fontFamily: serif, fontWeight: 500, fontSize: 40, color: '#1a0f0a' }}>Preguntas frecuentes</h2>
          {FAQS.map(f => (
            <details key={f.q} style={{ borderBottom: '1px solid #e3d3bd', padding: '6px 0' }}>
              <summary style={{ fontFamily: serif, fontSize: 22, color: '#1a0f0a' }}>{f.q}</summary>
              <div style={{ padding: '4px 0 16px', fontSize: 16, lineHeight: 1.7, color: '#4a3223' }}>{f.a}</div>
            </details>
          ))}
        </section>

        <footer style={{ background: '#1a0f0a', color: '#ead9c4', padding: '48px 5%', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 24 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <p style={{ margin: 0, fontFamily: serif, fontSize: 26, letterSpacing: '0.16em', color: '#fffdf9' }}>GALDI</p>
            <p style={{ margin: 0, fontSize: 14 }}>Pastelería &amp; Banquetería · Maipú</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
            <a href={waUrl('Hola, quiero consultar por el Pan de Pascua')} target="_blank" rel="noopener noreferrer" style={{ color: '#ead9c4', minHeight: 24 }}>WhatsApp {WHATSAPP_VISIBLE}</a>
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" style={{ color: '#ead9c4', minHeight: 24 }}>Instagram</a>
            <p style={{ margin: 0, maxWidth: 340 }}>Alérgenos: contiene gluten y frutos secos (almendras y nueces).</p>
          </div>
        </footer>
      </main>
    </>
  );
}
