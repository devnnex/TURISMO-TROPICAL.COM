const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {Store}=require('../integration/store.cjs');const {Controller}=require('../integration/controller.cjs');const {createRuntime}=require('./apps-script-mock.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tt-controller-')),store=new Store(path.join(dir,'test.sqlite')),rt=createRuntime();rt.state.clock=Date.now();rt.call('instalarTurismoTropical');const events=[];
 let loseAssistantResponse=false,lostResponses=0;
 const c=new Controller({store,config:()=>({model:'liquid/lfm-3-1.7b:free',fallbackModel:'recursive/flint-v1.1:free'}),onEvent:(owner,type,data)=>events.push({owner,type,data}),backendCall:(a,p,id,role)=>{rt.state.clock=Date.now();const result=rt.post(a,p,{id,role});if(loseAssistantResponse&&a==='messages.append'&&p.messages?.[0]?.role==='assistant'){loseAssistantResponse=false;lostResponses++;throw Error('Injected response loss after commit');}return result;}});
 try{
  const owner='session-test-owner',conversation='conversation-test-one';await c.metadata(owner,{id:conversation,section:'national'},'metadata-test-one');
  let sequence=0;
  async function say(text,planner=null){const id='test-job-'+(++sequence);await c.append(owner,conversation,'national',[{external_id:'message-test-'+sequence,role:'user',content:text,sent_at:new Date().toISOString()}],id+'-input');const job=store.addJob(id,owner,conversation,{section:'national',createdAt:new Date().toISOString()});await c.prepare(job);let result;try{result=await c.complete(job,planner);}catch(e){if(e.code!=='BACKEND_UNREACHABLE')throw e;await new Promise(r=>setTimeout(r,5));result=await c.complete(job,planner);}assert.equal(result.ok,true);return result.data.updates[0].record.messages.at(-1).text;}
  assert((await say('Quiero viajar a Cartagena')).includes('Cuántos adultos'));
  assert((await say('Somos 2 adultos y no hay menores')).includes('nombre'));
  assert((await say('Me llamo Ana Ejemplo, mi correo es ana-test@example.com')).includes('Autorizas'));
  const quote=await say('Sí autorizo');assert(quote.includes('Total final de ejemplo'));assert.equal(rt.records('customers').length,0);
  const leads = events.filter(event => event.type === 'request.created');
  assert.equal(leads.length,1);
  assert.equal(leads[0].owner,'__owners__');
  assert.equal(leads[0].data.request.date,rt.records('requests')[0].departure_date);
  assert(!store.events({role:'client',id:owner}).some(event => event.type === 'request.created'));
  const d=c.dialog(owner,conversation);assert(d.offer?.displayed);assert(d.offer.message_id);
  const prepared=store.get('prepared:test-job-3');assert(!JSON.stringify(prepared.body).includes('ana-test@example.com'),'Email must not be sent to model');
  loseAssistantResponse=true;const confirmed=await say('Acepto las condiciones y confirmo la reserva');assert(confirmed.includes('se realizó con éxito'),confirmed);assert.equal(lostResponses,1);assert.equal(rt.records('customers').length,1);assert.equal(rt.records('bookings').filter(b=>b.status==='confirmed').length,1);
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
  const extracted=c.extract('Somos dos adultos y un niño de 7 años, salimos 2027-01-18',{}, {slots:{child_ages:[]}});assert.equal(extracted.slots.adults,2);assert.deepEqual(extracted.slots.child_ages,[7]);assert.equal(extracted.slots.departure_date,'2027-01-18');
  const cid='conversation-bound-turns';await c.metadata(owner,{id:cid,section:'national'},'metadata-bound-turns');await c.append(owner,cid,'national',[{external_id:'bound-first',role:'user',content:'Cartagena'},{external_id:'bound-second',role:'user',content:'Santa Marta'}],'append-bound-turns');const bound=store.addJob('bound-turn-job',owner,cid,{section:'national',user_message_id:'bound-first',createdAt:new Date().toISOString()});await c.prepare(bound);assert.equal(store.get('prepared:bound-turn-job').last_message.text,'Cartagena');
  console.log('PASS Lost response after committed booking replays original command, emits once; family data and queued message binding stay correct.');
  console.log('PASS Gateway + actual Apps Script mock: contact, consent, pricing, hold, explicit acceptance, CRM conversion, owner alert, no duplicate and session isolation.');
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
