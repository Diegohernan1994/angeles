import type { APIRoute } from 'astro';
import { capturePayPalOrder } from '../../../../lib/payments';
import { fulfillPaidOrder } from '../../../../lib/fulfillment';
import { createSupabaseAdminClient } from '../../../../lib/supabase';

export const prerender = false;

export const GET: APIRoute = async ({ url, redirect }) => {
  const paypalOrderId = url.searchParams.get('token')?.trim();
  const orderIdParam = url.searchParams.get('order_id')?.trim();

  if (!paypalOrderId) {
    return redirect('/pago/resultado/?provider=paypal&status=failure');
  }

  try {
    const capture = await capturePayPalOrder(paypalOrderId);
    const orderId = orderIdParam || capture.customId || '';

    if (capture.status === 'COMPLETED' && orderId) {
      await fulfillPaidOrder({
        orderId,
        providerPaymentId: capture.captureId,
        siteUrl: url.origin,
        extraMetadata: {
          paypal_order_id: paypalOrderId,
          paypal_status: capture.status,
        },
      });
      return redirect(
        `/pago/resultado/?provider=paypal&status=approved&order_id=${encodeURIComponent(orderId)}`
      );
    }

    if (orderId) {
      const admin = createSupabaseAdminClient();
      await admin
        .from('orders')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', orderId)
        .eq('status', 'pending');
    }

    return redirect(
      `/pago/resultado/?provider=paypal&status=failure&order_id=${encodeURIComponent(orderId)}`
    );
  } catch {
    return redirect(
      `/pago/resultado/?provider=paypal&status=failure${orderIdParam ? `&order_id=${encodeURIComponent(orderIdParam)}` : ''}`
    );
  }
};
