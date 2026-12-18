import { getAdminAnalyticsSnapshot, type AdminAnalyticsSnapshot, type MetricsPeriod } from './admin-metrics';

export interface AdminAssistantAction {
  label: string;
  href: string;
}

export interface AdminAssistantResult {
  reply: string;
  actions: AdminAssistantAction[];
  mode: 'gemini' | 'live-metrics';
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function detectPeriodFromMessage(q: string): MetricsPeriod {
  if (/histor|total|siempre|todo el tiempo|desde el inicio/.test(q)) return 'all';
  if (/90 dia|trimestre|3 mes|tres mes/.test(q)) return '90d';
  if (/hoy|semana|7 dia|siete dia|ultimos dias/.test(q)) return '7d';
  return '30d';
}

const fmtARS = (v: number) => `$ ${Math.round(v).toLocaleString('es-AR')}`;
const fmtUSD = (v: number) => `US$ ${Math.round(v).toLocaleString('en-US')}`;

function buildDeterministicAdminReply(message: string, snap: AdminAnalyticsSnapshot): AdminAssistantResult {
  const q = normalize(message);

  // 1. Resumen ejecutivo general
  if (/resumen|panorama|estado general|como vamos|dashboard|kpi/.test(q)) {
    const topProd = snap.sales.topProducts[0]
      ? `Producto líder: ${snap.sales.topProducts[0].title} (${snap.sales.topProducts[0].count} ventas).`
      : 'Sin ventas pagadas en este período.';
    return {
      mode: 'live-metrics',
      reply:
        `Resumen en vivo (${snap.periodLabel}):\n` +
        `• Tráfico: ${snap.traffic.totalVisits} visitas totales (${snap.traffic.uniqueVisitors} visitantes únicos) · ${snap.traffic.checkoutVisits} entradas a Checkout.\n` +
        `• Facturación: ${fmtARS(snap.sales.totalARS)} ARS y ${fmtUSD(snap.sales.totalUSD)} USD (${snap.sales.paidCount} ventas pagas, ${snap.sales.pendingCount} pendientes).\n` +
        `• ${topProd}\n` +
        `• Alumnos: +${snap.students.newEnrollments} matrículas nuevas (${snap.students.totalEnrollments} activas en total, ${snap.students.totalProfiles} cuentas).\n` +
        `• Mini CRM: ${snap.crm.totalContacts} contactos totales (${snap.crm.pendingMailrelay} pendientes de enviar a Mailrelay).\n` +
        `• Cupones activos: ${snap.coupons.activeCount} · Tickets técnicos abiertos: ${snap.tickets.openCount}.`,
      actions: [
        { label: 'Ver Analítica', href: `/admin/analitica/?p=${snap.period}` },
        { label: 'Ver Facturación', href: '/admin/facturacion/' },
        { label: 'Abrir CRM Contactos', href: '/admin/contactos/' },
      ],
    };
  }

  // 2. Ventas y facturación
  if (/venta|factur|ingreso|cobr|gana|plata|dinero|mercado pago|paypal|mas vendido|producto.*vend/.test(q)) {
    const topLines =
      snap.sales.topProducts.length > 0
        ? '\nMás vendidos:\n' +
          snap.sales.topProducts
            .slice(0, 5)
            .map((p) => `• ${p.title}: ${p.count} ventas (${p.totalARS ? fmtARS(p.totalARS) : ''}${p.totalARS && p.totalUSD ? ' + ' : ''}${p.totalUSD ? fmtUSD(p.totalUSD) : ''})`)
            .join('\n')
        : '\nTodavía no hay ventas pagadas en este período.';
    return {
      mode: 'live-metrics',
      reply:
        `Facturación en vivo (${snap.periodLabel}):\n` +
        `• Total cobrado ARS: ${fmtARS(snap.sales.totalARS)} (ticket prom. ${fmtARS(snap.sales.avgTicketARS)})\n` +
        `• Total cobrado USD: ${fmtUSD(snap.sales.totalUSD)} (ticket prom. ${fmtUSD(snap.sales.avgTicketUSD)})\n` +
        `• Ventas acreditadas: ${snap.sales.paidCount} (${snap.sales.pendingCount} pendientes)\n` +
        `• Por pasarela: Mercado Pago (${snap.sales.byProvider.mercadopago.count}), PayPal (${snap.sales.byProvider.paypal.count}), Manual/Migrado (${snap.sales.byProvider.manual.count}).` +
        topLines,
      actions: [
        { label: 'Abrir Facturación', href: '/admin/facturacion/' },
        { label: 'Exportar CSV ventas', href: '/api/admin/orders/?format=csv' },
      ],
    };
  }

  // 3. Visitas, tráfico y analítica
  if (/visita|trafico|analitica|pagina|pais|celular|movil|dispositivo|conversion|origen|instagram|google/.test(q)) {
    const topPages =
      snap.traffic.topPages.length > 0
        ? '\nPáginas más vistas:\n' +
          snap.traffic.topPages
            .slice(0, 5)
            .map((p) => `• ${p.label}: ${p.count} (${p.pct}%)`)
            .join('\n')
        : '\nTodavía no se registraron visitas en este período (el contador propio acaba de activarse).';
    const topRefs =
      snap.traffic.topReferrers.length > 0
        ? '\nOrígenes: ' +
          snap.traffic.topReferrers
            .slice(0, 4)
            .map((r) => `${r.label} (${r.count})`)
            .join(', ')
        : '';
    return {
      mode: 'live-metrics',
      reply:
        `Analítica web en vivo (${snap.periodLabel}):\n` +
        `• Visitas totales: ${snap.traffic.totalVisits}\n` +
        `• Visitantes únicos: ${snap.traffic.uniqueVisitors}\n` +
        `• Entradas a Checkout: ${snap.traffic.checkoutVisits} (tasa de conversión: ${snap.sales.conversionRate}%)` +
        topPages +
        topRefs,
      actions: [{ label: 'Abrir Panel de Analítica', href: `/admin/analitica/?p=${snap.period}` }],
    };
  }

  // 4. Alumnos e inscriptos
  if (/alumn|inscript|matricul|registrad|nuevo.*usuari|estudiante/.test(q)) {
    return {
      mode: 'live-metrics',
      reply:
        `Alumnos y matrículas (${snap.periodLabel}):\n` +
        `• Cuentas de alumnos totales: ${snap.students.totalProfiles} (+${snap.students.newProfiles} nuevas en el período)\n` +
        `• Matrículas activas totales: ${snap.students.totalEnrollments} (+${snap.students.newEnrollments} nuevas en el período)\n\n` +
        `Para matricular manualmente a alguien, entrá a /admin/ → Sección "1. Matricular alumno en un curso", elegí el email y el curso, y tocá MATRICULAR.`,
      actions: [
        { label: 'Ir a Matricular en /admin/', href: '/admin/' },
        { label: 'Ver Analítica', href: '/admin/analitica/' },
      ],
    };
  }

  // 5. Mini CRM, Contactos y Mailrelay
  if (/crm|contacto|mailrelay|lead|suscriptor|lista|campana|importar|exportar/.test(q)) {
    return {
      mode: 'live-metrics',
      reply:
        `Mini CRM y Mailrelay (en vivo):\n` +
        `• Contactos totales: ${snap.crm.totalContacts} (+${snap.crm.newContacts} en ${snap.periodLabel.toLowerCase()})\n` +
        `• Sincronizados con Mailrelay: ${snap.crm.syncedMailrelay}\n` +
        `• Pendientes de enviar a Mailrelay: ${snap.crm.pendingMailrelay}\n\n` +
        `Cómo usarlo:\n` +
        `1. En /admin/contactos/ podés cargar contactos de a uno o pegar listas completas en "Importación rápida".\n` +
        `2. Tocá "Enviar pendientes a Mailrelay" arriba a la derecha (o el botón "Mailrelay" de cada fila) para sincronizarlos directo.\n` +
        `3. Con "Exportar CSV" descargás la base completa para Excel o campañas.`,
      actions: [
        { label: 'Abrir CRM Contactos', href: '/admin/contactos/' },
        { label: 'Exportar CSV Contactos', href: '/api/admin/contacts/?format=csv' },
      ],
    };
  }

  // 6. Cupones de descuento
  if (/cupon|descuento|promo|codigo/.test(q)) {
    const listText =
      snap.coupons.activeList.length > 0
        ? snap.coupons.activeList
            .map(
              (c) =>
                `• ${c.code}: ${c.type === 'percent' ? `${c.value}% OFF` : `${fmtARS(c.value)} OFF`} (usado ${c.used}${c.max ? `/${c.max}` : ''} veces)`
            )
            .join('\n')
        : 'No hay cupones activos en este momento.';
    return {
      mode: 'live-metrics',
      reply:
        `Cupones activos hoy (${snap.coupons.activeCount}):\n${listText}\n\n` +
        `Para crear, pausar o borrar un cupón, entrá a /admin/ → Sección "6. Cupones de descuento". Apenas lo activás, tanto el Checkout como la mascota Sakura lo detectan automáticamente.`,
      actions: [{ label: 'Gestionar Cupones en /admin/', href: '/admin/' }],
    };
  }

  // 7. Tickets técnicos
  if (/ticket|soporte|reclamo|falla|error|captura/.test(q)) {
    return {
      mode: 'live-metrics',
      reply:
        `Tickets de soporte técnico:\n` +
        `• Abiertos actualmente: ${snap.tickets.openCount} (de ${snap.tickets.totalCount} históricos).\n` +
        `• Los alumnos los envían con captura desde /mi-cuenta/#soporte y llegan por correo automáticamente a ctapls2021@gmail.com.\n` +
        `• Las dudas de contenido de cursos o e-books se derivan al WhatsApp de Ángeles.`,
      actions: [{ label: 'Ver sección Soporte en /mi-cuenta/', href: '/mi-cuenta/#soporte' }],
    };
  }

  // 8. Guía de clases, videos, PDFs y precios
  if (/clase|modulo|video|youtube|pdf|precio|producto|curso|como subo|como edit|como camb/.test(q)) {
    return {
      mode: 'live-metrics',
      reply:
        `Guía rápida del Panel de Gestión (/admin/):\n` +
        `• Nueva clase (YouTube + PDF): Sección 3 → elegí Curso y Módulo, pegá el link de YouTube (no listado) y la ruta del PDF en el bucket privado course-materials.\n` +
        `• Nuevo módulo: Sección 2 → elegí el curso, título y orden.\n` +
        `• Cambiar precios ARS / USD: Sección 4 → editá el número y tocá GUARDAR (impacta al instante en la web y en el checkout).\n` +
        `• Matricular alumno manual: Sección 1 → email del alumno + curso.`,
      actions: [{ label: 'Ir al Panel de Gestión', href: '/admin/' }],
    };
  }

  // Fallback orientado a administración
  return {
    mode: 'live-metrics',
    reply:
      `Soy tu Asistente Interno de Gestión (solo visible para administradores). Puedo calcular datos reales en vivo y guiarte en todas las herramientas:\n` +
      `• "Resumen del mes" o "Resumen histórico"\n` +
      `• "Cuánto vendimos este mes" / "Producto más vendido"\n` +
      `• "Visitas y tráfico de los últimos 7 días"\n` +
      `• "Cuántos inscriptos nuevos hubo"\n` +
      `• "Cómo usar el Mini CRM y Mailrelay"\n` +
      `• "Cupones activos" o "Cómo subir una clase / cambiar precios"`,
    actions: [
      { label: 'Panel de Analítica', href: '/admin/analitica/' },
      { label: 'CRM Contactos', href: '/admin/contactos/' },
      { label: 'Facturación', href: '/admin/facturacion/' },
    ],
  };
}

export async function generateAdminAssistantReply(
  message: string,
  history: { role: 'user' | 'assistant'; text: string }[] = []
): Promise<AdminAssistantResult> {
  const period = detectPeriodFromMessage(normalize(message));
  const snap = await getAdminAnalyticsSnapshot(period);
  const deterministic = buildDeterministicAdminReply(message, snap);

  const geminiKey = import.meta.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return deterministic;
  }

