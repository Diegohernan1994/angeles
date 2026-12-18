import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../../lib/supabase';
import { createPayPalOrder, isPayPalConfigured } from '../../../../lib/payments';
import { applyPercentDiscount, validateCouponForProduct } from '../../../../lib/coupons';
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
    const auth = await getAuthenticatedProfile(request, cookies);
    if (!auth) {
      return new Response(
        JSON.stringify({ error: 'Debés crear una cuenta o iniciar sesión para realizar la compra.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const body = await request.json();
    const productSlug = String(body?.productSlug || '').trim();
    const customerName = String(body?.customerName || auth.profile.full_name || '').trim();
    const customerEmail = String(auth.profile.email || auth.user.email || body?.customerEmail || '')
      .trim()
      .toLowerCase();
    const couponCode = String(body?.couponCode || '').trim().toUpperCase();

    if (!productSlug || !customerEmail || !customerEmail.includes('@')) {
      return new Response(
        JSON.stringify({ error: 'Completá tu email válido y seleccioná un producto.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: product, error: prodErr } = await admin
      .from('products')
      .select('id, slug, title, category, price_usd, is_active')
      .eq('slug', productSlug)
      .eq('is_active', true)
      .single();

    if (prodErr || !product) {
      return new Response(JSON.stringify({ error: 'Producto no encontrado o inactivo.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    let finalAmountUsd = Number(product.price_usd);
    let appliedCoupon: { id: string; code: string; discount_percent: number } | null = null;
    if (couponCode) {
      const check = await validateCouponForProduct(couponCode, product.category);
      if (!check.valid) {
        return new Response(JSON.stringify({ error: check.error }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      appliedCoupon = {
        id: check.coupon.id,
        code: check.coupon.code,
        discount_percent: check.coupon.discount_percent,
      };
      finalAmountUsd = applyPercentDiscount(finalAmountUsd, check.coupon.discount_percent, 2);
    }

    if (!Number.isFinite(finalAmountUsd) || finalAmountUsd <= 0) {
      return new Response(
        JSON.stringify({ error: 'El monto final de la orden debe ser mayor a cero.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: order, error: orderErr } = await admin
      .from('orders')
      .insert({
        user_id: auth.user.id,
        product_id: product.id,
        customer_email: customerEmail,
        customer_name: customerName || auth.profile.full_name || '',
        provider: 'paypal',
        currency: 'USD',
        amount: finalAmountUsd,
        status: 'pending',
        metadata: {
          product_slug: product.slug,
          ...(appliedCoupon
            ? {
                coupon_id: appliedCoupon.id,
                coupon_code: appliedCoupon.code,
                discount_percent: appliedCoupon.discount_percent,
              }
            : {}),
        },
      })
      .select('id')
      .single();

    if (orderErr || !order) {
      throw orderErr || new Error('No se pudo crear la orden.');
    }

    const siteUrl = getSiteUrl(url.origin);
    const pp = await createPayPalOrder({
      orderId: order.id,
      title: appliedCoupon ? `${product.title} (-${appliedCoupon.discount_percent}%)` : product.title,
      amountUsd: finalAmountUsd,
      siteUrl,
    });

    await admin
      .from('orders')
      .update({
        metadata: {
          product_slug: product.slug,
          paypal_order_id: pp.paypalOrderId,
          ...(appliedCoupon
            ? {
                coupon_id: appliedCoupon.id,
                coupon_code: appliedCoupon.code,
                discount_percent: appliedCoupon.discount_percent,
              }
            : {}),
        },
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
