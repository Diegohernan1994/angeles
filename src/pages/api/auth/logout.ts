import type { APIRoute } from 'astro';
import { createSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (isSupabaseConfigured()) {
    const supabase = createSupabaseServerClient(request, cookies);
    await supabase.auth.signOut();
  }
  return redirect('/mi-aula/');
};
