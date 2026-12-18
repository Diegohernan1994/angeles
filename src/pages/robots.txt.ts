import type { APIRoute } from 'astro';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const publicSiteUrl = (import.meta.env.PUBLIC_SITE_URL || '').toLowerCase();
  const isDemo =
    (publicSiteUrl && !publicSiteUrl.includes('angelesachilles.com.ar')) ||
    url.hostname.includes('gdtwo.com') ||
    url.hostname.endsWith('.pages.dev');

  const body = isDemo
    ? `User-agent: *\nDisallow: /\n`
    : [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /admin/',
        'Disallow: /mi-aula/',
        'Disallow: /mi-cuenta/',
        'Disallow: /checkout/',
        'Disallow: /pago/',
        '',
        'Sitemap: https://angelesachilles.com.ar/sitemap.xml',
        '',
      ].join('\n');

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
};
