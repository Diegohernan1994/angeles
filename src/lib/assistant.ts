import { PRODUCTS, formatARS, formatUSD } from '../data/catalog';
import { SITE_CONFIG } from '../data/navigation';
import { createSupabaseAdminClient, isSupabaseConfigured } from './supabase';

export interface AssistantAction {
  label: string;
  href: string;
  external?: boolean;
}

export interface AssistantReply {
  reply: string;
  actions: AssistantAction[];
  mode: 'gemini' | 'strict-kb';
}

interface LiveProduct {
  slug: string;
  title: string;
  category: string;
  price_ars: number;
  regular_price_ars?: number | null;
  price_usd: number;
  landing_url: string;
}

interface LiveCoupon {
  code: string;
  description: string;
  discount_percent: number;
  applies_to: string;
  valid_until: string | null;
}

async function getLiveCatalogAndCoupons(): Promise<{ catalog: LiveProduct[]; coupons: LiveCoupon[] }> {
  let catalog: LiveProduct[] = PRODUCTS.map((p) => ({
    slug: p.slug,
    title: p.title,
    category: p.category,
    price_ars: p.priceARS,
    regular_price_ars: p.regularPriceARS ?? null,
    price_usd: p.priceUSD,
    landing_url: p.landingUrl,
  }));
  let coupons: LiveCoupon[] = [];

  if (isSupabaseConfigured() && import.meta.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const admin = createSupabaseAdminClient();
      const [pRes, cRes] = await Promise.all([
        admin
          .from('products')
          .select('slug, title, category, price_ars, regular_price_ars, price_usd, landing_url')
          .eq('is_active', true)
          .order('category', { ascending: true }),
        admin
          .from('coupons')
          .select('code, description, discount_percent, applies_to, valid_until, max_uses, uses_count')
          .eq('is_active', true)
          .eq('is_public', true)
          .order('discount_percent', { ascending: false }),
      ]);
      if (pRes.data?.length) catalog = pRes.data as LiveProduct[];
      const now = Date.now();
      coupons = (cRes.data || [])
        .filter((cp: any) => {
          if (cp.valid_until && new Date(cp.valid_until).getTime() < now) return false;
          if (cp.max_uses !== null && cp.uses_count >= cp.max_uses) return false;
          return true;
        })
        .map((cp: any) => ({
          code: cp.code,
          description: cp.description || '',
          discount_percent: cp.discount_percent,
          applies_to: cp.applies_to,
          valid_until: cp.valid_until,
        }));
    } catch {
      // fallback to static catalog
    }
  }
  return { catalog, coupons };
}

function formatAppliesTo(appliesTo: string): string {
  if (appliesTo === 'curso') return 'cursos';
  if (appliesTo === 'ebook') return 'e-books';
  if (appliesTo === 'asesoria') return 'asesorías 1:1';
  return 'todo el catálogo';
}

