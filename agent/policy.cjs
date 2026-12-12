'use strict';

// These checks are server-side policy, not model instructions. No network or secret access.
const schema = require('./behavior-contract.json');
const sections = new Set(schema.properties.section.enum);
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, allowed) => Object.keys(value).every((key) => allowed.includes(key));
const emptySlots = () =>
  Object.fromEntries(schema.properties.slots.required.map((key) => [key, key === 'child_ages' ? [] : null]));
const canonicalText = (text) =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[¡!¿?.,;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const isoDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T12:00:00Z')) &&
  new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,119}$/.test(value);

function checkNode(value, rule, path, errors) {
  if (rule.const !== undefined && value !== rule.const) errors.push(path + ':const');
  if (rule.enum && !rule.enum.includes(value)) errors.push(path + ':enum');
  if (value === null) {
    if (rule.type && !(Array.isArray(rule.type) ? rule.type.includes('null') : rule.type === 'null'))
      errors.push(path + ':null');
    return;
  }
  const allowedTypes = rule.type ? [].concat(rule.type) : [];
  const typeMatches = (type) =>
    type === 'object'
      ? isObject(value)
      : type === 'array'
        ? Array.isArray(value)
        : type === 'integer'
          ? Number.isSafeInteger(value)
          : type === 'number'
            ? typeof value === 'number' && Number.isFinite(value)
            : typeof value === type;
  if (allowedTypes.length && !allowedTypes.some(typeMatches)) {
    errors.push(path + ':type');
    return;
  }
  if (typeof value === 'string') {
    if (rule.maxLength !== undefined && value.length > rule.maxLength) errors.push(path + ':length');
    if (rule.pattern && !new RegExp(rule.pattern).test(value)) errors.push(path + ':pattern');
  }
  if (
    typeof value === 'number' &&
    ((rule.minimum !== undefined && value < rule.minimum) ||
      (rule.maximum !== undefined && value > rule.maximum))
  )
    errors.push(path + ':range');
  if (Array.isArray(value)) {
    if (rule.maxItems !== undefined && value.length > rule.maxItems) errors.push(path + ':items');
    if (rule.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length)
      errors.push(path + ':duplicate');
    if (rule.items)
      value.forEach((item, index) => checkNode(item, rule.items, path + '[' + index + ']', errors));
  }
  if (isObject(value) && rule.properties) {
    if (rule.additionalProperties === false && !exactKeys(value, Object.keys(rule.properties)))
      errors.push(path + ':unknown_key');
    for (const key of rule.required || [])
      if (!Object.hasOwn(value, key)) errors.push(path + '.' + key + ':required');
    for (const [key, item] of Object.entries(value))
      if (rule.properties[key]) checkNode(item, rule.properties[key], path + '.' + key, errors);
  }
}

function parseDecision(raw, trustedSection) {
  if (!sections.has(trustedSection)) return { ok: false, errors: ['trusted_section:invalid'] };
  let value;
  try {
    if (typeof raw === 'string') {
      if (raw.length > 14000) return { ok: false, errors: ['response:too_large'] };
      // No freeform prose or code evaluation; a single fenced JSON object may be unwrapped.
      const text = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
      value = JSON.parse(text);
    } else value = JSON.parse(JSON.stringify(raw));
  } catch {
    return { ok: false, errors: ['response:invalid_json'] };
  }
  const errors = [];
  checkNode(value, schema, 'decision', errors);
  if (!isObject(value)) return { ok: false, errors: errors.length ? errors : ['response:not_object'] };
  if (value.section !== trustedSection) errors.push('section:context_mismatch');
  if (isObject(value.slots)) {
    for (const key of ['departure_date', 'return_date'])
      if (value.slots[key] && !isoDate(value.slots[key])) errors.push('slots.' + key + ':invalid_date');
    if (
      value.slots.departure_date &&
      value.slots.return_date &&
      value.slots.return_date < value.slots.departure_date
    )
      errors.push('slots.dates:reversed');
    if (value.slots.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.slots.email))
      errors.push('slots.email:invalid');
    // Do not silently add +57. Ask for a country code instead of storing guessed identity.
    if (value.slots.phone && !/^\+[1-9]\d{7,14}$/.test(value.slots.phone))
      errors.push('slots.phone:needs_country_code');
    if (value.slots.departure_id && !safeId(value.slots.departure_id))
      errors.push('slots.departure_id:invalid');
  }
  const draft = canonicalText(value.reply);
  if (
    /(?:tu|la|esta|esa) reserva (?:(?:ya|ha|se|quedo|esta|fue|sido)\s+){0,4}(?:confirmada|realizada|lista|registrada con exito)/.test(
      draft,
    ) ||
    /(?:pago|abono) (?:(?:ya|esta|fue|ha sido)\s+){0,2}(?:aprobado|confirmado|recibido)/.test(draft)
  )
    errors.push('reply:transactional_claim');
  // A user/model supplied action cannot bypass the adapter, even with valid-looking JSON.
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, value };
}

