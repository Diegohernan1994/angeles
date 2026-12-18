import { createSupabaseAdminClient, isSupabaseConfigured } from './supabase';

export interface ValidatedCoupon {
  id: string;
  code: string;
  description: string;
  discount_percent: number;
  applies_to: 'all' | 'curso' | 'ebook' | 'asesoria';
  valid_until: string | null;
}

export function applyPercentDiscount(amount: number, percent: number, decimals = 0): number {
  const factor = Math.max(0, 100 - percent) / 100;
  const raw = amount * factor;
  if (decimals === 0) return Math.max(1, Math.round(raw));
  return Math.max(1, Number(raw.toFixed(decimals)));
}

export async function validateCouponForProduct(
  rawCode: string,
  productCategory: string
): Promise<{ valid: true; coupon: ValidatedCoupon } | { valid: false; error: string }> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { valid: false, error: 'Ingresá un código de cupón.' };
  if (!isSupabaseConfigured() || !import.meta.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { valid: false, error: 'Cupones no disponibles en modo local.' };
  }

  const admin = createSupabaseAdminClient();
  const { data: coupon, error } = await admin
    .from('coupons')
    .select('id, code, description, discount_percent, applies_to, is_active, valid_until, max_uses, uses_count')
    .eq('code', code)
    .maybeSingle();

  if (error || !coupon || !coupon.is_active) {
    return { valid: false, error: 'El cupón no existe o no está activo.' };
  }

  if (coupon.valid_until && new Date(coupon.valid_until).getTime() < Date.now()) {
    return { valid: false, error: 'Este cupón ya venció.' };
  }

  if (coupon.max_uses !== null && coupon.uses_count >= coupon.max_uses) {
    return { valid: false, error: 'Este cupón alcanzó su límite máximo de usos.' };
  }

  if (coupon.applies_to !== 'all' && coupon.applies_to !== productCategory) {
    const labelMap: Record<string, string> = {
      curso: 'cursos',
      ebook: 'e-books',
      asesoria: 'asesorías 1:1',
    };
    return {
      valid: false,
      error: `Este cupón aplica solo a ${labelMap[coupon.applies_to] || coupon.applies_to}.`,
    };
  }

  return {
    valid: true,
    coupon: {
      id: coupon.id,
      code: coupon.code,
      description: coupon.description,
      discount_percent: coupon.discount_percent,
      applies_to: coupon.applies_to,
      valid_until: coupon.valid_until,
    },
  };
}

export async function incrementCouponUse(couponId: string): Promise<void> {
  if (!couponId || !isSupabaseConfigured() || !import.meta.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin
      .from('coupons')
      .select('uses_count')
      .eq('id', couponId)
      .maybeSingle();
    if (data) {
      await admin
        .from('coupons')
        .update({ uses_count: Number(data.uses_count || 0) + 1 })
        .eq('id', couponId);
    }
  } catch {
    // Non-blocking
  }
}
