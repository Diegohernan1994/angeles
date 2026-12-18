// Native REST clients for Mercado Pago (ARS) & PayPal (USD) — 100% Cloudflare Workers compatible

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(val?: string | null): boolean {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

export function isMercadoPagoConfigured(): boolean {
  return Boolean(import.meta.env.MERCADOPAGO_ACCESS_TOKEN?.trim());
}

export function isPayPalConfigured(): boolean {
  return Boolean(
    import.meta.env.PAYPAL_CLIENT_ID?.trim() && import.meta.env.PAYPAL_CLIENT_SECRET?.trim()
  );
}

export function getPayPalBaseUrl(): string {
  const mode = (import.meta.env.PAYPAL_MODE || 'sandbox').trim().toLowerCase();
  return mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (cleanA.length !== cleanB.length || cleanA.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < cleanA.length; i++) {
    diff |= cleanA.charCodeAt(i) ^ cleanB.charCodeAt(i);
  }
  return diff === 0;
}

/* ===========================
   MERCADO PAGO (ARS)
   =========================== */

export interface MercadoPagoPreferenceParams {
  orderId: string;
  title: string;
  unitPriceArs: number;
  customerEmail: string;
  customerName: string;
  siteUrl: string;
}

export async function createMercadoPagoPreference(params: MercadoPagoPreferenceParams) {
  const token = import.meta.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new Error('MERCADOPAGO_ACCESS_TOKEN no configurado en .env');
  }

  const unitPrice = Number(params.unitPriceArs);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw new Error('Monto ARS inválido para crear preferencia.');
  }

  const resultBase = `${params.siteUrl}/pago/resultado/?provider=mercadopago&order_id=${encodeURIComponent(params.orderId)}`;
  const isLocalhost = params.siteUrl.includes('localhost') || params.siteUrl.includes('127.0.0.1');

  const payload: Record<string, any> = {
    items: [
      {
        id: params.orderId,
        title: params.title,
        quantity: 1,
        currency_id: 'ARS',
        unit_price: unitPrice,
      },
    ],
    payer: {
      email: params.customerEmail,
      name: params.customerName || undefined,
    },
    external_reference: params.orderId,
    binary_mode: false,
    back_urls: {
      success: `${resultBase}&status=approved`,
      pending: `${resultBase}&status=pending`,
      failure: `${resultBase}&status=failure`,
    },
    ...(isLocalhost
      ? {}
      : {
          auto_return: 'approved',
          notification_url: `${params.siteUrl}/api/payments/mercadopago/webhook/`,
        }),
    statement_descriptor: 'ANGELES ACHILLES',
  };

  const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': `pref-${params.orderId}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Mercado Pago HTTP ${res.status}`);
  }

  return {
    id: data.id as string,
    initPoint: (data.init_point || data.sandbox_init_point) as string,
    sandboxInitPoint: data.sandbox_init_point as string | undefined,
  };
}

