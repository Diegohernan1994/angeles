import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../../lib/supabase';
import { createPayPalOrder, isPayPalConfigured } from '../../../../lib/payments';
import { getSiteUrl } from '../../../../lib/email';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (!isPayPalConfigured()) {
    return new Response(
      JSON.stringify({
        error: 'PayPal aún no está configurado en .env (faltan PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET).',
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
      .select('id, slug, title, price_usd, is_active')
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
        provider: 'paypal',
        currency: 'USD',
        amount: product.price_usd,
        status: 'pending',
        metadata: { product_slug: product.slug },
      })
      .select('id')
      .single();

    if (orderErr || !order) {
      throw orderErr || new Error('No se pudo crear la orden.');
    }

    const siteUrl = getSiteUrl(url.origin);
    const pp = await createPayPalOrder({
      orderId: order.id,
      title: product.title,
      amountUsd: Number(product.price_usd),
      siteUrl,
    });

    await admin
      .from('orders')
      .update({
        metadata: { product_slug: product.slug, paypal_order_id: pp.paypalOrderId },
      })
      .eq('id', order.id);

    return new Response(
      JSON.stringify({
        ok: true,
        orderId: order.id,
        paypalOrderId: pp.paypalOrderId,
        approveUrl: pp.approveUrl,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error iniciando pago con PayPal.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
