const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {Store}=require('../integration/store.cjs');const {Controller}=require('../integration/controller.cjs');const {createRuntime}=require('./apps-script-mock.cjs');const {planAdvice,runAdvice}=require('../integration/advice.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tt-controller-')),store=new Store(path.join(dir,'test.sqlite')),rt=createRuntime();rt.state.clock=Date.now();rt.call('instalarTurismoTropical');const events=[];
 let loseAssistantResponse=false,lostResponses=0;
 const c=new Controller({store,config:()=>({model:'liquid/lfm-3-1.7b:free',fallbackModel:'recursive/flint-v1.1:free'}),queueReceipt:()=>({queued:true}),onEvent:(owner,type,data)=>events.push({owner,type,data}),backendCall:(a,p,id,role)=>{rt.state.clock=Date.now();const result=rt.post(a,p,{id,role});if(loseAssistantResponse&&a==='messages.append'&&p.messages?.[0]?.role==='assistant'){loseAssistantResponse=false;lostResponses++;throw Error('Injected response loss after commit');}return result;}});
 try{
  const owner='session-test-owner',conversation='conversation-test-one';await c.metadata(owner,{id:conversation,section:'national'},'metadata-test-one');
  let sequence=0;
  async function say(text,planner=null){const id='test-job-'+(++sequence);await c.append(owner,conversation,'national',[{external_id:'message-test-'+sequence,role:'user',content:text,sent_at:new Date().toISOString()}],id+'-input');const job=store.addJob(id,owner,conversation,{section:'national',createdAt:new Date().toISOString()});await c.prepare(job);let result;try{result=await c.complete(job,planner);}catch(e){if(e.code!=='BACKEND_UNREACHABLE')throw e;await new Promise(r=>setTimeout(r,5));result=await c.complete(job,planner);}assert.equal(result.ok,true);return result.data.updates[0].record.messages.at(-1).text;}
  assert((await say('Quiero viajar a Cartagena')).includes('Cuántos adultos'));
  assert((await say('Somos 2 adultos y no hay menores')).includes('nombre'));
  assert((await say('Me llamo Ana Ejemplo, mi correo es ana-test@example.com, +573001002003')).includes('Autorizas'));
  assert.match(await say('Sí autorizo'), /nombres completos/);
  const quote=await say('Ana Ejemplo, Luz Prueba');assert(quote.includes('Titular: Ana Ejemplo'));assert(quote.includes('Total de demostración'));assert.equal(rt.records('customers').length,0);
  const leads = events.filter(event => event.type === 'request.created');
  assert.equal(leads.length,1);
  assert.equal(leads[0].owner,'__owners__');
  assert.equal(leads[0].data.request.date,rt.records('requests')[0].departure_date);
  assert(!store.events({role:'client',id:owner}).some(event => event.type === 'request.created'));
  const d=c.dialog(owner,conversation);assert(d.offer?.displayed);assert(d.offer.message_id);
  const prepared=store.get('prepared:test-job-3');assert(!JSON.stringify(prepared.body).includes('ana-test@example.com'),'Email must not be sent to model');
  loseAssistantResponse=true;const confirmed=await say('Acepto las condiciones y confirmo la reserva');assert(confirmed.includes('quedó registrada y confirmada'),confirmed);assert(confirmed.includes('comprobante al correo que confirmaste'));assert.equal(lostResponses,1);assert.equal(rt.records('customers').length,1);assert.equal(rt.records('bookings').filter(b=>b.status==='confirmed').length,1);
  assert.equal(events.filter(e=>e.type==='booking.confirmed'&&e.owner===owner).length,1);assert.equal(events.filter(e=>e.type==='booking.confirmed'&&e.owner==='__owners__').length,1);
  await say('Sí');assert.equal(rt.records('bookings').filter(b=>b.status==='confirmed').length,1);assert.equal(events.filter(e=>e.type==='booking.confirmed'&&e.owner===owner).length,1);
  assert.throws(()=>c.assertConversation('different-session',conversation),e=>e.code==='FORBIDDEN');
  const b=rt.records('bookings').find(b=>b.status==='confirmed');assert.equal(rt.records('departures').find(r=>r.id===b.departure_id).seats_reserved,2);
  assert.equal(store.record(owner,'bookings',b.id).payment_status,'unpaid');
  await c.api('payments.record',{
   booking_id:b.id, kind:'receipt', amount_minor:Number(b.total_minor), currency:'COP',
   method:'bank_transfer', external_reference:'TEST-BANK-01', paid_at:new Date().toISOString()
  },'test-payment-confirmed-01','admin');
  await c.refreshPayments();
  assert.equal(store.record(owner,'bookings',b.id).payment_status,'paid');
  assert.equal(events.filter(e=>e.type==='request.created').length,1);
  assert.equal(events.filter(e=>e.type==='booking.confirmed'&&e.owner==='__owners__').length,1);

  const commercialOwner='session-commercial-test',commercialConversation='conversation-commercial-test';await c.metadata(commercialOwner,{id:commercialConversation,section:'national'},'metadata-commercial-test');
  async function sayCommercial(text){
   const n=++sequence,jobId='commercial-job-'+n,userId='commercial-message-'+n;
   await c.append(commercialOwner,commercialConversation,'national',[{external_id:userId,role:'user',content:text,sent_at:new Date().toISOString()}],jobId+'-input');
   const job=store.addJob(jobId,commercialOwner,commercialConversation,{section:'national',user_message_id:userId,createdAt:new Date().toISOString()});
   const plan=planAdvice(job,c);let result;
   if(plan)result=await runAdvice({job,controller:c,store,config:()=>({n8nUrl:'https://unused.invalid'}),fetchWorkflow:async()=>{throw Error('Unexpected model call for a deterministic commercial turn');},publish:()=>{},contexts:new Map(),plan});
   else{const prepared=await c.prepare(job);assert.equal(prepared.requires_model,false,'Known catalog and booking steps should not wait on a language model');result=await c.complete(job,null);}
   assert.equal(result.ok,true);
   return result.data.updates[0].record.messages.at(-1).text;
  }
  const list=await sayCommercial('Ver planes publicados');assert(list.includes('1.')&&list.includes('2.'));
  const commercial=c.dialog(commercialOwner,commercialConversation),second=commercial.commercial.offers[1];assert(second?.departure_id&&second.destination);
  const kept=await sayCommercial('No, está bien, gracias');assert.equal(kept,'¡Perfecto! ¿Te gustaría continuar con alguno de los planes que te compartí o prefieres que revisemos otro paquete turístico?');assert.equal(c.dialog(commercialOwner,commercialConversation).commercial.active,true);
  const selected=await sayCommercial('Sí, me interesa el segundo');assert(selected.includes(second.destination));assert.equal(c.dialog(commercialOwner,commercialConversation).selected_departure,second.departure_id);
  assert((await sayCommercial('No, ese no')).includes('dejamos ese plan por fuera'));assert(c.dialog(commercialOwner,commercialConversation).commercial.rejected_departure_ids.includes(second.departure_id));
  const alternatives=await sayCommercial('Sí, muéstrame otra alternativa');assert(alternatives.includes('1.')&&alternatives.includes('2.'));const alternative=c.dialog(commercialOwner,commercialConversation).commercial.offers[0];assert(alternative?.departure_id&&alternative.departure_id!==second.departure_id);
  assert((await sayCommercial('Sí, me interesa el primero')).includes(alternative.destination));assert.equal(c.dialog(commercialOwner,commercialConversation).selected_departure,alternative.departure_id);
  assert((await sayCommercial('Sí, perfecto')).includes('¿Cuántos adultos viajan?'));assert.equal(c.dialog(commercialOwner,commercialConversation).selected_departure,alternative.departure_id);
  assert((await sayCommercial('Listo, quiero reservar para cuatro personas')).includes('Tengo anotados 4 viajeros'));assert.equal(c.dialog(commercialOwner,commercialConversation).slots.party_total,4);
  assert((await sayCommercial('Somos cuatro adultos y no hay menores. Me llamo Ana Prueba, mi correo es ana-prueba@example.com, +573001002004')).includes('¿Autorizas'));
  assert.match(await sayCommercial('Sí autorizo'), /nombres completos/);
  const summary=await sayCommercial('Ana Prueba, Luz Prueba, Eva Prueba, Sol Prueba');assert(summary.includes('Titular: Ana Prueba'));assert(summary.includes(alternative.destination));assert(summary.includes('4 adulto(s)'));
  const finalReply=await sayCommercial('Acepto las condiciones y confirmo la reserva');assert(finalReply.includes('quedó registrada y confirmada'));assert(finalReply.includes('comprobante al correo que confirmaste'));
  const fourTravelerBooking=rt.records('bookings').find(b=>b.status==='confirmed'&&b.travelers===4);assert(fourTravelerBooking);assert.equal(fourTravelerBooking.departure_id,alternative.departure_id);assert.equal(store.record(commercialOwner,'bookings',fourTravelerBooking.id).status,'confirmed');assert(events.some(e=>e.type==='booking.confirmed'&&e.owner==='__owners__'&&e.data.committed===true));assert.equal(c.dialog(commercialOwner,commercialConversation).commercial.intent,'completed');
  assert.equal(planAdvice({id:'exit-check',owner:commercialOwner,conversation_id:commercialConversation,body:{section:'national',user_message_id:'commercial-message-'+sequence}},c),null);
  console.log('PASS Continuity I–N: soft decline stays open, second package remains bound, known data is reused, explicit acceptance confirms a four-traveler booking and notifies the admin record.');
  const exitConversation='conversation-commercial-exit';await c.metadata(commercialOwner,{id:exitConversation,section:'national'},'metadata-commercial-exit');const exitState={slots:{child_ages:[]},offers:[],commercial:{active:true,intent:'browsing',pending_question:'package_choice',offers:[{departure_id:'depart-one',destination:'Cartagena'}]},cycle:0};c.saveDialog(commercialOwner,exitConversation,exitState);
  const exitMessage='commercial-exit-message';await c.append(commercialOwner,exitConversation,'national',[{external_id:exitMessage,role:'user',content:'No, gracias, ya no estoy interesado',sent_at:new Date().toISOString()}],'append-commercial-exit');const exitJob=store.addJob('commercial-exit-job',commercialOwner,exitConversation,{section:'national',user_message_id:exitMessage,createdAt:new Date().toISOString()});const exitPlan=planAdvice(exitJob,c);assert(exitPlan?.commercialReply);await runAdvice({job:exitJob,controller:c,store,config:()=>({n8nUrl:'https://unused.invalid'}),fetchWorkflow:async()=>{throw Error('Unexpected model call for explicit exit');},publish:()=>{},contexts:new Map(),plan:exitPlan});assert.equal(c.dialog(commercialOwner,exitConversation).commercial.intent,'closed');assert(c.assertConversation(commercialOwner,exitConversation).messages.at(-1).text.includes('no insistiré'));
  console.log('PASS Continuity O: explicit disinterest closes courteously without further sales prompts.');
  const extracted=c.extract('Somos dos adultos y un niño de 7 años, salimos 2027-01-18',{}, {slots:{child_ages:[]}});assert.equal(extracted.slots.adults,2);assert.deepEqual(extracted.slots.child_ages,[7]);assert.equal(extracted.slots.departure_date,'2027-01-18');
  const correctedParty=c.extract('Ahora viajamos cuatro personas',{}, {slots:{party_total:2,adults:2,child_ages:[],children_known:true,accommodation:'double_or_triple'}});assert.equal(correctedParty.slots.party_total,4);assert.equal(correctedParty.slots.adults,null);assert.equal(correctedParty.slots.children_known,false);
  const familyParty=c.extract('Somos dos adultos y un niño de 7 años',{}, {slots:{party_total:4,adults:4,child_ages:[],children_known:true}});assert.equal(familyParty.slots.party_total,3);assert.equal(familyParty.slots.adults,2);assert.deepEqual(familyParty.slots.child_ages,[7]);
  const cid='conversation-bound-turns';await c.metadata(owner,{id:cid,section:'national'},'metadata-bound-turns');await c.append(owner,cid,'national',[{external_id:'bound-first',role:'user',content:'Cartagena'},{external_id:'bound-second',role:'user',content:'Santa Marta'}],'append-bound-turns');const bound=store.addJob('bound-turn-job',owner,cid,{section:'national',user_message_id:'bound-first',createdAt:new Date().toISOString()});await c.prepare(bound);assert.equal(store.get('prepared:bound-turn-job').last_message.text,'Cartagena');
  console.log('PASS Lost response after committed booking replays original command, emits once; family data and queued message binding stay correct.');
  console.log('PASS Gateway + actual Apps Script mock: contact, consent, pricing, hold, explicit acceptance, CRM conversion, owner alert, no duplicate and session isolation.');
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
