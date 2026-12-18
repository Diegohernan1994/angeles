import type { APIRoute } from 'astro';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  isSupabaseConfigured,
} from '../../../lib/supabase';
import { upsertAndSyncContact } from '../../../lib/crm';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase aún no está configurado en .env.' }), {
      status: 503,
      headers,
    });
  }

  try {
    const body = await request.json();
    const cleanEmail = String(body?.email || '').trim().toLowerCase();
    const cleanPassword = String(body?.password || '');
    const cleanCountry = String(body?.country || 'Argentina').trim().slice(0, 80) || 'Argentina';
    const cleanFullName = String(body?.fullName || '').trim().slice(0, 120);

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return new Response(JSON.stringify({ error: 'Ingresá un correo electrónico válido.' }), {
        status: 400,
        headers,
      });
    }

    if (cleanPassword.length < 6) {
      return new Response(
        JSON.stringify({ error: 'La contraseña debe tener al menos 6 caracteres.' }),
        { status: 400, headers }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password: cleanPassword,
      email_confirm: true,
      user_metadata: {
        full_name: cleanFullName,
        country: cleanCountry,
      },
    });

    if (createErr || !created?.user?.id) {
      const msg = createErr?.message || 'No se pudo crear la cuenta.';
      const friendly = /already been registered|already exists/i.test(msg)
        ? 'Ya existe una cuenta con ese correo. Iniciá sesión o usá "Olvidé mi clave".'
        : msg;
      return new Response(JSON.stringify({ error: friendly }), { status: 400, headers });
    }

    await admin.from('profiles').upsert({
      id: created.user.id,
      email: cleanEmail,
      full_name: cleanFullName,
      country: cleanCountry,
      role: 'student',
    });

    // Inicia sesión automáticamente para no frenar la compra ni el acceso al aula
    const supabase = createSupabaseServerClient(request, cookies);
    await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: cleanPassword,
    });

    // Guardar contacto en Mini CRM y sincronizar con Mailrelay
    await upsertAndSyncContact({
      email: cleanEmail,
      fullName: cleanFullName,
      source: 'registro-cuenta',
      status: 'lead',
      tags: ['registro-cuenta', cleanCountry.toLowerCase()],
      autoSyncMailrelay: true,
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        ok: true,
        needsConfirmation: false,
      }),
      { status: 200, headers }
    );
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud inválida.' }), {
      status: 400,
      headers,
    });
  }
};
