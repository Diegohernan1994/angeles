import { createSupabaseAdminClient } from './supabase';

export type MetricsPeriod = '7d' | '30d' | '90d' | 'all';

export interface DailyPoint {
  date: string;
  label: string;
  visits: number;
  uniques: number;
}

export interface RankedItem {
  label: string;
  count: number;
  pct: number;
}

export interface ProductSalesItem {
  title: string;
  count: number;
  totalARS: number;
  totalUSD: number;
}

export interface AdminAnalyticsSnapshot {
  period: MetricsPeriod;
  periodLabel: string;
  traffic: {
    totalVisits: number;
    uniqueVisitors: number;
    checkoutVisits: number;
    daily: DailyPoint[];
    topPages: RankedItem[];
    topReferrers: RankedItem[];
    topCountries: RankedItem[];
    devices: RankedItem[];
  };
  sales: {
    paidCount: number;
    pendingCount: number;
    totalARS: number;
    totalUSD: number;
    avgTicketARS: number;
    avgTicketUSD: number;
    byProvider: {
      mercadopago: { count: number; totalARS: number };
      paypal: { count: number; totalUSD: number };
      manual: { count: number; totalARS: number; totalUSD: number };
    };
    topProducts: ProductSalesItem[];
    conversionRate: number;
  };
  students: {
    totalProfiles: number;
    newProfiles: number;
    totalEnrollments: number;
    newEnrollments: number;
  };
  crm: {
    totalContacts: number;
    newContacts: number;
    syncedMailrelay: number;
    pendingMailrelay: number;
  };
  coupons: {
    activeCount: number;
    activeList: { code: string; type: string; value: number; used: number; max: number | null }[];
  };
  tickets: {
    totalCount: number;
    openCount: number;
  };
}

export function normalizePeriod(raw?: string | null): MetricsPeriod {
  if (raw === '7d' || raw === '30d' || raw === '90d' || raw === 'all') return raw;
  return '30d';
}

function getPeriodCutoff(period: MetricsPeriod): { iso: string | null; days: number; label: string } {
  if (period === '7d') {
    return {
      iso: new Date(Date.now() - 7 * 86400_000).toISOString(),
      days: 7,
      label: 'Últimos 7 días',
    };
  }
  if (period === '30d') {
    return {
      iso: new Date(Date.now() - 30 * 86400_000).toISOString(),
      days: 30,
      label: 'Últimos 30 días',
    };
  }
  if (period === '90d') {
    return {
      iso: new Date(Date.now() - 90 * 86400_000).toISOString(),
      days: 90,
      label: 'Últimos 90 días',
    };
  }
  return { iso: null, days: 30, label: 'Histórico completo' };
}

function rankMap(map: Map<string, number>, total: number, limit = 8): RankedItem[] {
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({
      label,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    }));
}

