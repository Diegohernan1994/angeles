import type { APIRoute } from 'astro';
import { createSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase aún no está configurado en .env.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const { email } = await request.json();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return new Response(JSON.stringify({ error: 'Ingresá tu email.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabase = createSupabaseServerClient(request, cookies);
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${url.origin}/mi-aula/`,
    });

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud inválida.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
