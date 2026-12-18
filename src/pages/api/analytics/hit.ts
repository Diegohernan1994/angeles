import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, isSupabaseConfigured } from '../../../lib/supabase';

export const prerender = false;

const BOT_REGEX =
  /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|lighthouse|pagespeed|headlesschrome|curl|wget|python-requests|uptime|pingdom|monitor/i;

function detectDevice(ua: string): 'mobile' | 'tablet' | 'desktop' {
  const lower = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(lower)) return 'tablet';
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(lower)) return 'mobile';
  return 'desktop';
}

function normalizeReferrer(raw: string, currentHost: string): string {
  if (!raw) return 'Directo';
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (!host || host === currentHost.replace(/^www\./i, '').toLowerCase()) return 'Interno';
    if (host.includes('instagram.com') || host === 'l.instagram.com') return 'Instagram';
    if (host.includes('facebook.com') || host.includes('fb.com') || host === 'lm.facebook.com') return 'Facebook';
    if (host.includes('google.')) return 'Google';
    if (host.includes('youtube.com') || host === 'youtu.be') return 'YouTube';
    if (host.includes('whatsapp.com') || host === 'wa.me') return 'WhatsApp';
    return host.slice(0, 80);
  } catch {
    return 'Directo';
  }
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24);
}

export const POST: APIRoute = async ({ request }) => {
  if (!isSupabaseConfigured()) {
    return new Response(null, { status: 204 });
  }

  try {
    const ua = request.headers.get('user-agent') || '';
    if (!ua || BOT_REGEX.test(ua)) {
      return new Response(null, { status: 204 });
    }

    const body = await request.json().catch(() => ({}));
    const rawPath = String(body.path || '/').trim();
    const path = (rawPath.startsWith('/') ? rawPath : `/${rawPath}`).slice(0, 180);

    if (path.startsWith('/admin') || path.startsWith('/api')) {
      return new Response(null, { status: 204 });
    }

    const ip =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      '0.0.0.0';
    const country = (request.headers.get('cf-ipcountry') || '').toUpperCase().slice(0, 8);
    const dayBucket = new Date().toISOString().slice(0, 10);
    const visitorHash = await sha256Hex(`${dayBucket}|${ip}|${ua}`);

    const host = new URL(request.url).hostname;
    const referrer = normalizeReferrer(String(body.referrer || ''), host);
    const device = detectDevice(ua);

    const supabase = createSupabaseAdminClient();
    await supabase.from('site_visits').insert({
      path,
      visitor_hash: visitorHash,
      referrer,
      utm_source: String(body.utm_source || '').trim().slice(0, 80),
      utm_medium: String(body.utm_medium || '').trim().slice(0, 80),
      utm_campaign: String(body.utm_campaign || '').trim().slice(0, 120),
      country,
      device,
    });
  } catch {
    // Nunca romper experiencia del visitante si falla telemetría
  }

  return new Response(null, { status: 204 });
};
