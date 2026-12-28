'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  VARIANTES, BASES, RELLENOS, DECORACIONES, TAMANIOS,
  fmtPrecio, precioTamanio, conNombreVariante,
} from '@/lib/armaTuTortaPricing';
import type { EscenaTorta } from '@/lib/tortaEscena';

const MAX_RELLENOS = 3;
const MAX_DECORACIONES = 2;
const MAX_TEXTO = 20;
const ANTICIPACION_DIAS = 2; // "48 horas de anticipación", igual que la FAQ

const mini = (imagen?: string) => (imagen ?? '').replace('/arma-tu-torta/', '/arma-tu-torta/mini/');

function fechaMinima() {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ANTICIPACION_DIAS);
  return d.toISOString().slice(0, 10);
}

const fechaLarga = (f: string) =>
  new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`));

// La torta 3D se descarga con la primera señal de uso (mouse, toque, scroll o
// teclado). Hasta entonces se ve una imagen de la misma torta inicial, así que
// quien solo pasa por la página no paga el costo.
const SENALES = ['pointermove', 'pointerdown', 'touchstart', 'scroll', 'keydown', 'focusin'] as const;

function alPrimerUso(fn: () => void) {
  const cancelar = () => SENALES.forEach(e => window.removeEventListener(e, partir));
  const partir = () => { cancelar(); fn(); };
  SENALES.forEach(e => window.addEventListener(e, partir, { passive: true }));
  return cancelar;
}

export default function ArmaTuTorta() {
  // Parte con una torta de ejemplo: se entiende al primer vistazo y todo se puede cambiar.
  const [variante, setVariante] = useState('con-azucar');
  const [tamanio, setTamanio] = useState('M');
  const [base, setBase] = useState('hojarasca');
  const [rellenos, setRellenos] = useState<string[]>(['manjar', 'crema-pastelera']);
  const [decoraciones, setDecoraciones] = useState<string[]>(['merengue']);
  const [texto, setTexto] = useState('');
  const [fecha, setFecha] = useState('');
  const [minima, setMinima] = useState('');
  const [alergias, setAlergias] = useState('');
  const [estado3d, setEstado3d] = useState<'cargando' | 'lista' | 'sin-3d'>('cargando');

  const lienzo = useRef<HTMLCanvasElement>(null);
  const escena = useRef<EscenaTorta | null>(null);
  const giroPendiente = useRef(0);

  const sinAzucar = variante === 'sin-azucar';
  const disponibles = <T extends { nombre: string; nombreSinAzucar?: string; sinAzucar: boolean }>(l: T[]) =>
    conNombreVariante(l.filter(x => !sinAzucar || x.sinAzucar), sinAzucar);

  const bases = disponibles(BASES);
  const listaRellenos = disponibles(RELLENOS);
  const listaDecoraciones = disponibles(DECORACIONES);

  const baseSel = bases.find(b => b.id === base) ?? bases[0];
  const tamanioSel = TAMANIOS.find(t => t.id === tamanio)!;
  const rellenosSel = rellenos.map(id => listaRellenos.find(r => r.id === id)).filter(r => r !== undefined);
  const decoSel = decoraciones.map(id => listaDecoraciones.find(d => d.id === id)).filter(d => d !== undefined);
  const precio = precioTamanio(tamanioSel, sinAzucar, rellenosSel, decoSel);
  const recargo = precio - tamanioSel.precio;

  const actual = useMemo(
    () => ({ base, rellenos, decoraciones, tamanio, texto }),
    [base, rellenos, decoraciones, tamanio, texto],
  );
  const ultimo = useRef(actual);

  useEffect(() => {
    let vivo = true;
    setMinima(fechaMinima());
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cancelar = alPrimerUso(() => Promise.all([import('@/lib/tortaEscena'), document.fonts?.load('600 84px Jost').catch(() => null)])
      .then(async ([m]) => {
        if (!vivo || !lienzo.current) return;
        escena.current = m.crearEscena(lienzo.current, quieto);
        escena.current.actualizar(ultimo.current);
        await escena.current.preparar();
        if (!vivo) return;
        if (giroPendiente.current) escena.current.girar(giroPendiente.current);
        setEstado3d('lista');
      })
      .catch(() => vivo && setEstado3d('sin-3d')));
    return () => { vivo = false; cancelar(); escena.current?.destruir(); escena.current = null; };
  }, []);

  useEffect(() => {
    ultimo.current = actual;
    escena.current?.actualizar(actual);
  }, [actual]);

  function cambiarVariante(id: string) {
    setVariante(id);
    if (id !== 'sin-azucar') return;
    const queda = (lista: { id: string; sinAzucar: boolean }[]) => (x: string) => lista.find(i => i.id === x)?.sinAzucar;
    setRellenos(r => r.filter(queda(RELLENOS)));
    setDecoraciones(d => d.filter(queda(DECORACIONES)));
  }

  function girar(rad: number) {
    if (estado3d === 'lista') escena.current?.girar(rad);
    else giroPendiente.current += rad;
  }

  const alternar = (set: typeof setRellenos, max: number) => (id: string) =>
    set(prev => (prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= max ? prev : [...prev, id]));

  const faltan = [
    rellenosSel.length === 0 && 'al menos un relleno',
    decoSel.length === 0 && 'al menos una decoración',
  ].filter(Boolean) as string[];

  // Solo se compara la fecha si el navegador dejó escribir una anterior a la mínima.
  const fechaCorta = Boolean(fecha && minima && fecha < minima);
  const textoLimpio = texto.trim();
  const alergiasLimpio = alergias.trim();
  const avisoMani = /man[ií]|cacahu/i.test(alergiasLimpio) && rellenos.includes('mantequilla-mani');

  const filas: [string, string][] = [
    ['Tamaño', `${tamanioSel.nombre}, ${tamanioSel.desc}`],
    ['Base', baseSel.nombre],
    ['Relleno', rellenosSel.map(r => r.nombre).join(', ') || 'Por elegir'],
    ['Decoración', decoSel.map(d => d.nombre).join(', ') || 'Por elegir'],
    ['Azúcar', sinAzucar ? 'Sin azúcar añadida' : 'Con azúcar'],
    ['Colgante', textoLimpio ? `“${textoLimpio}”, se cotiza aparte` : 'Sin colgante'],
    ['Fecha', fecha ? fechaLarga(fecha) : 'Por coordinar'],
    ['Alergias', alergiasLimpio || 'No indicadas'],
  ];

  const mensaje = encodeURIComponent(
    `Hola Galdi 🎂 Quiero encargar una torta personalizada:\n\n` +
    `🍬 Variante: ${VARIANTES.find(v => v.id === variante)?.nombre}\n` +
    `🍰 Base: ${baseSel.nombre}\n` +
    `🍯 Relleno: ${rellenosSel.map(r => r.nombre).join(', ')}\n` +
    `✨ Decoración: ${decoSel.map(d => d.nombre).join(', ')}\n` +
    `📏 Tamaño: ${tamanioSel.nombre} (${tamanioSel.desc})\n` +
    (textoLimpio ? `💬 Colgante con texto: ${textoLimpio} (cotizar aparte)\n` : '') +
    (fecha ? `📅 Fecha: ${fechaLarga(fecha)}\n` : '') +
    (alergiasLimpio ? `⚠️ Alergias: ${alergiasLimpio}\n` : '') +
    `\n💰 Valor referencial: ${fmtPrecio(precio)}${textoLimpio ? ' + colgante' : ''}\n\n` +
    `¿Me confirman disponibilidad${fecha ? '' : ' y fecha de entrega'}?`,
  );
  const enlace = `https://wa.me/56990991011?text=${mensaje}`;

  const descripcion = `Torta ${tamanioSel.nombre} de ${baseSel.nombre}` +
    (rellenosSel.length ? `, rellena con ${rellenosSel.map(r => r.nombre).join(', ')}` : '') +
    (decoSel.length ? `, decorada con ${decoSel.map(d => d.nombre).join(', ')}` : '') + '.';

  const boton = faltan.length
    ? <p className="tv-falta" role="status">Falta elegir {faltan.join(' y ')}.</p>
    : <a className="tv-wsp" href={enlace} target="_blank" rel="noopener noreferrer">Pedir por WhatsApp</a>;

  return (
    <div className="tv">
      <style>{CSS}</style>

      <header className="tv-cab">
        <Link href="/">Galdi Pastelería, Maipú</Link>
        <h1>Arma tu Torta</h1>
        <p>Partimos con un ejemplo. Cámbiala a tu gusto y mira cómo queda. La preparamos por encargo, con 48 horas de anticipación.</p>
      </header>

      <div className="tv-cuerpo">
        <div className="tv-escena">
          <canvas ref={lienzo} role="img" aria-label={descripcion} />
          {estado3d !== 'sin-3d' && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="tv-poster" data-listo={estado3d === 'lista'} src="/images/arma-tu-torta/torta-inicial.webp" alt="" width={640} height={518} fetchPriority="high" />
          )}
          {estado3d === 'sin-3d' && (
            <div className="tv-estado">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mini(baseSel.imagen)} alt="" width={176} height={176} />
              <p>Tu navegador no puede mostrar la torta en 3D, pero puedes armarla y pedirla igual.</p>
            </div>
          )}
          {estado3d !== 'sin-3d' && (
            <div className="tv-girar">
              <button type="button" aria-label="Girar a la izquierda" onClick={() => girar(-0.6)}>←</button>
              <span>Arrastra para girar</span>
              <button type="button" aria-label="Girar a la derecha" onClick={() => girar(0.6)}>→</button>
            </div>
          )}
        </div>

        <form className="tv-opciones" onSubmit={e => e.preventDefault()}>
          <fieldset>
            <legend>Tamaño</legend>
            <div className="tv-tallas">
              {TAMANIOS.map(t => (
                <label key={t.id} className="tv-op">
                  <input type="radio" name="tamanio" checked={tamanio === t.id} onChange={() => setTamanio(t.id)} />
                  <span className="tv-talla">
                    <b>{t.nombre}</b>
                    <span>{t.desc}</span>
                    <strong>{fmtPrecio(precioTamanio(t, sinAzucar, rellenosSel, decoSel))}</strong>
                  </span>
                </label>
              ))}
            </div>
            <p className="tv-nota">Las porciones son aproximadas y varían según el corte.</p>
          </fieldset>

          <fieldset>
            <legend>Azúcar</legend>
            <div className="tv-dos">
              {VARIANTES.map(v => (
                <label key={v.id} className="tv-op">
                  <input type="radio" name="variante" checked={variante === v.id} onChange={() => cambiarVariante(v.id)} />
                  <span className="tv-simple">{v.nombre}</span>
                </label>
              ))}
            </div>
            {sinAzucar && <p className="tv-nota">Endulzada con alulosa. Mostramos solo lo que preparamos sin azúcar añadida.</p>}
          </fieldset>

          <fieldset>
            <legend>Base</legend>
            <div className="tv-tres">
              {bases.map(b => (
                <label key={b.id} className="tv-op">
                  <input type="radio" name="base" checked={base === b.id} onChange={() => setBase(b.id)} />
                  <Ficha imagen={b.imagen} nombre={b.nombre} />
                </label>
              ))}
            </div>
            <p className="tv-nota">{baseSel.desc}</p>
          </fieldset>

          <Multiple titulo="Relleno" lista={listaRellenos} elegidos={rellenos} max={MAX_RELLENOS} alternar={alternar(setRellenos, MAX_RELLENOS)} />
          <Multiple titulo="Decoración" lista={listaDecoraciones} elegidos={decoraciones} max={MAX_DECORACIONES} alternar={alternar(setDecoraciones, MAX_DECORACIONES)} />

          <fieldset className="tv-campos">
            <legend>Los detalles</legend>
            <label htmlFor="tv-texto">Texto para la torta <small>{texto.length}/{MAX_TEXTO}</small></label>
            <input id="tv-texto" type="text" maxLength={MAX_TEXTO} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Feliz día mamá" autoComplete="off" />
            <p className="tv-nota">Va en un colgante sobre la torta, que se cotiza aparte.</p>

            <label htmlFor="tv-fecha">¿Para cuándo la necesitas?</label>
            <input id="tv-fecha" type="date" min={minima || undefined} value={fecha} onChange={e => setFecha(e.target.value)} />
            {fechaCorta && <p className="tv-alerta" role="status">Necesitamos 48 horas de anticipación. Escríbenos igual y vemos si alcanzamos.</p>}

            <label htmlFor="tv-alergias">¿Alguien tiene alergias?</label>
            <input id="tv-alergias" type="text" maxLength={120} value={alergias} onChange={e => setAlergias(e.target.value)} placeholder="Por ejemplo: nueces, huevo" autoComplete="off" />
            {avisoMani && <p className="tv-alerta" role="status">Elegiste mantequilla de maní como relleno. Cámbialo antes de pedir.</p>}
            {alergiasLimpio && <p className="tv-nota">Nuestra cocina no es libre de alérgenos y puede haber trazas. Confirmamos contigo si podemos prepararla.</p>}
          </fieldset>
        </form>

        <aside className="tv-pedido" id="tv-pedido" aria-label="Tu pedido">
          <h2>Tu pedido</h2>
          <dl>
            {filas.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <p className="tv-precio"><span>Valor referencial</span><b aria-live="polite">{fmtPrecio(precio)}</b></p>
          {recargo > 0 && <p className="tv-nota">Incluye {fmtPrecio(recargo)} por la versión sin azúcar añadida.</p>}
          {boton}
          <p className="tv-nota">Te confirmamos disponibilidad y valor final por WhatsApp. {textoLimpio ? 'El colgante se cotiza aparte y el despacho se cobra aparte.' : 'El despacho se cobra aparte.'}</p>
          <p className="tv-nota"><Link href="/productos">Ver el catálogo</Link></p>
        </aside>
      </div>

      <div className="tv-barra">
        <p><span>{tamanioSel.nombre}, {tamanioSel.desc}</span><b>{fmtPrecio(precio)}</b></p>
        <a href="#tv-pedido">Ver pedido</a>
      </div>
    </div>
  );
}