export async function getMercadoPagoPayment(paymentId: string) {
  const token = import.meta.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new Error('MERCADOPAGO_ACCESS_TOKEN no configurado en .env');
  }
  if (!/^[0-9]+$/.test(String(paymentId).trim())) {
    throw new Error('ID de pago de Mercado Pago inválido.');
  }

  const res = await fetch(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(paymentId).trim())}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Error consultando pago MP ${paymentId} (HTTP ${res.status})`);
  }
  return data;
}

export function verifyMercadoPagoPaymentMatchesOrder(
  payment: any,
  order: { id: string; provider: string; currency: string; amount: number }
): { ok: boolean; reason?: string } {
  if (!payment || !order) return { ok: false, reason: 'Datos incompletos' };
  if (order.provider !== 'mercadopago') return { ok: false, reason: 'Pasarela de orden no coincide' };
  if (String(payment.external_reference || '').trim() !== String(order.id)) {
    return { ok: false, reason: 'external_reference no coincide con order.id' };
  }
  if (String(payment.currency_id || '').toUpperCase() !== 'ARS') {
    return { ok: false, reason: 'Moneda del pago no es ARS' };
  }
  const expected = Number(order.amount);
  const paid = Number(payment.transaction_amount);
  if (!Number.isFinite(expected) || expected <= 0 || !Number.isFinite(paid)) {
    return { ok: false, reason: 'Montos inválidos' };
  }
  if (paid < expected - 1) {
    return { ok: false, reason: `Monto abonado (${paid}) menor al esperado (${expected})` };
  }
  return { ok: true };
}

export async function verifyMercadoPagoWebhookSignature(params: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
}): Promise<boolean> {
  const secret = import.meta.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
  if (!secret) return true; // Cuando no está configurada, igual validamos siempre contra api.mercadopago.com con el Access Token oficial
  if (!params.xSignature || !params.xRequestId || !params.dataId) return false;

  const parts = Object.fromEntries(
    params.xSignature.split(',').map((kv) => {
      const [k, v] = kv.split('=').map((s) => s.trim());
      return [k, v];
    })
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  // Protección anti-replay (ventana de 15 minutos, soporta ts en segundos o milisegundos)
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return false;
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (Math.abs(Date.now() - tsMs) > 15 * 60 * 1000) {
    return false;
  }

  // Según documentación oficial de MP, data.id alfanumérico debe ir en minúsculas en el manifest
  const normalizedId = String(params.dataId).toLowerCase();
  const manifest = `id:${normalizedId};request-id:${params.xRequestId};ts:${ts};`;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(manifest));
  const computedHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return timingSafeEqualHex(computedHex, v1);
}

/* ===========================
   PAYPAL (USD)
   =========================== */

async function getPayPalAccessToken(): Promise<string> {
  const clientId = import.meta.env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = import.meta.env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('PAYPAL_CLIENT_ID o PAYPAL_CLIENT_SECRET no configurados en .env');
  }

  const credentials = btoa(`${clientId}:${clientSecret}`);
  const res = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data?.error_description || `Error autenticando PayPal (HTTP ${res.status})`);
  }
  return data.access_token as string;
}

export interface PayPalOrderParams {
  orderId: string;
  title: string;
  amountUsd: number;
  siteUrl: string;
}

export async function createPayPalOrder(params: PayPalOrderParams) {
  const numAmount = Number(params.amountUsd);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('Monto USD inválido para crear orden PayPal.');
  }
  const accessToken = await getPayPalAccessToken();
  const value = numAmount.toFixed(2);

  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': `pp-${params.orderId}`,
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: params.orderId,
          custom_id: params.orderId,
          description: params.title.slice(0, 127),
          amount: {
            currency_code: 'USD',
            value,
          },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: 'Ángeles Achilles',
            locale: 'es-AR',
            user_action: 'PAY_NOW',
            return_url: `${params.siteUrl}/api/payments/paypal/capture/?order_id=${encodeURIComponent(params.orderId)}`,
            cancel_url: `${params.siteUrl}/pago/resultado/?provider=paypal&status=cancelled&order_id=${encodeURIComponent(params.orderId)}`,
          },
        },
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Error creando orden PayPal (HTTP ${res.status})`);
  }

  const approveLink = (data.links || []).find(
    (l: any) => l.rel === 'payer-action' || l.rel === 'approve'
  )?.href;

  if (!approveLink) {
    throw new Error('PayPal no devolvió URL de aprobación.');
  }

  return {
    paypalOrderId: data.id as string,
    approveUrl: approveLink as string,
  };
}

export async function capturePayPalOrder(paypalOrderId: string) {
  if (!/^[A-Z0-9]{10,36}$/i.test(String(paypalOrderId).trim())) {
    throw new Error('ID de orden PayPal inválido.');
  }
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();
  const cleanId = encodeURIComponent(paypalOrderId.trim());

  let res = await fetch(`${baseUrl}/v2/checkout/orders/${cleanId}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });

  let data = await res.json().catch(() => ({}));

  // Si el usuario refrescó la URL y la orden ya había sido capturada segundos antes, consultamos su estado real
  if (!res.ok && data?.details?.some((d: any) => d?.issue === 'ORDER_ALREADY_CAPTURED')) {
    res = await fetch(`${baseUrl}/v2/checkout/orders/${cleanId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    data = await res.json().catch(() => ({}));
  }

  if (!res.ok) {
    throw new Error(data?.message || `Error capturando orden PayPal (HTTP ${res.status})`);
  }

  const unit = data?.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  return {
    status: String(data?.status || '') as string,
    captureStatus: String(capture?.status || data?.status || ''),
    captureId: String(capture?.id || data?.id || ''),
    amountValue: Number(capture?.amount?.value ?? unit?.amount?.value ?? 0),
    currencyCode: String(capture?.amount?.currency_code ?? unit?.amount?.currency_code ?? '').toUpperCase(),
    customId: (capture?.custom_id || unit?.custom_id || unit?.reference_id) as string | undefined,
    raw: data,
  };
}
