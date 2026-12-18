import type { APIRoute } from 'astro';
import { resolveGeoFromCountryCode } from '../../data/countries';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const cfCountry = request.headers.get('cf-ipcountry') || '';
  const geo = resolveGeoFromCountryCode(cfCountry);

  return new Response(
    JSON.stringify({
      ...geo,
      detectedBy: cfCountry ? 'cloudflare' : 'fallback',
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    }
  );
};
