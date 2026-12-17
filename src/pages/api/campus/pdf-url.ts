import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../lib/supabase';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth) {
    return new Response(JSON.stringify({ error: 'No autenticado.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const lessonId = url.searchParams.get('lessonId');
  if (!lessonId) {
    return new Response(JSON.stringify({ error: 'Falta lessonId.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // RLS on lessons ensures only enrolled students, free previews, or admins can select this row
  const { data: lesson, error } = await auth.supabase
    .from('lessons')
    .select('id, pdf_storage_path')
    .eq('id', lessonId)
    .single();

  if (error || !lesson?.pdf_storage_path) {
    return new Response(JSON.stringify({ error: 'Material no disponible o sin permisos.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data: signed, error: signErr } = await admin.storage
      .from('course-materials')
      .createSignedUrl(lesson.pdf_storage_path, 300);

    if (signErr || !signed?.signedUrl) {
      throw signErr || new Error('No se pudo firmar el enlace.');
    }

    return new Response(JSON.stringify({ url: signed.signedUrl }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Error generando visor PDF.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
