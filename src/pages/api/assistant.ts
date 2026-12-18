import type { APIRoute } from 'astro';
import { answerAssistantQuery } from '../../lib/assistant';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const message = String(body?.message || '').trim().slice(0, 600);
    const history = Array.isArray(body?.history)
      ? body.history
          .slice(-6)
          .map((h: any) => ({
            role: h?.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            text: String(h?.text || '').slice(0, 500),
          }))
      : [];

    if (!message) {
      return new Response(JSON.stringify({ error: 'Escribí tu consulta para poder ayudarte.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const result = await answerAssistantQuery(message, history);
    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch {
    return new Response(
      JSON.stringify({ error: 'No pude procesar tu consulta en este momento. Probá nuevamente.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
