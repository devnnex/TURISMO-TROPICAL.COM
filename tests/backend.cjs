const assert = require('node:assert/strict');
const { createRuntime } = require('./apps-script-mock.cjs');
const rt = createRuntime({ sheets: { 'Hoja original': [['NO TOCAR'], ['Dato existente']] } });
const checks = [];
function pass(name) {
  checks.push(name);
  console.log('PASS ' + name);
}
function success(action, payload = {}, opts = {}) {
  const result = rt.post(action, payload, opts);
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.data;
}
function fail(action, payload, code, opts = {}) {
  const result = rt.post(action, payload, opts);
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.error.code, code, JSON.stringify(result));
  return result;
}
function get(entity, id) {
  return success('records.get', { entity, id }).record;
}
const iso = () => new Date(rt.state.clock).toISOString();
function lead(id, name, email) {
  return success('prospects.upsert', {
    id,
    name,
    email,
    session_id: 'session-' + id,
    section: 'national',
    consent_at: iso(),
    consent_reference: 'chat:explicit-example-consent',
  });
}
function quote(id, prospectId, qty = 2) {
  return success('quotes.upsert', {
    id,
    prospect_id: prospectId,
    departure_id: 'S001',
    items: [{ fare_id: 'S001-ADULTO', quantity: qty }],
    status: 'sent',
  });
}
function hold(id, quoteId, hold = true) {
  return success('bookings.create', {
    id,
    quote_id: quoteId,
    expected_quote_version: get('quotes', quoteId).version,
    hold,
  });
}
function confirm(id, requestId) {
  return success(
    'bookings.confirm',
    {
      booking_id: id,
      expected_version: get('bookings', id).version,
      passenger_names: ['Pasajero Prueba Uno','Pasajero Prueba Dos'],
      acceptance: {
        accepted: true,
        accepted_at: iso(),
        reference: 'chat:acepto-viaje-y-condiciones',
        policy_version: 'DEMO-2027-01',
      },
    },
    requestId ? { id: requestId } : {},
  );
}
try {
  const install = rt.call('instalarTurismoTropical');
  assert.equal(install.ok, true);
  assert(rt.sheets.size >= 29);
  assert.equal(rt.records('trips').length, 5);
  assert.equal(rt.records('fares').length, 15);
  assert.equal(rt.records('customers').length, 0);
  assert.equal(rt.ss.getSheetByName('Hoja original').getRange(2, 1).getDisplayValue(), 'Dato existente');
  pass('Installer creates full schema, inventory, fares and conditions; preserves existing sheets');
  const keys = { ...rt.state.properties },
    counts = [rt.records('trips').length, rt.records('catalogs').length];
  rt.call('instalarTurismoTropical');
  assert.deepEqual([rt.records('trips').length, rt.records('catalogs').length], counts);
  assert.equal(rt.state.triggers.length, 1);
  assert.equal(rt.state.properties.TT_HMAC_WORKFLOW, keys.TT_HMAC_WORKFLOW);
  pass('Installation is repeatable without duplicate fixtures, triggers or changed credentials');
  const alternate = get('trips', 'P002');
  const changedName = success('catalog.upsert', {
    entity: 'trips', record: {id: alternate.id, name: 'Cartagena y Santa Marta DEMO'}, expected_version: alternate.version,
  }, {role: 'admin'});
  assert.deepEqual(success('availability.search', {destination:'Cartagena'}).results.map(row=>row.departure.id), ['S001','S002']);
  success('catalog.upsert', {
    entity:'trips', record:{id:alternate.id, name:alternate.name}, expected_version:changedName.version,
  }, {role:'admin'});
  pass('Catalog lookup finds every published departure using editable package names');
  const conflict = createRuntime({ sheets: { TT_CLIENTES: [['Other header'], ['Existing data']] } });
  assert.throws(
    () => conflict.call('instalarTurismoTropical'),
    (e) => e.ttCode === 'SCHEMA_CONFLICT',
  );
  assert.equal(conflict.sheets.size, 1);
  pass('Conflicting existing schema stops before modifying other tables');
  fail('system.health', {}, 'UNAUTHORIZED', { signature: '0'.repeat(64) });
  fail('system.health', {}, 'SIGNATURE_EXPIRED', { timestamp: Math.floor(rt.state.clock / 1000) - 301 });
  fail('prospects.upsert', { name: 'No autorizado' }, 'FORBIDDEN', { role: 'reader' });
  pass('HMAC signature, timestamp window and read-only role');
  const p1 = lead('lead-one', 'Viajera Uno', 'VIAJERA@example.com');
  assert.equal(p1.version, 1);
  const pbody = {
    id: 'lead-replay',
    name: 'Prueba reintento',
    email: 'replay@example.com',
    section: 'national',
  };
  const first = rt.post('prospects.upsert', pbody, { id: 'stable-request-id-0001' }),
    second = rt.post('prospects.upsert', pbody, { id: 'stable-request-id-0001' });
  assert(first.ok && second.ok && second.replayed);
  assert.equal(rt.records('prospects').filter((p) => p.id === 'lead-replay').length, 1);
  fail('prospects.upsert', { ...pbody, name: 'Otro nombre' }, 'IDEMPOTENCY_CONFLICT', {
    id: 'stable-request-id-0001',
  });
  pass('Durable idempotency and conflicting command rejection');
  const lookup = success('identity.resolve', { email: 'viajera@EXAMPLE.com' });
  assert.equal(lookup.prospect.id, 'lead-one');
  fail('prospects.upsert', { email: 'viajera@example.com', name: 'Overwrite' }, 'VERSION_CONFLICT');
  fail('prospects.upsert', { id: 'bad-phone', phone: '3001234567' }, 'VALIDATION_ERROR');
  lead('lead-two', 'Viajero Dos', 'dos@example.com');
  success('prospects.upsert', { id: 'lead-two', expected_version: 1, phone: '+573001112233' });
  fail('prospects.upsert', { email: 'viajera@example.com', phone: '+573001112233' }, 'IDENTITY_CONFLICT');
  pass('Normalized identity, no blind merges and explicit international phone format');
  success('prospects.upsert', {
    id: 'lead-one',
    expected_version: 1,
    notes: '=HYPERLINK("https://invalid.example")',
  });
  const sheet = rt.ss.getSheetByName('TT_PROSPECTOS');
  assert(
    rt.state.writes.some(
      (w) =>
        w.sheet === 'TT_PROSPECTOS' &&
        w.rows.flat().some((v) => typeof v === 'string' && v.startsWith("'=HYPERLINK")),
    ),
  );
  assert(get('prospects', 'lead-one').notes.startsWith('=HYPERLINK'));
  pass('Spreadsheet formula injection is stored as literal text');
  success('conversations.upsert', {
    id: 'conversation-one',
    prospect_id: 'lead-one',
    session_id: 'session-lead-one',
    section: 'national',
  });
  success('messages.append', {
    conversation_id: 'conversation-one',
    section: 'national',
    messages: [{ external_id: 'm-one', role: 'user', content: 'Quiero viajar a Cartagena.', sent_at: iso() }],
  });
  const repeat = success('messages.append', {
    conversation_id: 'conversation-one',
    section: 'national',
    messages: [{ external_id: 'm-one', role: 'user', content: 'Quiero viajar a Cartagena.', sent_at: iso() }],
  });
  assert.equal(repeat.inserted, 0);
  fail(
    'messages.append',
    {
      conversation_id: 'conversation-one',
      section: 'international',
      messages: [{ external_id: 'm-two', role: 'user', content: 'Otro plan', sent_at: iso() }],
    },
    'CONTEXT_CONFLICT',
  );
  assert.equal(get('conversations', 'conversation-one').message_count, 1);
  pass('Section-bound conversations and message-level duplicate protection');
  success('requests.upsert', {
    id: 'request-one',
    prospect_id: 'lead-one',
    section: 'national',
    destination: 'Cartagena',
    adults: 2,
  });
  const q = quote('quote-one', 'lead-one');
  assert.equal(q.total_minor, 190000000);
  assert.equal(q.currency, 'COP');
  fail(
    'quotes.upsert',
    {
      id: 'quote-tamper',
      prospect_id: 'lead-one',
      departure_id: 'S001',
      items: [{ fare_id: 'S001-ADULTO', quantity: 2, unit_amount_minor: 1 }],
    },
    'UNKNOWN_FIELD',
  );
  fail(
    'quotes.upsert',
    {
      id: 'quote-children',
      prospect_id: 'lead-one',
      departure_id: 'S001',
      items: [{ fare_id: 'S001-NINO', quantity: 2 }],
    },
    'PARTY_RULE',
  );
  pass('Authoritative tariffs, exact totals, accommodation and accompanied-child rules');
  const availableBefore = success('availability.get', { departure_id: 'S001' }).available;
  hold('booking-one', 'quote-one');
  fail('quotes.upsert', {
    id:'quote-one', expected_version:1, prospect_id:'lead-one', departure_id:'S001',
    items:[{fare_id:'S001-ADULTO',quantity:3}], status:'sent'
  }, 'QUOTE_IN_USE');
  assert.equal(
    success('availability.get', { departure_id: 'S001' }).available,
    availableBefore - 2,
  );
  assert.equal(rt.records('customers').length, 0);
  fail(
    'bookings.confirm',
    {
      booking_id: 'booking-one',
      expected_version: 1,
      acceptance: {
        accepted: false,
        accepted_at: iso(),
        reference: 'not accepted',
        policy_version: 'DEMO-2027-01',
      },
    },
    'ACCEPTANCE_REQUIRED',
  );
  pass('Pre-reservation holds seats without creating a client or accepting on their behalf');
  const confirmationPayload = {
    passenger_names: ['Pasajero Prueba Uno','Pasajero Prueba Dos'],
    booking_id: 'booking-one',
    expected_version: 1,
    acceptance: {
      accepted: true,
      accepted_at: iso(),
      reference: 'chat:acepto',
      policy_version: 'DEMO-2027-01',
    },
  };
  fail('bookings.confirm', {
    ...confirmationPayload,
    contact: { email: 'VIAJERA@example.com', phone: '+573001234567' },
  }, 'BOOKING_CONTACT_REQUIRED');
  assert.equal(get('bookings', 'booking-one').status, 'pending');
  const confirmed = success('bookings.confirm', confirmationPayload, { id: 'confirm-stable-0001' });
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.external_supplier_booking_created, false);
  assert.equal(confirmed.inventory.departure_id,'S001');
  assert.equal(confirmed.inventory.available,availableBefore-2);
  assert.equal(confirmed.inventory.version,get('departures','S001').version);
  assert.equal(rt.records('customers').length, 1);
  assert.equal(get('prospects', 'lead-one').status, 'won');
  assert.equal(get('departures', 'S001').seats_held, 0);
  assert.equal(get('departures', 'S001').seats_reserved, 2);
  assert.equal(
    rt.post('bookings.confirm', confirmationPayload, { id: 'confirm-stable-0001' }).replayed,
    true,
  );
  assert.equal(rt.records('customers').length, 1);
  pass('Acceptance plus capacity confirms once and converts prospect to one client');
  quote('quote-two', 'lead-one');
  quote('quote-three', 'lead-two');
  hold('booking-two', 'quote-two', false);
  hold('booking-three', 'quote-three', false);
  const dep = get('departures', 'S001');
  success(
    'catalog.upsert',
    { entity: 'departures', record: { id: dep.id, capacity: 4 }, expected_version: dep.version },
    { role: 'admin' },
  );
  confirm('booking-two');
  assert.equal(rt.records('customers').length, 1);
  fail(
    'bookings.confirm',
    {
      booking_id: 'booking-three',
      expected_version: 1,
      acceptance: {
        accepted: true,
        accepted_at: iso(),
        reference: 'aceptado',
        policy_version: 'DEMO-2027-01',
      },
    },
    'INSUFFICIENT_CAPACITY',
  );
  assert.equal(get('prospects', 'lead-two').status, 'quoted');
  assert.equal(get('departures', dep.id).seats_reserved, 4);
  pass('Competing reservations cannot oversell; repeat travelers are not duplicated');
  const payment = success('payments.record', {
    booking_id: 'booking-one',
    kind: 'receipt',
    amount_minor: 10000000,
    currency: 'COP',
    method: 'bank_transfer',
    external_reference: 'BANK-0001',
    paid_at: iso(),
  });
  assert.equal(payment.balance_minor, 180000000);
  const duplicatePayment = success('payments.record', {
    booking_id: 'booking-one',
    kind: 'receipt',
    amount_minor: 10000000,
    currency: 'COP',
    method: 'bank_transfer',
    external_reference: 'BANK-0001',
    paid_at: iso(),
  });
  assert(duplicatePayment.already_recorded);
  fail(
    'payments.record',
    {
      booking_id: 'booking-one',
      kind: 'receipt',
      amount_minor: 1,
      currency: 'USD',
      method: 'cash',
      external_reference: 'USD-1',
      paid_at: iso(),
    },
    'CURRENCY_MISMATCH',
  );
  fail(
    'payments.record',
    {
      booking_id: 'booking-one',
      kind: 'refund',
      amount_minor: 10000001,
      currency: 'COP',
      method: 'bank_transfer',
      external_reference: 'REFUND-too-big',
      paid_at: iso(),
    },
    'REFUND_EXCEEDS_RECEIPTS',
  );
  pass('Ledger deduplicates bank references and rejects wrong currency or excess refunds');
  const cancelled = success('bookings.cancel', {
    booking_id: 'booking-one',
    expected_version: get('bookings', 'booking-one').version,
    reason: 'Cancelación de ejemplo',
    cancellation_fee_minor: 0,
  });
  assert.equal(cancelled.credit_minor, 10000000);
  assert.equal(cancelled.refund_executed, false);
  assert.equal(get('departures', dep.id).seats_reserved, 2);
  success('payments.record', {
    booking_id: 'booking-one',
    kind: 'refund',
    amount_minor: 10000000,
    currency: 'COP',
    method: 'bank_transfer',
    external_reference: 'BANK-REFUND-0001',
    paid_at: iso(),
  });
  assert.equal(get('bookings', 'booking-one').credit_minor, 0);
  pass('Cancellation releases seats, preserves ledger and separates refund execution');
  fail(
    'records.archive',
    {
      entity: 'customers',
      id: confirmed.customer_id,
      expected_version: get('customers', confirmed.customer_id).version,
    },
    'REFERENCED_RECORD',
    { role: 'admin' },
  );
  pass('Referenced client records cannot be silently removed');
  const removedId='request-withdrawn';
  const removedRequest=success('requests.upsert',{id:removedId,prospect_id:'lead-two',section:'national',destination:'Cartagena',adults:2});
  const removedQuote=success('quotes.upsert',{id:'quote-withdrawn',prospect_id:'lead-two',request_id:removedId,departure_id:'S001',items:[{fare_id:'S001-ADULTO',quantity:2}],status:'sent'});
  fail('records.hide',{entity:'requests',id:removedId},'FORBIDDEN');
  success('records.hide',{entity:'requests',id:removedId,booking_id:''},{role:'admin'});
  fail('bookings.create',{quote_id:'quote-withdrawn',expected_quote_version:removedQuote.version},'REQUEST_WITHDRAWN');
  fail('requests.upsert',{id:removedId,expected_version:removedRequest.version,notes:'Cambio posterior'},'REQUEST_WITHDRAWN');
  pass('Withdrawn requests cannot be edited or become bookings');
  const follow = success('followups.upsert', {
    id: 'follow-one',
    prospect_id: 'lead-two',
    due_at: iso(),
    purpose: 'Seguimiento de ejemplo',
  });
  const claimed = success('tasks.claim', { worker_id: 'test-worker', limit: 1 });
  assert.equal(claimed.tasks.length, 1);
  fail(
    'tasks.complete',
    { task_id: claimed.tasks[0].id, worker_id: 'another-worker', lease_token: 'invalid' },
    'LEASE_CONFLICT',
  );
  success('tasks.complete', {
    task_id: claimed.tasks[0].id,
    worker_id: 'test-worker',
    lease_token: claimed.tasks[0].lease_token,
    result: { sent: false, reason: 'test' },
  });
  assert.equal(get('followups', follow.followup_id).status, 'completed');
  pass('Follow-up queue uses leases, worker ownership and explicit acknowledgments');
  const d2 = get('departures', 'S001');
  success(
    'catalog.upsert',
    { entity: 'departures', record: { id: d2.id, capacity: 20 }, expected_version: d2.version },
    { role: 'admin' },
  );
  quote('quote-hold-expiry', 'lead-two');
  hold('booking-hold-expiry', 'quote-hold-expiry');
  rt.advance(31 * 60000);
  const effective = success('availability.get', { departure_id: dep.id });
  assert.equal(effective.held, 0);
  quote('quote-after-expiry', 'lead-two');
  hold('booking-after-expiry', 'quote-after-expiry');
  assert.equal(get('bookings', 'booking-hold-expiry').status, 'expired');
  assert.equal(get('departures', dep.id).seats_held, 2);
  pass('Expired holds stop counting and are durably released before new allocations');
  // Cause a real partial multi-table write, then retry the exact operation through doPost.
  const recoverPayload = {
    passenger_names: ['Pasajero Prueba Uno','Pasajero Prueba Dos'],
    booking_id: 'booking-after-expiry',
    expected_version: get('bookings', 'booking-after-expiry').version,
    acceptance: {
      accepted: true,
      accepted_at: iso(),
      reference: 'acepto-recuperacion',
      policy_version: 'DEMO-2027-01',
    },
  };
  rt.state.fault = (name, row) => name === 'TT_PROSPECTOS' && row >= 2;
  const fault = rt.post('bookings.confirm', recoverPayload, { id: 'recover-confirm-0001' });
  assert.equal(fault.ok, false);
  assert.equal(fault.error.code, 'INTERNAL_ERROR');
  const recovered = rt.post('bookings.confirm', recoverPayload, { id: 'recover-confirm-0001' });
  assert.equal(recovered.ok, true, JSON.stringify(recovered));
  assert.equal(recovered.replayed, true);
  assert.equal(get('bookings', 'booking-after-expiry').status, 'confirmed');
  assert.equal(rt.records('customers').length, 2);
  assert.equal(
    rt.records('inventory').filter((m) => m.booking_id === 'booking-after-expiry' && m.kind === 'confirm')
      .length,
    1,
  );
  assert(rt.records('operations').every((o) => o.state === 'committed' && o.plan_json === ''));
  pass('Injected mid-write failure recovers from journal without duplicate clients or seat movements');
  const f2 = success('followups.upsert', {
    id: 'follow-lease-expiry',
    prospect_id: 'lead-two',
    due_at: iso(),
    purpose: 'Reintento tras concesión vencida',
  });
  success('tasks.claim', { worker_id: 'worker-who-disappears', limit: 1, lease_seconds: 30 });
  rt.advance(31000);
  const maintenance = rt.call('mantenimientoTurismoTropical');
  assert(maintenance.ok);
  assert.equal(rt.records('tasks').find((t) => t.id === f2.task_id).status, 'ready');
  pass('Scheduled maintenance restores expired leases without sending messages');
  const sync = success('sync.pull', { cursor: 0, limit: 5, include_records: true });
  assert(sync.events.length === 5 && sync.has_more);
  const sync2 = success('sync.pull', { cursor: sync.next_cursor, cursor_epoch: sync.cursor_epoch, limit: 5 });
  assert(sync2.events[0].seq > sync.events.at(-1).seq);
  fail('sync.pull', { cursor: sync.next_cursor, cursor_epoch: 'wrong-epoch' }, 'CURSOR_RESET');
  pass('Monotonic paged sync cursor and reset detection');
  fail('catalog.upsert', { entity: 'fares', record: { id: 'fake-fare', amount_minor: 1 } }, 'FORBIDDEN');
  rt.state.busy = true;
  fail('system.health', {}, 'BUSY');
  rt.state.busy = false;
  assert(!rt.state.logs.some((x) => x.includes(rt.state.properties.TT_HMAC_WORKFLOW)));
  pass('Workflow cannot edit tariffs, contention is retryable and secrets are not logged');
  const policy = get('policies', 'POL-P001');
  fail(
    'catalog.upsert',
    {
      entity: 'policies',
      record: { id: policy.id, cancellation: 'New terms' },
      expected_version: policy.version,
    },
    'POLICY_VERSION_REQUIRED',
    { role: 'admin' },
  );
  pass('Accepted conditions cannot be silently replaced under the same policy version');
  const family = success('quotes.upsert', {
    id: 'quote-family',
    prospect_id: 'lead-two',
    departure_id: 'S001',
    items: [
      { fare_id: 'S001-ADULTO', quantity: 2 },
      { fare_id: 'S001-NINO', quantity: 1 },
    ],
    child_ages: [8],
    status: 'sent',
  });
  assert.equal(family.total_minor, 285000000);
  fail(
    'quotes.upsert',
    {
      id: 'quote-baby',
      prospect_id: 'lead-two',
      departure_id: 'S001',
      items: [
        { fare_id: 'S001-ADULTO', quantity: 1 },
        { fare_id: 'S001-NINO', quantity: 1 },
      ],
      child_ages: [1],
    },
    'CHILD_AGE_UNSUPPORTED',
  );
  pass('Family pricing requires actual child ages and rejects unsupported infant tariffs');
  const settings = success('settings.get', {}, { role: 'admin' });
  const mode = settings.records.find((c) => c.id === 'environment.mode');
  fail(
    'settings.patch',
    { items: [{ id: mode.id, value: 'production', expected_version: mode.version }] },
    'AGENCY_DETAILS_REQUIRED',
    { role: 'admin' },
  );
  assert.equal(success('catalog.get').environment, 'sandbox');
  pass('Demo remains isolated until real agency identity and privacy details are configured');
  const customerSheet = rt.ss.getSheetByName('TT_CLIENTES');
  customerSheet.data[0][0] = 'changed_header';
  fail('records.get', { entity: 'customers', id: confirmed.customer_id }, 'SCHEMA_CONFLICT');
  customerSheet.data[0][0] = 'id';
  pass('Runtime schema changes are detected before interpreting or writing customer data');
  const booking = get('bookings', 'booking-after-expiry');
  const traveler = rt.records('travelers').find(row => row.booking_id === booking.id);
  success('travelers.upsert', {
    id: traveler.id,
    expected_version: traveler.version,
    booking_id: booking.id,
    name: 'Titular de ejemplo',
    birth_date: '1990-01-01',
    document_type: 'CC',
    document_number: 'DEMO10001',
  });
  success('documents.upsert', {
    id: 'document-one',
    booking_id: booking.id,
    traveler_id: traveler.id,
    expected_version: traveler.version,
    kind: 'voucher',
    label: 'Voucher de ejemplo',
    url: 'https://example.com/private-voucher',
  });
  fail(
    'documents.upsert',
    { id: 'bad-doc', booking_id: booking.id, kind: 'voucher', label: 'Invalid', url: 'javascript:alert(1)' },
    'VALIDATION_ERROR',
  );
  pass('Traveler records and HTTPS document references stay linked to their booking');
  const signedHelper = require('../integration/backend-client.cjs');
  const helperCommand = signedHelper.createCommand('system.health', {}, 'server-helper-test-0001');
  const signed = signedHelper.signCommand(
    helperCommand,
    rt.state.properties.TT_HMAC_WORKFLOW,
    rt.state.clock,
  );
  assert.equal(
    JSON.parse(rt.context.doPost({ postData: { contents: JSON.stringify(signed) } }).text).ok,
    true,
  );
  pass('Server integration helper produces signatures accepted by the actual doPost');
  console.log(
    `\n${checks.length} backend suites passed against the actual code.gs with Google service mocks.`,
  );
} catch (error) {
  console.error(error);
  process.exit(1);
}
