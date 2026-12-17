import type { APIRoute } from 'astro';
import { getAuthenticatedProfile } from '../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth) {
    return new Response(JSON.stringify({ error: 'Debés iniciar sesión para modificar tu cuenta.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await request.json();
    const action = String(body?.action || 'profile');

    if (action === 'profile') {
      const fullName = String(body?.fullName || '').trim();
      const newEmail = String(body?.email || '').trim().toLowerCase();
      const currentEmail = (auth.profile.email || auth.user.email || '').toLowerCase();

      const { error: profErr } = await auth.supabase
        .from('profiles')
        .update({ full_name: fullName, updated_at: new Date().toISOString() })
        .eq('id', auth.user.id);

      if (profErr) throw profErr;

      const authUpdates: { data: { full_name: string }; email?: string } = {
        data: { full_name: fullName },
      };

      let emailChangeRequested = false;
      if (newEmail && newEmail !== currentEmail && newEmail.includes('@')) {
        authUpdates.email = newEmail;
        emailChangeRequested = true;
      }

      const { error: authErr } = await auth.supabase.auth.updateUser(authUpdates);
      if (authErr) throw authErr;

      return new Response(
        JSON.stringify({
          ok: true,
          message: emailChangeRequested
            ? 'Perfil actualizado. Revisá tu nuevo correo para confirmar el cambio de email.'
            : 'Datos de perfil guardados correctamente.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'password') {
      const password = String(body?.password || '');
      const confirmPassword = String(body?.confirmPassword || '');

      if (password.length < 6) {
        return new Response(
          JSON.stringify({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (password !== confirmPassword) {
        return new Response(JSON.stringify({ error: 'Las contraseñas no coinciden.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const { error: pwErr } = await auth.supabase.auth.updateUser({ password });
      if (pwErr) throw pwErr;

      return new Response(
        JSON.stringify({ ok: true, message: 'Contraseña actualizada correctamente.' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ error: 'Acción no válida.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'No se pudieron guardar los cambios.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
