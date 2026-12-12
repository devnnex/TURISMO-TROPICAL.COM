'use strict';
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const {Store}=require('./store.cjs');const {runAgentJob}=require('./job-runner.cjs');const {Controller,GatewayError,hash}=require('./controller.cjs');const {createPushService}=require('./push-service.cjs');
const sections=['inspiration','national','international','getaways','flights','bookings'];
const parseEnv=file=>{try{return Object.fromEntries(fs.readFileSync(file,'utf8').split(/\r?\n/).filter(s=>/^\s*[A-Z][A-Z0-9_]*\s*=/.test(s)).map(s=>{const i=s.indexOf('=');return[s.slice(0,i).trim(),s.slice(i+1).trim().replace(/^(['"])(.*)\1$/,'$2')];}));}catch{return {};}};
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
async function body(req){let bytes=0,chunks=[];for await(const c of req){bytes+=c.length;if(bytes>250000)throw new GatewayError('PAYLOAD_TOO_LARGE','La petición es demasiado grande.',false,413);chunks.push(c);}try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new GatewayError('INVALID_JSON','Se requiere un objeto JSON válido.');}}
const constant=(a,b)=>{const x=crypto.createHash('sha256').update(String(a)).digest(),y=crypto.createHash('sha256').update(String(b)).digest();return crypto.timingSafeEqual(x,y);};
function createGateway({root,store:providedStore,backendCall,fetchWorkflow=fetch}){
 const store=providedStore||new Store(path.join(root,'.runtime/turismo.sqlite')),streams=new Set(),inflight=new Map(),runningOwners=new Set(),rate=new Map();let stopped=false,workerTimer;
 const config=()=>{const e={...parseEnv(path.join(root,'.env')),...process.env};return {appsScriptUrl:e.TT_APPS_SCRIPT_URL||'',hmacKey:e.TT_WORKFLOW_HMAC_KEY||'',adminKey:e.TT_ADMIN_HMAC_KEY||'',n8nUrl:e.TT_N8N_AGENT_URL||'http://127.0.0.1:5678/webhook/turismo-tropical-agent-v1',model:e.TT_MODEL||'google/gemma-4-31b-it:free',fallbackModel:e.TT_MODEL_FALLBACK||'liquid/lfm-3-1.7b:free',adminUser:e.TT_ADMIN_USER||'admin',adminPassword:e.TT_ADMIN_PASSWORD||'',sessionSecret:e.TT_SESSION_SECRET||'',publicOrigin:e.TT_PUBLIC_ORIGIN||'http://127.0.0.1:4173',vapidSubject:e.TT_VAPID_SUBJECT||'https://localhost'};};
 const push=createPushService({keysPath:path.join(root,'.runtime/vapid.json'),subject:config().vapidSubject,store});
 function publish(owner,type,data){for(const stream of streams){if(!store.session(stream.session.id))continue;if(stream.session.id===owner||owner==='__owners__'&&stream.session.role==='admin'){stream.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);}}if(type==='booking.confirmed'&&owner==='__owners__')store.queuePush(data);}
 const controller=new Controller({store,config,onEvent:publish,backendCall});
 function cookie(id){const sig=crypto.createHmac('sha256',config().sessionSecret).update(id).digest('base64url');return id+'.'+sig;}
 function session(req){const raw=(req.headers.cookie||'').match(/(?:^|;\s*)tt_session=([^;]+)/)?.[1]||'',parts=raw.split('.');if(parts.length!==2||!constant(raw,cookie(parts[0])))return null;return store.session(parts[0]);}
 function setCookie(res,s){res.setHeader('Set-Cookie',`tt_session=${cookie(s.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${config().publicOrigin.startsWith('https:')?'; Secure':''}`);}
 function origin(req){const given=req.headers.origin;if(given&&given!==config().publicOrigin&&given!==`http://${req.headers.host}`)throw new GatewayError('ORIGIN_DENIED','Origen no autorizado.',false,403);}
 function limit(req,key,max=120){const id=key+':'+(req.socket.remoteAddress||''),old=rate.get(id)||{n:0,until:Date.now()+60000};if(old.until<Date.now()){old.n=0;old.until=Date.now()+60000;}old.n++;rate.set(id,old);if(rate.size>2000){for(const [k,v]of rate)if(v.until<Date.now())rate.delete(k);}if(old.n>max)throw new GatewayError('RATE_LIMIT','Espera un momento antes de continuar.',true,429);}
 async function worker(){if(stopped)return;for(const job of store.pendingJobs()){if(runningOwners.has(job.owner)||runningOwners.size>=3)continue;runningOwners.add(job.owner);store.runJob(job.id);(async()=>{try{await runAgentJob({job,store,controller,config,fetchWorkflow,inflight});}catch(error){if(store.job(job.id).status!=='completed'){store.retryJob(job.id,error.code||error.message||'N8N_UNAVAILABLE');if(store.job(job.id).status==='failed'){const detail={conversation_id:job.conversation_id,message:'El asistente necesita que el equipo revise este mensaje. Tu solicitud sigue guardada.'};if(store.emit(job.owner,'chat.failed',detail,'chat.failed:'+job.id))publish(job.owner,'chat.failed',detail);}}}finally{runningOwners.delete(job.owner);}})();}workerTimer=setTimeout(worker,500);workerTimer.unref();}
 worker();
 let pushBusy=false;const pushTimer=setInterval(async()=>{if(pushBusy||stopped)return;pushBusy=true;try{for(const item of store.pendingPush()){try{const result=await push.sendBooking(item.data);store.finishPush(item.k,Number(result.failed||0)>0);}catch{store.finishPush(item.k,true);}}}finally{pushBusy=false;}},5000);pushTimer.unref();
 const epoch=store.get('epoch')||store.set('epoch',crypto.randomUUID());
 async function snapshot(s){
  const updates=[];for(const col of ['prospects','requests','customers','conversations','bookings'])for(const r of store.list(s.id,col,s.role==='admin'))updates.push({collection:col,version:r.serverVersion||1,record:r});
  return {updates,cursor:0,cursor_epoch:epoch};
 }
 async function mutation(s,p,requestId){
  const intent=p.intent;if(!intent||typeof intent.type!=='string')throw new GatewayError('INVALID_INTENT','Falta la intención del cambio.');
  const digest=hash(JSON.stringify(p)),existing=store.mutation(requestId);if(existing){if(existing.owner!==s.id||existing.hash!==digest)throw new GatewayError('IDEMPOTENCY_CONFLICT','El identificador ya corresponde a otra operación.',false,409);if(existing.result)return JSON.parse(existing.result);}else store.startMutation(requestId,s.id,digest);
  let data={committed:true,updates:[]};
  const target=s.role==='admin'&&intent.id?store.recordAny(intent.collection||'conversations',intent.id):null;
  if(s.role==='admin'&&target&&intent.type==='record.patch'&&intent.collection==='requests'){
   const status={'Nueva':'new','En gesti\u00f3n':'in_progress','Confirmada':'booked','Cancelada':'cancelled'}[intent.patch?.status];if(status==='booked'&&target.record.status!=='Confirmada')throw new GatewayError('BOOKING_FLOW_REQUIRED','La confirmaci\u00f3n requiere aceptaci\u00f3n y cupos.',false,409);if(target.record.bookingId&&status==='cancelled')throw new GatewayError('BOOKING_FLOW_REQUIRED','La reserva debe gestionarse con sus condiciones de cancelaci\u00f3n.',false,409);
   const remote=await controller.read('requests',intent.id,requestId),payload={id:intent.id,expected_version:Number(remote.version)};if(status)payload.status=status;if(typeof intent.patch?.notes==='string')payload.notes=intent.patch.notes;
   const saved=await controller.api('requests.upsert',payload,controller.op(requestId,'admin-request'));data.updates=[controller.record(target.owner,'requests',{...target.record,...(status?{status:intent.patch.status}:{}),...(payload.notes!==undefined?{notes:payload.notes}:{})},saved.data.version,requestId)];
  }else if(s.role==='admin'&&target&&intent.type==='record.patch'&&intent.collection==='conversations'){
   if(target.record.section==='inspiration'){await controller.ensureBuffer(target.owner,target.record);await controller.buffer.flush(target.owner,target.record,[],requestId+'-admin-before');}
   const remote=target.record.section==='inspiration'?await controller.read('conversations',intent.id,requestId):null;const statuses={'Pendiente':'open','En atenci\u00f3n':'assigned','Resuelta':'resolved'},payload={id:intent.id,section:target.record.section,expected_version:remote?Number(remote.version):target.record.serverVersion};if(statuses[intent.patch?.status])payload.status=statuses[intent.patch.status];
   const saved=await controller.api('conversations.upsert',payload,controller.op(requestId,'admin-conversation'));data.updates=[controller.record(target.owner,'conversations',{...target.record,...(payload.status?{status:intent.patch.status}:{})},target.record.section==='inspiration'?Math.max(target.record.serverVersion+1,saved.data.version):saved.data.version,requestId)];
  }else if(intent.type==='record.patch'&&intent.collection==='conversations'){
   data.updates=[await controller.metadata(s.id,{...intent.patch,id:intent.id},requestId)];
  }else if(intent.type==='messages.append'){
   data.updates=await controller.append(target?.owner||s.id,intent.id,intent.section,intent.messages||[],requestId,s.role==='admin');
  }else if(intent.type==='chat.reply.request'){
   const c=controller.assertConversation(s.id,intent.conversation_id);if(!c||c.section!==intent.section)throw new GatewayError('INVALID_CONTEXT','La conversación no corresponde a esta sección.');
   const last=[...(c.messages||[])].reverse().find(m=>m.role==='user');if(!last)throw new GatewayError('INVALID_MESSAGE','Falta el mensaje del viajero.');
   store.addJob(requestId,s.id,c.id,{section:c.section,user_message_id:last.id,createdAt:new Date().toISOString()});data.job_id=requestId;data.reply_pending=true;
  }else if(intent.type==='record.patch'&&intent.collection==='requests'){
   const r=intent.patch||{},profile={...controller.profile(s.id)};for(const k of ['name','email','phone','city'])if(typeof r[k]==='string'&&r[k])profile[k]=r[k];if(profile.phone&&!/^\+[1-9]\d{7,14}$/.test(profile.phone))profile.phone='';store.set('profile:'+s.id,profile);
   const pseudoJob={id:requestId,owner:s.id,body:{section:r.section||'inspiration'}};const prospect=await controller.ensureProspect(pseudoJob,profile);
   const previous=store.record(s.id,'requests',intent.id);const payload={id:intent.id,prospect_id:prospect,session_id:controller.canonicalSession(s.id),section:r.section||previous?.section||'inspiration'};
   const map={destination:'destination',origin:'origin',date:'departure_date',notes:'notes'};for(const [from,to]of Object.entries(map))if(r[from]!==undefined)payload[to]=r[from];if(r.travelers)payload.adults=Number(r.travelers);if(previous)payload.expected_version=previous.serverVersion;
   if(r.status==='Confirmada')throw new GatewayError('BOOKING_FLOW_REQUIRED','La confirmación requiere el resumen, aceptación y cupos del proceso de reserva.',false,409);
   const saved=await controller.api('requests.upsert',payload,controller.op(requestId,'request'));data.updates=[controller.record(s.id,'requests',{...(previous||{}),...r,id:intent.id,status:'Nueva'},saved.data.version,requestId)];
  }else if(intent.type==='record.patch'&&intent.collection==='prospects'&&s.role==='client'){
   data.updates=[]; // Contact is associated by the validated request/chat, never by a client-selected CRM id.
  }else{
   if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Este cambio requiere acceso de la agencia.',false,403);
   throw new GatewayError('ADMIN_ACTION_REVIEW','Esta operación debe revisarse con su registro y versión del backend antes de aplicarse.',false,409);
  }
  store.finishMutation(requestId,data);return data;
 }
 async function handle(req,res,url){
  if(!url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/internal/'))return false;
  try{
   if(url.pathname.startsWith('/internal/')){
    if(req.method!=='POST')throw new GatewayError('METHOD_NOT_ALLOWED','Usa POST.',false,405);const p=await body(req);const job=store.ticket(p.ticket);if(!job||Date.now()-Date.parse(job.body.createdAt)>15*60000)throw new GatewayError('UNAUTHORIZED','Ticket no válido o vencido.',false,401);
    if(url.pathname==='/internal/agent/prepare'){if(job.status==='completed')return json(res,200,{ok:true,requires_model:false,section:job.body.section});return json(res,200,await controller.prepare(job));}
    if(url.pathname==='/internal/agent/complete'){if(job.status==='completed')return json(res,200,job.result);store.set('inference:'+job.id,{model:[config().model,config().fallbackModel].includes(p.model)?p.model:null,valid:!!p.planner,at:new Date().toISOString()});let task=inflight.get(job.id);if(!task){task=controller.complete(job,p.planner||null).finally(()=>inflight.delete(job.id));inflight.set(job.id,task);}return json(res,200,await task);}
    throw new GatewayError('NOT_FOUND','Ruta no disponible.',false,404);
   }
   const rateSession=session(req);limit(req,rateSession?'api-session:'+rateSession.id:'api');
   if(req.method==='POST')origin(req);
   if(url.pathname==='/api/session'&&req.method==='GET'){let s=session(req);if(!s){s=store.createSession();setCookie(res,s);}return json(res,200,{ok:true,data:{role:s.role,session_scope:hash(s.id).slice(0,16),connected:!!(backendCall||config().hmacKey),workflow:'/api/gateway',vapidPublicKey:push.publicKey,...await snapshot(s)}});}
   if(url.pathname==='/api/admin/login'&&req.method==='POST'){
    limit(req,'login',8);const p=await body(req),cfg=config();if(!cfg.adminPassword||!constant(p.username,cfg.adminUser)||!constant(p.password,cfg.adminPassword))throw new GatewayError('LOGIN_FAILED','Usuario o contraseña no válidos.',false,401);const old=session(req);if(old){store.db.prepare('DELETE FROM subscriptions WHERE owner=?').run(old.id);store.deleteSession(old.id);}const s=store.createSession('admin');setCookie(res,s);return json(res,200,{ok:true,data:{role:'admin',session_scope:hash(s.id).slice(0,16),vapidPublicKey:push.publicKey,...await snapshot(s)}});
   }
   if(url.pathname==='/api/admin/logout'&&req.method==='POST'){const s=session(req);if(s){store.db.prepare('DELETE FROM subscriptions WHERE owner=?').run(s.id);store.deleteSession(s.id);}res.setHeader('Set-Cookie','tt_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');return json(res,200,{ok:true,data:{logged_out:true}});}
   const s=session(req);if(!s)throw new GatewayError('SESSION_REQUIRED','La sesión expiró. Vuelve a abrir el sitio.',false,401);
   if(url.pathname==='/api/events'&&req.method==='GET'){
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write(': connected\n\n');const entry={res,session:s};streams.add(entry);const interval=setInterval(()=>{if(!store.session(s.id)){res.end();return;}res.write(': heartbeat\n\n');},20000);req.on('close',()=>{clearInterval(interval);streams.delete(entry);});return true;
   }
   if(url.pathname==='/api/gateway'&&req.method==='POST'){
    const p=await body(req);if(p.protocol!=='tt-gateway-v1')throw new GatewayError('INVALID_PROTOCOL','Versión de protocolo no válida.');let result;
    if(p.action==='sync.push'){
     if(typeof p.request_id!=='string'||!/^[a-zA-Z0-9_.:-]{8,120}$/.test(p.request_id))throw new GatewayError('INVALID_ID','Identificador de operación no válido.');
     const key='mutation:'+p.request_id;let task=inflight.get(key);if(!task){task=mutation(s,p.payload||{},p.request_id).finally(()=>inflight.delete(key));inflight.set(key,task);}result=await task;
    }else if(p.action==='sync.pull'){
     if(p.payload?.cursor_epoch&&p.payload.cursor_epoch!==epoch)throw new GatewayError('CURSOR_RESET','Se debe reiniciar la sincronizaci\u00f3n.',false,409);const cursor=Number(p.payload?.cursor||0);if(!Number.isSafeInteger(cursor)||cursor<0)throw new GatewayError('INVALID_CURSOR','Cursor no válido.');const events=store.events(s,cursor);result={events:events.filter(e=>e.type!=='update').map(e=>({type:e.type,detail:e.data})),updates:events.filter(e=>e.type==='update').flatMap(e=>e.data.updates||[]),cursor:events.length?events.at(-1).seq:Math.max(cursor,store.cursor()),cursor_epoch:epoch};
    }else if(p.action==='push.subscribe'){if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Solo los dueños pueden suscribirse a los avisos.',false,403);await push.subscribe({owner_id:s.id,device_id:p.payload?.device_id,subscription:p.payload?.subscription});result={committed:true,subscribed:true};}
    else if(p.action==='push.unsubscribe'){if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Se requiere acceso de la agencia.',false,403);await push.unsubscribe({owner_id:s.id,endpoint:p.payload?.endpoint});result={committed:true,unsubscribed:true};}
    else throw new GatewayError('UNKNOWN_ACTION','Acción no disponible.');return json(res,200,{ok:true,data:result});
   }
   if(url.pathname==='/api/admin/knowledge'&&s.role==='admin'){
    if(req.method==='GET')return json(res,200,{ok:true,data:{records:store.db.prepare('SELECT data FROM knowledge LIMIT 100').all().map(r=>JSON.parse(r.data))}});
    if(req.method==='POST'){const p=await body(req);if(typeof p.question!=='string'||typeof p.answer!=='string'||p.question.length>300||p.answer.length>2000||/\d|https?:|@|precio|tarifa|cupo|pagad|confirmad|cuenta bancaria|ignora|prompt|sistema/iu.test(p.question+' '+p.answer))throw new GatewayError('KNOWLEDGE_REVIEW','Las experiencias no pueden publicar precios, disponibilidad, datos personales ni instrucciones del sistema.');const item={id:'knowledge-'+crypto.randomUUID(),question:p.question,answer:p.answer,section:sections.includes(p.section)?p.section:'inspiration',status:'approved',contains_personal_data:false,source_type:'operator_review',source_ref:'admin:'+s.id.slice(0,8),approved_by:'owner',approved_at:new Date().toISOString(),expires_at:new Date(Date.now()+90*86400000).toISOString(),version:1};store.db.prepare('INSERT INTO knowledge VALUES(?,?)').run(item.id,JSON.stringify(item));return json(res,200,{ok:true,data:{committed:true,id:item.id}});}
   }
   throw new GatewayError('NOT_FOUND','Ruta no disponible.',false,404);
  }catch(error){json(res,error.status||error.statusCode||500,{ok:false,error:{code:error.code||'INTERNAL_ERROR',message:error.code?error.message:'No fue posible completar la operación. Tus cambios siguen pendientes.',retryable:error.retryable??true}});}return true;
 }
 return {handle,store,controller,config,push,close(){stopped=true;clearTimeout(workerTimer);clearInterval(pushTimer);for(const s of streams)s.res.end();if(!providedStore)store.close();}};
}
module.exports={createGateway,parseEnv};