export async function getAdminAnalyticsSnapshot(periodInput?: string | null): Promise<AdminAnalyticsSnapshot> {
  const period = normalizePeriod(periodInput);
  const { iso: cutoffIso, days, label: periodLabel } = getPeriodCutoff(period);
  const supabase = createSupabaseAdminClient();

  let visitsQuery = supabase
    .from('site_visits')
    .select('path, visitor_hash, referrer, utm_source, country, device, created_at')
    .order('created_at', { ascending: false })
    .limit(20000);
  if (cutoffIso) visitsQuery = visitsQuery.gte('created_at', cutoffIso);

  const [
    visitsRes,
    ordersRes,
    profilesRes,
    enrollmentsRes,
    contactsRes,
    couponsRes,
    ticketsRes,
    productsRes,
  ] = await Promise.all([
    visitsQuery,
    supabase
      .from('orders')
      .select('id, status, provider, currency, amount, product_id, created_at')
      .order('created_at', { ascending: false })
      .limit(5000),
    supabase.from('profiles').select('id, role, created_at').limit(5000),
    supabase.from('enrollments').select('id, status, created_at').limit(5000),
    supabase.from('contacts').select('id, mailrelay_synced, created_at').limit(5000),
    supabase
      .from('coupons')
      .select('code, discount_type, discount_value, used_count, max_uses, is_active, expires_at')
      .order('created_at', { ascending: false }),
    supabase.from('support_tickets').select('id, status, created_at').limit(1000),
    supabase.from('products').select('id, title'),
  ]);

  const visits = visitsRes.data || [];
  const allOrders = ordersRes.data || [];
  const allProfiles = profilesRes.data || [];
  const allEnrollments = enrollmentsRes.data || [];
  const allContacts = contactsRes.data || [];
  const allCoupons = couponsRes.data || [];
  const allTickets = ticketsRes.data || [];
  const productMap = new Map<string, string>(
    (productsRes.data || []).map((p: any) => [String(p.id), String(p.title || 'Producto')])
  );

  // --- Traffic ---
  const uniqueHashes = new Set<string>();
  const pageCounts = new Map<string, number>();
  const refCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  const deviceCounts = new Map<string, number>();
  const dayVisits = new Map<string, { visits: number; hashes: Set<string> }>();
  let checkoutVisits = 0;

  // Seed daily buckets for chart continuity
  const chartDays = Math.min(days, 30);
  for (let i = chartDays - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000);
    const key = d.toISOString().slice(0, 10);
    dayVisits.set(key, { visits: 0, hashes: new Set() });
  }

  for (const v of visits as any[]) {
    const hash = String(v.visitor_hash || '');
    if (hash) uniqueHashes.add(hash);

    const path = String(v.path || '/');
    pageCounts.set(path, (pageCounts.get(path) || 0) + 1);
    if (path.startsWith('/checkout')) checkoutVisits++;

    const src = v.utm_source ? `UTM: ${v.utm_source}` : String(v.referrer || 'Directo');
    if (src !== 'Interno') {
      refCounts.set(src, (refCounts.get(src) || 0) + 1);
    }

    const country = String(v.country || 'Desconocido');
    countryCounts.set(country, (countryCounts.get(country) || 0) + 1);

    const dev =
      v.device === 'mobile' ? 'Móvil' : v.device === 'tablet' ? 'Tablet' : 'Escritorio';
    deviceCounts.set(dev, (deviceCounts.get(dev) || 0) + 1);

    const dayKey = String(v.created_at || '').slice(0, 10);
    if (dayVisits.has(dayKey)) {
      const bucket = dayVisits.get(dayKey)!;
      bucket.visits++;
      if (hash) bucket.hashes.add(hash);
    }
  }

  const daily: DailyPoint[] = Array.from(dayVisits.entries()).map(([date, info]) => ({
    date,
    label: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
    visits: info.visits,
    uniques: info.hashes.size,
  }));

  const refTotal = Array.from(refCounts.values()).reduce((a, b) => a + b, 0);

  // --- Orders / Sales ---
  const inPeriod = (ts?: string | null) => !cutoffIso || (ts && ts >= cutoffIso);
  const periodOrders = allOrders.filter((o: any) => inPeriod(o.created_at));
  const paidOrders = periodOrders.filter((o: any) => o.status === 'paid');
  const pendingOrders = periodOrders.filter((o: any) => o.status === 'pending');

  let totalARS = 0;
  let totalUSD = 0;
  let arsCount = 0;
  let usdCount = 0;
  const byProvider = {
    mercadopago: { count: 0, totalARS: 0 },
    paypal: { count: 0, totalUSD: 0 },
    manual: { count: 0, totalARS: 0, totalUSD: 0 },
  };
  const prodSales = new Map<string, ProductSalesItem>();

  for (const o of paidOrders as any[]) {
    const amt = Number(o.amount) || 0;
    const cur = String(o.currency || 'ARS').toUpperCase();
    const prov = String(o.provider || 'manual').toLowerCase();

    if (cur === 'USD') {
      totalUSD += amt;
      usdCount++;
    } else {
      totalARS += amt;
      arsCount++;
    }

    if (prov === 'mercadopago') {
      byProvider.mercadopago.count++;
      byProvider.mercadopago.totalARS += amt;
    } else if (prov === 'paypal') {
      byProvider.paypal.count++;
      byProvider.paypal.totalUSD += amt;
    } else {
      byProvider.manual.count++;
      if (cur === 'USD') byProvider.manual.totalUSD += amt;
      else byProvider.manual.totalARS += amt;
    }

    const title = productMap.get(String(o.product_id || '')) || 'Producto / Migrado';
    const curProd = prodSales.get(title) || { title, count: 0, totalARS: 0, totalUSD: 0 };
    curProd.count++;
    if (cur === 'USD') curProd.totalUSD += amt;
    else curProd.totalARS += amt;
    prodSales.set(title, curProd);
  }

  const topProducts = Array.from(prodSales.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const conversionRate =
    checkoutVisits > 0
      ? Number(((paidOrders.length / checkoutVisits) * 100).toFixed(1))
      : visits.length > 0
      ? Number(((paidOrders.length / visits.length) * 100).toFixed(2))
      : 0;

  // --- Students & CRM ---
  const studentProfiles = allProfiles.filter((p: any) => p.role !== 'admin');
  const newProfiles = studentProfiles.filter((p: any) => inPeriod(p.created_at)).length;
  const activeEnrollments = allEnrollments.filter((e: any) => e.status === 'active');
  const newEnrollments = activeEnrollments.filter((e: any) => inPeriod(e.created_at)).length;

  const newContacts = allContacts.filter((c: any) => inPeriod(c.created_at)).length;
  const syncedMailrelay = allContacts.filter((c: any) => Boolean(c.mailrelay_synced)).length;

  // --- Coupons ---
  const nowIso = new Date().toISOString();
  const activeCoupons = allCoupons
    .filter((c: any) => c.is_active && (!c.expires_at || c.expires_at > nowIso))
    .map((c: any) => ({
      code: String(c.code),
      type: String(c.discount_type),
      value: Number(c.discount_value) || 0,
      used: Number(c.used_count) || 0,
      max: c.max_uses != null ? Number(c.max_uses) : null,
    }));

  // --- Tickets ---
  const openTickets = allTickets.filter((t: any) => t.status !== 'resolved' && t.status !== 'closed').length;

  return {
    period,
    periodLabel,
    traffic: {
      totalVisits: visits.length,
      uniqueVisitors: uniqueHashes.size,
      checkoutVisits,
      daily,
      topPages: rankMap(pageCounts, visits.length, 10),
      topReferrers: rankMap(refCounts, refTotal, 8),
      topCountries: rankMap(countryCounts, visits.length, 8),
      devices: rankMap(deviceCounts, visits.length, 4),
    },
    sales: {
      paidCount: paidOrders.length,
      pendingCount: pendingOrders.length,
      totalARS,
      totalUSD,
      avgTicketARS: arsCount > 0 ? Math.round(totalARS / arsCount) : 0,
      avgTicketUSD: usdCount > 0 ? Math.round(totalUSD / usdCount) : 0,
      byProvider,
      topProducts,
      conversionRate,
    },
    students: {
      totalProfiles: studentProfiles.length,
      newProfiles,
      totalEnrollments: activeEnrollments.length,
      newEnrollments,
    },
    crm: {
      totalContacts: allContacts.length,
      newContacts,
      syncedMailrelay,
      pendingMailrelay: Math.max(0, allContacts.length - syncedMailrelay),
    },
    coupons: {
      activeCount: activeCoupons.length,
      activeList: activeCoupons,
    },
    tickets: {
      totalCount: allTickets.length,
      openCount: openTickets,
    },
  };
}
