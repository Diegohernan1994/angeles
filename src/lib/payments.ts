// Native REST clients for Mercado Pago (ARS) & PayPal (USD) — 100% Cloudflare Workers compatible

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

  const resultBase = `${params.siteUrl}/pago/resultado/?provider=mercadopago&order_id=${encodeURIComponent(params.orderId)}`;
  const isLocalhost = params.siteUrl.includes('localhost') || params.siteUrl.includes('127.0.0.1');

  const payload: Record<string, any> = {
    items: [
      {
        id: params.orderId,
        title: params.title,
        quantity: 1,
        currency_id: 'ARS',
        unit_price: Number(params.unitPriceArs),
      },
    ],
    payer: {
      email: params.customerEmail,
      name: params.customerName || undefined,
    },
    external_reference: params.orderId,
    back_urls: {
      success: `${resultBase}&status=approved`,
      pending: `${resultBase}&status=pending`,
      failure: `${resultBase}&status=failure`,
    },
    ...(isLocalhost ? {} : { auto_return: 'approved', notification_url: `${params.siteUrl}/api/payments/mercadopago/webhook/` }),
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

  const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Error consultando pago MP ${paymentId} (HTTP ${res.status})`);
  }
  return data;
}

export async function verifyMercadoPagoWebhookSignature(params: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
}): Promise<boolean> {
  const secret = import.meta.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
  if (!secret) return true; // Optional when not set; we ALWAYS re-verify payment via MP API regardless.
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

  const manifest = `id:${params.dataId};request-id:${params.xRequestId};ts:${ts};`;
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

  return computedHex === v1;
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
  const accessToken = await getPayPalAccessToken();
  const value = Number(params.amountUsd).toFixed(2);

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
  const accessToken = await getPayPalAccessToken();

  const res = await fetch(
    `${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Error capturando orden PayPal (HTTP ${res.status})`);
  }

  const capture = data?.purchase_units?.[0]?.payments?.captures?.[0];
  return {
    status: data?.status as string,
    captureId: (capture?.id || data?.id) as string,
    customId: (capture?.custom_id || data?.purchase_units?.[0]?.custom_id || data?.purchase_units?.[0]?.reference_id) as string | undefined,
    raw: data,
  };
}
