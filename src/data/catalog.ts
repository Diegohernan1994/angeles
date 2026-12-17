export type ProductCategory = 'curso' | 'ebook' | 'asesoria';

export interface Product {
  id: string;
  legacyWooId: number;
  slug: string;
  landingUrl: string;
  title: string;
  shortDescription: string;
  category: ProductCategory;
  priceARS: number;
  regularPriceARS?: number;
  priceUSD: number;
  image: string;
  badge?: string;
}

export const PRODUCTS: Product[] = [
  {
    id: 'curso-tu-casa-tu-aliada-asincronico',
    legacyWooId: 1242,
    slug: 'curso-asincronico-tu-casa-tu-aliada',
    landingUrl: '/programa-tu-casa-tu-aliada/',
    title: 'Curso de iniciación: Tu Casa, tu aliada (Asincrónico)',
    shortDescription: 'Recorrido asincrónico de 19 lecciones para aplicar el Feng Shui esencial paso a paso a tu ritmo.',
    category: 'curso',
    priceARS: 290000,
    priceUSD: 290,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2025/11/Bievenida-al-curso-tu-casa-tu-aliada-asincronico-1.webp',
    badge: '19 lecciones · A tu ritmo',
  },
  {
    id: 'curso-tu-casa-tu-aliada-sincronico',
    legacyWooId: 1844,
    slug: 'curso-tu-casa-tu-aliada-edicion-2-sincronico',
    landingUrl: '/tu-casa-tu-aliada/',
    title: 'Curso Tu Casa Tu Aliada. Feng Shui Edición 2. Sincrónico',
    shortDescription: 'Edición con acompañamiento en vivo para transformar la energía de tu hogar junto a Ángeles.',
    category: 'curso',
    priceARS: 290000,
    priceUSD: 290,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/09/Tu-casa-tu-aliada.webp',
    badge: 'En vivo · Edición 2',
  },
  {
    id: 'curso-radiestesia',
    legacyWooId: 1847,
    slug: 'curso-radiestesia',
    landingUrl: '/radiestesia/',
    title: 'Curso Radiestesia',
    shortDescription: 'Aprende a utilizar el péndulo y las varillas para detectar y armonizar las energías sutiles de tu hogar.',
    category: 'curso',
    priceARS: 120000,
    priceUSD: 120,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/09/Radiestesia-curso-.webp',
    badge: '12 lecciones · Online',
  },
  {
    id: 'terapia-para-tu-casa',
    legacyWooId: 1652,
    slug: 'quiero-mi-terapia-para-mi-casa',
    landingUrl: '/terapia-para-tu-casa/',
    title: 'Quiero mi Terapia para mi Casa',
    shortDescription: 'Sesión terapéutica para liberar bloqueos energéticos y reconectar con la armonía de tu espacio.',
    category: 'asesoria',
    priceARS: 160000,
    priceUSD: 160,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/09/terapia-para-tu-casa-frame-1.webp',
    badge: 'Asesoría 1:1',
  },
  {
    id: 'asesoria-personalizada',
    legacyWooId: 1373,
    slug: 'asesoria-personalizada',
    landingUrl: '/asesoria-personalizada/',
    title: 'Asesoría Personalizada: Hablemos de Tu Hogar',
    shortDescription: 'Reunión 1:1 de 2 horas para analizar el mapa Bagua y potenciar el equilibrio de tu hogar.',
    category: 'asesoria',
    priceARS: 130000,
    priceUSD: 130,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2024/08/Angeles-Achilles-Espacios-Feng-Shui-Asesoria.jpg',
    badge: '2 horas · 1:1',
  },
  {
    id: 'ebook-coleccion-completa',
    legacyWooId: 1651,
    slug: 'e-book-coleccion-completa',
    landingUrl: '/ebooks-plantas/',
    title: 'E-book Colección completa',
    shortDescription: 'Los 4 e-books de plantas y energía del hogar reunidos con precio promocional.',
    category: 'ebook',
    priceARS: 24900,
    regularPriceARS: 31600,
    priceUSD: 25,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/e-book-sin-fondo.png',
    badge: 'Pack Ahorro',
  },
  {
    id: 'ebook-plantas-vibran',
    legacyWooId: 1643,
    slug: 'e-book-plantas-que-vibran-con-tu-espacio',
    landingUrl: '/ebooks-plantas/',
    title: 'E-book Plantas que vibran con tu espacio',
    shortDescription: 'Descubrí qué plantas elegir para cada ambiente según su vibración y el mapa Bagua.',
    category: 'ebook',
    priceARS: 8900,
    priceUSD: 9,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-1.jpg',
  },
  {
    id: 'ebook-cuidado-inteligente',
    legacyWooId: 1644,
    slug: 'e-book-cuidado-inteligente-de-las-plantas',
    landingUrl: '/ebooks-plantas/',
    title: 'E-book Cuidado inteligente de las plantas',
    shortDescription: 'Guía práctica de luz, riego y vitalidad para mantener tus plantas sanas y radiantes.',
    category: 'ebook',
    priceARS: 7900,
    priceUSD: 8,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-2.jpg',
  },
  {
    id: 'ebook-plantas-potencian',
    legacyWooId: 1649,
    slug: 'e-book-plantas-que-se-potencian',
    landingUrl: '/ebooks-plantas/',
    title: 'E-book Plantas que se potencian',
    shortDescription: 'Combinaciones armoniosas de plantas para multiplicar el bienestar en tu casa.',
    category: 'ebook',
    priceARS: 7900,
    priceUSD: 8,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-3.jpg',
  },
  {
    id: 'ebook-rituales-activacion',
    legacyWooId: 1650,
    slug: 'e-book-rituales-de-activacion-de-las-plantas',
    landingUrl: '/ebooks-plantas/',
    title: 'E-book Rituales de activación de las plantas',
    shortDescription: 'Rituales conscientes para activar la energía de prosperidad y calma con tus plantas.',
    category: 'ebook',
    priceARS: 6900,
    priceUSD: 7,
    image: 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-4.jpg',
  },
];

export function formatARS(amount: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatUSD(amount: number): string {
  return `US$ ${amount}`;
}