function Ficha({ imagen, nombre }: { imagen: string; nombre: string }) {
  return (
    <span className="tv-ficha">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={mini(imagen)} alt="" width={176} height={176} loading="lazy" decoding="async" />
      <span>{nombre}</span>
    </span>
  );
}

function Multiple({ titulo, lista, elegidos, max, alternar }: {
  titulo: string;
  lista: { id: string; nombre: string; imagen: string }[];
  elegidos: string[];
  max: number;
  alternar: (id: string) => void;
}) {
  const lleno = elegidos.length >= max;
  return (
    <fieldset>
      <legend>{titulo} <small>{lleno ? `${max} de ${max}. Quita uno para cambiarlo` : `Elige hasta ${max}`}</small></legend>
      <div className="tv-tres">
        {lista.map(o => {
          const si = elegidos.includes(o.id);
          return (
            <label key={o.id} className="tv-op">
              <input type="checkbox" checked={si} disabled={lleno && !si} onChange={() => alternar(o.id)} />
              <Ficha imagen={o.imagen} nombre={o.nombre} />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const CSS = `
.tv{--papel:#fffaf3;--linea:#e6d3bb;--tinta:#2d1810;--suave:#76503a;--acento:#a94f30;background:#f8ecdc;color:var(--tinta);font-family:var(--font-sans);font-weight:400;font-size:16px;line-height:1.5}
.tv *{min-width:0;font-variant-numeric:lining-nums}
.tv-cab{padding:2rem clamp(1rem,3vw,2.5rem) 1rem}
.tv h1{font-size:clamp(2.2rem,4.5vw,3.4rem);font-weight:600;line-height:1;letter-spacing:-.01em}
.tv-cab a{display:inline-block;padding:.35rem 0;font-size:.9rem;color:var(--suave);text-underline-offset:3px}
.tv-cab p{max-width:62ch;margin-top:.5rem;color:var(--suave)}
.tv-cuerpo{display:grid;grid-template-columns:minmax(330px,400px) minmax(0,1fr) minmax(270px,310px);gap:clamp(1rem,2vw,2rem);align-items:start;padding:0 clamp(1rem,3vw,2.5rem) 4rem}
.tv-opciones{grid-column:1;grid-row:1;display:grid;gap:1.75rem}
.tv-escena{grid-column:2;grid-row:1;position:sticky;top:1rem;height:min(78vh,720px)}
.tv-pedido{grid-column:3;grid-row:1;position:sticky;top:1rem}
.tv-escena canvas{display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab}
.tv-escena canvas:active{cursor:grabbing}
.tv-escena .tv-poster{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}
.tv-poster[data-listo=true]{opacity:0;transition:opacity .35s .15s}
.tv-estado{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:.75rem;text-align:center;color:var(--suave);padding:1rem;pointer-events:none}
.tv-estado img{border-radius:12px}
.tv-girar{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center;align-items:center;gap:.75rem;font-size:.875rem;color:var(--suave);pointer-events:none}
.tv-girar button{pointer-events:auto;width:44px;height:44px;border-radius:50%;border:1px solid var(--linea);background:var(--papel);color:var(--tinta);font-size:1.1rem;cursor:pointer}
.tv fieldset{border:0}
.tv legend{font-family:var(--font-serif);font-size:1.5rem;font-weight:600;line-height:1.2;margin-bottom:.6rem}
.tv legend small{font-family:var(--font-sans);font-size:.875rem;font-weight:400;color:var(--suave);margin-left:.35rem}
.tv-tallas,.tv-dos{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}
.tv-tres{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.5rem}
.tv-op{position:relative;display:block;cursor:pointer}
.tv-op input{position:absolute;opacity:0;inset:0;width:100%;height:100%;cursor:pointer}
.tv-op>span{display:block;height:100%;background:var(--papel);border-radius:10px;box-shadow:inset 0 0 0 1px var(--linea);transition:box-shadow .15s}
.tv-op:hover>span{box-shadow:inset 0 0 0 1px var(--suave)}
.tv-op input:checked+span{box-shadow:inset 0 0 0 2.5px var(--acento);background:#fff}
.tv-op input:focus-visible+span{outline:3px solid var(--tinta);outline-offset:2px}
.tv-op input:disabled{cursor:not-allowed}
.tv-op input:disabled+span{opacity:.5}
.tv-talla{padding:.7rem .85rem}
.tv-talla b{font-family:var(--font-serif);font-size:1.6rem;line-height:1;margin-right:.4rem}
.tv-talla>span{display:inline-block;font-size:.875rem;color:var(--suave)}
.tv-talla strong{display:block;font-weight:500;margin-top:.15rem}
.tv-simple{padding:.75rem .85rem;text-align:center}
.tv-ficha{overflow:hidden}
.tv-ficha img{display:block;width:100%;height:auto;aspect-ratio:1.25;object-fit:cover;border-radius:10px 10px 0 0;padding:2.5px 2.5px 0}
.tv-ficha>span{display:block;padding:.45rem .4rem .55rem;font-size:.875rem;line-height:1.2;text-align:center}
.tv-nota a{color:inherit}
.tv-nota{font-size:.875rem;line-height:1.45;color:var(--suave);margin-top:.5rem}
.tv-alerta{font-size:.9rem;line-height:1.4;margin-top:.5rem;padding:.6rem .75rem;border-radius:8px;background:#f6d5c6;color:#5c1f0d}
.tv-campos label{display:block;font-weight:500;margin-top:1rem}
.tv-campos legend+label{margin-top:0}
.tv-campos label small{float:right;font-weight:400;color:var(--suave);font-size:.875rem}
.tv-campos input{width:100%;height:48px;margin-top:.35rem;padding:0 .85rem;border:1px solid #c9ac8c;border-radius:10px;background:var(--papel);color:var(--tinta);font:inherit;-webkit-user-select:text;user-select:text}
.tv-campos input:focus-visible{outline:3px solid var(--tinta);outline-offset:1px}
.tv-campos input::placeholder{color:#8d6a52}
.tv-pedido{background:var(--papel);padding:1.4rem 1.25rem 1.6rem;border-radius:4px 4px 0 0;filter:drop-shadow(0 6px 14px rgba(92,51,23,.14));-webkit-mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/14px 100%;mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/14px 100%}
.tv-pedido h2{font-size:1.75rem;font-weight:600;line-height:1.1;margin-bottom:.6rem}
.tv-pedido dl div{display:grid;grid-template-columns:5.6rem 1fr;gap:.5rem;padding:.42rem 0;border-bottom:1px solid var(--linea);font-size:.94rem;line-height:1.35}
.tv-pedido dt{color:var(--suave)}
.tv-pedido dd{overflow-wrap:anywhere}
.tv-precio{display:flex;justify-content:space-between;align-items:baseline;margin-top:.9rem}
.tv-precio b{font-family:var(--font-serif);font-size:2.3rem;line-height:1;font-weight:600}
.tv-wsp{display:block;margin-top:.9rem;padding:.85rem 1rem;border-radius:10px;background:#12703b;color:#fff;text-align:center;font-weight:600;text-decoration:none}
.tv-wsp:hover{background:#0d5a2f}
.tv-wsp:focus-visible,.tv-barra a:focus-visible,.tv-girar button:focus-visible{outline:3px solid var(--tinta);outline-offset:2px}
.tv-falta{margin-top:.9rem;padding:.8rem 1rem;border-radius:10px;background:#f3e2cc;text-align:center;font-weight:500}
.tv-barra{display:none}
@media(max-width:1179px){
  .tv-cuerpo{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
  .tv-opciones{grid-column:2;grid-row:1/3}
  .tv-escena{grid-column:1;grid-row:1;height:52vh}
  .tv-pedido{grid-column:1;grid-row:2;position:static}
}
@media(max-width:767px){
  .tv-cab{padding:1.1rem 1rem .4rem;text-align:center}
  .tv h1{font-size:2.1rem}
  .tv-cab p{font-size:.95rem;margin:.25rem auto 0}
  .tv-cuerpo{display:block;padding:0 1rem 2rem}
  .tv-escena{top:0;height:38vh;height:38svh;z-index:5;margin:0 -1rem 1rem;background:#f8ecdc;box-shadow:0 1px 0 var(--linea)}
  .tv-escena canvas{-webkit-mask:linear-gradient(#000 88%,#0000);mask:linear-gradient(#000 88%,#0000)}
  .tv-girar span{display:none}
  .tv-girar{justify-content:space-between;padding:0 .75rem;bottom:.9rem}
  .tv-pedido{margin-top:2rem;scroll-margin-top:39vh}
  .tv-barra{position:sticky;bottom:0;z-index:20;display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.6rem 1rem calc(.6rem + env(safe-area-inset-bottom));background:var(--tinta);color:#fff}
  .tv-barra span{display:block;font-size:.875rem;opacity:.85}
  .tv-barra b{font-family:var(--font-serif);font-size:1.6rem;line-height:1.05}
  .tv-barra a{flex:none;padding:.7rem 1.1rem;border-radius:10px;background:#f5e6d3;color:var(--tinta);font-weight:600;text-decoration:none}
}
@media(max-width:767px) and (max-height:520px){.tv-escena{position:relative;height:80vh}}
`;
