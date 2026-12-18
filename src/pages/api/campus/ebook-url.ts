import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../lib/supabase';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth) {
    return new Response(JSON.stringify({ error: 'Debés iniciar sesión para leer este E-book.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const slug = (url.searchParams.get('slug') || '').trim();
  if (!slug) {
    return new Response(JSON.stringify({ error: 'Falta el slug del E-book.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const admin = createSupabaseAdminClient();
  const { data: product, error: prodErr } = await admin
    .from('products')
    .select('id, slug, title, ebook_storage_path')
    .eq('slug', slug)
    .eq('category', 'ebook')
    .single();

  if (prodErr || !product?.ebook_storage_path) {
    return new Response(JSON.stringify({ error: 'E-book no disponible.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Verify access: admin OR paid order for this e-book OR paid order for full collection
  let hasAccess = auth.profile.role === 'admin';
  if (!hasAccess) {
    const { data: collectionProd } = await admin
      .from('products')
      .select('id')
      .eq('slug', 'e-book-coleccion-completa')
      .maybeSingle();

    const allowedIds = [product.id, ...(collectionProd?.id ? [collectionProd.id] : [])];
    const cleanEmail = (auth.profile.email || auth.user.email || '').toLowerCase();

    const { data: paidOrder } = await admin
      .from('orders')
      .select('id')
      .in('product_id', allowedIds)
      .eq('status', 'paid')
      .or(`user_id.eq.${auth.user.id},customer_email.eq.${cleanEmail}`)
      .limit(1)
      .maybeSingle();

    hasAccess = Boolean(paidOrder);
  }

  if (!hasAccess) {
    return new Response(JSON.stringify({ error: 'No tenés permiso para leer este E-book.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const firstPath = String(product.ebook_storage_path).split(',')[0].trim();
  const isDownload = url.searchParams.get('download') === '1';
  const filename = firstPath.split('/').pop() || `${product.slug}.pdf`;
  const { data: signed, error: signErr } = await admin.storage
    .from('ebooks-files')
    .createSignedUrl(firstPath, 300, isDownload ? { download: filename } : undefined);

  if (signErr || !signed?.signedUrl) {
    return new Response(JSON.stringify({ error: 'No se pudo generar el acceso al E-book.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (isDownload) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: signed.signedUrl,
        'Cache-Control': 'no-store',
      },
    });
  }

  return new Response(JSON.stringify({ url: signed.signedUrl }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};