function buildStrictKnowledgeContext(catalog: LiveProduct[], coupons: LiveCoupon[]): string {
  const catalogLines = catalog
    .map(
      (p) =>
        `- [${p.category.toUpperCase()}] ${p.title} | ARS: ${formatARS(Number(p.price_ars))}${p.regular_price_ars ? ` (antes ${formatARS(Number(p.regular_price_ars))})` : ''} | USD: ${formatUSD(Number(p.price_usd))} | Comprar: /checkout/${p.slug}/ | Ficha: ${p.category === 'curso' ? `/cursos/${p.slug}/` : `/producto/${p.slug}/`}`
    )
    .join('\n');

  const couponsBlock =
    coupons.length > 0
      ? coupons
          .map(
            (c) =>
              `- Código: ${c.code} | Descuento: ${c.discount_percent}% OFF | Aplica a: ${formatAppliesTo(c.applies_to)}${c.valid_until ? ` | Válido hasta: ${new Date(c.valid_until).toLocaleDateString('es-AR')}` : ''}${c.description ? ` | Detalle: ${c.description}` : ''}`
          )
          .join('\n')
      : '- Actualmente NO hay ningún cupón de descuento activo. Nunca inventes códigos.';

  return `Sos la asistente virtual oficial del sitio de Ángeles Achilles (Feng Shui, Interiorismo y Armonización de Espacios).
REGLA ABSOLUTA: Respondé ÚNICAMENTE con la información verificada de abajo. NUNCA inventes precios, fechas de inicio, cupones, descuentos, contenidos ni políticas que no figuren aquí. Si el usuario pregunta algo fuera de esta información (como consultas personales sobre su casa/plano o temas externos), indicá amablemente que solo podés ayudar con información del sitio y recomendale escribir directo por WhatsApp (${SITE_CONFIG.whatsappUrl}).
Usá español rioplatense cordial, claro y conciso (máximo 4-5 líneas o lista corta).

CATÁLOGO Y PRECIOS ACTUALES:
${catalogLines}

CUPONES DE DESCUENTO VIGENTES:
${couponsBlock}
- Cómo usar un cupón: entrar a comprar el producto (/checkout/<slug>/), escribir el código en el campo "¿Tenés un cupón de descuento?" y tocar "Aplicar". El descuento se calcula automáticamente antes de pagar con Mercado Pago o PayPal.

MEDIOS DE PAGO:
- Argentina (ARS): Mercado Pago (tarjetas de crédito, débito, dinero en cuenta o transferencia).
- Exterior (USD): PayPal (tarjeta internacional o saldo PayPal).
- Para comprar cualquier curso, asesoría o e-book: entrar a /mis-cursos/ (o a la ficha del producto) y tocar "Comprar".

PROBLEMAS CON EL PAGO:
- Si el pago fue rechazado o cancelado, no se realizó ningún cargo y se puede reintentar desde /checkout/<slug>/.
- Si elegiste transferencia o pago pendiente, el acceso se activa automáticamente apenas se acredite.
- Si ya pagaste y no ves tu acceso en unos minutos, escribí por WhatsApp con el comprobante y tu email.

INICIAR SESIÓN Y RECUPERAR CONTRASEÑA:
- Para entrar: botón "Iniciar sesión" arriba a la derecha (o /mi-aula/). Al iniciar sesión volvés automáticamente a la página donde estabas.
- Si olvidaste tu clave o tenías cuenta en el sitio anterior: en /mi-aula/ tocá la pestaña "Olvidé mi clave", ingresá tu email y te llega un enlace para crear tu contraseña nueva.

DÓNDE VER MI CURSO Y MATERIAL PDF:
- Una vez conectada, el botón arriba a la derecha pasa a llamarse "AULA" (lleva a /mi-aula/).
- Desde /mi-aula/ entrás a tu curso con todos los videos, la barra de progreso y los apuntes PDF en visor Flipbook 3D interactivo (solo lectura online).

CAMBIAR CORREO, NOMBRE O CONTRASEÑA / VER E-BOOKS:
- Entrá a "Mi cuenta" en el menú superior (/mi-cuenta/).
- Ahí podés: editar tu Nombre y apellido, actualizar tu Correo electrónico (te pide confirmación en el nuevo mail), cambiar tu Contraseña, ver tus cursos comprados y leer tus E-books en el lector Flipbook 3D.

SOPORTE TÉCNICO VS CONSULTAS DEL CURSO:
- Si el usuario tiene un PROBLEMA TÉCNICO (video que no reproduce, PDF/Flipbook que no abre, error en la página, fallo al pagar o al entrar a la cuenta): debe abrir un **Ticket Técnico** en /mi-cuenta/#soporte (puede subir una captura de pantalla y llega directo al soporte técnico). Si aún no inició sesión, primero entra en /mi-aula/?next=/mi-cuenta/#soporte.
- Si el usuario tiene una DUDA O RECLAMO SOBRE EL CONTENIDO DE UN CURSO, E-BOOK O ASESORÍA (temas de Feng Shui, clases, planos, horarios): derivarlo siempre al WhatsApp de Ángeles (${SITE_CONFIG.whatsappUrl}), nunca al ticket técnico.

CONTACTO HUMANO DIRECTO:
- WhatsApp oficial: ${SITE_CONFIG.whatsappUrl}
- Email: ${SITE_CONFIG.email}
- Instagram: ${SITE_CONFIG.instagramUrl}`;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function deterministicStrictReply(
  message: string,
  catalog: LiveProduct[],
  coupons: LiveCoupon[]
): AssistantReply {
  const q = normalizeText(message);

  // 0. Coupons, discounts, promos
  if (/(cupon|descuento|promo|promocion|oferta|codigo|rebaja|ahorro)/.test(q)) {
    const promoProducts = catalog.filter(
      (p) => p.regular_price_ars && Number(p.regular_price_ars) > Number(p.price_ars)
    );

    if (coupons.length > 0) {
      const lines = coupons.map((c) => {
        const exp = c.valid_until
          ? ` (válido hasta el ${new Date(c.valid_until).toLocaleDateString('es-AR')})`
          : '';
        return `• Código \`${c.code}\`: **${c.discount_percent}% OFF** en ${formatAppliesTo(c.applies_to)}${exp}`;
      });
      const promoLine =
        promoProducts.length > 0
          ? `\n\nAdemás tenés precio promocional en **${promoProducts[0].title}** (${formatARS(Number(promoProducts[0].price_ars))} en lugar de ${formatARS(Number(promoProducts[0].regular_price_ars))}).`
          : '';

      const firstCoupon = coupons[0];
      return {
        mode: 'strict-kb',
        reply:
          `¡Sí! Actualmente tenés disponible:\n${lines.join('\n')}${promoLine}\n\n**Cómo usarlo:** entrá a comprar el producto, pegá el código en **"¿Tenés un cupón de descuento?"** y tocá **Aplicar** antes de elegir Mercado Pago o PayPal.`,
        actions: [
          { label: `Ir al catálogo (cupón ${firstCoupon.code})`, href: '/mis-cursos/' },
          { label: 'Probar cupón en Checkout', href: `/checkout/curso-radiestesia/?cupon=${encodeURIComponent(firstCoupon.code)}` },
        ],
      };
    }

    if (promoProducts.length > 0) {
      const p = promoProducts[0];
      return {
        mode: 'strict-kb',
        reply: `En este momento **no hay un cupón de descuento activo**, pero sí tenemos precio promocional en **${p.title}**: **${formatARS(Number(p.price_ars))}** (antes ${formatARS(Number(p.regular_price_ars))}) o **${formatUSD(Number(p.price_usd))}**.\n\nSi recibís un cupón por mail o Instagram, podés ingresarlo en el paso de compra en **"¿Tenés un cupón de descuento?"** y tocar **Aplicar**.`,
        actions: [
          { label: `Ver ${p.title}`, href: `/producto/${p.slug}/` },
          { label: 'Ver todo el catálogo', href: '/mis-cursos/' },
        ],
      };
    }

    return {
      mode: 'strict-kb',
      reply:
        'En este momento **no hay cupones de descuento públicos vigentes**. Si recibiste un código especial por correo o redes, podés cargarlo en el checkout en el campo **"¿Tenés un cupón de descuento?"** y tocar **Aplicar** antes de pagar.',
      actions: [
        { label: 'Ver catálogo y precios', href: '/mis-cursos/' },
      ],
    };
  }

  // 0b. Technical issues / tickets / bugs / screenshots
  if (
    /(ticket|soporte tecnico|problema tecnico|reclamo tecnico|no carga|no me carga|no abre|no funciona|no anda|error en la pagina|error tecnico|bug|falla|captura|pantalla en blanco|no reproduce)/.test(
      q
    )
  ) {
    return {
      mode: 'strict-kb',
      reply:
        'Para **problemas técnicos** (videos o PDFs que no cargan, errores en la web, inconvenientes de acceso o pagos), podés enviar un **Ticket Técnico** con captura de pantalla:\n1. Entrá a **Mi Cuenta** → sección **Soporte y Ayuda** (`/mi-cuenta/#soporte`).\n2. Elegí el tipo de problema, contanos qué pasó y adjuntá tu captura de pantalla.\n3. El reclamo llega directo al equipo de soporte técnico y te respondemos a tu correo.\n\n*(Si tu duda es sobre el contenido de un curso o E-book, escribile directo a Ángeles por WhatsApp.)*',
      actions: [
        { label: 'Abrir Ticket Técnico', href: '/mi-cuenta/#soporte' },
        { label: 'Duda de curso / E-book (WhatsApp Ángeles)', href: SITE_CONFIG.whatsappUrl, external: true },
      ],
    };
  }

  // 0c. Course or E-book content doubts -> Ángeles WhatsApp
  if (/(duda.*(curso|ebook|e-book|clase|feng shui)|reclamo.*(curso|ebook|e-book)|consulta.*(curso|ebook|contenido))/.test(q)) {
    return {
      mode: 'strict-kb',
      reply:
        'Para dudas o consultas sobre el **contenido de un curso, E-book o asesoría**, escribile directamente a **Ángeles por WhatsApp** para que te ayude personalmente.\n\n*(Si lo que tenés es un error técnico con el sitio, video o PDF, cargá un Ticket Técnico en `/mi-cuenta/#soporte`.)*',
      actions: [
        { label: 'Escribir a Ángeles por WhatsApp', href: SITE_CONFIG.whatsappUrl, external: true },
        { label: 'Reportar problema técnico', href: '/mi-cuenta/#soporte' },
      ],
    };
  }

  // 1. Login / password reset / migrated account
  if (
    /(iniciar sesion|no puedo entrar|no puedo ingresar|login|clave|contrasena|olvide|acceso|cuenta vieja|sitio anterior|recuperar)/.test(
      q
    ) &&
    !/(cambiar.*(correo|mail|clave|contrasena)|perfil)/.test(q)
  ) {
    return {
      mode: 'strict-kb',
      reply:
        'Para iniciar sesión, tocá **Iniciar sesión** arriba a la derecha (o entrá a **Mi Aula**).\n\nSi no recordás tu contraseña —o ya tenías cuenta en el sitio anterior—, tocá la pestaña **"Olvidé mi clave"** en `/mi-aula/`, ingresá tu email y te enviamos un enlace para crear una contraseña nueva en segundos.',
      actions: [
        { label: 'Ir a Iniciar sesión / Recuperar clave', href: '/mi-aula/' },
        { label: 'Ayuda por WhatsApp', href: SITE_CONFIG.whatsappUrl, external: true },
      ],
    };
  }

  // 2. Change email / password / profile
  if (/(cambiar.*(correo|mail|email|clave|contrasena|nombre)|editar perfil|datos de mi cuenta|mi cuenta)/.test(q)) {
    return {
      mode: 'strict-kb',
      reply:
        'Podés actualizar tu **nombre, correo electrónico y contraseña** desde la página **Mi Cuenta**:\n• En **"Datos de mi perfil"** cambiás tu nombre o email (si cambiás el email, te llega un enlace de confirmación a tu correo nuevo).\n• En **"Cambiar contraseña"** elegís una nueva clave de al menos 6 caracteres.',
      actions: [
        { label: 'Abrir Mi Cuenta', href: '/mi-cuenta/' },
        { label: 'Ir al Aula', href: '/mi-aula/' },
      ],
    };
  }

  // 3. Where to watch course / Flipbook PDF / progress
  if (/(ver mi curso|donde veo|mis cursos comprados|aula|video|pdf|apuntes|flipbook|libro|leccion|progreso)/.test(q)) {
    return {
      mode: 'strict-kb',
      reply:
        'Cuando iniciás sesión, el botón de arriba a la derecha cambia a **AULA**.\n\nDesde **Mi Aula** ves todos tus cursos activos con su barra de progreso, los videos de cada clase y los apuntes en formato **libro interactivo 3D** (también podés ver tus cursos y E-books comprados desde **Mi Cuenta**).',
      actions: [
        { label: 'Entrar a Mi Aula', href: '/mi-aula/' },
        { label: 'Ver Mi Cuenta y E-books', href: '/mi-cuenta/' },
      ],
    };
  }

  // 4. Payment problems
  if (/(problema.*pago|rechazad|no paso el pago|pendiente|cobr|no me llego|pague y no|error.*pago|comprobante)/.test(q)) {
    return {
      mode: 'strict-kb',
      reply:
        'Si tu pago fue **rechazado o cancelado**, no se realizó ningún cargo y podés volver a intentarlo desde el checkout.\n\nSi elegiste **transferencia o pago pendiente**, tu acceso se activa automáticamente al acreditarse. Si ya se debitó y no ves tu curso o e-book, escribinos por WhatsApp con tu email y comprobante para activarlo al instante.',
      actions: [
        { label: 'Escribir por WhatsApp con comprobante', href: SITE_CONFIG.whatsappUrl, external: true },
        { label: 'Volver al catálogo', href: '/mis-cursos/' },
      ],
    };
  }

  // 5. Payment methods
  if (/(medio.*pago|forma.*pago|como pagar|mercado pago|mercadopago|paypal|tarjeta|transferencia|cuotas|dolares|pesos|exterior|moneda)/.test(q)) {
    return {
      mode: 'strict-kb',
      reply:
        'Podés pagar desde Argentina o desde cualquier país del exterior:\n• **Argentina (ARS):** **Mercado Pago** (tarjetas de crédito/débito, dinero en cuenta o transferencia).\n• **Exterior (USD):** **PayPal** (tarjeta internacional o saldo PayPal).\n\nEn el catálogo podés alternar entre **ARS** y **USD** arriba de todo antes de tocar **Comprar**.',
      actions: [
        { label: 'Ver catálogo y precios', href: '/mis-cursos/' },
      ],
    };
  }

  // 6. Specific product inquiries: Radiestesia
  if (/radiestesia|pendulo|varilla/.test(q)) {
    const p = catalog.find((x) => x.slug === 'curso-radiestesia');
    const priceText = p
      ? `**${formatARS(Number(p.price_ars))}** (Argentina) o **${formatUSD(Number(p.price_usd))}** (Exterior)`
      : '$ 120.000 ARS / US$ 120';
    return {
      mode: 'strict-kb',
      reply: `El **Curso Radiestesia** tiene 12 lecciones online (videos + 3 materiales de lectura en Flipbook 3D) para aprender a usar el péndulo y las varillas.\n\nValor actual: ${priceText}. Al acreditarse el pago recibís acceso inmediato en **Mi Aula**.`,
      actions: [
        { label: 'Comprar Curso Radiestesia', href: '/checkout/curso-radiestesia/' },
        { label: 'Ver programa completo', href: '/radiestesia/' },
      ],
    };
  }

  // 7. Specific product inquiries: Tu Casa Tu Aliada
  if (/(tu casa|aliada|asincronico|sincronico|iniciacion)/.test(q)) {
    const asinc = catalog.find((x) => x.slug === 'curso-asincronico-tu-casa-tu-aliada');
    const priceText = asinc
      ? `**${formatARS(Number(asinc.price_ars))}** (ARS) / **${formatUSD(Number(asinc.price_usd))}** (USD)`
      : '$ 290.000 ARS / US$ 290';
    return {
      mode: 'strict-kb',
      reply: `Tenemos dos versiones de **Tu Casa, Tu Aliada**:\n• **Asincrónico (19 lecciones a tu ritmo):** videos + 8 apuntes en Flipbook 3D.\n• **Sincrónico Edición 2:** con acompañamiento en vivo junto a Ángeles.\n\nValor de cada edición: ${priceText}.`,
      actions: [
        { label: 'Comprar Asincrónico', href: '/checkout/curso-asincronico-tu-casa-tu-aliada/' },
        { label: 'Comprar Sincrónico', href: '/checkout/curso-tu-casa-tu-aliada-edicion-2-sincronico/' },
      ],
    };
  }

  // 8. E-books
  if (/(ebook|e-book|plantas|coleccion|libro)/.test(q)) {
    const pack = catalog.find((x) => x.slug === 'e-book-coleccion-completa');
    const packText = pack
      ? `**${formatARS(Number(pack.price_ars))}** / **${formatUSD(Number(pack.price_usd))}**`
      : '$ 24.900 ARS / US$ 25';
    return {
      mode: 'strict-kb',
      reply: `Contamos con **4 E-books de Plantas y Feng Shui** (desde $ 6.900 ARS / US$ 7) y la **Colección Completa** con los 4 reunidos a precio promocional: ${packText}.\n\nAl comprar recibís los enlaces por email y además podés leerlos online en **Flipbook 3D** desde **Mi Cuenta**.`,
      actions: [
        { label: 'Comprar Colección Completa', href: '/checkout/e-book-coleccion-completa/' },
        { label: 'Ver todos los E-books', href: '/ebooks-plantas/' },
      ],
    };
  }

  // 9. Asesorías / Terapia / Estudio integral
  if (/(asesoria|terapia|estudio integral|plano|1:1|sesion|consulta personal)/.test(q)) {
    const ap = catalog.find((x) => x.slug === 'asesoria-personalizada');
    const tp = catalog.find((x) => x.slug === 'quiero-mi-terapia-para-mi-casa');
    return {
      mode: 'strict-kb',
      reply: `Las opciones de acompañamiento 1:1 con Ángeles son:\n• **Asesoría Personalizada (2 hs):** ${ap ? `${formatARS(Number(ap.price_ars))} / ${formatUSD(Number(ap.price_usd))}` : '$ 130.000 / US$ 130'}\n• **Terapia para tu Casa:** ${tp ? `${formatARS(Number(tp.price_ars))} / ${formatUSD(Number(tp.price_usd))}` : '$ 160.000 / US$ 160'}\n• **Estudio Integral de Feng Shui:** consultá por WhatsApp según tu espacio.`,
      actions: [
        { label: 'Ver Asesoría Personalizada', href: '/asesoria-personalizada/' },
        { label: 'Ver Terapia para tu Casa', href: '/terapia-para-tu-casa/' },
      ],
    };
  }

  // 10. Catalog / prices / buy general
  if (/(curso|precio|valor|cuanto sale|comprar|catalogo|tienda|que ofrecen|hola|buen|ayuda)/.test(q)) {
    const cursos = catalog.filter((c) => c.category === 'curso');
    const list = cursos
      .map((c) => `• **${c.title}:** ${formatARS(Number(c.price_ars))} / ${formatUSD(Number(c.price_usd))}`)
      .join('\n');
    return {
      mode: 'strict-kb',
      reply: `¡Hola! Estos son los cursos disponibles actualmente:\n${list}\n\nTambién tenemos **Asesorías 1:1** y **E-books de Plantas**. Podés elegir ARS o USD y comprar directo desde el catálogo.`,
      actions: [
        { label: 'Ver catálogo completo', href: '/mis-cursos/' },
        { label: 'Ir a Mi Aula', href: '/mi-aula/' },
      ],
    };
  }

  // 10b. Closing / thanks / farewell
  if (
    /^(ok|okay|listo|genial|perfecto|buenisimo|excelente|barbaro|joya|claro|entendido|dale|bien|gracias|muchas gracias|mil gracias|ok gracias|chau|adios|hasta luego|nos vemos|eso era todo|nada mas|todo claro|todo bien)[!.,\s]*$/.test(
      q.trim()
    ) ||
    /(^|\s)(muchas gracias|mil gracias|gracias por|me sirvio|eso era todo|hasta luego|nos vemos|chau)(\s|$|[!.,])/.test(q)
  ) {
    return {
      mode: 'strict-kb',
      reply:
        '¡De nada! Me alegra haberte ayudado. 😊\n\nSi te surge otra consulta sobre cursos, e-books, pagos o tu cuenta, estoy acá cuando me necesites. ¡Que tengas un hermoso día!',
      actions: [
        { label: 'Ver catálogo', href: '/mis-cursos/' },
        { label: 'Ir a Mi Aula', href: '/mi-aula/' },
      ],
    };
  }

  // Fallback strictly limited to site scope
  return {
    mode: 'strict-kb',
    reply:
      'Solo puedo responder consultas sobre los **cursos, asesorías, e-books, medios de pago, acceso a Mi Aula y gestión de tu cuenta** en este sitio.\n\nPara consultas personalizadas sobre tu hogar o cualquier otra duda, te conecto directo con Ángeles por WhatsApp:',
    actions: [
      { label: 'Escribir por WhatsApp', href: SITE_CONFIG.whatsappUrl, external: true },
      { label: 'Ver catálogo', href: '/mis-cursos/' },
    ],
  };
}

export async function answerAssistantQuery(
  message: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }> = []
): Promise<AssistantReply> {
  const { catalog, coupons } = await getLiveCatalogAndCoupons();
  const baseReply = deterministicStrictReply(message, catalog, coupons);

  // Optional Gemini Flash enhancement when GEMINI_API_KEY is configured in Cloudflare Pages
  const geminiKey = import.meta.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return baseReply;
  }

  try {
    const systemPrompt = buildStrictKnowledgeContext(catalog, coupons);
    const contents = [
      ...history.slice(-6).map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.text }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 320,
          },
        }),
      }
    );

    if (!res.ok) return baseReply;
    const data = await res.json();
    const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!aiText) return baseReply;

    return {
      mode: 'gemini',
      reply: aiText,
      actions: baseReply.actions,
    };
  } catch {
    return baseReply;
  }
}
