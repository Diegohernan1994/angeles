import type { APIRoute } from 'astro';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const email = String(body?.email || '').trim().toLowerCase();
    const name = String(body?.name || '').trim();
    const source = String(body?.source || 'web').trim();

    if (!email || !email.includes('@')) {
      return new Response(JSON.stringify({ error: 'Ingresá un email válido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const apiKey = import.meta.env.MAILRELAY_API_KEY;
    const apiUrl =
      import.meta.env.MAILRELAY_API_URL ||
      'https://angelesachilles.ipzmarketing.com/api/v1/subscribers';
    const groupId = Number(import.meta.env.MAILRELAY_GROUP_ID || 1);

    if (apiKey) {
      const mrRes = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AUTH-TOKEN': apiKey,
        },
        body: JSON.stringify({
          status: 'active',
          email,
          name: name || 'Suscriptor',
          group_ids: [groupId],
          custom_fields: { origen: source },
        }),
      });

      if (!mrRes.ok && mrRes.status !== 422) {
        return new Response(
          JSON.stringify({ error: 'No se pudo registrar la suscripción en Mailrelay.' }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(JSON.stringify({ ok: true, email, source }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud inválida.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
