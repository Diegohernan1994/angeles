import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../../lib/supabase';
import { createMercadoPagoPreference, isMercadoPagoConfigured } from '../../../../lib/payments';
import { getSiteUrl } from '../../../../lib/email';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (!isMercadoPagoConfigured()) {
    return new Response(
      JSON.stringify({
        error: 'Mercado Pago aún no está configurado en .env (falta MERCADOPAGO_ACCESS_TOKEN).',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await request.json();
    const productSlug = String(body?.productSlug || '').trim();
    const customerName = String(body?.customerName || '').trim();
    const customerEmail = String(body?.customerEmail || '').trim().toLowerCase();

    if (!productSlug || !customerEmail || !customerEmail.includes('@')) {
      return new Response(
        JSON.stringify({ error: 'Completá tu email válido y seleccioná un producto.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: product, error: prodErr } = await admin
      .from('products')
      .select('id, slug, title, price_ars, is_active')
      .eq('slug', productSlug)
      .eq('is_active', true)
      .single();

    if (prodErr || !product) {
      return new Response(JSON.stringify({ error: 'Producto no encontrado o inactivo.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const auth = await getAuthenticatedProfile(request, cookies);

    const { data: order, error: orderErr } = await admin
      .from('orders')
      .insert({
        user_id: auth?.user?.id || null,
        product_id: product.id,
        customer_email: customerEmail,
        customer_name: customerName || auth?.profile?.full_name || '',
        provider: 'mercadopago',
        currency: 'ARS',
        amount: product.price_ars,
        status: 'pending',
        metadata: { product_slug: product.slug },
      })
      .select('id')
      .single();

    if (orderErr || !order) {
      throw orderErr || new Error('No se pudo crear la orden.');
    }

    const siteUrl = getSiteUrl(url.origin);
    const pref = await createMercadoPagoPreference({
      orderId: order.id,
      title: product.title,
      unitPriceArs: product.price_ars,
      customerEmail,
      customerName,
      siteUrl,
    });

    await admin
      .from('orders')
      .update({
        metadata: { product_slug: product.slug, mp_preference_id: pref.id },
      })
      .eq('id', order.id);

    return new Response(
      JSON.stringify({
        ok: true,
        orderId: order.id,
        initPoint: pref.initPoint,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error iniciando pago con Mercado Pago.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
