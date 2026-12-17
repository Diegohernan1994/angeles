import type { APIRoute } from 'astro';
import { getAuthenticatedProfile, isSupabaseConfigured } from '../../../lib/supabase';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies }) => {
  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ authenticated: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth) {
    return new Response(JSON.stringify({ authenticated: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  return new Response(
    JSON.stringify({
      authenticated: true,
      role: auth.profile.role,
      fullName: auth.profile.full_name,
      email: auth.profile.email || auth.user.email || '',
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    }
  );
};
