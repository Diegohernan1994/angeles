import { createSupabaseAdminClient } from './supabase';
import { upsertAndSyncContact } from './crm';
import { incrementCouponUse } from './coupons';
import {
  buildAsesoriaConfirmationEmail,
  buildCourseWelcomeEmail,
  buildEbookDeliveryEmail,
  getSiteUrl,
  sendEmail,
} from './email';
import { SITE_CONFIG } from '../data/navigation';
import { notifyTelegramNewSale } from './telegram';

export interface FulfillResult {
  alreadyPaid: boolean;
  orderId: string;
  category?: string;
  enrolled?: boolean;
  emailSent?: boolean;
}

/**
 * Idempotent fulfillment of a paid order:
 * - Marks `public.orders` as `paid`
 * - Course: ensures user account exists, enrolls in `public.enrollments`, emails welcome + password link if new
 * - E-book: generates 7-day signed URL(s) from private `ebooks-files` bucket and emails download links
 * - Asesoría: emails booking confirmation with WhatsApp coordination link
 */
export async function fulfillPaidOrder(params: {
  orderId: string;
  providerPaymentId: string;
  siteUrl?: string;
  extraMetadata?: Record<string, any>;
}): Promise<FulfillResult> {
  const admin = createSupabaseAdminClient();
  const siteUrl = getSiteUrl(params.siteUrl);

  // Claim atómico en Postgres: solo UNA petición concurrente puede pasar de != 'paid' a 'paid'
  // Evita condiciones de carrera cuando el Webhook y el redirect al navegador ocurren en el mismo milisegundo
  const { data: claimedOrder, error: claimErr } = await admin
    .from('orders')
    .update({
      status: 'paid',
      provider_payment_id: params.providerPaymentId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.orderId)
    .neq('status', 'paid')
    .select('*, products (*)')
    .maybeSingle();

  if (claimErr) {
    throw new Error(`Error acreditando orden ${params.orderId}: ${claimErr.message}`);
  }

  if (!claimedOrder) {
    const { data: existing } = await admin
      .from('orders')
      .select('id, status, products (category)')
      .eq('id', params.orderId)
      .maybeSingle();
    if (!existing) {
      throw new Error(`Orden no encontrada: ${params.orderId}`);
    }
    return { alreadyPaid: true, orderId: existing.id, category: (existing.products as any)?.category };
  }

  const order = claimedOrder;
  const product = order.products;
  const cleanEmail = String(order.customer_email || '').trim().toLowerCase();
  const customerName = String(order.customer_name || '').trim();

  let userId: string | null = order.user_id || null;
  let setupPasswordUrl: string | null = null;
  let enrolled = false;

  // 1. Ensure user account exists for Course & E-book buyers (so they can always access /mi-aula/ or /mi-cuenta/)
  if (product?.category === 'curso' || product?.category === 'ebook') {
    if (!userId && cleanEmail) {
      const { data: existingProfile } = await admin
        .from('profiles')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (existingProfile?.id) {
        userId = existingProfile.id;
      } else {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email: cleanEmail,
          email_confirm: true,
          user_metadata: { full_name: customerName },
        });
        if (!createErr && created?.user?.id) {
          userId = created.user.id;
          const { data: linkData } = await admin.auth.admin.generateLink({
            type: 'recovery',
            email: cleanEmail,
          });
          const hashedToken = linkData?.properties?.hashed_token;
          setupPasswordUrl = hashedToken
            ? `${siteUrl}/recuperar-clave/?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`
            : null;
        }
      }
    }
  }

  // 1b. Course enrollment flow
  if (product?.category === 'curso' && userId) {
      const { data: course } = await admin
        .from('courses')
        .select('id')
        .or(`product_id.eq.${product.id},slug.eq.${product.slug}`)
        .maybeSingle();

      if (course?.id) {
        const { error: enrollErr } = await admin.from('enrollments').upsert(
          {
            user_id: userId,
            course_id: course.id,
            status: 'active',
            source: order.provider === 'paypal' ? 'paypal' : 'mercadopago',
          },
          { onConflict: 'user_id,course_id' }
        );
        if (!enrollErr) enrolled = true;
      }
  }

  // 2. Persistir userId y metadata de fulfillment en la orden ya acreditada
  const nextMetadata = {
    ...(order.metadata || {}),
    ...(params.extraMetadata || {}),
    fulfilled_at: new Date().toISOString(),
  };

  await admin
    .from('orders')
    .update({
      user_id: userId,
      metadata: nextMetadata,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id);

  // 2b. Increment coupon usage if order used one
  if (order.metadata?.coupon_id) {
    await incrementCouponUse(String(order.metadata.coupon_id));
  }

  // 2c. Save buyer in Mini CRM as 'cliente' and auto-sync to Mailrelay
  if (cleanEmail && product) {
    await upsertAndSyncContact({
      email: cleanEmail,
      fullName: customerName,
      source: `compra-${product.category}`,
      status: 'cliente',
      tags: [`compra-${product.category}`, product.slug],
      autoSyncMailrelay: true,
    }).catch(() => {});
  }

  // 3. Send transactional email via Resend
  let emailSent = false;
  if (cleanEmail && product) {
    if (product.category === 'curso') {
      const msg = buildCourseWelcomeEmail({
        customerName,
        productTitle: product.title,
        aulaUrl: `${siteUrl}/mi-aula/`,
        setupPasswordUrl,
      });
      const res = await sendEmail({ to: cleanEmail, ...msg });
      emailSent = res.sent;
    } else if (product.category === 'ebook') {
      const downloadLinks: Array<{ label: string; url: string }> = [];
      const rawPaths = String(product.ebook_storage_path || '')
        .split(',')
        .map((s: string) => s.trim())
        .filter(Boolean);

      for (const path of rawPaths) {
        const filename = path.split('/').pop() || `${product.slug}.pdf`;
        const { data: signed } = await admin.storage
          .from('ebooks-files')
          .createSignedUrl(path, 60 * 60 * 24 * 7, { download: filename }); // 7 days
        if (signed?.signedUrl) {
          downloadLinks.push({ label: filename, url: signed.signedUrl });
        }
      }

      const msg = buildEbookDeliveryEmail({
        customerName,
        productTitle: product.title,
        downloadLinks,
        accountUrl: `${siteUrl}/mi-cuenta/`,
        setupPasswordUrl,
      });
      const res = await sendEmail({ to: cleanEmail, ...msg });
      emailSent = res.sent;
    } else if (product.category === 'asesoria') {
      const msg = buildAsesoriaConfirmationEmail({
        customerName,
        productTitle: product.title,
        whatsappUrl: SITE_CONFIG.whatsappUrl,
      });
      const res = await sendEmail({ to: cleanEmail, ...msg });
      emailSent = res.sent;
    }
  }

  // 4. Optional admin sale notification
  const adminNotify = import.meta.env.ADMIN_NOTIFICATION_EMAIL?.trim();
  if (adminNotify && product) {
    await sendEmail({
      to: adminNotify,
      subject: `Nueva venta (${order.currency} ${order.amount}): ${product.title}`,
      html: `<p><strong>Producto:</strong> ${product.title}</p>
             <p><strong>Cliente:</strong> ${customerName || '-'} (${cleanEmail})</p>
             <p><strong>Pasarela:</strong> ${order.provider} · <strong>Monto:</strong> ${order.currency} ${order.amount}</p>
             <p><strong>ID Pago:</strong> ${params.providerPaymentId}</p>`,
    });
  }

  // 4b. Notificación instantánea por Telegram a admins autorizados
  if (product) {
    await notifyTelegramNewSale({
      productTitle: product.title,
      category: product.category,
      customerName,
      customerEmail: cleanEmail,
      currency: String(order.currency || 'ARS'),
      amount: Number(order.amount) || 0,
      provider: String(order.provider || 'mercadopago'),
      enrolled,
    }).catch(() => {});
  }

  return {
    alreadyPaid: false,
    orderId: order.id,
    category: product?.category,
    enrolled,
    emailSent,
  };
}
