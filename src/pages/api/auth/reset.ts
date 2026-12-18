import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, isSupabaseConfigured } from '../../../lib/supabase';
import { isResendConfigured, sendEmail } from '../../../lib/email';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ error: 'Supabase aún no está configurado en .env.' }), {
      status: 503,
      headers,
    });
  }

  try {
    const { email } = await request.json();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return new Response(JSON.stringify({ error: 'Ingresá un email válido.' }), {
        status: 400,
        headers,
      });
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: cleanEmail,
    });

    if (error) {
      // Por seguridad no revelamos si un correo existe o no, salvo error real de servicio
      if (/user not found/i.test(error.message)) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
      }
      return new Response(JSON.stringify({ error: error.message }), { status: 400, headers });
    }

    const hashedToken = data?.properties?.hashed_token;
    if (!hashedToken) {
      return new Response(JSON.stringify({ error: 'No se pudo generar el enlace de recuperación.' }), {
        status: 500,
        headers,
      });
    }

    const origin = url.origin.replace(/\/+$/, '');
    const resetUrl = `${origin}/recuperar-clave/?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`;

    if (!isResendConfigured()) {
      return new Response(
        JSON.stringify({ error: 'El envío de correos (Resend) no está configurado.' }),
        { status: 503, headers }
      );
    }

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Restablecé tu contraseña — Ángeles Achilles</title>
</head>
<body style="margin:0;padding:0;background:#FBF9F6;font-family:'Helvetica Neue',Arial,sans-serif;color:#54595F;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FBF9F6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #EFEAE4;">
          <tr>
            <td align="center" style="padding:28px 32px;background:#F3E9E6;border-bottom:1px solid #EADCD7;">
              <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#CE8B89;margin-bottom:6px;">
                ESPACIOS FENG SHUI
              </div>
              <div style="font-size:22px;letter-spacing:0.08em;color:#54595F;font-weight:500;">
                ÁNGELES ACHILLES
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 34px;font-size:15px;line-height:1.7;color:#54595F;">
              <h1 style="margin:0 0 16px;font-size:21px;font-weight:500;color:#CE8B89;letter-spacing:0.03em;">
                Restablecé tu contraseña
              </h1>
              <p style="margin:0 0 16px;">
                Recibimos una solicitud para crear una nueva contraseña para tu cuenta en <strong>Ángeles Achilles</strong> (${cleanEmail}).
              </p>
              <p style="margin:0 0 24px;">
                Hacé clic en el botón de abajo para elegir tu nueva contraseña e ingresar al aula:
              </p>
              <p style="margin:0 0 26px;text-align:center;">
                <a href="${resetUrl}" style="display:inline-block;background:#CE8B89;color:#FFFFFF;text-decoration:none;padding:14px 28px;font-size:13px;letter-spacing:0.12em;text-transform:uppercase;font-weight:600;">
                  RESTABLECER CONTRASEÑA
                </a>
              </p>
              <p style="margin:0 0 10px;font-size:13px;color:#8a8580;">
                Si el botón no abre, copiá y pegá este enlace en tu navegador:
              </p>
              <p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#8a8580;">
                <a href="${resetUrl}" style="color:#CE8B89;">${resetUrl}</a>
              </p>
              <p style="margin:0;font-size:13px;color:#8a8580;">
                Si no solicitaste este cambio, podés ignorar este correo con tranquilidad: tu contraseña actual seguirá igual.
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:20px 32px;background:#FAF6F2;border-top:1px solid #EFEAE4;font-size:12px;color:#999;">
              © Ángeles Achilles · Espacios Feng Shui
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const mailRes = await sendEmail({
      to: cleanEmail,
      subject: 'Restablecé tu contraseña — Ángeles Achilles',
      html,
    });

    if (!mailRes.sent) {
      return new Response(
        JSON.stringify({ error: mailRes.error || 'No se pudo enviar el correo de recuperación.' }),
        { status: 500, headers }
      );
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud inválida.' }), { status: 400, headers });
  }
};
