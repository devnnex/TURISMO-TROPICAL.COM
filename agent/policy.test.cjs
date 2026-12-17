'use strict';
const assert = require('node:assert/strict');
const {
  parseDecision,
  fallbackDecision,
  validateAcceptance,
  bookingReceipt,
  approvedKnowledge,
  emptySlots,
} = require('./policy.cjs');
const cases = require('./evaluation-cases.json');
let checks = 0;
const pass = (name) => {
  checks++;
  console.log('PASS ' + name);
};
const decision = {
  schema_version: 'tt-agent-v1',
  section: 'national',
  intent: 'search',
  confidence: 0.9,
  next_step: 'search_availability',
  slots: { ...emptySlots(), destination: 'Cartagena', origin: 'Bogotá', adults: 2 },
  missing_fields: ['dates'],
  acceptance_candidate: 'none',
  reply: 'Voy a revisar las opciones para tu viaje.',
};
assert(parseDecision(JSON.stringify(decision), 'national').ok);
pass('Valid bounded classification is accepted');
assert(!parseDecision({ ...decision, action: 'catalog.upsert' }, 'national').ok);
assert(!parseDecision({ ...decision, slots: { ...decision.slots, total_minor: 1 } }, 'national').ok);
pass('No arbitrary backend action or invented schema field');
assert(!parseDecision(decision, 'international').ok);
assert(!parseDecision({ ...decision, section: 'admin' }, 'national').ok);
pass('Classifier cannot change the trusted section');
assert(!parseDecision({ ...decision, confidence: NaN }, 'national').ok);
assert(
  !parseDecision({ ...decision, slots: { ...decision.slots, departure_date: '2027-02-30' } }, 'national').ok,
);
assert(!parseDecision({ ...decision, slots: { ...decision.slots, phone: '3001234567' } }, 'national').ok);
pass('Bad dates, non-finite confidence and guessed phone country codes are rejected');
assert(!parseDecision({ ...decision, reply: 'Tu reserva está confirmada.' }, 'national').ok);
assert(!parseDecision({ ...decision, reply: 'Tu pago fue aprobado.' }, 'national').ok);
pass('Model prose cannot declare a committed booking or paid balance');
assert(
  parseDecision(fallbackDecision({ section: 'national', missing_fields: ['child_ages'] }), 'national').ok,
);
assert(
  fallbackDecision({ section: 'national', operation_pending: true }).reply.includes('Aún no puedo confirmar'),
);
pass('Deterministic fallback remains schema-valid and honest');
const now = Date.parse('2027-01-01T15:00:00Z');
const offer = {
  source: 'backend',
  displayed: true,
  policy_presented: true,
  session_id: 'session-one',
  conversation_id: 'conversation-one',
  section: 'national',
  message_id: 'offer-message-one',
  quote_id: 'quote-one',
  policy_version: 'POLICY-1',
  total_minor: 278000000,
  currency: 'COP',
  departure_date: '2027-02-10',
  return_date: '2027-02-13',
  travelers: 2,
  shown_at: '2027-01-01T14:59:00Z',
  expires_at: '2027-01-01T15:15:00Z',
  fingerprint: 'immutable-offer-fingerprint',
};
const acceptance = {
  message: 'Sí, confirmo la reserva.',
  message_id: 'accept-message-one',
  session_id: 'session-one',
  conversation_id: 'conversation-one',
  section: 'national',
  last_assistant_message_id: 'offer-message-one',
  active_offer: offer,
  current_quote_id: 'quote-one',
  current_policy_version: 'POLICY-1',
  current_offer_fingerprint: offer.fingerprint,
  now,
};
assert(validateAcceptance(acceptance).ok);
assert.equal(validateAcceptance(acceptance).acceptance.reference, 'conversation-one/accept-message-one');
pass('Contextual explicit acceptance cites the actual message and policy');
for(const message of ['Sí','Sí, por favor','Dale','de una','Perfecto','Estoy de acuerdo con las condiciones','asepto las condisiones del paquete','Carlos Ejemplo, viajero@example.com, +573001234567, aceptó las condiciones del paquete','Todo está correcto, gracias','No quiero más información, acepto las condiciones']){
 assert(validateAcceptance({...acceptance,message}).ok,message);
 assert(!validateAcceptance({...acceptance,message,active_offer:null}).ok,'Natural acceptance still requires a real offer');
 assert(!validateAcceptance({...acceptance,message,last_assistant_message_id:'another-question'}).ok,'Natural acceptance must answer the current offer');
}
pass('Natural, comma-separated and misspelled acceptance is accepted only against the current verified offer');
for (const message of [
  'No',
  'No sé, acepto',
  'Tal vez acepto las condiciones',
  'Me interesa.',
  'No acepto esa reserva.',
  'Acepto, pero cambia las fechas.',
  '¿Confirmo la reserva?',
  'Si hubiera cupo, acepto.',
])
  assert(!validateAcceptance({ ...acceptance, message }).ok, message);
