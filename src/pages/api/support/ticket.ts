import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../lib/supabase';
import { sendEmail } from '../../../lib/email';

export const prerender = false;

const CATEGORY_LABELS: Record<string, string> = {
  video_pdf: 'Video o PDF / Flipbook 3D no carga',
  pago_acceso: 'Problema con pago o acceso al curso',
  cuenta_clave: 'Problema con cuenta, email o contraseña',
  error_sitio: 'Error visual o técnico en el sitio',
  otro_tecnico: 'Otro problema técnico',
};

const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br />');
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const auth = await getAuthenticatedProfile(request, cookies);
  if (!auth) {
    return new Response(
      JSON.stringify({ error: 'Debés iniciar sesión para enviar un ticket técnico.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const formData = await request.formData();
    const rawCat = String(formData.get('category') || 'otro_tecnico').trim();
    const category = rawCat in CATEGORY_LABELS ? rawCat : 'otro_tecnico';
    const subject = String(formData.get('subject') || '').trim().slice(0, 140);
    const description = String(formData.get('description') || '').trim().slice(0, 3000);
    const screenshot = formData.get('screenshot');

    if (!subject || description.length < 8) {
      return new Response(
        JSON.stringify({ error: 'Completá el asunto y describí brevemente el problema técnico.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const admin = createSupabaseAdminClient();
    let screenshotPath: string | null = null;
    let screenshotSignedUrl: string | null = null;

    if (screenshot && screenshot instanceof File && screenshot.size > 0) {
      if (!ALLOWED_MIME.has(screenshot.type)) {
        return new Response(
          JSON.stringify({ error: 'La captura debe ser una imagen PNG, JPG o WebP.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (screenshot.size > MAX_BYTES) {
        return new Response(
          JSON.stringify({ error: 'La captura supera el máximo permitido de 5 MB.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const ext =
        screenshot.type === 'image/png' ? 'png' : screenshot.type === 'image/webp' ? 'webp' : 'jpg';
      screenshotPath = `${auth.user.id}/${Date.now()}.${ext}`;
      const buffer = new Uint8Array(await screenshot.arrayBuffer());

      const { error: upErr } = await admin.storage
        .from('support-attachments')
        .upload(screenshotPath, buffer, {
          contentType: screenshot.type,
          upsert: false,
        });

      if (upErr) throw new Error(`No se pudo subir la captura: ${upErr.message}`);

      const { data: signed } = await admin.storage
        .from('support-attachments')
        .createSignedUrl(screenshotPath, 60 * 60 * 24 * 7); // 7 days
      screenshotSignedUrl = signed?.signedUrl || null;
    }

    const userEmail = (auth.profile.email || auth.user.email || '').toLowerCase();
    const userName = auth.profile.full_name || '';

    const { data: ticket, error: insErr } = await admin
      .from('support_tickets')
      .insert({
        user_id: auth.user.id,
        user_email: userEmail,
        user_name: userName,
        category,
        subject,
        description,
        screenshot_path: screenshotPath,
        status: 'open',
      })
      .select('id, created_at')
      .single();

    if (insErr || !ticket) throw insErr || new Error('No se pudo registrar el ticket.');

    const techEmail = (import.meta.env.TECH_SUPPORT_EMAIL || 'ctapls2021@gmail.com').trim();
    const screenshotBlock = screenshotSignedUrl
      ? `<p style="margin-top:16px;"><strong>Captura adjunta (enlace válido 7 días):</strong><br />
         <a href="${screenshotSignedUrl}" style="color:#d78e8e;font-weight:600;">Ver captura de pantalla</a></p>
         <p><img src="${screenshotSignedUrl}" alt="Captura del ticket" style="max-width:100%;border:1px solid #eadfd9;margin-top:8px;" /></p>`
      : `<p style="color:#7a726d;"><em>Sin captura adjunta.</em></p>`;

    const emailRes = await sendEmail({
      to: techEmail,
      replyTo: userEmail || undefined,
      subject: `[Soporte Técnico · Ángeles Achilles] ${subject}`,
      html: `<div style="font-family:Montserrat,Arial,sans-serif;color:#262626;max-width:620px;margin:0 auto;padding:20px;border:1px solid #eadfd9;">
        <p style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#d78e8e;font-weight:700;margin:0 0 8px;">Nuevo Ticket Técnico · #${ticket.id.slice(0, 8)}</p>
        <h2 style="margin:0 0 14px;font-size:20px;color:#262626;">${escapeHtml(subject)}</h2>
        <p><strong>Usuario:</strong> ${escapeHtml(userName || 'Sin nombre')} (${escapeHtml(userEmail)})</p>
        <p><strong>Categoría:</strong> ${escapeHtml(CATEGORY_LABELS[category] || category)}</p>
        <div style="background:#f4f1eb;padding:14px;border-left:3px solid #d78e8e;margin:14px 0;">
          ${escapeHtml(description)}
        </div>
        ${screenshotBlock}
        <p style="font-size:12px;color:#8a7f78;margin-top:20px;">Podés responder directamente este correo para contestarle al usuario (${escapeHtml(userEmail)}).</p>
      </div>`,
    });

    if (emailRes.sent) {
      await admin
        .from('support_tickets')
        .update({ email_sent: true })
        .eq('id', ticket.id);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        ticketId: ticket.id,
        emailSent: emailRes.sent,
        message: '¡Ticket técnico enviado! Nuestro equipo de soporte lo revisará y te responderá por correo.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error al enviar el ticket técnico.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
