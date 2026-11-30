import type { Metadata } from 'next';
import PanDePascuaCliente from '@/components/PanDePascuaCliente';
import { PRECIO_1000, PRECIO_500, FECHA_LIMITE, URL_PAGINA } from '@/lib/panDePascua';

const TITLE = 'Pan de Pascua en Maipú, por encargo | Galdi Pastelería';
const DESCRIPTION =
  'Pan de Pascua artesanal por encargo en Maipú, sin premezclas ni bases industriales. 500 g y 1 kg, retiro gratis en local. Pedidos hasta el 20 de diciembre.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL_PAGINA },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: URL_PAGINA,
    siteName: 'Galdi Pastelería',
    locale: 'es_CL',
    type: 'website',
    images: [{ url: '/pan-de-pascua/pan-de-pascua-galdi-maipu.webp', width: 1600, height: 893, alt: 'Pan de Pascua Galdi con almendras y nueces' }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/pan-de-pascua/pan-de-pascua-galdi-maipu.webp'] },
};

const producto = (nombre: string, peso: number, precio: number) => ({
  '@type': 'Product',
  name: nombre,
  description: 'Pan de Pascua artesanal con almendras y nueces, horneado por encargo en Maipú, sin premezclas ni bases industriales.',
  image: 'https://galdi.cl/pan-de-pascua/pan-de-pascua-galdi-maipu.webp',
  brand: { '@type': 'Brand', name: 'Galdi Pastelería' },
  weight: { '@type': 'QuantitativeValue', value: peso, unitCode: 'GRM' },
  offers: {
    '@type': 'Offer',
    price: precio,
    priceCurrency: 'CLP',
    availability: 'https://schema.org/InStock',
    availabilityEnds: FECHA_LIMITE,
    priceValidUntil: FECHA_LIMITE,
    url: URL_PAGINA,
  },
});

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    ...(PRECIO_1000 != null ? [producto('Pan de Pascua 1 kg', 1000, PRECIO_1000)] : []),
    ...(PRECIO_500 != null ? [producto('Pan de Pascua 500 g', 500, PRECIO_500)] : []),
  ],
};

export default function PanDePascuaPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <PanDePascuaCliente />
    </>
  );
}
