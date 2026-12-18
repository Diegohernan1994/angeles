import type { APIRoute } from 'astro';
import { capturePayPalOrder, isValidUuid } from '../../../../lib/payments';
import { fulfillPaidOrder } from '../../../../lib/fulfillment';
import { createSupabaseAdminClient } from '../../../../lib/supabase';
import { logSystemError } from '../../../../lib/logger';

export const prerender = false;

export const GET: APIRoute = async ({ url, redirect }) => {
  const paypalOrderId = url.searchParams.get('token')?.trim();
  const orderIdParam = url.searchParams.get('order_id')?.trim();

  if (!paypalOrderId) {
    return redirect('/pago/resultado/?provider=paypal&status=failure');
  }

  try {
    const capture = await capturePayPalOrder(paypalOrderId);
    // NUNCA confiar en order_id de la URL por encima del custom_id firmado dentro de PayPal
    const authoritativeOrderId = (capture.customId || '').trim();

    if (!isValidUuid(authoritativeOrderId)) {
      return redirect('/pago/resultado/?provider=paypal&status=failure');
    }

    const admin = createSupabaseAdminClient();
    const { data: order } = await admin
      .from('orders')
      .select('id, provider, currency, amount, status, metadata')
      .eq('id', authoritativeOrderId)
      .maybeSingle();

    if (!order || order.provider !== 'paypal') {
      return redirect('/pago/resultado/?provider=paypal&status=failure');
    }

    // Verificar que el token PayPal coincida exactamente con el creado para esta orden
    const expectedPayPalId = String(order.metadata?.paypal_order_id || '').trim();
    if (expectedPayPalId && expectedPayPalId !== paypalOrderId) {
      return redirect('/pago/resultado/?provider=paypal&status=failure');
    }

    const expectedUsd = Number(order.amount);
    const paidUsd = Number(capture.amountValue);
    const amountMatches =
      capture.currencyCode === 'USD' &&
      Number.isFinite(expectedUsd) &&
      expectedUsd > 0 &&
      Number.isFinite(paidUsd) &&
      paidUsd >= expectedUsd - 0.01;

    if (capture.status === 'COMPLETED' && capture.captureStatus === 'COMPLETED' && amountMatches) {
      await fulfillPaidOrder({
        orderId: order.id,
        providerPaymentId: capture.captureId,
        siteUrl: url.origin,
        extraMetadata: {
          paypal_order_id: paypalOrderId,
          paypal_status: capture.status,
          paypal_captured_usd: paidUsd,
        },
      });
      return redirect(
        `/pago/resultado/?provider=paypal&status=approved&order_id=${encodeURIComponent(order.id)}`
      );
    }

    await admin
      .from('orders')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('id', order.id)
      .eq('status', 'pending');

    return redirect(
      `/pago/resultado/?provider=paypal&status=failure&order_id=${encodeURIComponent(order.id)}`
    );
  } catch (err: any) {
    await logSystemError({
      source: 'pagos',
      route: '/api/payments/paypal/capture/',
      message: err?.message || 'Error capturando pago en PayPal',
      context: { paypalOrderId, orderIdParam },
      notifyTelegram: true,
    });
    const safeOrder = isValidUuid(orderIdParam) ? `&order_id=${encodeURIComponent(orderIdParam!)}` : '';
    return redirect(`/pago/resultado/?provider=paypal&status=failure${safeOrder}`);
  }
};
