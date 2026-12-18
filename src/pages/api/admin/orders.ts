import type { APIRoute } from 'astro';
import { getAuthenticatedProfile } from '../../../lib/supabase';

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

  const { data: orders, error } = await auth.supabase
    .from('orders')
    .select('id, created_at, customer_name, customer_email, provider, provider_payment_id, currency, amount, status, products(title, category)')
    .order('created_at', { ascending: false })
    .limit(5000);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (url.searchParams.get('format') === 'csv') {
    const header = ['Fecha', 'Referencia', 'Cliente', 'Email', 'Producto', 'Categoria', 'Pasarela', 'Moneda', 'Monto', 'Estado'];
    const rows = (orders || []).map((o: any) => [
      new Date(o.created_at).toISOString().slice(0, 10),
      o.provider_payment_id || o.id.slice(0, 8),
      o.customer_name || '',
      o.customer_email || '',
      o.products?.title || '',
      o.products?.category || '',
      o.provider,
      o.currency,
      o.amount,
      o.status,
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="facturacion-angeles-achilles.csv"',
        'Cache-Control': 'no-store',
      },
    });
  }

  return new Response(JSON.stringify({ orders: orders || [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};
