import type { APIRoute } from 'astro';
import { getAuthenticatedProfile, isSupabaseConfigured } from '../../../lib/supabase';
import { getTelegramBotToken, setTelegramWebhook } from '../../../lib/telegram';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ ok: false, error: 'Supabase no configurado.' }), { status: 503, headers });
  }

  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth || auth.profile.role !== 'admin') {
    return new Response(JSON.stringify({ ok: false, error: 'Solo administradores pueden activar el webhook.' }), {
      status: 403,
      headers,
    });
  }

  if (!getTelegramBotToken()) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Falta cargar TELEGRAM_BOT_TOKEN en Cloudflare Pages y hacer re-deploy.',
      }),
      { status: 400, headers }
    );
  }

  const webhookUrl = `${url.origin.replace(/\/+$/, '')}/api/telegram/webhook/`;
  const result = await setTelegramWebhook(webhookUrl);

  return new Response(
    JSON.stringify({
      ok: Boolean(result?.ok),
      webhookUrl,
      telegramResponse: result,
    }),
    { status: result?.ok ? 200 : 500, headers }
  );
};
