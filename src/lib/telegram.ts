// Cliente nativo de Telegram Bot API (100% Cloudflare Workers compatible, sin dependencias externas ni IA de pago)

export function getTelegramBotToken(): string {
  return import.meta.env.TELEGRAM_BOT_TOKEN?.trim() || '';
}

export function getTelegramWebhookSecret(): string {
  return import.meta.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';
}

export function getTelegramAdminChatIds(): string[] {
  const raw = import.meta.env.TELEGRAM_ADMIN_CHAT_IDS?.trim() || '';
  return raw
    .split(',')
    .map((s: string) => s.trim())
    .filter(Boolean);
}

export function isTelegramConfigured(): boolean {
  return Boolean(getTelegramBotToken() && getTelegramAdminChatIds().length > 0);
}

export function isAuthorizedTelegramChat(chatId: string | number): boolean {
  const allowed = getTelegramAdminChatIds();
  if (allowed.length === 0) return false;
  return allowed.includes(String(chatId).trim());
}

export function verifyTelegramSecretHeader(headerVal: string | null): boolean {
  const expected = getTelegramWebhookSecret();
  if (!expected) return true; // Si aún no se configuró secret, igual filtramos estrictamente por TELEGRAM_ADMIN_CHAT_IDS
  if (!headerVal) return false;
  if (headerVal.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= headerVal.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

async function telegramApi(method: string, payload: Record<string, any>) {
  const token = getTelegramBotToken();
  if (!token) return { ok: false, error: 'TELEGRAM_BOT_TOKEN no configurado.' };

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json().catch(() => ({ ok: false }));
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error conectando con Telegram' };
  }
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  options?: {
    parseMode?: 'HTML' | 'Markdown';
    replyMarkup?: Record<string, any>;
  }
) {
  return telegramApi('sendMessage', {
    chat_id: String(chatId),
    text,
    parse_mode: options?.parseMode || 'HTML',
    disable_web_page_preview: true,
    ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
  });
}

export async function editTelegramMessage(
  chatId: string | number,
  messageId: number,
  text: string
) {
  return telegramApi('editMessageText', {
    chat_id: String(chatId),
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
}

export async function answerTelegramCallback(callbackQueryId: string, text?: string) {
  return telegramApi('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export async function setTelegramWebhook(webhookUrl: string) {
  const secret = getTelegramWebhookSecret();
  return telegramApi('setWebhook', {
    url: webhookUrl,
    allowed_updates: ['message', 'callback_query'],
    ...(secret ? { secret_token: secret } : {}),
  });
}

export function escapeTgHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function notifyTelegramNewSale(params: {
  productTitle: string;
  category: string;
  customerName: string;
  customerEmail: string;
  currency: string;
  amount: number;
  provider: string;
  enrolled?: boolean;
}) {
  if (!isTelegramConfigured()) return;

  const amountStr =
    params.currency.toUpperCase() === 'USD'
      ? `US$ ${Number(params.amount).toLocaleString('en-US')}`
      : `$ ${Math.round(Number(params.amount)).toLocaleString('es-AR')} ARS`;

  const providerLabel =
    params.provider === 'mercadopago'
      ? 'Mercado Pago'
      : params.provider === 'paypal'
        ? 'PayPal'
        : params.provider;

  const deliveryNote =
    params.category === 'curso'
      ? params.enrolled
        ? '✅ Matriculado automáticamente en Mi Aula'
        : '⚠️ Revisar matrícula en /admin/'
      : params.category === 'ebook'
        ? '✅ E-book enviado por email y habilitado en Mi Cuenta'
        : '📅 Confirmación enviada con link de WhatsApp';

  const msg =
    `🎉 <b>¡Nueva venta acreditada!</b>\n\n` +
    `📦 <b>Producto:</b> ${escapeTgHtml(params.productTitle)}\n` +
    `💰 <b>Monto:</b> ${escapeTgHtml(amountStr)} (${escapeTgHtml(providerLabel)})\n` +
    `👤 <b>Cliente:</b> ${escapeTgHtml(params.customerName || 'Sin nombre')}\n` +
    `✉️ <b>Email:</b> ${escapeTgHtml(params.customerEmail)}\n\n` +
    `${deliveryNote}`;

  const chatIds = getTelegramAdminChatIds();
  await Promise.allSettled(chatIds.map((id) => sendTelegramMessage(id, msg)));
}
