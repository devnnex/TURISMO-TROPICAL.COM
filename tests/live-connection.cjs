/* Explicit smoke test against local gateway, published n8n and deployed Apps Script.
 * Creates one labelled test conversation with a greeting. No contact, quote or booking.
 */
'use strict';
const assert=require('node:assert/strict');
(async()=>{
 const base='http://127.0.0.1:4173',suffix=Date.now(),cid='connection-check-'+suffix;
 const session=await fetch(base+'/api/session');const cookie=session.headers.get('set-cookie')?.split(';')[0];const info=await session.json();assert(info.data?.connected);
 async function command(intent,id){const response=await fetch(base+'/api/gateway',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({protocol:'tt-gateway-v1',action:'sync.push',request_id:id,payload:{intent}}),signal:AbortSignal.timeout(60000)});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error?.code||'COMMAND_FAILED');return result.data;}
 await command({type:'record.patch',collection:'conversations',id:cid,patch:{id:cid,section:'national',name:'Prueba de conexion sin reserva'}},'live-metadata-'+suffix);
 await command({type:'messages.append',collection:'conversations',id:cid,section:'national',messages:[{external_id:'greeting-'+suffix,role:'user',content:'Hola',sent_at:new Date().toISOString()}]},'live-greeting-'+suffix);
 await command({type:'chat.reply.request',conversation_id:cid,section:'national'},'live-reply-'+suffix);
 let cursor=0,found=false;const end=Date.now()+110000;
 while(Date.now()<end){await new Promise(r=>setTimeout(r,2000));const response=await fetch(base+'/api/gateway',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({protocol:'tt-gateway-v1',action:'sync.pull',payload:{cursor}})});const result=await response.json();cursor=result.data?.cursor||cursor;const reply=(result.data?.updates||[]).filter(u=>u.record?.id===cid).flatMap(u=>u.record.messages||[]).find(m=>m.role==='assistant');if(reply){assert(reply.text.includes('Soy Tropi'));found=true;break;}if(result.data?.events?.some(e=>e.type==='chat.failed'))throw Error('LIVE_WORKFLOW_FAILED');}
 assert(found,'Published workflow did not return a persisted reply');console.log('PASS LIVE: browser protocol -> authenticated gateway -> published n8n -> deployed Apps Script -> persisted Tropi reply. No booking created.');
})().catch(e=>{console.error('LIVE CHECK:',e.message);process.exitCode=1;});
