import type { APIRoute } from 'astro';
import {
  getMercadoPagoPayment,
  isValidUuid,
  verifyMercadoPagoPaymentMatchesOrder,
  verifyMercadoPagoWebhookSignature,
} from '../../../../lib/payments';
import { fulfillPaidOrder } from '../../../../lib/fulfillment';
import { createSupabaseAdminClient } from '../../../../lib/supabase';
import { logSystemError } from '../../../../lib/logger';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  try {
    const body = await request.json().catch(() => ({}));
    const topic = String(
      body?.type || body?.topic || url.searchParams.get('type') || url.searchParams.get('topic') || ''
    ).toLowerCase();

    const dataId =
      String(body?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id') || '').trim() ||
      null;

    if (topic !== 'payment' || !dataId || !/^[0-9]+$/.test(dataId)) {
      return new Response(JSON.stringify({ ok: true, ignored: true }), { status: 200, headers });
    }

    const validSig = await verifyMercadoPagoWebhookSignature({
      xSignature: request.headers.get('x-signature'),
      xRequestId: request.headers.get('x-request-id'),
      dataId,
    });

    if (!validSig) {
      await logSystemError({
        source: 'pagos',
        level: 'warn',
        route: '/api/payments/mercadopago/webhook/',
        message: 'Firma HMAC de webhook Mercado Pago inválida o vencida',
        context: { dataId, hasSig: Boolean(request.headers.get('x-signature')) },
      });
      return new Response(JSON.stringify({ error: 'Firma HMAC de webhook inválida.' }), {
        status: 401,
        headers,
      });
    }

    // Fuente única de verdad: consultamos el pago directamente a los servidores oficiales de Mercado Pago
    const payment = await getMercadoPagoPayment(dataId);
    const orderId = String(payment?.external_reference || '').trim();
    const status = String(payment?.status || '').toLowerCase();

    if (!isValidUuid(orderId)) {
      return new Response(JSON.stringify({ ok: true, ignored: 'external_reference inválido' }), {
        status: 200,
        headers,
      });
    }

    const admin = createSupabaseAdminClient();
    const { data: order } = await admin
      .from('orders')
      .select('id, user_id, product_id, provider, currency, amount, status, provider_payment_id')
      .eq('id', orderId)
      .maybeSingle();

    if (!order) {
      return new Response(JSON.stringify({ ok: true, ignored: 'orden no existe' }), {
        status: 200,
        headers,
      });
    }

    if (status === 'approved') {
      const check = verifyMercadoPagoPaymentMatchesOrder(payment, order);
      if (!check.ok) {
        await logSystemError({
          source: 'pagos',
          route: '/api/payments/mercadopago/webhook/',
          message: `Validación de pago MP falló: ${check.reason}`,
          context: { orderId, paymentId: payment.id, paid: payment.transaction_amount, expected: order.amount },
          notifyTelegram: true,
        });
        return new Response(JSON.stringify({ error: `Validación de pago falló: ${check.reason}` }), {
          status: 400,
          headers,
        });
      }

      await fulfillPaidOrder({
        orderId,
        providerPaymentId: String(payment.id),
        siteUrl: url.origin,
        extraMetadata: {
          mp_status: status,
          mp_payment_method: payment.payment_method_id,
          mp_transaction_amount: payment.transaction_amount,
        },
      });
    } else if (status === 'rejected' || status === 'cancelled') {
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
      // Solo permitir reembolso/contracargo si coincide con el provider_payment_id original de la orden pagada
      if (order.provider_payment_id && String(order.provider_payment_id) === String(payment.id)) {
        await admin
          .from('orders')
          .update({
            status: 'refunded',
            updated_at: new Date().toISOString(),
          })
          .eq('id', orderId);

        if (order.user_id && order.product_id) {
          const { data: course } = await admin
            .from('courses')
            .select('id')
            .eq('product_id', order.product_id)
            .maybeSingle();
          if (course?.id) {
            await admin
              .from('enrollments')
              .update({ status: 'cancelled' })
              .eq('user_id', order.user_id)
              .eq('course_id', course.id);
          }
        }
      }
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  } catch (err: any) {
    await logSystemError({
      source: 'pagos',
      route: '/api/payments/mercadopago/webhook/',
      message: err?.message || 'Error procesando webhook MP.',
      notifyTelegram: true,
    });
    return new Response(JSON.stringify({ error: err?.message || 'Error procesando webhook MP.' }), {
      status: 500,
      headers,
    });
  }
};

export const GET: APIRoute = async () => {
  return new Response(JSON.stringify({ ok: true, service: 'mercadopago-webhook' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
