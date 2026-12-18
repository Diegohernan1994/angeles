import { createSupabaseAdminClient, isSupabaseConfigured } from './supabase';
import {
  escapeTgHtml,
  getTelegramAdminChatIds,
  isTelegramConfigured,
  sendTelegramMessage,
} from './telegram';

export type LogSource = 'pagos' | 'auth' | 'email' | 'telegram' | 'tickets' | 'api';
export type LogLevel = 'error' | 'warn';

const SENSITIVE_KEY_RE = /(pass|token|secret|key|auth|cookie|credit|card|cvv)/i;

function sanitizeContext(input: Record<string, any> | undefined): Record<string, any> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeContext(v);
    } else if (typeof v === 'string') {
      out[k] = v.slice(0, 600);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function logSystemError(params: {
  source: LogSource;
  level?: LogLevel;
  route?: string;
  message: string;
  context?: Record<string, any>;
  userEmail?: string;
  notifyTelegram?: boolean;
}) {
  if (!isSupabaseConfigured()) return;

  try {
    const admin = createSupabaseAdminClient();
    const cleanContext = sanitizeContext(params.context);
    const cleanMessage = String(params.message || 'Error sin detalle').slice(0, 800);
    const cleanRoute = String(params.route || '').slice(0, 200);
    const level: LogLevel = params.level || 'error';

    await admin.from('error_logs').insert({
      source: params.source,
      level,
      route: cleanRoute,
      message: cleanMessage,
      context: cleanContext,
      user_email: String(params.userEmail || '').trim().toLowerCase().slice(0, 180),
    });

    // Alerta opcional en Telegram para errores críticos de cobros o correos
    if (params.notifyTelegram && isTelegramConfigured()) {
      const text =
        `🚨 <b>Alerta técnica (${escapeTgHtml(params.source.toUpperCase())})</b>\n` +
        (cleanRoute ? `📍 <code>${escapeTgHtml(cleanRoute)}</code>\n` : '') +
        `⚠️ ${escapeTgHtml(cleanMessage)}\n\n` +
        `Revisá el detalle en /admin/logs/`;
      const ids = getTelegramAdminChatIds();
      await Promise.allSettled(ids.map((id) => sendTelegramMessage(id, text)));
    }
  } catch {
    // El logger nunca debe romper el flujo principal
  }
}
