import { logSystemError } from './logger';

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}

export function isResendConfigured(): boolean {
  return Boolean(import.meta.env.RESEND_API_KEY);
}

export function getSiteUrl(fallbackOrigin?: string): string {
  const configured = import.meta.env.PUBLIC_SITE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (fallbackOrigin) return fallbackOrigin.replace(/\/+$/, '');
  return 'https://angelesachilles.com.ar';
}

export async function sendEmail(input: SendEmailInput): Promise<{ sent: boolean; id?: string; error?: string }> {
  const apiKey = import.meta.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { sent: false, error: 'RESEND_API_KEY no configurada.' };
  }

  const from =
    import.meta.env.RESEND_FROM_EMAIL?.trim() ||
    'Ángeles Achilles <hola@angelesachilles.com.ar>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(input.to) ? input.to : [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.message || `Resend HTTP ${res.status}`;
      await logSystemError({
        source: 'email',
        route: 'sendEmail',
        message: errMsg,
        context: { to: input.to, subject: input.subject, status: res.status },
      });
      return { sent: false, error: errMsg };
    }
    return { sent: true, id: data?.id };
  } catch (err: any) {
    const errMsg = err?.message || 'Error conectando con Resend';
    await logSystemError({
      source: 'email',
      route: 'sendEmail',
      message: errMsg,
      context: { to: input.to, subject: input.subject },
    });
    return { sent: false, error: errMsg };
  }
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f4f1eb;font-family:Montserrat,Arial,sans-serif;color:#262626;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f1eb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #eadfd9;">
          <tr>
            <td style="background:#f1e8e7;padding:28px 32px;text-align:center;border-bottom:1px solid #eadfd9;">
              <p style="margin:0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#d78e8e;font-weight:600;">ÁNGELES ACHILLES · FENG SHUI</p>
              <h1 style="margin:10px 0 0;font-size:22px;font-weight:500;color:#262626;">${title}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;font-size:15px;line-height:1.7;color:#4a4a4a;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#f7f6f1;padding:20px 32px;text-align:center;font-size:12px;color:#8a7f78;border-top:1px solid #eadfd9;">
              <p style="margin:0;">Ángeles Achilles · Feng Shui para tu hogar</p>
              <p style="margin:6px 0 0;">¿Necesitás ayuda? Respondé este correo o escribinos por WhatsApp.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildCourseWelcomeEmail(params: {
  customerName: string;
  productTitle: string;
  aulaUrl: string;
  setupPasswordUrl?: string | null;
}): { subject: string; html: string } {
  const greeting = params.customerName ? `Hola ${params.customerName},` : 'Hola,';
  const passwordBlock = params.setupPasswordUrl
    ? `<p style="background:#f4f1eb;padding:16px;border-left:3px solid #d78e8e;">
        <strong>Creamos tu cuenta automáticamente:</strong> antes de ingresar por primera vez, definí tu contraseña haciendo clic en este enlace:<br />
        <a href="${params.setupPasswordUrl}" style="color:#d78e8e;font-weight:600;">Definir mi contraseña y entrar</a>
      </p>`
    : `<p>Ya podés ingresar con tu email y contraseña habitual desde <strong>Mi Aula</strong>.</p>`;

  const html = wrapEmailLayout(
    '¡Tu acceso al curso ya está activo!',
    `<p>${greeting}</p>
     <p>¡Gracias por tu compra! Confirmamos tu pago y ya estás matriculado/a en <strong>${params.productTitle}</strong>.</p>
     ${passwordBlock}
     <p style="text-align:center;margin:28px 0;">
       <a href="${params.aulaUrl}" style="display:inline-block;background:#d78e8e;color:#ffffff;text-decoration:none;padding:14px 28px;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;font-weight:600;">Ir a Mi Aula</a>
     </p>
     <p>Te esperamos dentro del campus para empezar a transformar la energía de tu hogar.</p>`
  );

  return {
    subject: `¡Bienvenido/a! Tu acceso a ${params.productTitle}`,
    html,
  };
}

export function buildEbookDeliveryEmail(params: {
  customerName: string;
  productTitle: string;
  downloadLinks: Array<{ label: string; url: string }>;
  accountUrl?: string;
  setupPasswordUrl?: string | null;
}): { subject: string; html: string } {
  const greeting = params.customerName ? `Hola ${params.customerName},` : 'Hola,';
  const linksHtml =
    params.downloadLinks.length > 0
      ? `<ul style="padding-left:18px;margin:18px 0;">
          ${params.downloadLinks
            .map(
              (item) =>
                `<li style="margin-bottom:10px;"><a href="${item.url}" style="color:#d78e8e;font-weight:600;">Descargar PDF: ${item.label}</a></li>`
            )
            .join('')}
        </ul>
        <p style="font-size:13px;color:#7a726d;">Los enlaces directos de descarga están vigentes durante 7 días. Además, tus e-books quedan disponibles para siempre en <strong>Mi Cuenta</strong> (para descargar el PDF o leerlos online en Flipbook 3D).</p>`
      : `<p>Recibimos tu pago correctamente. En breve nuestro equipo te enviará el enlace directo de descarga a este correo.</p>`;

  const passwordBlock = params.setupPasswordUrl
    ? `<p style="background:#f4f1eb;padding:16px;border-left:3px solid #d78e8e;">
        <strong>Creamos tu cuenta automáticamente:</strong> definí tu contraseña para ingresar cuando quieras a leer en Flipbook 3D o volver a descargar tus e-books:<br />
        <a href="${params.setupPasswordUrl}" style="color:#d78e8e;font-weight:600;">Definir mi contraseña y entrar</a>
      </p>`
    : '';

  const accountBtn = params.accountUrl
    ? `<p style="text-align:center;margin:24px 0 8px;">
        <a href="${params.accountUrl}" style="display:inline-block;background:#d78e8e;color:#ffffff;text-decoration:none;padding:13px 26px;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;font-weight:600;">Ver mis E-books en Mi Cuenta</a>
      </p>`
    : '';

  const html = wrapEmailLayout(
    'Tu E-book está listo para descargar',
    `<p>${greeting}</p>
     <p>¡Gracias por tu compra de <strong>${params.productTitle}</strong>!</p>
     ${linksHtml}
     ${passwordBlock}
     ${accountBtn}`
  );

  return {
    subject: `Descargá tu ${params.productTitle}`,
    html,
  };
}

export function buildAsesoriaConfirmationEmail(params: {
  customerName: string;
  productTitle: string;
  whatsappUrl: string;
}): { subject: string; html: string } {
  const greeting = params.customerName ? `Hola ${params.customerName},` : 'Hola,';
  const html = wrapEmailLayout(
    'Confirmamos tu reserva de Asesoría 1:1',
    `<p>${greeting}</p>
     <p>¡Gracias por reservar <strong>${params.productTitle}</strong>! Recibimos tu pago correctamente.</p>
     <p>Para coordinar el día y horario de nuestra sesión y enviarme el plano de tu hogar (con el norte indicado), escribime directo por WhatsApp:</p>
     <p style="text-align:center;margin:28px 0;">
       <a href="${params.whatsappUrl}" style="display:inline-block;background:#d78e8e;color:#ffffff;text-decoration:none;padding:14px 28px;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;font-weight:600;">Coordinar horario por WhatsApp</a>
     </p>`
  );

  return {
    subject: `Reserva confirmada: ${params.productTitle}`,
    html,
  };
}
