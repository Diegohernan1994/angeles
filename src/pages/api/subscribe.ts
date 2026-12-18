import type { APIRoute } from 'astro';
import { upsertAndSyncContact } from '../../lib/crm';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const email = String(body?.email || '').trim().toLowerCase();
    const name = String(body?.name || '').trim();
    const phone = String(body?.phone || '').trim();
    const source = String(body?.source || 'web').trim();

    if (!email || !email.includes('@')) {
      return new Response(JSON.stringify({ error: 'Ingresá un email válido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const result = await upsertAndSyncContact({
      email,
      fullName: name,
      phone,
      source,
      status: 'lead',
      tags: [source],
      autoSyncMailrelay: true,
    });

    return new Response(
      JSON.stringify({
        ok: true,
        email,
        source,
        mailrelaySynced: result.mailrelaySynced,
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
