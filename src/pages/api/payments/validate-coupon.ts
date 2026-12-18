import type { APIRoute } from 'astro';
import { createSupabaseAdminClient } from '../../../lib/supabase';
import { applyPercentDiscount, validateCouponForProduct } from '../../../lib/coupons';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const code = String(body?.code || '').trim().toUpperCase();
    const productSlug = String(body?.productSlug || '').trim();

    if (!code || !productSlug) {
      return new Response(JSON.stringify({ error: 'Ingresá un cupón válido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const admin = createSupabaseAdminClient();
    const { data: product } = await admin
      .from('products')
      .select('slug, category, price_ars, price_usd')
      .eq('slug', productSlug)
      .eq('is_active', true)
      .maybeSingle();

    if (!product) {
      return new Response(JSON.stringify({ error: 'Producto no encontrado.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const check = await validateCouponForProduct(code, product.category);
    if (!check.valid) {
      return new Response(JSON.stringify({ error: check.error }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const finalArs = applyPercentDiscount(Number(product.price_ars), check.coupon.discount_percent, 0);
    const finalUsd = applyPercentDiscount(Number(product.price_usd), check.coupon.discount_percent, 2);

    return new Response(
      JSON.stringify({
        ok: true,
        code: check.coupon.code,
        discountPercent: check.coupon.discount_percent,
        description: check.coupon.description,
        finalArs,
        finalUsd,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
    );
  } catch {
    return new Response(JSON.stringify({ error: 'No se pudo validar el cupón.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