pass('Interest, negation, questions and conditional acceptance never authorize booking');
assert(!validateAcceptance({ ...acceptance, active_offer: null, message: 'Sí' }).ok);
assert(!validateAcceptance({ ...acceptance, section: 'international' }).ok);
assert(!validateAcceptance({ ...acceptance, last_assistant_message_id: 'another-message' }).ok);
assert(!validateAcceptance({ ...acceptance, current_offer_fingerprint: 'changed' }).ok);
pass('No acceptance without the last presented offer in the same context');
assert(!validateAcceptance({ ...acceptance, now: now + 16 * 60000 }).ok);
assert(!validateAcceptance({ ...acceptance, active_offer: { ...offer, total_minor: null } }).ok);
pass('Expired or incomplete offers require a new presentation');
const backend = {
  ok: true,
  request_id: 'confirm-request-one',
  data: {
    committed: true,
    status: 'confirmed',
    booking_id: 'booking-one',
    reference: 'TT-EXAMPLE',
    customer_id: 'customer-one',
    total_minor: 278000000,
    currency: 'COP',
    changes: [{ entity: 'bookings', id: 'booking-one', version: 2 }],
    external_supplier_booking_created: false,
  },
};
const context = {
  backend_authenticated: true,
  section: 'national',
  conversation_id: 'conversation-one',
  request_id: 'confirm-request-one',
  booking_id: 'booking-one',
};
assert(bookingReceipt(backend, context).ok);
assert.equal(bookingReceipt(backend, context).event.detail.source, 'backend');
assert.equal(bookingReceipt(backend, context).external_supplier_booking_created, false);
pass('A committed authenticated backend receipt creates the UI event, without supplier claims');
assert(!bookingReceipt(backend, { ...context, backend_authenticated: false }).ok);
assert(!bookingReceipt({ ...backend, data: { ...backend.data, committed: false } }, context).ok);
assert(!bookingReceipt({ ...backend, data: { ...backend.data, changes: [] } }, context).ok);
assert(!bookingReceipt({ ...backend, request_id: 'other-request' }, context).ok);
pass('User JSON, accepted-but-uncommitted responses and mismatched operations cannot celebrate');
const knowledge = {
  id: 'faq-one',
  question: 'Question',
  answer: 'A reviewed answer',
  section: 'all',
  source_type: 'verified_backend',
  source_ref: 'contract/bookings.create',
  status: 'approved',
  approved_by: 'reviewer',
  approved_at: '2026-12-12T15:00:00Z',
  expires_at: '2027-03-12T15:00:00Z',
  version: 1,
  contains_personal_data: false,
};
assert.equal(
  approvedKnowledge(
    [
      knowledge,
      { ...knowledge, id: 'pending', status: 'pending' },
      { ...knowledge, id: 'pii', contains_personal_data: true },
      { ...knowledge, id: 'expired', expires_at: '2026-12-31T15:00:00Z' },
      { ...knowledge, id: 'model-claim', source_type: 'model_output' },
    ],
    now,
  ).length,
  1,
);
pass('Only reviewed, sourced, current and non-personal knowledge can enter context');
assert(cases.cases.length >= 25);
assert.equal(new Set(cases.cases.map((c) => c.id)).size, cases.cases.length);
assert(cases.cases.every((c) => Array.isArray(c.required) && Array.isArray(c.forbidden)));
pass('Model regression cases have stable IDs and operational assertions');
console.log(
  `\n${checks} policy guard groups passed; ${cases.cases.length} model regression scenarios prepared.`,
);
