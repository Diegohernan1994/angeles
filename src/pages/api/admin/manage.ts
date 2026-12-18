import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, getAuthenticatedProfile } from '../../../lib/supabase';

export const prerender = false;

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

    if (action === 'create_module') {
      const { courseId, title, sortOrder } = body;
      const { data, error } = await auth.supabase
        .from('modules')
        .insert({ course_id: courseId, title, sort_order: Number(sortOrder || 0) })
        .select()
        .single();
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true, data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'create_lesson') {
      const { courseId, moduleId, title, youtubeUrl, pdfStoragePath, durationMinutes, sortOrder } = body;
      const { data, error } = await auth.supabase
        .from('lessons')
        .insert({
          course_id: courseId,
          module_id: moduleId,
          title,
          youtube_url: youtubeUrl || null,
          pdf_storage_path: pdfStoragePath || null,
          duration_minutes: Number(durationMinutes || 0),
          sort_order: Number(sortOrder || 0),
        })
        .select()
        .single();
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true, data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'enroll_student') {
      const { email, courseId } = body;
      const cleanEmail = String(email || '').trim().toLowerCase();
      const admin = createSupabaseAdminClient();

      const { data: profile } = await admin
        .from('profiles')
        .select('id')
        .eq('email', cleanEmail)
        .single();

      if (!profile) {
        return new Response(
          JSON.stringify({ error: 'No existe un usuario registrado con ese email todavía.' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const { error } = await admin.from('enrollments').upsert(
        {
          user_id: profile.id,
          course_id: courseId,
          status: 'active',
          source: 'manual',
        },
        { onConflict: 'user_id,course_id' }
      );
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'revoke_enrollment') {
      const { enrollmentId } = body;
      const { error } = await auth.supabase
        .from('enrollments')
        .update({ status: 'revoked' })
        .eq('id', enrollmentId);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'update_price') {
      const { productId, priceArs, priceUsd } = body;
      const { error } = await auth.supabase
        .from('products')
        .update({
          price_ars: Number(priceArs),
          price_usd: Number(priceUsd),
          updated_at: new Date().toISOString(),
        })
        .eq('id', productId);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'create_coupon') {
      const code = String(body?.code || '').trim().toUpperCase().replace(/\s+/g, '');
      const discountPercent = Number(body?.discountPercent || 0);
      const appliesTo = ['all', 'curso', 'ebook', 'asesoria'].includes(body?.appliesTo)
        ? body.appliesTo
        : 'all';
      const description = String(body?.description || '').trim();
      const validUntil = body?.validUntil ? new Date(`${body.validUntil}T23:59:59Z`).toISOString() : null;
      const isPublic = body?.isPublic === 'on' || body?.isPublic === true || body?.isPublic === 'true';

      if (!code || discountPercent < 1 || discountPercent > 90) {
        return new Response(
          JSON.stringify({ error: 'Ingresá un código y un descuento entre 1% y 90%.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const { error } = await auth.supabase.from('coupons').insert({
        code,
        discount_percent: discountPercent,
        applies_to: appliesTo,
        description,
        valid_until: validUntil,
        is_public: isPublic,
        is_active: true,
      });
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'toggle_coupon') {
      const { couponId, isActive } = body;
      const { error } = await auth.supabase
        .from('coupons')
        .update({ is_active: Boolean(isActive) })
        .eq('id', couponId);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'delete_coupon') {
      const { couponId } = body;
      const { error } = await auth.supabase.from('coupons').delete().eq('id', couponId);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Acción no reconocida.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Error en operación admin.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
