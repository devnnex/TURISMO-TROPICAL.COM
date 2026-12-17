'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {createGateway} = require('../integration/gateway.cjs');
const {createServer} = require('../server.cjs');
const {createRuntime} = require('./apps-script-mock.cjs');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-package-booking-'));
  fs.writeFileSync(path.join(root, '.env'), 'TT_SESSION_SECRET=isolated-package-booking-regression\n');
  const runtime = createRuntime();
  runtime.state.clock = Date.now();
  runtime.call('instalarTurismoTropical');
  const trip = runtime.records('trips').find(record => record.id === 'DEMO-VIAJE-CTG');
  const departure = runtime.records('departures').find(record => record.trip_id === trip.id);
  const unexpectedInference = [];
  const gateway = createGateway({
    root,
    backendCall: (action, payload, id, role) => runtime.post(action, payload, {id, role}),
    fetchWorkflow: async (url, options) => {
      const job = gateway.store.ticket(JSON.parse(options.body).ticket);
      if (url.endsWith('/turismo-tropical-stream-v1')) {
        unexpectedInference.push(job.id);
        throw new Error('A catalog or reservation turn reached the advisory model');
      }
      const prepared = await gateway.controller.prepare(job);
      if (prepared.requires_model) unexpectedInference.push(job.id);
      const result = await gateway.controller.complete(job, null);
      return {ok: true, json: async () => result};
    },
  });
  const server = createServer({root: path.resolve(__dirname, '..'), gateway});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let sequence = 0;

  async function traveler(label, history = [], savedDialog = null) {
    const session = await fetch(base + '/api/session');
    assert.equal((await session.json()).data.connected, true);
    const cookie = session.headers.get('set-cookie').split(';')[0];
    const owner = cookie.slice(cookie.indexOf('=') + 1).split('.')[0];
    const id = `conversation-package-${label}`;
    const section = 'inspiration';
    let cursor = 0;

    async function command(action, payload) {
      const response = await fetch(base + '/api/gateway', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Cookie: cookie, Origin: base},
        body: JSON.stringify({protocol: 'tt-gateway-v1', action, request_id: `package-operation-${++sequence}`, payload}),
        signal: AbortSignal.timeout(4000),
      });
      const result = await response.json();
      assert.equal(result.ok, true, JSON.stringify(result.error));
      return result.data;
    }

    const push = intent => command('sync.push', {intent});
    await push({type: 'record.patch', collection: 'conversations', id, patch: {id, section}});
    if (history.length) {
      const record = gateway.controller.assertConversation(owner, id);
      const messages = history.map(([role, text], index) => ({
        id: `${id}-${index}`, role, text, at: new Date().toISOString(),
      }));
      gateway.store.saveRecord(owner, 'conversations', {...record, messages}, record.serverVersion + 1);
    }
    if (savedDialog) {
      gateway.controller.saveDialog(owner, id, {...gateway.controller.dialog(owner, id), ...savedDialog});
    }

    return {
      state: () => gateway.controller.dialog(owner, id),
      async say(content) {
        await push({type: 'messages.append', collection: 'conversations', id, section,
          messages: [{external_id: `package-message-${++sequence}`, role: 'user', content}]});
        const {job_id} = await push({type: 'chat.reply.request', conversation_id: id, section});
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const updates = await command('sync.pull', {cursor});
          cursor = updates.cursor;
          const job = gateway.store.job(job_id);
          assert.notEqual(job.status, 'failed', JSON.stringify(job.error));
          if (job.status === 'completed') {
            const reply = updates.updates.findLast(update => update.record?.id === id)?.record.messages.at(-1);
            if (reply?.role === 'assistant') return reply.text;
          }
          await wait(15);
        }
        assert.fail(`No reply for ${content}: ${JSON.stringify(gateway.store.job(job_id))}`);
      },
    };
  }

  try {
    const fresh = await traveler('fresh');
    const packages = await fresh.say('Hola tienes paquetes para Cartagena?');
    assert.match(packages, /Cartagena.*4 días.*3 noches.*\(A\)/s);
    assert(packages.includes(departure.departure_date), packages);
    assert.match(packages, /EJEMPLO/i);
    assert.doesNotMatch(packages, /Paquete B|hotel de 4 estrellas|te gustaría que/i);

    const selection = await fresh.say('A');
    assert.match(selection, /Cuántos adultos/i);
    assert(selection.includes(departure.departure_date), selection);
    assert.equal(fresh.state().selected_departure, departure.id);
    const travelerCount = await fresh.say('Viajaremos 3');
    assert.match(travelerCount, /3 adulto\(s\).*menores/i);
    assert.doesNotMatch(travelerCount, /un momento|cuántos adultos/i);
    assert.equal(fresh.state().slots.adults, 3);
    const acknowledgment = await fresh.say('Ok');
    assert.match(acknowledgment, /menores/i);
    assert.doesNotMatch(acknowledgment, /cuántos adultos/i);

    const contact = await fresh.say('No');
    assert.match(contact, /nombre/i);
    assert.equal(fresh.state().slots.children_count, 0);
    assert.match(await fresh.say('Alex Ejemplo, alex-viajero@example.test, +573000000129'), /Autorizas/i);
    const summary = await fresh.say('Sí, autorizo');
    assert.match(summary, /3 adulto\(s\)/i);
    assert.match(summary, /Alex Ejemplo/);
    assert.match(summary, /demostración/i);
    assert.equal(runtime.records('bookings').filter(record => record.status === 'confirmed').length, 0);
    assert.match(await fresh.say('Listo, adelante'), /quedó registrada y confirmada/i);
    const bookings = runtime.records('bookings').filter(record => record.status === 'confirmed');
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].departure_id, departure.id);
    assert.equal(bookings[0].travelers, 3);
    assert.match(bookings[0].reference, /^TT-[A-F0-9]{10}$/);

    const byDuration = await traveler('duration');
    await byDuration.say('Hola tienes paquetes para Cartagena?');
    assert.match(await byDuration.say('El de 3 y 4'), /Cuántos adultos/i);
    assert.equal(byDuration.state().selected_departure, departure.id);

    const older = await traveler('legacy', [
      ['user', 'Hola tienes paquetes para Cartagena?'],
      ['assistant', '¿Te gustaría que te proporcione más detalles sobre el Paquete A de 3 noches o el Paquete B de 4 noches?'],
      ['user', 'A'],
      ['assistant', '¿Te gustaría que te proporcione más detalles sobre el Paquete A de 3 noches o el Paquete B de 4 noches?'],
      ['user', 'No, ese me gusta, me apuntaré a ese, ¿cuándo salen?'],
      ['assistant', 'El Paquete A incluye 3 noches en un hotel de 4 estrellas y un tour. ¿Podrías indicarme cuántos adultos viajan?'],
      ['user', 'Viajaremos 3'],
      ['assistant', 'Perfecto, viajarán 3 adultos. Ahora voy a verificar la disponibilidad del Paquete A y las fechas de salida. Un momento, por favor.'],
    ], {capture_version: 1, discovery: {selected_region: 'Cartagena'}, slots: {destination: 'Cartagena', child_ages: []}});
    assert.equal(older.state().slots.adults, undefined);
    const recovered = await older.say('Ok');
    assert.match(recovered, /menores/i);
    assert.doesNotMatch(recovered, /cuántos adultos|hotel de 4 estrellas|un momento/i);
    assert.equal(older.state().slots.adults, 3);

    const olderChoice = await traveler('legacy-choice', [
      ['user', 'Hola tienes paquetes para Cartagena?'],
      ['assistant', '¿Te gustaría que te proporcione más detalles sobre el Paquete A de 3 noches o el Paquete B de 4 noches?'],
    ]);
    assert.match(await olderChoice.say('A'), /Cuántos adultos/i);
    assert.equal(olderChoice.state().selected_departure, departure.id);
    const ambiguousChoice = await traveler('undated-legacy-choice', [
      ['user', 'Hola tienes paquetes para Cartagena?'],
      ['assistant', '¿Prefieres el Paquete A o el Paquete B de 3 noches?'],
    ]);
    assert.match(await ambiguousChoice.say('A'), /No pude identificar una sola salida/);
    assert.equal(ambiguousChoice.state().selected_departure, null);

    const olderInquiry = await traveler('legacy-inquiry', [
      ['user', 'Hola tienes paquetes para Cartagena?'],
      ['assistant', '¿Te gustaría saber sobre un tipo específico de paquete, como hotel, tour o una combinación de ambos?'],
    ]);
    assert.match(await olderInquiry.say('Si ambos'), /Cartagena.*\(A\)/s);
    const requestedDates = await olderChoice.say('No, ese me gusta, me apuntaré a ese, ¿cuándo salen?');
    assert(requestedDates.includes(departure.departure_date), requestedDates);
    assert.doesNotMatch(requestedDates, /hotel de 4 estrellas|un momento/i);
    assert.deepEqual(unexpectedInference, []);
    console.log('PASS Public chat lists the published Cartagena departure, understands letters and durations, recovers the party size from older messages and confirms a single three-person booking.');
  } finally {
    await new Promise(resolve => server.close(resolve));
    gateway.close();
    fs.rmSync(root, {recursive: true, force: true});
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
