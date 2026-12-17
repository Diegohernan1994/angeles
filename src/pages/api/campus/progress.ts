import type { APIRoute } from 'astro';
import { getAuthenticatedProfile } from '../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth) {
    return new Response(JSON.stringify({ error: 'No autenticado.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const { lessonId, completed } = await request.json();
    if (!lessonId) {
      return new Response(JSON.stringify({ error: 'Falta lessonId.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (completed) {
      const { error } = await auth.supabase.from('lesson_progress').upsert(
        {
          user_id: auth.user.id,
          lesson_id: lessonId,
          completed: true,
          completed_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,lesson_id' }
      );
      if (error) throw error;
    } else {
      const { error } = await auth.supabase
        .from('lesson_progress')
        .delete()
        .eq('user_id', auth.user.id)
        .eq('lesson_id', lessonId);
      if (error) throw error;
    }

    return new Response(JSON.stringify({ ok: true, completed: Boolean(completed) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Error guardando progreso.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
