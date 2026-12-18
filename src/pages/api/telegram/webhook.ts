import type { APIRoute } from 'astro';
import { createSupabaseAdminClient, isSupabaseConfigured } from '../../../lib/supabase';
import { getAdminAnalyticsSnapshot, type MetricsPeriod } from '../../../lib/admin-metrics';
import { logSystemError } from '../../../lib/logger';
import {
  answerTelegramCallback,
  editTelegramMessage,
  escapeTgHtml,
  getTelegramAdminChatIds,
  isAuthorizedTelegramChat,
  sendTelegramMessage,
  verifyTelegramSecretHeader,
} from '../../../lib/telegram';

export const prerender = false;

function norm(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const fmtARS = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`;
const fmtUSD = (n: number) => `US$ ${Math.round(n).toLocaleString('en-US')}`;

function parseSpanishNumber(raw: string): number | null {
  let clean = raw.toLowerCase().trim();
  const hasMil = /\bmil\b/.test(clean);
  clean = clean.replace(/\bmil\b/g, '').trim();
  // Quitar puntos de miles (ej: 150.000 -> 150000) y comas
  clean = clean.replace(/\./g, '').replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const val = Number(clean);
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(hasMil && val < 1000 ? val * 1000 : val);
}

function findBestProduct(text: string, products: any[]): any | null {
  const q = norm(text);
  // Sinónimos rápidos comunes cuando se dicta por voz
  const aliasMap: Array<{ re: RegExp; slugHint: string }> = [
    { re: /radiestesia/, slugHint: 'radiestesia' },
    { re: /terapia/, slugHint: 'terapia-para-tu-casa' },
    { re: /asesoria|hablemos/, slugHint: 'asesoria-personalizada' },
    { re: /asincronic|iniciacion/, slugHint: 'curso-asincronico' },
    { re: /\bsincronic|edicion\s*2/, slugHint: 'sincronico' },
    { re: /coleccion\s*completa|los\s*4\s*e-?books?|todos\s*los\s*e-?books?/, slugHint: 'coleccion-completa' },
    { re: /vibran/, slugHint: 'plantas-que-vibran' },
    { re: /cuidado\s*inteligente/, slugHint: 'cuidado-inteligente' },
    { re: /potencian/, slugHint: 'plantas-que-se-potencian' },
    { re: /rituales|activacion/, slugHint: 'rituales-de-activacion' },
  ];

  for (const a of aliasMap) {
    if (a.re.test(q)) {
      const hit = products.find((p) => norm(p.slug).includes(a.slugHint) || norm(p.title).includes(a.slugHint));
      if (hit) return hit;
    }
  }

  // Coincidencia por puntaje de palabras clave
  let best: any = null;
  let bestScore = 0;
  for (const p of products) {
    const tokens = norm(`${p.title} ${p.slug}`)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4 && !['curso', 'ebook', 'para', 'casa'].includes(t));
    let score = 0;
    for (const t of tokens) {
      if (q.includes(t)) score += t.length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore >= 5 ? best : null;
}

async function createPendingAction(params: {
  chatId: string;
  actionType: string;
  payload: Record<string, any>;
  summary: string;
}) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('telegram_pending_actions')
    .insert({
      chat_id: params.chatId,
      action_type: params.actionType,
      payload: params.payload,
      summary: params.summary,
    })
    .select('id')
    .single();
  if (error || !data?.id) throw new Error('No se pudo registrar la confirmación.');
  return data.id as string;
}

async function executePendingAction(action: any): Promise<string> {
  const admin = createSupabaseAdminClient();
  const p = action.payload || {};

  if (action.action_type === 'update_price') {
    const updates: Record<string, any> = {};
    if (p.price_ars != null) updates.price_ars = Number(p.price_ars);
    if (p.price_usd != null) updates.price_usd = Number(p.price_usd);

    const { error } = await admin.from('products').update(updates).eq('id', p.product_id);
    if (error) throw new Error(error.message);

    return (
      `✅ <b>¡Precio actualizado en vivo!</b>\n` +
      `📦 ${escapeTgHtml(p.product_title)}\n` +
      (p.price_ars != null ? `• ARS: <b>${fmtARS(p.price_ars)}</b>\n` : '') +
      (p.price_usd != null ? `• USD: <b>${fmtUSD(p.price_usd)}</b>\n` : '')
    );
  }

  if (action.action_type === 'update_title') {
    const newTitle = String(p.new_title || '').trim();
    const { error } = await admin.from('products').update({ title: newTitle }).eq('id', p.product_id);
    if (error) throw new Error(error.message);

    // Si el producto corresponde a un curso, también actualizamos el título en Mi Aula
    await admin.from('courses').update({ title: newTitle }).eq('product_id', p.product_id);

    return (
      `✅ <b>¡Nombre actualizado en vivo!</b>\n` +
      `• Antes: ${escapeTgHtml(p.old_title)}\n` +
      `• Ahora: <b>${escapeTgHtml(newTitle)}</b>`
    );
  }

  if (action.action_type === 'create_coupon') {
    const { error } = await admin.from('coupons').insert({
      code: String(p.code).toUpperCase(),
      discount_type: 'percent',
      discount_value: Number(p.percent),
      discount_percent: Number(p.percent),
      applies_to: 'all',
      is_active: true,
    });
    if (error) throw new Error(error.message);

    return (
      `✅ <b>¡Cupón creado y activo!</b>\n` +
      `🎟️ Código: <code>${escapeTgHtml(p.code)}</code> (${p.percent}% OFF en toda la tienda)`
    );
  }

  throw new Error('Tipo de acción no soportado.');
}

function getHelpText(): string {
  return (
    `🌿 <b>Asistente Admin de Ángeles Achilles</b>\n\n` +
    `Podés escribirme o dictarme con el micrófono del teclado como en un chat normal:\n\n` +
    `📊 <b>Consultas en vivo:</b>\n` +
    `• <code>/resumen</code> (o <i>"¿Cuánto vendimos este mes / esta semana / histórico?"</i>)\n` +
    `• <code>/productos</code> (lista de cursos, asesorías y e-books con precios)\n` +
    `• <code>/cupones</code> (cupones activos hoy)\n\n` +
    `✏️ <b>Cambios rápidos (siempre pide confirmación antes):</b>\n` +
    `• <i>"Cambiá el precio de Radiestesia a 150000 pesos y 150 dólares"</i>\n` +
    `• <i>"Poné el ebook plantas que vibran a 9500 pesos"</i>\n` +
    `• <i>"Cambiá el nombre de Radiestesia a Curso Radiestesia Nivel 1"</i>\n` +
    `• <i>"Creá el cupón VERANO15 de 15%"</i>`
  );
}

export const POST: APIRoute = async ({ request }) => {
  const okHeaders = { 'Content-Type': 'application/json' };

  if (!verifyTelegramSecretHeader(request.headers.get('x-telegram-bot-api-secret-token'))) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: okHeaders });
  }

  if (!isSupabaseConfigured()) {
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
  }

  try {
    const update = await request.json().catch(() => null);
    if (!update) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });

    // 1. Botones inline (Confirmar / Cancelar)
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = String(cb.message?.chat?.id || cb.from?.id || '');
      const messageId = cb.message?.message_id;

      if (!isAuthorizedTelegramChat(chatId)) {
        await answerTelegramCallback(cb.id, 'Sin autorización.');
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      const [verb, actionId] = String(cb.data || '').split(':');
      if (!actionId || (verb !== 'confirm' && verb !== 'cancel')) {
        await answerTelegramCallback(cb.id);
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      const admin = createSupabaseAdminClient();
      const { data: action } = await admin
        .from('telegram_pending_actions')
        .select('*')
        .eq('id', actionId)
        .eq('chat_id', chatId)
        .maybeSingle();

      if (!action || action.executed_at) {
        await answerTelegramCallback(cb.id, 'Esta solicitud ya fue procesada.');
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      if (new Date(action.expires_at).getTime() < Date.now()) {
        await answerTelegramCallback(cb.id, 'La solicitud venció (10 min).');
        if (messageId) await editTelegramMessage(chatId, messageId, `⏱️ Solicitud vencida. Volvé a escribirla si querés aplicarla.`);
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      // Claim atómico para evitar doble toque
      const { data: claimed } = await admin
        .from('telegram_pending_actions')
        .update({ executed_at: new Date().toISOString() })
        .eq('id', actionId)
        .is('executed_at', null)
        .select('*')
        .maybeSingle();

      if (!claimed) {
        await answerTelegramCallback(cb.id, 'Ya procesada.');
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      if (verb === 'cancel') {
        await answerTelegramCallback(cb.id, 'Cancelado');
        if (messageId) await editTelegramMessage(chatId, messageId, `❌ Cambio cancelado. No se modificó nada.`);
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      try {
        const resultHtml = await executePendingAction(claimed);
        await answerTelegramCallback(cb.id, '¡Aplicado!');
        if (messageId) await editTelegramMessage(chatId, messageId, resultHtml);
      } catch (err: any) {
        await answerTelegramCallback(cb.id, 'Error al aplicar');
        if (messageId) {
          await editTelegramMessage(
            chatId,
            messageId,
            `⚠️ No se pudo aplicar el cambio: ${escapeTgHtml(err?.message || 'error interno')}`
          );
        }
      }

      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // 2. Mensajes de texto / dictado
    const message = update.message;
    if (!message?.chat?.id) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    const chatId = String(message.chat.id);
    const text = String(message.text || '').trim();

    // Comando /miid útil para obtener el Chat ID durante la configuración inicial
    if (text.toLowerCase() === '/miid') {
      const configuredIds = getTelegramAdminChatIds();
      if (configuredIds.length === 0 || isAuthorizedTelegramChat(chatId)) {
        await sendTelegramMessage(
          chatId,
          `🪪 Tu <b>Chat ID</b> de Telegram es:\n<code>${escapeTgHtml(chatId)}</code>\n\nPegalo en <code>TELEGRAM_ADMIN_CHAT_IDS</code> en Cloudflare Pages.`
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // Lista blanca estricta: ignorar por completo a cualquier desconocido
    if (!isAuthorizedTelegramChat(chatId)) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    if (!text) {
      await sendTelegramMessage(
        chatId,
        `Podés escribirme o usar el <b>micrófono del teclado</b> del celular para dictarme qué querés consultar o cambiar. Escribí /ayuda para ver ejemplos.`
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    const q = norm(text);

    // /start o /ayuda
    if (/^\/(start|ayuda|help)\b/.test(q) || /^(hola|ayuda|menu)$/.test(q)) {
      await sendTelegramMessage(chatId, getHelpText());
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // /resumen o consultas de ventas / visitas / alumnos
    if (/^\/resumen\b|resumen|cuanto vend|factur|visitas|trafico|inscript|alumnos/.test(q)) {
      const period: MetricsPeriod = /histor|total|siempre/.test(q)
        ? 'all'
        : /90|trimestre/.test(q)
          ? '90d'
          : /semana|7 dia|hoy/.test(q)
            ? '7d'
            : '30d';
      const snap = await getAdminAnalyticsSnapshot(period);
      const reply =
        `📊 <b>Resumen en vivo (${snap.periodLabel})</b>\n\n` +
        `👁️ <b>Tráfico:</b> ${snap.traffic.totalVisits} visitas (${snap.traffic.uniqueVisitors} únicas)\n` +
        `💰 <b>Facturación ARS:</b> ${fmtARS(snap.sales.totalARS)}\n` +
        `🌎 <b>Facturación USD:</b> ${fmtUSD(snap.sales.totalUSD)}\n` +
        `🛒 <b>Ventas pagadas:</b> ${snap.sales.paidCount} (${snap.sales.pendingCount} pend.)\n` +
        `🎓 <b>Matrículas nuevas:</b> +${snap.students.newEnrollments} (total: ${snap.students.totalEnrollments})\n` +
        `📇 <b>Mini CRM:</b> ${snap.crm.totalContacts} contactos (${snap.crm.pendingMailrelay} pend. Mailrelay)\n` +
        `🎟️ <b>Cupones activos:</b> ${snap.coupons.activeCount} · 🛠️ <b>Tickets abiertos:</b> ${snap.tickets.openCount}`;
      await sendTelegramMessage(chatId, reply);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    const admin = createSupabaseAdminClient();

    // /productos o lista de precios
    if (/^\/productos\b|lista de precios|ver productos|que productos|ver precios/.test(q)) {
      const { data: products } = await admin
        .from('products')
        .select('title, category, price_ars, price_usd')
        .eq('is_active', true)
        .order('category', { ascending: true });
      const lines = (products || []).map(
        (p: any) => `• <b>${escapeTgHtml(p.title)}</b>\n  ${fmtARS(p.price_ars)} · ${fmtUSD(p.price_usd)}`
      );
      await sendTelegramMessage(chatId, `📦 <b>Productos y precios actuales:</b>\n\n${lines.join('\n\n')}`);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // /cupones
    if (/^\/cupones\b|ver cupones|cupones activos/.test(q)) {
      const snap = await getAdminAnalyticsSnapshot('30d');
      const list =
        snap.coupons.activeList.length > 0
          ? snap.coupons.activeList
              .map((c) => `• <code>${escapeTgHtml(c.code)}</code> — ${c.value}% OFF (${c.used} usos)`)
              .join('\n')
          : 'No hay cupones activos en este momento.';
      await sendTelegramMessage(chatId, `🎟️ <b>Cupones activos:</b>\n\n${list}`);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // Crear cupón: "creá el cupón VERANO15 de 15%"
    if (/cupon/.test(q) && /crea|nuevo|agrega|arma/.test(q)) {
      const codeMatch = text.match(/cup[oó]n\s+([a-zA-Z0-9_-]{3,24})/i);
      const pctMatch = text.match(/(\d{1,2})\s*%/);
      if (codeMatch && pctMatch) {
        const code = codeMatch[1].toUpperCase();
        const percent = Number(pctMatch[1]);
        if (percent >= 1 && percent <= 90) {
          const summary = `Crear cupón ${code} (${percent}% OFF)`;
          const actionId = await createPendingAction({
            chatId,
            actionType: 'create_coupon',
            payload: { code, percent },
            summary,
          });
          await sendTelegramMessage(
            chatId,
            `🎟️ <b>¿Confirmás crear este cupón?</b>\n\n• Código: <code>${escapeTgHtml(code)}</code>\n• Descuento: <b>${percent}% OFF</b> (toda la tienda)`,
            {
              replyMarkup: {
                inline_keyboard: [
                  [
                    { text: '✅ Confirmar', callback_data: `confirm:${actionId}` },
                    { text: '❌ Cancelar', callback_data: `cancel:${actionId}` },
                  ],
                ],
              },
            }
          );
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
        }
      }
      await sendTelegramMessage(
        chatId,
        `Para crear un cupón decime el código y el porcentaje, por ejemplo:\n<i>"Creá el cupón OTONO15 de 15%"</i>`
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // Cambiar nombre de producto/curso
    if (/cambia.*nombre|renombra|ponele.*nombre|cambiar el titulo|cambia el titulo/.test(q)) {
      const { data: products } = await admin
        .from('products')
        .select('id, slug, title, price_ars, price_usd')
        .eq('is_active', true);

      const splitMatch = text.match(/(?:nombre|t[ií]tulo)\s+(?:de|del|a)\s+(.+?)\s+(?:a|por)\s+["“]?([^"”]+)["”]?$/i);
      const targetProd = findBestProduct(splitMatch ? splitMatch[1] : text, products || []);
      const newTitle = splitMatch ? splitMatch[2].trim() : '';

      if (targetProd && newTitle.length >= 3) {
        const actionId = await createPendingAction({
          chatId,
          actionType: 'update_title',
          payload: {
            product_id: targetProd.id,
            old_title: targetProd.title,
            new_title: newTitle,
          },
          summary: `Cambiar nombre de ${targetProd.title} a ${newTitle}`,
        });
        await sendTelegramMessage(
          chatId,
          `✏️ <b>¿Confirmás este cambio de nombre?</b>\n\n• Antes: ${escapeTgHtml(targetProd.title)}\n• Ahora: <b>${escapeTgHtml(newTitle)}</b>`,
          {
            replyMarkup: {
              inline_keyboard: [
                [
                  { text: '✅ Confirmar cambio', callback_data: `confirm:${actionId}` },
                  { text: '❌ Cancelar', callback_data: `cancel:${actionId}` },
                ],
              ],
            },
          }
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      await sendTelegramMessage(
        chatId,
        `No pude identificar bien el producto o el nuevo nombre. Probá así:\n<i>"Cambiá el nombre de Radiestesia a Curso de Radiestesia Nivel 1"</i>`
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    // Cambiar precio (ARS y/o USD) en lenguaje natural — con memoria del último producto usado
    if (/precio|pesos|ars|dolar|usd|pone|ponelo|subi|baja|cambia|actualiza|vuelv|volv|dejalo|regresa|ajust/.test(q) && /\d/.test(q)) {
      const { data: products } = await admin
        .from('products')
        .select('id, slug, title, price_ars, price_usd')
        .eq('is_active', true);

      let targetProd = findBestProduct(text, products || []);
      let usedMemory = false;

      // Si no nombró el producto (ej: "vuelve a 290 mil", "ponelo en 150 dólares"), usamos el último editado en este chat
      if (!targetProd) {
        const { data: lastAction } = await admin
          .from('telegram_pending_actions')
          .select('payload')
          .eq('chat_id', chatId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        const lastProdId = lastAction?.payload?.product_id;
        if (lastProdId) {
          targetProd = (products || []).find((p: any) => p.id === lastProdId) || null;
          usedMemory = Boolean(targetProd);
        }
      }

      if (!targetProd) {
        await sendTelegramMessage(
          chatId,
          `No identifiqué a qué curso o e-book te referís. Escribí /productos para ver los nombres exactos y probá de nuevo (ej: <i>"Poné el precio de Radiestesia a 150000 pesos y 150 dólares"</i>).`
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      const arsMatch = q.match(/(\d[\d.,]*(?:\s*mil)?)\s*(?:pesos|ars|\$)/i);
      const usdMatch = q.match(/(\d[\d.,]*(?:\s*mil)?)\s*(?:dolares|dolar|usd|us\$)/i);

      let newArs = arsMatch ? parseSpanishNumber(arsMatch[1]) : null;
      let newUsd = usdMatch ? parseSpanishNumber(usdMatch[1]) : null;

      // Si dijo solo un número sin aclarar moneda (ej: "vuelve a 290 mil"), inferimos por magnitud
      if (newArs == null && newUsd == null) {
        const genericMatch = q.match(/(?:a|en)\s+(\d[\d.,]*(?:\s*mil)?)/i);
        if (genericMatch) {
          const val = parseSpanishNumber(genericMatch[1]);
          if (val != null) {
            if (val >= 1000) newArs = val;
            else newUsd = val;
          }
        }
      }

      if (newArs == null && newUsd == null) {
        await sendTelegramMessage(
          chatId,
          `Encontré <b>${escapeTgHtml(targetProd.title)}</b>, pero no pude leer el monto. Ejemplo:\n<i>"Cambiá el precio de Radiestesia a 150000 pesos y 150 dólares"</i>`
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
      }

      const actionId = await createPendingAction({
        chatId,
        actionType: 'update_price',
        payload: {
          product_id: targetProd.id,
          product_title: targetProd.title,
          price_ars: newArs,
          price_usd: newUsd,
        },
        summary: `Actualizar precio de ${targetProd.title}`,
      });

      const lines = [
        `📦 <b>Producto:</b> ${escapeTgHtml(targetProd.title)}${usedMemory ? ' <i>(último editado)</i>' : ''}`,
      ];
      if (newArs != null) lines.push(`• Precio ARS: ${fmtARS(targetProd.price_ars)} → <b>${fmtARS(newArs)}</b>`);
      if (newUsd != null) lines.push(`• Precio USD: ${fmtUSD(targetProd.price_usd)} → <b>${fmtUSD(newUsd)}</b>`);

      await sendTelegramMessage(
        chatId,
        `💰 <b>¿Confirmás este cambio de precio?</b>\n\n${lines.join('\n')}`,
        {
          replyMarkup: {
            inline_keyboard: [
              [
                { text: '✅ Confirmar cambio', callback_data: `confirm:${actionId}` },
                { text: '❌ Cancelar', callback_data: `cancel:${actionId}` },
              ],
            ],
          },
        }
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
    }

    await sendTelegramMessage(
      chatId,
      `No entendí ese pedido todavía. Escribí /ayuda para ver ejemplos de lo que podés consultarme o cambiar.`
    );
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
  } catch (err: any) {
    await logSystemError({
      source: 'telegram',
      route: '/api/telegram/webhook/',
      message: err?.message || 'Error inesperado procesando update de Telegram',
    });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: okHeaders });
  }
};
