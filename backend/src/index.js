/* ==========================================================================
   Para Daniela — Backend (Cloudflare Worker)
   --------------------------------------------------------------------------
   Recibe la respuesta (Sí / No) desde la página pública, la valida y avisa a
   un canal privado de Discord mediante un webhook.

   El webhook NUNCA vive en el HTML/CSS/JS público: se guarda como secreto
   (variable de entorno) del Worker.

   Variables de entorno:
     DISCORD_WEBHOOK_URL  (secreto, obligatorio)
     ALLOWED_ORIGIN       (opcional, origen(es) permitidos separados por coma)

   Solo se manejan datos mínimos: la respuesta ("si" | "no"), un identificador
   del evento y la fecha/hora. No se recopila información personal.
   ========================================================================== */

const MAX_BODY = 2048;

function corsHeaders(origin) {
  const headers = { Vary: 'Origin' };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
  headers['Access-Control-Allow-Headers'] = 'Content-Type';
  headers['Access-Control-Max-Age'] = '86400';
  return headers;
}

/* Devuelve el origen a reflejar: '*' o el origen concreto si está permitido. */
function resolveOrigin(request, configured) {
  const reqOrigin = request.headers.get('Origin') || '';
  if (!configured || configured.trim() === '*') return '*';

  const allowed = configured
    .split(',')
    .map(function (s) { return s.trim(); })
    .filter(Boolean);

  if (reqOrigin && allowed.indexOf(reqOrigin) !== -1) return reqOrigin;
  return allowed[0] || '*';
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=utf-8' },
      corsHeaders(origin)
    )
  });
}

export default {
  async fetch(request, env) {
    const origin = resolveOrigin(request, env.ALLOWED_ORIGIN);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== 'POST') {
      return json({ ok: false, error: 'method_not_allowed' }, 405, origin);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY) {
      return json({ ok: false, error: 'payload_too_large' }, 413, origin);
    }

    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return json({ ok: false, error: 'invalid_json' }, 400, origin);
    }

    /* --- Validación en el servidor: solo "si" o "no" ------------------- */
    const answer = typeof data.answer === 'string'
      ? data.answer.toLowerCase().trim()
      : '';
    if (answer !== 'si' && answer !== 'no') {
      return json({ ok: false, error: 'invalid_answer' }, 400, origin);
    }

    /* --- Fecha y hora: manda el servidor; la del cliente es informativa */
    const receivedAt = new Date();
    let answeredAt = receivedAt;
    if (typeof data.answeredAt === 'string') {
      const parsed = Date.parse(data.answeredAt);
      if (!Number.isNaN(parsed)) answeredAt = new Date(parsed);
    }

    /* Identificador del evento (para rastrear duplicados). Saneado. */
    const eventId = typeof data.eventId === 'string' && data.eventId.length <= 64
      ? data.eventId.replace(/[^\w.-]/g, '')
      : '';

    const hook = env.DISCORD_WEBHOOK_URL;
    if (!hook) {
      return json({ ok: false, error: 'server_not_configured' }, 500, origin);
    }

    const isYes = answer === 'si';
    const unix = Math.floor(answeredAt.getTime() / 1000);

    const embed = {
      title: isYes ? '💍 Dijo que SÍ' : '💌 Respondió que No',
      description: isYes
        ? '**Daniela respondió: Sí, quiere ser tu novia.** ❤️'
        : '**Daniela respondió: No.** Gracias por su sinceridad.',
      color: isYes ? 0xff3d78 : 0x8a8f98,
      fields: [
        {
          name: 'Fecha y hora',
          value: '<t:' + unix + ':F>  ·  <t:' + unix + ':R>',
          inline: false
        }
      ],
      timestamp: answeredAt.toISOString(),
      footer: { text: eventId ? 'evento ' + eventId : 'sin identificador' }
    };

    let hookRes;
    try {
      hookRes = await fetch(hook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Para Daniela', embeds: [embed] })
      });
    } catch (err) {
      return json({ ok: false, error: 'discord_unreachable' }, 502, origin);
    }

    if (!hookRes.ok) {
      return json({ ok: false, error: 'discord_failed', status: hookRes.status }, 502, origin);
    }

    return json({ ok: true, answer: answer, at: answeredAt.toISOString() }, 200, origin);
  }
};
