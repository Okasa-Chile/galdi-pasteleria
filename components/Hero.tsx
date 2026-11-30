'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { temporadaHomeVigente } from '@/lib/panDePascua';

const HALO_INSET = '-2.5rem -3rem';

type Slide = { src: string; alt: string; href?: string };

// Slide de temporada (Pan de Pascua). Solo se muestra mientras temporadaHomeVigente() sea true.
const SLIDE_PASCUA: Slide = {
  src: '/pan-de-pascua/pan-de-pascua-galdi-maipu.webp',
  alt: 'Pan de Pascua Galdi con almendras y nueces',
  href: '/pan-de-pascua-maipu',
};

const slidesBase: Slide[] = [
  { src: '/images/torta-amor-hero.webp', alt: 'Torta Amor — Galdi Pastelería Maipú' },
  { src: '/images/New_Hero_socias.webp', alt: 'Galdi — Pastelería artesanal' },
  { src: '/images/prod-dulces.webp', alt: 'Dulces artesanales Galdi' },
  { src: '/images/prod-pie.webp', alt: 'Pasteles y tartas Galdi' },
  { src: '/images/prod-empanada.webp', alt: 'Empanadas artesanales Galdi' },
  { src: '/images/Reparto.webp', alt: 'Reparto Galdi en Maipú' },
];

