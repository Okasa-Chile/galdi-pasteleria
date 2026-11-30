/**
 * Gorro navideño decorativo sobre la "g" del logo (Header global).
 * Es un SVG hermano de la imagen del logo, fuera del filtro `brightness(0) invert(1)`
 * que vuelve blanco el logo, para que conserve sus colores.
 * Su viewBox usa las coordenadas del logo original (163x97) y ocupa el 100% del
 * contenedor, así escala junto con el logo. Temporal: ver temporadaHomeVigente().
 */
export default function GorroNavidad() {
  return (
    <svg
      viewBox="0 0 163 97"
      aria-hidden="true"
      focusable="false"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}
    >
      <g transform="translate(20 24) rotate(-18)">
        <path d="M -14.08 0 Q -8.00 -30.40 16.00 -25.60 Q 7.04 -16.00 14.08 0 Z" fill="#a8232b" />
        <path d="M -3.20 -17.60 Q 4.80 -25.60 16.00 -25.60" stroke="#7d1a20" strokeWidth="1.60" fill="none" opacity=".6" />
        <circle cx="16.64" cy="-24.96" r="3.84" fill="#f5efe6" />
        <rect x="-16.64" y="-3.84" width="33.28" height="7.68" rx="3.84" fill="#f5efe6" />
      </g>
    </svg>
  );
}
