import type { APIRoute } from 'astro';
import { createSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase no configurado.' }), { status: 503, headers });
  }

  try {
    const body = await request.json();
    const tokenHash = String(body.tokenHash || '').trim();
    const password = String(body.password || '');

    if (!tokenHash) {
      return new Response(
        JSON.stringify({ error: 'El enlace de recuperación es inválido o está incompleto.' }),
        { status: 400, headers }
      );
    }

    if (password.length < 6) {
      return new Response(
        JSON.stringify({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' }),
        { status: 400, headers }
      );
    }

    const supabase = createSupabaseServerClient(request, cookies);
    const { error: verifyErr } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'recovery',
    });

    if (verifyErr) {
      return new Response(
        JSON.stringify({
          error: 'El enlace venció o ya fue usado. Pedí uno nuevo desde "Olvidé mi contraseña".',
        }),
        { status: 400, headers }
      );
    }

    const { error: updateErr } = await supabase.auth.updateUser({ password });
    if (updateErr) {
      return new Response(JSON.stringify({ error: updateErr.message }), { status: 400, headers });
    }

    return new Response(JSON.stringify({ ok: true, redirectTo: '/mi-aula/' }), {
      status: 200,
      headers,
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Error procesando el cambio de contraseña.' }), {
      status: 400,
      headers,
    });
  }
};
