'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../integration/store.cjs'),{Controller}=require('../integration/controller.cjs'),{createRuntime}=require('./apps-script-mock.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tt-buffer-controller-')),store=new Store(path.join(dir,'test.sqlite')),rt=createRuntime();rt.state.clock=Date.now();rt.call('instalarTurismoTropical');
 let release;const gate=new Promise(r=>release=r),calls=[];let block=true;
 const events=[];
 const c=new Controller({store,onEvent:(owner,type,data)=>events.push({owner,type,data}),config:()=>({model:'test',fallbackModel:'test-fallback'}),backendCall:async(a,p,id,role)=>{calls.push({a,p});if(a==='conversations.upsert'&&block)await gate;rt.state.clock=Date.now();return rt.post(a,p,{id,role});}});
 const owner='owner-buffer-test',cid='conversation-buffer-test';
 try{
  const meta=await c.metadata(owner,{id:cid,section:'inspiration'},'metadata-buffer-test');assert.equal(meta.record.serverVersion,1);assert.equal(rt.records('conversations').length,0,'metadata acknowledgment must not wait on Google');
  await c.append(owner,cid,'inspiration',[{external_id:'user-buffer-one',role:'user',content:'naturaleza, desde barrancabermeja, 2 viajamos, presupuesto 3 millones de pesos',sent_at:new Date().toISOString()}],'append-buffer-test');
  const job=store.addJob('job-buffer-test',owner,cid,{section:'inspiration',user_message_id:'user-buffer-one',createdAt:new Date().toISOString()});const prepared=await c.prepare(job);assert(prepared.exploration);assert.equal(rt.records('conversations').length,0,'model context can be prepared while Google initializes');
  const progress=events.filter(e=>e.type==='chat.progress');
  assert.equal(progress.length,1);
  assert.equal(progress[0].owner,owner);
  assert.equal(progress[0].data.user_message_id,'user-buffer-one');
  assert.match(progress[0].data.text,/San Gil/);
  assert.doesNotMatch(progress[0].data.text,/presupuesto|pesos|millones|cupos|precio/i);
  const {mentionsPartySize}=require('../integration/travel-discovery.cjs');
  assert(mentionsPartySize('Para dos viajeros',2));
  assert(!mentionsPartySize('En 2026 por 12 días',2));
  const {emptySlots}=require('../agent/policy.cjs');
  const proposal={schema_version:'tt-agent-v1',section:'inspiration',intent:'search',confidence:0.85,next_step:'ask',slots:emptySlots(),missing_fields:[],acceptance_candidate:'none',
    reply:'El Eje Cafetero permite combinar naturaleza y caminatas por senderos entre fincas. ¿Los 3.000.000 pesos son por persona o para todo el grupo? ¿Qué fechas tienes en mente?'};
  const enriched=await c.decide(job,proposal);
  assert.equal(enriched.conversation_mode,'model');
  assert.match(enriched.message,/Barrancabermeja · 2 viajeros/);
  assert(enriched.message.includes(proposal.reply));
  const conflict=await c.decide(job,{...proposal,reply:'Para tres viajeros. '+proposal.reply});
  assert.equal(conflict.conversation_mode,'guided');
  const completing=c.complete(job,null);let done=false;completing.then(()=>done=true);await new Promise(r=>setTimeout(r,5));assert(!done,'the final reply still requires its Google receipt');block=false;release();const result=await completing;
  assert(result.ok);assert.equal(rt.records('messages').length,2);assert.equal(calls.filter(r=>r.a==='messages.append').length,1,'user and assistant share one Google append');assert.equal(calls.filter(r=>r.a==='records.get').length,0);assert(result.data.updates[0].version>meta.record.serverVersion);
  console.log('PASS Model preparation overlaps Google initialization; user and assistant persist in one acknowledged batch');
  const previous=store.record(owner,'conversations',cid);delete previous.buffered;store.saveRecord(owner,'conversations',previous,previous.serverVersion);store.set('buffer-init:'+cid,null);store.set('sent:'+cid,{});
  await c.append(owner,cid,'inspiration',[{external_id:'user-buffer-two',role:'user',content:'Los tres millones son para los dos. Cuatro días en enero, dos adultos y no van menores.',sent_at:new Date().toISOString()}],'append-legacy-test');
  const next=store.addJob('job-legacy-test',owner,cid,{section:'inspiration',user_message_id:'user-buffer-two',createdAt:new Date().toISOString()});await c.prepare(next);await c.complete(next,null);assert.equal(rt.records('messages').length,4);assert.equal(new Set(rt.records('messages').map(m=>m.external_id)).size,4);assert.equal(rt.records('bookings').length,0);
  console.log('PASS Legacy conversations migrate without losing the new user message, duplicating history or creating a booking');
 }finally{release();store.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
