import { defineMiddleware } from 'astro:middleware';

const SSR_NO_SLASH_PATHS = new Set([
  '/admin',
  '/admin/analitica',
  '/admin/contactos',
  '/admin/facturacion',
  '/admin/logs',
  '/mi-aula',
  '/mi-cuenta',
  '/recuperar-clave',
]);

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;
  if (SSR_NO_SLASH_PATHS.has(pathname)) {
    return context.redirect(`${pathname}/${search}`, 301);
  }

  const response = await next();
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), payment=(self)');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  return response;
});
