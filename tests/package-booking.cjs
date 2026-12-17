'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {createGateway} = require('../integration/gateway.cjs');
const {createServer} = require('../server.cjs');
const {createRuntime} = require('./apps-script-mock.cjs');
const {contactDetails}=require('../integration/customer-details.cjs');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-package-booking-'));
  fs.writeFileSync(path.join(root, '.env'), 'TT_SESSION_SECRET=isolated-package-booking-regression\n');
  const runtime = createRuntime();
  runtime.state.clock = Date.now();
  runtime.call('instalarTurismoTropical');
  const trip = runtime.records('trips').find(record => record.id === 'P001');
  const departure = runtime.records('departures').find(record => record.trip_id === trip.id);
  const unexpectedInference = [];
  let catalogReads=0;
  const gateway = createGateway({
    root,
    backendCall: (action, payload, id, role) => {
      if(action==='availability.search')catalogReads++;
      return runtime.post(action, payload, {id, role});
    },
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
    const all = await fresh.say('Hola');
    assert.match(all,/Espero que te encuentres muy bien/i);
    for(const name of ['Cartagena','Santa Marta','San Andrés','Eje Cafetero','Medellín'])assert(all.includes(name),all);
    assert.doesNotMatch(all,/Punta Cana/);
    assert.match(await fresh.say('No, gracias'),/continuar|otro paquete/i);
    assert.match(await fresh.say('¿Qué opinas del fútbol?'),/viajes, planes y reservas/i);
    const packages = await fresh.say('Hola tienes paquetes para Cartagena?');
    assert.match(packages, /Cartagena.*\(A\).*4 días.*3 noches/s);
    assert.match(packages,/\*\*VIERNES, 15 DE ENERO DE 2027\*\*/);
    assert.match(packages,/\*\*\$\s*950\.000\*\*/);
    assert.match(packages, /EJEMPLO/i);
    assert.doesNotMatch(packages, /Paquete B|Santa Marta|hotel de 4 estrellas|te gustaría que/i);
    assert.match(await fresh.say('¿A qué hora sale Cartagena?'),/06:00/);
    assert.match(await fresh.say('¿Cuánto cuesta Cartagena?'),/950[.,]000/);
    assert.match(await fresh.say('¿Qué hotel tiene Cartagena?'),/Hotel Caribe Demo/);
    assert.match(await fresh.say('¿Cuántos cupos quedan en Cartagena?'),/40 cupos/);
    assert.equal(catalogReads,1,'Repeated price, hotel, date and capacity questions use the same preloaded catalog');

    const selection = await fresh.say('A');
    assert.match(selection, /Cuántos adultos/i);
    assert.match(selection,/15 DE ENERO DE 2027/);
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
    assert.match(await fresh.say('Sí, autorizo'), /nombres completos/i);
    const summary = await fresh.say('Alex Ejemplo, Sam Prueba, Noa Viajero');
    assert.match(summary, /3 adulto\(s\)/i);
    assert.match(summary, /Alex Ejemplo/);
    assert.match(summary, /demostración/i);
    assert.equal(runtime.records('bookings').filter(record => record.status === 'confirmed').length, 0);
    assert.equal(runtime.records('departures').find(record=>record.id===departure.id).seats_held,0);
    assert.match(await fresh.say('Listo, adelante'), /quedó registrada y confirmada/i);
    const bookings = runtime.records('bookings').filter(record => record.status === 'confirmed');
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].departure_id, departure.id);
    assert.equal(bookings[0].travelers, 3);
    assert.match(bookings[0].reference, /^TT-[A-F0-9]{10}$/);
    assert.equal(runtime.records('travelers').filter(record=>record.booking_id===bookings[0].id).length,3);
    const nextVisitor=await traveler('after-reservation');
    assert.match(await nextVisitor.say('¿Cuántos cupos quedan en Cartagena?'),/37 cupos/);
    assert.equal(catalogReads,1,'Committed inventory reaches the next traveler without a Sheets search');
    const repeatedContact=await traveler('returning-contact-new-session');
    await repeatedContact.say('Quiero viajar a Cartagena');
    await repeatedContact.say('2 adultos sin menores');
    assert.match(await repeatedContact.say('Alex Ejemplo, alex-viajero@example.test, +573000000129'),/Autorizas/i);
    assert.match(await repeatedContact.say('Autorizo'),/nombres completos/i);
    const revisit=await repeatedContact.say('Alex Ejemplo, Sol Prueba');
    assert.match(revisit,/Resumen de la reserva/i);
    assert.match(await repeatedContact.say('Acepto y confirmo la reserva'),/quedó registrada y confirmada/i);
    const contactBookings=runtime.records('bookings').filter(record=>record.status==='confirmed');
    assert.equal(contactBookings.length,2);
    assert.equal(new Set(contactBookings.map(record=>record.customer_id)).size,2,'A new public session does not inherit the previous customer record');
    assert.match(await nextVisitor.say('¿Cuántos cupos quedan en Cartagena?'),/35 cupos/);

    const medellin=await traveler('medellin-short-answers');
    await medellin.say('Hola');
    assert.match(await medellin.say('5'),/Medellín y Encanto de Guatapé/);
    assert.match(await medellin.say('si'),/Cuántos adultos/);
    const nextQuestion=await medellin.say('2, no niños');
    assert.match(nextQuestion,/nombre/i);
    assert.doesNotMatch(nextQuestion,/cuántos adultos|viajan menores/i);
    assert.equal(medellin.state().slots.adults,2);
    assert.equal(medellin.state().slots.children_count,0);
    assert.match(await medellin.say('Luis Ejemplo, luis-medellin@example.test'),/número de teléfono/i);
    assert.match(await medellin.say('573001234567'),/Autorizas/i);
    assert.match(await medellin.say('Autorizo'),/nombres completos/i);
    const medellinSummary=await medellin.say('Luis Ejemplo, Luz Prueba');
    assert.match(medellinSummary,/Teléfono: \+573001234567/);
    assert.match(medellinSummary,/2 adulto\(s\)/);
    assert.match(await medellin.say('Confirmo y acepto'),/quedó registrada y confirmada/i);
    const phoneContext={question:{field:'contact',fields:['phone']}};
    const partial=contactDetails('612345678',phoneContext);
    assert.equal(partial.details.phone,undefined);
    assert.equal(contactDetails('+34',phoneContext,{},partial.review).details.phone,'+34612345678');
    console.log('PASS A traveler books Medellín with “2, no niños” and a Colombian number without a plus, without repeating either answer.');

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
    assert.match(requestedDates,/15 DE ENERO DE 2027/);
    assert.doesNotMatch(requestedDates, /hotel de 4 estrellas|un momento/i);

    const lastSeats=runtime.records('departures').find(record=>record.id==='S002');
    assert.equal(runtime.post('catalog.upsert',{
      entity:'departures',record:{id:lastSeats.id,capacity:4},expected_version:lastSeats.version,
    },{role:'admin'}).ok,true);
    const contenders=await Promise.all(['alba','lucia'].map(async (name,index)=>{
      const guest=await traveler(name);
      await guest.say('Quiero viajar a Santa Marta');
      await guest.say('4 adultos sin menores');
      await guest.say(`${name} Prueba, ${name}-qa@example.test, +57300123456${index}`);
      await guest.say('Sí, autorizo');
      assert.match(await guest.say('Sol Prueba, Ana Prueba, Eva Prueba, Paz Prueba'),/resumen de la reserva/i);
      return guest;
    }));
    const decisions=await Promise.all(contenders.map(guest=>guest.say('Acepto y confirmo la reserva')));
    assert.equal(decisions.filter(text=>/quedó registrada y confirmada/i.test(text)).length,1);
    assert.equal(decisions.filter(text=>/disponibilidad o la vigencia cambió/i.test(text)).length,1);
    const soldOut=runtime.records('departures').find(record=>record.id==='S002');
    assert.equal(soldOut.seats_reserved,4);
    assert.equal(soldOut.status,'full');
    assert.match(await nextVisitor.say('¿Cuántos cupos quedan en Santa Marta?'),/salida está completa/i);
    assert.deepEqual(unexpectedInference, []);
    console.log('PASS Catalog facts, booking after contextual acceptance, updated inventory and concurrent confirmations without overselling.');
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
