import type { APIRoute } from 'astro';
import { PRODUCTS } from '../data/catalog';

export const prerender = false;

const STATIC_PATHS = [
  '/',
  '/mis-cursos/',
  '/asesoria-personalizada/',
  '/masterclass/',
  '/tu-casa-tu-aliada/',
  '/ebooks-plantas/',
  '/estudio-integral-de-feng-shui/',
  '/masterclass-prosperidad/',
  '/programa-tu-casa-tu-aliada/',
  '/radiestesia/',
  '/terapia-para-tu-casa/',
];

export const GET: APIRoute = async () => {
  const origin = 'https://angelesachilles.com.ar';
  const lastmod = new Date().toISOString().slice(0, 10);

  const productPaths = PRODUCTS.map((p) => `/producto/${p.slug}/`);
  const coursePaths = PRODUCTS.filter((p) => p.category === 'curso').map((p) => `/cursos/${p.slug}/`);
  const allPaths = Array.from(new Set([...STATIC_PATHS, ...productPaths, ...coursePaths]));

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allPaths
  .map(
    (p) => `  <url>
    <loc>${origin}${p}</loc>
    <lastmod>${lastmod}</lastmod>
  </url>`
  )
  .join('\n')}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