function fallbackDecision(context = {}) {
  if (!sections.has(context.section)) throw new Error('A trusted section is required.');
  let reply = '¿Qué destino te gustaría conocer y desde qué ciudad saldrías?';
  let missing = ['destination', 'origin'];
  const missingFields = Array.isArray(context.missing_fields)
    ? context.missing_fields.filter((f) => schema.properties.missing_fields.items.enum.includes(f))
    : [];
  if (missingFields.includes('child_ages')) {
    reply =
      '¿Qué edades tendrán los menores al momento del viaje? Así puedo revisar la tarifa que corresponde.';
    missing = ['child_ages'];
  } else if (missingFields.includes('dates')) {
    reply = '¿En qué fechas te gustaría viajar, o tienes flexibilidad para elegir una salida?';
    missing = ['dates'];
  } else if (missingFields.includes('adults')) {
    reply = '¿Cuántos adultos viajarían y habrá menores en el grupo?';
    missing = ['adults', 'children_count'];
  } else if (missingFields.includes('contact')) {
    reply = '¿A qué nombre registramos la solicitud y qué correo podemos usar para acompañarte con el plan?';
    missing = ['name', 'contact'];
  } else if (context.operation_pending === true) {
    reply =
      'Estoy comprobando el estado de tu solicitud para no duplicarla. Aún no puedo confirmar que la reserva haya quedado registrada.';
    missing = [];
  } else if (context.active_offer) {
    reply =
      '¿Quieres revisar esa propuesta o buscar una alternativa? Antes de reservar necesitamos confirmar la oferta y sus condiciones.';
    missing = ['acceptance'];
  }
  if (context.backend_unavailable === true) {
    reply =
      'En este momento no puedo verificar los cupos. Puedo conservar tu solicitud para que un asesor la revise; todavía no hay una reserva confirmada.';
    missing = [];
  }
  return {
    schema_version: 'tt-agent-v1',
    section: context.section,
    intent: context.backend_unavailable ? 'handoff' : 'provide_details',
    confidence: 0,
    next_step: context.backend_unavailable ? 'handoff' : 'ask',
    slots: emptySlots(),
    missing_fields: missing,
    acceptance_candidate: 'none',
    reply,
  };
}

function validateAcceptance(input) {
  const reject = (reason) => ({ ok: false, reason });
  if (!isObject(input) || !sections.has(input.section)) return reject('invalid_context');
  const offer = input.active_offer;
  if (
    !isObject(offer) ||
    offer.source !== 'backend' ||
    offer.displayed !== true ||
    offer.policy_presented !== true
  )
    return reject('offer_not_presented');
  for (const key of ['session_id', 'conversation_id', 'section'])
    if (!input[key] || input[key] !== offer[key]) return reject('context_mismatch');
  if (
    !safeId(input.message_id) ||
    !safeId(offer.quote_id) ||
    typeof offer.policy_version !== 'string' ||
    !offer.policy_version
  )
    return reject('missing_evidence');
  if (!safeId(offer.message_id) || input.last_assistant_message_id !== offer.message_id)
    return reject('offer_not_last_presented');
  if (
    !Number.isSafeInteger(offer.total_minor) ||
    offer.total_minor < 0 ||
    !['COP', 'USD', 'EUR'].includes(offer.currency)
  )
    return reject('incomplete_price');
  if (
    !isoDate(offer.departure_date) ||
    !isoDate(offer.return_date) ||
    !Number.isSafeInteger(offer.travelers) ||
    offer.travelers < 1
  )
    return reject('incomplete_offer');
  const now = Number(input.now ?? Date.now()),
    shownAt = Date.parse(offer.shown_at),
    expiresAt = Date.parse(offer.expires_at);
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(shownAt) ||
    !Number.isFinite(expiresAt) ||
    shownAt > now + 300000 ||
    now < shownAt ||
    now >= expiresAt ||
    now - shownAt > 15 * 60000
  )
    return reject('offer_stale');
  if (
    (input.current_quote_id && input.current_quote_id !== offer.quote_id) ||
    (input.current_policy_version && input.current_policy_version !== offer.policy_version)
  )
    return reject('offer_changed');
  if (input.current_offer_fingerprint && input.current_offer_fingerprint !== offer.fingerprint)
    return reject('offer_changed');
  const acceptedPhrases = new Set([
    'si',
    'si acepto',
    'acepto',
    'confirmo',
    'si confirmo',
    'confirmo la reserva',
    'si confirmo la reserva',
    'acepto la reserva',
    'acepto esa reserva',
    'si quiero reservar',
    'quiero confirmar la reserva',
    'acepto las condiciones y confirmo la reserva',
  ]);
  if (typeof input.message !== 'string' || /[¿?]/.test(input.message))
    return reject('acceptance_is_question');
  const text = canonicalText(input.message);
  if (!acceptedPhrases.has(text)) return reject('acceptance_not_unambiguous');
  return {
    ok: true,
    quote_id: offer.quote_id,
    acceptance: {
      accepted: true,
      accepted_at: new Date(now).toISOString(),
      reference: input.conversation_id + '/' + input.message_id,
      policy_version: offer.policy_version,
    },
  };
}

