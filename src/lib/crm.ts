import { createSupabaseAdminClient, isSupabaseConfigured } from './supabase';

export type ContactStatus = 'lead' | 'interesado' | 'cliente' | 'inactivo';

export interface UpsertContactInput {
  email: string;
  fullName?: string;
  phone?: string;
  source?: string;
  status?: ContactStatus;
  tags?: string[];
  notes?: string;
  autoSyncMailrelay?: boolean;
}

export function isMailrelayConfigured(): boolean {
  return Boolean(import.meta.env.MAILRELAY_API_KEY?.trim());
}

export async function sendContactToMailrelay(params: {
  email: string;
  fullName?: string;
  source?: string;
  groupId?: number;
}): Promise<{ synced: boolean; error?: string }> {
  const apiKey = import.meta.env.MAILRELAY_API_KEY?.trim();
  if (!apiKey) {
    return { synced: false, error: 'MAILRELAY_API_KEY pendiente de configuración en variables de entorno.' };
  }

  const apiUrl =
    import.meta.env.MAILRELAY_API_URL?.trim() ||
    'https://angelesachilles.ipzmarketing.com/api/v1/subscribers';
  const groupId = Number(params.groupId || import.meta.env.MAILRELAY_GROUP_ID || 1);

  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AUTH-TOKEN': apiKey,
      },
      body: JSON.stringify({
        status: 'active',
        email: params.email.trim().toLowerCase(),
        name: params.fullName?.trim() || 'Suscriptor',
        group_ids: [groupId],
        custom_fields: { origen: params.source || 'web' },
      }),
    });

    // 200/201 created or 422 already subscribed in Mailrelay
    if (res.ok || res.status === 422) {
      return { synced: true };
    }

    const body = await res.text().catch(() => '');
    return { synced: false, error: `Mailrelay HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}` };
  } catch (err: any) {
    return { synced: false, error: err?.message || 'Error conectando con Mailrelay' };
  }
}

export async function upsertAndSyncContact(input: UpsertContactInput): Promise<{
  contact: any | null;
  mailrelaySynced: boolean;
  mailrelayError?: string;
}> {
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { contact: null, mailrelaySynced: false, mailrelayError: 'Email inválido.' };
  }

  let mailrelaySynced = false;
  let mailrelayError: string | undefined;

  if (input.autoSyncMailrelay !== false && isMailrelayConfigured()) {
    const mr = await sendContactToMailrelay({
      email: cleanEmail,
      fullName: input.fullName,
      source: input.source,
    });
    mailrelaySynced = mr.synced;
    mailrelayError = mr.error;
  }

  if (!isSupabaseConfigured() || !import.meta.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { contact: null, mailrelaySynced, mailrelayError };
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from('contacts')
    .select('id, full_name, phone, source, status, tags, notes, mailrelay_synced')
    .eq('email', cleanEmail)
    .maybeSingle();

  const mergedTags = Array.from(
    new Set([
      ...(existing?.tags || []),
      ...((input.tags || []).map((t) => t.trim()).filter(Boolean)),
    ])
  );

  // Never downgrade an existing 'cliente' back to 'lead' on automatic form/signup capture
  const nextStatus: ContactStatus =
    input.status ||
    (existing?.status as ContactStatus) ||
    'lead';
  const finalStatus: ContactStatus =
    existing?.status === 'cliente' && nextStatus === 'lead' ? 'cliente' : nextStatus;

  const payload = {
    email: cleanEmail,
    full_name: input.fullName?.trim() || existing?.full_name || '',
    phone: input.phone?.trim() || existing?.phone || '',
    source: existing?.source && input.source === 'web' ? existing.source : input.source || existing?.source || 'manual',
    status: finalStatus,
    tags: mergedTags,
    notes: input.notes !== undefined ? input.notes : existing?.notes || '',
    mailrelay_synced: mailrelaySynced || Boolean(existing?.mailrelay_synced),
    ...(mailrelaySynced ? { mailrelay_synced_at: new Date().toISOString(), mailrelay_error: null } : {}),
    ...(!mailrelaySynced && mailrelayError ? { mailrelay_error: mailrelayError } : {}),
    updated_at: new Date().toISOString(),
  };

  const { data: saved } = await admin
    .from('contacts')
    .upsert(payload, { onConflict: 'email' })
    .select()
    .single();

  return {
    contact: saved || null,
    mailrelaySynced: Boolean(saved?.mailrelay_synced ?? mailrelaySynced),
    mailrelayError,
  };
}
