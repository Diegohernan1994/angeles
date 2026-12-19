export interface NavItem {
  label: string;
  href: string;
  children?: { label: string; href: string }[];
}

export const SITE_CONFIG = {
  name: 'Ángeles Achilles',
  tagline: 'Feng Shui, Interiorismo y Armonización de Espacios',
  email: 'info@angelesachilles.com.ar',
  whatsappNumber: '5491149749932',
  whatsappUrl: 'https://wa.me/5491149749932',
  instagramUrl: 'https://www.instagram.com/angelesachilles/',
  logoUrl: '/uploads/2024/02/Recurso-3@4x.webp',
  metaPixelId: import.meta.env.PUBLIC_META_PIXEL_ID || '1024778239316408',
  ga4Id: import.meta.env.PUBLIC_GA4_ID || 'G-7NRX9CHHF8',
  googleTagId: import.meta.env.PUBLIC_GOOGLE_TAG_ID || 'GT-P8VLZBTH',
};

export const NAV_ITEMS: NavItem[] = [
  { label: 'Home', href: '/' },
  {
    label: 'Cursos',
    href: '/mis-cursos/',
    children: [
      { label: 'Todos los cursos', href: '/mis-cursos/' },
      { label: 'Tu Casa, Tu Aliada (Asincrónico)', href: '/programa-tu-casa-tu-aliada/' },
      { label: 'Tu Casa, Tu Aliada (Sincrónico)', href: '/tu-casa-tu-aliada/' },
      { label: 'Curso Radiestesia', href: '/radiestesia/' },
    ],
  },
  {
    label: 'Asesorías 1:1',
    href: '/asesoria-personalizada/',
    children: [
      { label: 'Asesoría Personalizada', href: '/asesoria-personalizada/' },
      { label: 'Terapia para tu Hogar', href: '/terapia-para-tu-casa/' },
      { label: 'Estudio Integral de Feng Shui', href: '/estudio-integral-de-feng-shui/' },
    ],
  },
  {
    label: 'Recursos Gratuitos',
    href: '/#recursos-gratuitos',
    children: [
      { label: 'E-book 5 Elementos', href: '/#recursos-gratuitos' },
      { label: 'Masterclass Número Kua', href: '/masterclass/' },
      { label: 'Masterclass Prosperidad', href: '/masterclass-prosperidad/' },
    ],
  },
  { label: 'Servicios', href: '/#servicios' },
  { label: 'E-books', href: '/ebooks-plantas/' },
  { label: 'Sobre Mí', href: '/#sobre-mi' },
  { label: 'Contacto', href: '/#contacto' },
];
