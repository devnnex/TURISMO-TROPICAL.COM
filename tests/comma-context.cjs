'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../integration/store.cjs');
const {Controller}=require('../integration/controller.cjs');
const {planAdvice,runAdvice}=require('../integration/advice.cjs');
const {parseModelDecision}=require('../agent/model-adapter.cjs');
const {createRuntime}=require('./apps-script-mock.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tt-comma-')),store=new Store(path.join(dir,'test.sqlite')),runtime=createRuntime();runtime.state.clock=Date.now();runtime.call('instalarTurismoTropical');let n=0;const events=[];
 const controller=new Controller({store,config:()=>({streamChat:true,model:'gpt-4o-mini'}),queueReceipt:()=>({queued:true}),onEvent:(owner,type,data)=>events.push({owner,type,data}),backendCall:(a,p,id,role)=>runtime.post(a,p,{id,role})});
 async function client(owner,history=[]){
  const cid='conversation-'+owner;await controller.metadata(owner,{id:cid,section:'national'},'meta-'+owner);
  if(history.length){const current=controller.assertConversation(owner,cid);store.saveRecord(owner,'conversations',{...current,messages:history.map((m,i)=>({...m,id:'seed-'+owner+'-'+i,at:new Date().toISOString()}))},current.serverVersion+1);}
  return {owner,cid,state:()=>controller.dialog(owner,cid),profile:()=>controller.profile(owner),say:async(text,proposal)=>{
   const id='comma-job-'+(++n),userId=id+'-user';await controller.append(owner,cid,'national',[{external_id:userId,role:'user',content:text}],id+'-append');const job=store.addJob(id,owner,cid,{section:'national',user_message_id:userId});const advice=planAdvice(job,controller);let result;
   if(advice){result=await runAdvice({job,controller,store,plan:advice,contexts:new Map(),config:()=>({n8nUrl:'https://unused.invalid'}),publish:()=>{},fetchWorkflow:async()=>{throw Error('Unexpected advisory model turn: '+text);}});}
   else{const prepared=await controller.prepare(job);let planner=null;if(proposal){assert(prepared.requires_model,'Ambiguous language should reach the bounded interpreter');const parsed=parseModelDecision(JSON.stringify(proposal),'national');assert(parsed.ok,JSON.stringify(parsed.errors));planner=parsed.value;}else assert.equal(prepared.requires_model,false,'No inference needed for this known reply: '+text);result=await controller.complete(job,planner);}
   return result.data.updates[0].record.messages.at(-1).text;
  }};
 }
 try{
  const screenshot=await client('comma-screenshot',[
   {role:'user',text:'Quiero Cartagena durante 3 días y 2 noches, somos 4 adutos y 2 niños.'},
   {role:'assistant',text:'Para preparar el viaje a Cartagena para 4 adultos y 2 niños necesito que me proporciones tu nombre, un número de contacto y tu correo electrónico. También, por favor, confirma que aceptas las condiciones del paquete.'},
  ]);
  const recap=await screenshot.say('Carlos Ejemplo , carlos-viaje@example.com, 3000000123, aceptó las condiciones del paquete');
  assert(recap.includes('Carlos Ejemplo')&&recap.includes('carlos-viaje@example.com')&&recap.includes('+573000000123'),recap);
  assert.equal(screenshot.state().slots.adults,4);assert.equal(screenshot.state().slots.children_count,2);
  assert.equal(screenshot.profile().phone,undefined,'Country code must be confirmed before assigning it');
  const difference=await screenshot.say('Sí, correcto');assert(difference.includes('Pediste 3 días'),difference);
  assert.equal(screenshot.profile().phone,'+573000000123');
  assert((await screenshot.say('dale')).includes('los 2 menores'));
  assert((await screenshot.say('7, 9')).includes('¿Autorizas'));
  assert.match(await screenshot.say('sí por favor'), /nombres completos/);
  const summary=await screenshot.say('Carlos Ejemplo, Ana Prueba, Luz Prueba, Eva Prueba, Sol Prueba, Paz Prueba');assert(summary.includes('4 adulto(s), menores de 7, 9 años'),summary);assert(summary.includes('Titular: Carlos Ejemplo'));
  assert((await screenshot.say('asepto las condisiones del paquete')).includes('quedó registrada y confirmada'));
  const booked=store.list(screenshot.owner,'bookings')[0];assert.equal(booked.travelers,6);assert.equal(booked.status,'confirmed');assert.equal(store.list(screenshot.owner,'customers')[0].email,'carlos-viaje@example.com');
  await screenshot.say('si acepto');assert.equal(store.list(screenshot.owner,'bookings').length,1);assert.equal(events.filter(e=>e.owner===screenshot.owner&&e.type==='booking.confirmed').length,1);
  console.log('PASS Screenshot regression: comma-separated name/email/local phone and misspelled acceptance recover four adults and two children, recap only uncertain fields, disclose the real package duration and confirm one six-person booking.');

  const typo=await client('comma-email');await typo.say('Quiero viajar a Cartagena');await typo.say('2 adultos sin menores');
  const emailRecap=await typo.say('Ana Servicio; ana@gmial.com; +573001234567; estoy de acuerdo con las condiciones');assert(emailRecap.includes('ana@gmail.com')&&emailRecap.includes('ana@gmial.com'),emailRecap);assert.equal(typo.profile().email,undefined);
  assert((await typo.say('sí')).includes('¿Autorizas'));assert.equal(typo.profile().email,'ana@gmail.com');
  assert.match(await typo.say('de acuerdo'), /nombres completos/);
  assert((await typo.say('Ana Servicio, Luz Prueba')).includes('Titular: Ana Servicio'));
  const changed=await typo.say('Ana Sofía, ana+viajes@gmail.com, +573001234567, acepto las condiciones');assert(changed.includes('Titular: Ana Sofía')&&changed.includes('ana+viajes@gmail.com'),changed);assert.equal(store.list(typo.owner,'bookings').length,0);
  assert((await typo.say('todo está correcto')).includes('quedó registrada y confirmada'));assert.equal(store.list(typo.owner,'customers')[0].name,'Ana Sofía');
  console.log('PASS Suspected email typos require confirmation; a contact correction after the summary is recapped and reaches the actual customer record.');

  const colloquial=await client('comma-interpreter');await colloquial.say('Quiero viajar a Cartagena');
  const interpret={intent:'provide_details',destination:null,origin:null,adults:4,children_count:2,child_ages:[],selection_index:null,acceptance_candidate:'none',interpretation_review:true,reply:'Entendí cuatro adultos y dos menores.'};
  const interpretation=await colloquial.say('somos cuatro grandes y dos chiquitines',interpret);assert(interpretation.includes('4 adulto(s); 2 menor(es)'),interpretation);assert.equal(colloquial.state().slots.adults,undefined,'Model guesses remain proposals until traveler confirmation');
  assert((await colloquial.say('de una')).includes('los 2 menores'));
  const remaining=await colloquial.say('siete');assert(remaining.includes('menor restante'),remaining);assert.deepEqual(colloquial.state().slots.child_ages,[7]);
  assert((await colloquial.say('nueve')).includes('¿A nombre de quién'));assert.deepEqual(colloquial.state().slots.child_ages,[7,9]);
  await colloquial.say('Luis Prueba, luis@example.com, +573001002005');await colloquial.say('sí');
  await colloquial.say('Luis Prueba, Ana Prueba, Luz Prueba, Eva Prueba, Sol Prueba, Paz Prueba');
  const reviewed=await colloquial.say('démosle curso a eso',{...interpret,adults:null,children_count:null,interpretation_review:false,acceptance_candidate:'explicit',reply:'Entendí que deseas continuar con la propuesta.'});assert(reviewed.includes('Entendí que deseas confirmar'),reviewed);assert.equal(store.list(colloquial.owner,'bookings').length,0);
  const final=await colloquial.say('sí, por favor');assert(final.includes('quedó registrada y confirmada'),final);
  const repeat=await client('learned-context');
  await repeat.say('Quiero viajar a Cartagena');
  assert.match(await repeat.say('4, 2 niños'),/edades.*2 menores/);
  await repeat.say('6, 10');
  await repeat.say('Eva Ejemplo, eva@example.test, +573001002006');
  assert.match(await repeat.say('sí autorizo'), /nombres completos/);
  const offer=await repeat.say('Eva Ejemplo, Ana Prueba, Luz Prueba, Sol Prueba, Noa Prueba, Paz Prueba');
  assert.match(offer,/4 adulto\(s\), menores de 6, 10 años/);
  const learned=await repeat.say('démosle curso a eso');
  assert.match(learned,/propuesta anterior para 6 viajeros/);
  assert(!learned.includes('Luis Prueba'));
  const examples=store.db.prepare('SELECT id FROM booking_intent_examples').all();
  assert.equal(examples.length,1);assert.match(examples[0].id,/^[a-f0-9]{64}$/);
  assert.equal(store.list(repeat.owner,'bookings').length,0);
  assert.match(await repeat.say('Sí, los datos están correctos, adelante'),/quedó registrada y confirmada/);
  assert.equal(store.list(repeat.owner,'bookings').length,1);
  console.log('PASS Bounded model interpretation recaps colloquial quantities and unfamiliar acceptance before acting; ages supplied in separate short replies accumulate without repeating known data.');
  const code=JSON.parse(fs.readFileSync(path.join(__dirname,'../n8n/turismo-tropical.workflow.json'),'utf8')).nodes.find(node=>node.name==='Validar contrato independiente del modelo').parameters.jsCode;
  const runCode=new Function('$','$json',code),completion={choices:[{message:{content:JSON.stringify(interpret)}}]};
  const legacy=runCode(()=>({first:()=>({json:{section:'national'}})}),completion)[0].json;
  assert(legacy.valid);assert(!Object.hasOwn(legacy.planner,'interpretation_review'));assert(!Object.hasOwn(legacy.planner.slots,'children_count'));
  const current=runCode(()=>({first:()=>({json:{section:'national',context_version:2}})}),completion)[0].json;
  assert(current.valid);assert.equal(current.planner.interpretation_review,true);assert.equal(current.planner.slots.children_count,2);
  console.log('PASS The actual exported n8n code preserves legacy gateway compatibility and enables contextual interpretation on the updated gateway.');
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
