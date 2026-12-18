import type { APIRoute } from 'astro';
import { createSupabaseServerClient, isSupabaseConfigured } from '../../lib/supabase';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies }) => {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!isSupabaseConfigured()) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Supabase no configurado', ts: new Date().toISOString() }),
      { status: 503, headers }
    );
  }

  try {
    const supabase = createSupabaseServerClient(request, cookies);
    const { data, error } = await supabase.from('products').select('id').limit(1);

    if (error) {
      return new Response(
        JSON.stringify({ ok: false, db: 'error', error: error.message, ts: new Date().toISOString() }),
        { status: 500, headers }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        db: 'connected',
        rows: data?.length ?? 0,
        ts: new Date().toISOString(),
      }),
      { status: 200, headers }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Error inesperado', ts: new Date().toISOString() }),
      { status: 500, headers }
    );
  }
};