export default function Hero() {
  const [current, setCurrent] = useState(0);
  // Parte en true para coincidir con el HTML estático; si la temporada ya venció se oculta al montar.
  const [temporada, setTemporada] = useState(true);
  // En temporada, el slide de Pan de Pascua va 3 veces a intervalos iguales:
  // Pan, 1, 2, Pan, 3, 4, Pan, 5, 6. Sin temporada, solo los 6 slides base.
  const slides: Slide[] = temporada
    ? [
        SLIDE_PASCUA, slidesBase[0], slidesBase[1],
        SLIDE_PASCUA, slidesBase[2], slidesBase[3],
        SLIDE_PASCUA, slidesBase[4], slidesBase[5],
      ]
    : slidesBase;
  // Se decide por el slide mostrado (no por su posición), así vale en las tres apariciones.
  const esPascua = temporada && slides[current]?.src === SLIDE_PASCUA.src;

  useEffect(() => {
    if (!temporadaHomeVigente()) {
      setTemporada(false);
      setCurrent(0);
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrent((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length]);

  return (
    <>
    <style>{`
      .hero-section {
        height: 100vh;
        height: 100svh;
      }
      .hero-dots { bottom: calc(2rem + env(safe-area-inset-bottom, 0px)); }
      .hero-pascua { object-position: 70% 50% !important; }
      .hero-halo-linea { --b: 0.8; background: radial-gradient(ellipse 50% 50% at 50% 50%, rgba(14,10,8,var(--b)) 0%, rgba(14,10,8,calc(var(--b) * 0.95)) 30%, rgba(14,10,8,calc(var(--b) * 0.75)) 50%, rgba(14,10,8,calc(var(--b) * 0.5)) 65%, rgba(14,10,8,calc(var(--b) * 0.22)) 80%, rgba(14,10,8,calc(var(--b) * 0.05)) 92%, rgba(14,10,8,0) 100%); }
      .hero-halo { --a: 0.5; background: radial-gradient(ellipse 70% 80% at 50% 45%, rgba(14,10,8,var(--a)) 0%, rgba(14,10,8,var(--a)) 45%, rgba(14,10,8,0) 100%); }
      .hero-btns { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: center; align-items: center; }
      .hero-btn-pascua:hover { background: rgba(212,168,83,0.15) !important; }
      @media (max-width: 768px) {
        /* Sube los puntos por encima del botón flotante de WhatsApp (52 px, bottom 1.5rem) con 1,25rem de holgura */
        .hero-dots { bottom: calc(6.25rem + env(safe-area-inset-bottom, 0px)); }
        .hero-pascua { object-position: 75% 50% !important; }
        .hero-halo { --a: 0.6; }
        .hero-halo-linea { --b: 0.85; }
        .hero-btns { flex-direction: column; }
        .hero-socias {
          object-position: center 30% !important;
          transform: scale(1.2) !important;
        }
      }
    `}</style>
    <section id="inicio" className="hero-section" style={{
      position: 'relative',
      overflow: 'hidden',
    }}>
      {slides.map((slide, i) => {
        const imagen = (
          <Image
            src={slide.src}
            alt={slide.alt}
            fill
            className={slide.src.includes('New_Hero_socias') ? 'hero-socias' : slide.src.includes('pan-de-pascua') ? 'hero-pascua' : undefined}
            style={{ objectFit: 'cover', objectPosition: slide.src.includes('New_Hero_socias') ? 'center 25%' : 'center', transform: slide.src.includes('New_Hero_socias') ? 'scale(1.4)' : 'none' }}
            priority={i === 0}
          />
        );
        return (
          <div key={`${i}-${slide.src}`} style={{
            position: 'absolute',
            inset: 0,
            opacity: i === current ? 1 : 0,
            transition: 'opacity 1s ease-in-out',
            pointerEvents: i === current ? 'auto' : 'none',
          }}>
            {slide.href ? (
              <Link href={slide.href} aria-label={slide.alt} style={{ position: 'absolute', inset: 0, display: 'block', cursor: 'pointer' }}>
                {imagen}
              </Link>
            ) : imagen}
          </div>
        );
      })}

      {/* Overlay oscuro (se atenúa en los slides del pan: la foto ya trae fondo negro) */}
      <div style={{
        position: 'absolute',
        inset: 0,
        background: 'linear-gradient(to bottom, rgba(26,15,10,0.4) 0%, rgba(26,15,10,0.6) 100%)',
        pointerEvents: 'none',
        opacity: esPascua ? 0 : 1,
        transition: 'opacity 1s ease-in-out',
      }} />

      {/* Overlay liviano, solo en los slides de Pan de Pascua */}
      {temporada && (
        <div aria-hidden="true" style={{
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(to bottom, rgba(26,15,10,0.10) 0%, rgba(26,15,10,0.30) 100%)',
          opacity: esPascua ? 1 : 0,
          transition: 'opacity 1s ease-in-out',
          pointerEvents: 'none',
        }} />
      )}

      {/* Contenido */}
      <div style={{
        position: 'relative',
        zIndex: 2,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '0 2rem',
        pointerEvents: 'none',
      }}>
        <div className="hero-texto" style={{ position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          {/* Oscurecimiento acotado al bloque de texto, solo en los slides del pan */}
          {temporada && (
            <div aria-hidden="true" className="hero-halo" style={{
              position: 'absolute',
              inset: HALO_INSET,
              zIndex: -1,
              opacity: esPascua ? 1 : 0,
              transition: 'opacity 1s ease-in-out',
              pointerEvents: 'none',
            }} />
          )}
          {temporada && (
            <div aria-hidden={!esPascua} style={{
              opacity: esPascua ? 1 : 0,
              transition: 'opacity 1s ease-in-out',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              marginBottom: '1.25rem',
              position: 'relative',
              isolation: 'isolate',
            }}>
              <div aria-hidden="true" className="hero-halo-linea" style={{ position: 'absolute', inset: '-2rem -14rem', zIndex: -1, pointerEvents: 'none' }} />
              <p style={{
                fontFamily: 'var(--font-sans)',
                fontSize: '0.7rem',
                fontWeight: 500,
                letterSpacing: '0.2em',
                textTransform: 'uppercase',
                color: 'var(--gold)',
                margin: 0,
                lineHeight: 1.7,
              }}>
                Navidad 2026 · Pan de Pascua por encargo hasta el 20 de diciembre
              </p>
              <div style={{ width: '3rem', height: '1px', background: 'var(--gold)', marginTop: '0.9rem' }} />
            </div>
          )}
          <h1 style={{
            fontFamily: 'var(--font-serif)',
            fontSize: 'clamp(1.8rem, 6vw, 6rem)',
            fontWeight: 300,
            color: 'var(--cream)',
            lineHeight: 1.1,
            marginBottom: '1rem',
            letterSpacing: '0.02em',
          }}>
            El sabor de lo hecho con cariño
          </h1>
          <p style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 'clamp(0.85rem, 2vw, 1.1rem)',
            fontWeight: 300,
            color: 'var(--cream-light)',
            marginBottom: '2.5rem',
            letterSpacing: '0.05em',
          }}>
            Todo hecho con cariño · Pastelería artesanal · Eventos · Delivery
          </p>
          <div className="hero-btns">
            <a
              href="#productos"
              style={{
                background: 'rgba(196,112,79,0.7)',
                color: 'var(--cream)',
                padding: '1rem 2.5rem',
                fontFamily: 'var(--font-sans)',
                fontWeight: 500,
                fontSize: '0.9rem',
                letterSpacing: '0.15em',
                textTransform: 'uppercase',
                textDecoration: 'none',
                transition: 'var(--transition)',
                border: '1px solid var(--terracota)',
                whiteSpace: 'nowrap',
                pointerEvents: 'auto',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.background = 'rgba(196,112,79,0.15)';
                e.currentTarget.style.border = '1px solid var(--terracota)';
                e.currentTarget.style.color = 'var(--cream)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = 'rgba(196,112,79,0.7)';
                e.currentTarget.style.border = '1px solid var(--terracota)';
                e.currentTarget.style.color = 'var(--cream)';
              }}
            >
              Ver nuestros productos
            </a>
            {temporada && (
              <Link
                href="/pan-de-pascua-maipu"
                className="hero-btn-pascua"
                style={{
                  background: 'transparent',
                  color: 'var(--cream)',
                  padding: '1rem 2.5rem',
                  fontFamily: 'var(--font-sans)',
                  fontWeight: 500,
                  fontSize: '0.9rem',
                  letterSpacing: '0.15em',
                  textTransform: 'uppercase',
                  textDecoration: 'none',
                  transition: 'var(--transition)',
                  border: '1px solid var(--gold)',
                  whiteSpace: 'nowrap',
                  pointerEvents: 'auto',
                }}
              >
                Encargar Pan de Pascua
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Dots */}
      <div className="hero-dots" style={{
        position: 'absolute',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        gap: '0.5rem',
        zIndex: 2,
      }}>
        {slides.map((_, i) => (
          <button
            key={`punto-${i}`}
            onClick={() => setCurrent(i)}
            aria-label={`Ir al slide ${i + 1} de ${slides.length}`}
            style={{
              width: i === current ? '2rem' : '0.5rem',
              height: '0.5rem',
              borderRadius: '9999px',
              background: i === current ? 'var(--gold)' : 'rgba(255,255,255,0.5)',
              border: 'none',
              cursor: 'pointer',
              transition: 'var(--transition)',
              padding: '1rem 0.75rem',
              margin: '0 2px',
            }}
          />
        ))}
      </div>
    </section>
    </>
  );
}