  try {
    const systemPrompt = `Sos "Brújula Admin", el asistente interno exclusivo para las administradoras del sitio de Ángeles Achilles (Ángeles, Lorena y Diego).
REGLAS ESTRICTAS:
1. Respondé siempre en español rioplatense claro, directo y ejecutivo (máximo 10 líneas).
2. USÁ EXCLUSIVAMENTE los datos reales del JSON de métricas en vivo de abajo. Jamás inventes cifras, fechas ni porcentajes.
3. Herramientas del panel: /admin/ (matricular alumnos, crear módulos/clases YouTube+PDF, editar precios ARS/USD, cupones), /admin/analitica/ (visitas, únicos, conversión, países, dispositivos), /admin/contactos/ (Mini CRM, importar/exportar CSV, enviar a Mailrelay), /admin/facturacion/ (cobros ARS/USD, exportar CSV para contador).

DATOS EN VIVO DE SUPABASE (${snap.periodLabel}):
${JSON.stringify(snap)}`;

    const contents = [
      ...history.slice(-6).map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.text }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.2, maxOutputTokens: 450 },
        }),
      }
    );

    if (!res.ok) return deterministic;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return deterministic;

    return {
      reply: text,
      actions: deterministic.actions,
      mode: 'gemini',
    };
  } catch {
    return deterministic;
  }
}