function bookingReceipt(response, context = {}) {
  if (context.backend_authenticated !== true || !sections.has(context.section))
    return { ok: false, reason: 'untrusted_source' };
  if (!isObject(response) || response.ok !== true || !isObject(response.data))
    return { ok: false, reason: 'backend_error' };
  if (context.request_id && response.request_id !== context.request_id)
    return { ok: false, reason: 'operation_mismatch' };
  const data = response.data;
  if (
    data.committed !== true ||
    data.status !== 'confirmed' ||
    !safeId(data.booking_id) ||
    typeof data.reference !== 'string' ||
    data.reference.length < 3 ||
    data.reference.length > 120
  )
    return { ok: false, reason: 'not_confirmed' };
  if (context.booking_id && data.booking_id !== context.booking_id)
    return { ok: false, reason: 'booking_mismatch' };
  if (
    !Array.isArray(data.changes) ||
    !data.changes.some(
      (change) =>
        change.entity === 'bookings' &&
        change.id === data.booking_id &&
        Number.isSafeInteger(change.version) &&
        change.version >= 1,
    )
  )
    return { ok: false, reason: 'missing_commit_evidence' };
  return {
    ok: true,
    event: {
      type: 'tt:booking-confirmed',
      detail: {
        booking: {
          id: data.booking_id,
          reference: data.reference,
          status: 'confirmed',
          customer_id: data.customer_id || null,
          total_minor: data.total_minor ?? null,
          currency: data.currency || null,
        },
        committed: true,
        source: 'backend',
        conversation_id: context.conversation_id,
        section: context.section,
      },
    },
    external_supplier_booking_created: data.external_supplier_booking_created === true,
  };
}

function approvedKnowledge(records, now = Date.now()) {
  if (!Array.isArray(records)) return [];
  const allowedSources = new Set(['verified_backend', 'operator_review', 'official_source']);
  return records
    .filter(
      (record) =>
        isObject(record) &&
        record.status === 'approved' &&
        record.contains_personal_data === false &&
        allowedSources.has(record.source_type) &&
        typeof record.source_ref === 'string' &&
        record.source_ref &&
        typeof record.approved_by === 'string' &&
        record.approved_by &&
        Number.isFinite(Date.parse(record.approved_at)) &&
        Date.parse(record.approved_at) <= now &&
        Number.isFinite(Date.parse(record.expires_at)) &&
        Date.parse(record.expires_at) > now &&
        typeof record.answer === 'string' &&
        record.answer.length <= 4000 &&
        Number.isSafeInteger(record.version) &&
        record.version >= 1,
    )
    .map((record) => ({
      id: record.id,
      question: record.question,
      answer: record.answer,
      section: record.section,
      source_ref: record.source_ref,
      version: record.version,
      expires_at: record.expires_at,
    }));
}

module.exports = {
  parseDecision,
  fallbackDecision,
  validateAcceptance,
  bookingReceipt,
  approvedKnowledge,
  emptySlots,
};
