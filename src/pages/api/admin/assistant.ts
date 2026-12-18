import type { APIRoute } from 'astro';
import { getAuthenticatedProfile, isSupabaseConfigured } from '../../../lib/supabase';
import { generateAdminAssistantReply } from '../../../lib/admin-assistant';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase no configurado.' }), { status: 503, headers });
  }

  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth || auth.profile.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Acceso exclusivo para administradores.' }), {
      status: 403,
      headers,
    });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const message = String(body.message || '').trim();
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

    if (!message || message.length > 600) {
      return new Response(JSON.stringify({ error: 'Escribí una consulta válida.' }), { status: 400, headers });
    }

    const result = await generateAdminAssistantReply(message, history);
    return new Response(JSON.stringify(result), { status: 200, headers });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error calculando métricas en vivo.' }),
      { status: 500, headers }
    );
  }
};
