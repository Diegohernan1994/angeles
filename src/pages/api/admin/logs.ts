import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile, isSupabaseConfigured } from '../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase no configurado.' }), { status: 503, headers });
  }

  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth || auth.profile.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Solo administradores.' }), { status: 403, headers });
  }

  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const admin = createSupabaseAdminClient();

    if (action === 'toggle_resolved' && body?.id) {
      const nextVal = Boolean(body.resolved);
      const { error } = await admin
        .from('error_logs')
        .update({ resolved: nextVal })
        .eq('id', Number(body.id));
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    if (action === 'delete' && body?.id) {
      const { error } = await admin.from('error_logs').delete().eq('id', Number(body.id));
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    if (action === 'clear_resolved') {
      const { error } = await admin.from('error_logs').delete().eq('resolved', true);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    if (action === 'clear_old') {
      const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
      const { error } = await admin.from('error_logs').delete().lt('created_at', cutoff);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    return new Response(JSON.stringify({ error: 'Acción inválida.' }), { status: 400, headers });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Error gestionando logs.' }), {
      status: 500,
      headers,
    });
  }
};
