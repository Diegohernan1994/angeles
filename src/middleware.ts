import { defineMiddleware } from 'astro:middleware';

const SSR_NO_SLASH_PATHS = new Set([
  '/admin',
  '/admin/analitica',
  '/admin/contactos',
  '/admin/facturacion',
  '/mi-aula',
  '/mi-cuenta',
  '/recuperar-clave',
]);

export const onRequest = defineMiddleware((context, next) => {
  const { pathname, search } = context.url;
  if (SSR_NO_SLASH_PATHS.has(pathname)) {
    return context.redirect(`${pathname}/${search}`, 301);
  }
  return next();
});
