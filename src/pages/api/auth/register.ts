import type { APIRoute } from 'astro';
import { createSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase';
import { upsertAndSyncContact } from '../../../lib/crm';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase aún no está configurado en .env.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const { fullName, email, password } = await request.json();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (!cleanEmail || cleanPassword.length < 6) {
      return new Response(
        JSON.stringify({ error: 'Ingresá un email válido y una contraseña de al menos 6 caracteres.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createSupabaseServerClient(request, cookies);
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password: cleanPassword,
      options: {
        data: { full_name: String(fullName || '').trim() },
      },
    });

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Save new campus signup in Mini CRM & sync to Mailrelay
    await upsertAndSyncContact({
      email: cleanEmail,
      fullName: String(fullName || '').trim(),
      source: 'registro-aula',
      status: 'lead',
      tags: ['registro-aula'],
      autoSyncMailrelay: true,
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        ok: true,
        needsConfirmation: !data.session,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud inválida.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
