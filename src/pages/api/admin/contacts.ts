import type { APIRoute } from 'astro';
import { getAuthenticatedProfile } from '../../../lib/supabase';
import {
  isMailrelayConfigured,
  sendContactToMailrelay,
  upsertAndSyncContact,
  type ContactStatus,
} from '../../../lib/crm';

export const prerender = false;

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth || auth.profile.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Acceso solo para administradores.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { data: contacts, error } = await auth.supabase
    .from('contacts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(5000);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (url.searchParams.get('format') === 'csv') {
    const header = ['Nombre', 'Email', 'Telefono', 'Estado', 'Origen', 'Etiquetas', 'Notas', 'Mailrelay', 'Fecha'];
    const rows = (contacts || []).map((c: any) => [
      c.full_name,
      c.email,
      c.phone,
      c.status,
      c.source,
      (c.tags || []).join('; '),
      c.notes,
      c.mailrelay_synced ? 'Si' : 'Pendiente',
      new Date(c.created_at).toISOString().slice(0, 10),
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="contactos-angeles-achilles.csv"',
        'Cache-Control': 'no-store',
      },
    });
  }

  return new Response(JSON.stringify({ contacts: contacts || [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth || auth.profile.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Acceso solo para administradores.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await request.json();
    const action = String(body?.action || '');

    if (action === 'create') {
      const email = String(body?.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        return new Response(JSON.stringify({ error: 'Ingresá un email válido.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const tags = String(body?.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await upsertAndSyncContact({
        email,
        fullName: String(body?.fullName || '').trim(),
        phone: String(body?.phone || '').trim(),
        source: String(body?.source || 'manual').trim() || 'manual',
        status: (['lead', 'interesado', 'cliente', 'inactivo'].includes(body?.status)
          ? body.status
          : 'lead') as ContactStatus,
        tags,
        notes: String(body?.notes || '').trim(),
        autoSyncMailrelay: body?.syncMailrelay !== false,
      });

      return new Response(
        JSON.stringify({
          ok: true,
          contact: res.contact,
          mailrelaySynced: res.mailrelaySynced,
          mailrelayError: res.mailrelayError,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'update') {
      const id = String(body?.id || '').trim();
      if (!id) {
        return new Response(JSON.stringify({ error: 'Falta id de contacto.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (body?.status && ['lead', 'interesado', 'cliente', 'inactivo'].includes(body.status)) {
        updates.status = body.status;
      }
      if (body?.notes !== undefined) updates.notes = String(body.notes);
      if (body?.fullName !== undefined) updates.full_name = String(body.fullName).trim();
      if (body?.phone !== undefined) updates.phone = String(body.phone).trim();

      const { error } = await auth.supabase.from('contacts').update(updates).eq('id', id);
      if (error) throw error;

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'delete') {
      const id = String(body?.id || '').trim();
      const { error } = await auth.supabase.from('contacts').delete().eq('id', id);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'sync_one') {
      if (!isMailrelayConfigured()) {
        return new Response(
          JSON.stringify({
            error: 'Falta configurar MAILRELAY_API_KEY en las variables de entorno de Cloudflare Pages.',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const id = String(body?.id || '').trim();
      const { data: contact, error: cErr } = await auth.supabase
        .from('contacts')
        .select('id, email, full_name, source')
        .eq('id', id)
        .single();
      if (cErr || !contact) throw new Error('Contacto no encontrado.');

      const mr = await sendContactToMailrelay({
        email: contact.email,
        fullName: contact.full_name,
        source: contact.source,
      });

      await auth.supabase
        .from('contacts')
        .update({
          mailrelay_synced: mr.synced,
          mailrelay_synced_at: mr.synced ? new Date().toISOString() : null,
          mailrelay_error: mr.error || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', contact.id);

      if (!mr.synced) {
        return new Response(JSON.stringify({ error: mr.error || 'Error enviando a Mailrelay.' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ ok: true, synced: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'sync_pending') {
      if (!isMailrelayConfigured()) {
        return new Response(
          JSON.stringify({
            error: 'Falta configurar MAILRELAY_API_KEY en Cloudflare Pages para sincronizar con Mailrelay.',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const { data: pending, error: pErr } = await auth.supabase
        .from('contacts')
        .select('id, email, full_name, source')
        .eq('mailrelay_synced', false)
        .limit(100);
      if (pErr) throw pErr;

      let syncedCount = 0;
      let failedCount = 0;

      for (const c of pending || []) {
        const mr = await sendContactToMailrelay({
          email: c.email,
          fullName: c.full_name,
          source: c.source,
        });
        await auth.supabase
          .from('contacts')
          .update({
            mailrelay_synced: mr.synced,
            mailrelay_synced_at: mr.synced ? new Date().toISOString() : null,
            mailrelay_error: mr.error || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', c.id);
        if (mr.synced) syncedCount += 1;
        else failedCount += 1;
      }

      return new Response(
        JSON.stringify({
          ok: true,
          processed: (pending || []).length,
          syncedCount,
          failedCount,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'import_bulk') {
      const rawText = String(body?.rawText || '').trim();
      const defaultTag = String(body?.tag || 'import-correo').trim();
      const syncMailrelay = body?.syncMailrelay === true;

      if (!rawText) {
        return new Response(JSON.stringify({ error: 'Pegá al menos un email o línea para importar.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
      let imported = 0;
      let synced = 0;

      for (const line of lines.slice(0, 300)) {
        const match = line.match(emailRegex);
        if (!match) continue;
        const email = match[0].toLowerCase();

        // Extract optional name / phone from comma, semicolon or tab separated values
        const parts = line.split(/[,;\t]/).map((p) => p.trim()).filter(Boolean);
        let fullName = '';
        let phone = '';
        for (const p of parts) {
          if (p.toLowerCase().includes(email)) continue;
          if (/^[+\d\s()-]{7,}$/.test(p)) phone = p;
          else if (!fullName) fullName = p.replace(/^["']|["']$/g, '');
        }

        const res = await upsertAndSyncContact({
          email,
          fullName,
          phone,
          source: 'import-lista',
          status: 'lead',
          tags: defaultTag ? [defaultTag] : [],
          autoSyncMailrelay: syncMailrelay,
        });
        if (res.contact) imported += 1;
        if (res.mailrelaySynced) synced += 1;
      }

      return new Response(
        JSON.stringify({ ok: true, imported, synced }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ error: 'Acción no reconocida.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Error en CRM.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
