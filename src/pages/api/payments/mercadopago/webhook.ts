import type { APIRoute } from 'astro';
import {
  getMercadoPagoPayment,
  verifyMercadoPagoWebhookSignature,
} from '../../../../lib/payments';
import { fulfillPaidOrder } from '../../../../lib/fulfillment';
import { createSupabaseAdminClient } from '../../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  try {
    const body = await request.json().catch(() => ({}));
    const topic = String(
      body?.type || body?.topic || url.searchParams.get('type') || url.searchParams.get('topic') || ''
    ).toLowerCase();

    const dataId =
      String(body?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id') || '').trim() ||
      null;

    if (topic !== 'payment' || !dataId) {
      return new Response(JSON.stringify({ ok: true, ignored: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const validSig = await verifyMercadoPagoWebhookSignature({
      xSignature: request.headers.get('x-signature'),
      xRequestId: request.headers.get('x-request-id'),
      dataId,
    });

    if (!validSig) {
      return new Response(JSON.stringify({ error: 'Firma de webhook inválida.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Always fetch authoritative payment status directly from Mercado Pago API
    const payment = await getMercadoPagoPayment(dataId);
    const orderId = String(payment?.external_reference || '').trim();
    const status = String(payment?.status || '').toLowerCase();

    if (!orderId) {
      return new Response(JSON.stringify({ ok: true, ignored: 'sin external_reference' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (status === 'approved') {
      await fulfillPaidOrder({
        orderId,
        providerPaymentId: String(payment.id),
        siteUrl: url.origin,
        extraMetadata: {
          mp_status: status,
          mp_payment_method: payment.payment_method_id,
        },
      });
    } else if (status === 'rejected' || status === 'cancelled') {
      const admin = createSupabaseAdminClient();
      await admin
        .from('orders')
        .update({
          status: 'failed',
          provider_payment_id: String(payment.id),
          updated_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .eq('status', 'pending');
    } else if (status === 'refunded' || status === 'charged_back') {
      const admin = createSupabaseAdminClient();
      await admin
        .from('orders')
        .update({
          status: 'refunded',
          updated_at: new Date().toISOString(),
        })
        .eq('id', orderId);
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Error procesando webhook MP.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const GET: APIRoute = async () => {
  return new Response(JSON.stringify({ ok: true, service: 'mercadopago-webhook' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
