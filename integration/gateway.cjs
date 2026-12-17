'use strict';
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const {Store}=require('./store.cjs');const {runAgentJob}=require('./job-runner.cjs');const {Controller,GatewayError,hash}=require('./controller.cjs');const {createPushService}=require('./push-service.cjs');
const {createAccount}=require('./account.cjs');
const {createAdminAssistant}=require('./admin-assistant.cjs');
const {createAdminRecords}=require('./admin-records.cjs');
const {createAdminCatalog}=require('./admin-catalog.cjs');
const {planAdvice,runAdvice,recoveryAdvice}=require('./advice.cjs');
const sections=['inspiration','national','international','getaways','flights','bookings'];
const parseEnv=file=>{try{return Object.fromEntries(fs.readFileSync(file,'utf8').split(/\r?\n/).filter(s=>/^\s*[A-Z][A-Z0-9_]*\s*=/.test(s)).map(s=>{const i=s.indexOf('=');return[s.slice(0,i).trim(),s.slice(i+1).trim().replace(/^(['"])(.*)\1$/,'$2')];}));}catch{return {};}};
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
async function body(req){let bytes=0,chunks=[];for await(const c of req){bytes+=c.length;if(bytes>250000)throw new GatewayError('PAYLOAD_TOO_LARGE','La petición es demasiado grande.',false,413);chunks.push(c);}try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new GatewayError('INVALID_JSON','Se requiere un objeto JSON válido.');}}
async function rawBody(req,maxBytes=3_000_000){let bytes=0,chunks=[];for await(const c of req){bytes+=c.length;if(bytes>maxBytes)throw new GatewayError('PAYLOAD_TOO_LARGE','Webhook payload too large.',false,413);chunks.push(c);}return Buffer.concat(chunks);}
const constant=(a,b)=>{const x=crypto.createHash('sha256').update(String(a)).digest(),y=crypto.createHash('sha256').update(String(b)).digest();return crypto.timingSafeEqual(x,y);};
function validateBrand(value){
 const {name,tagline,color,logo}=value;
 if(typeof name!=='string'||!name.trim()||name.trim().length>55||
    typeof tagline!=='string'||!tagline.trim()||tagline.trim().length>85||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)||
    typeof logo!=='string'||logo.length>180000)
  throw new GatewayError('INVALID_BRAND','Revisa el nombre, el lema, el color y el tamaño del logo.',false,400);
 if(logo){
  const image=logo.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!image)throw new GatewayError('INVALID_LOGO','Elige una imagen PNG, JPG o WebP.',false,400);
  const bytes=Buffer.from(image[2],'base64');
  const signature={png:'89504e470d0a1a0a',jpeg:'ffd8ff',webp:'52494646'}[image[1]];
  if(!bytes.toString('hex',0,8).startsWith(signature)||(image[1]==='webp'&&bytes.toString('ascii',8,12)!=='WEBP'))
   throw new GatewayError('INVALID_LOGO','No se pudo abrir la imagen elegida.',false,400);
 }
 return {name:name.trim(),tagline:tagline.trim(),color,logo};
}
// A provider may resolve the configured model alias to a dated snapshot.
function reportedModel(model, {model:primary, fallbackModel}) {
 if (typeof model !== 'string') return null;
 const allowed = [primary, fallbackModel].some(name =>
  name && (model === name || (model.startsWith(name + '-') && /^\d{4}-\d{2}-\d{2}$/.test(model.slice(name.length + 1)))));
 return allowed ? model : null;
}
function createGateway({root,store:providedStore,backendCall,fetchWorkflow=fetch}){
 const store=providedStore||new Store(path.join(root,'.runtime/turismo.sqlite')),streams=new Set(),inflight=new Map(),runningOwners=new Set(),rate=new Map();let stopped=false,workerTimer;
 const config=()=>{const e={...parseEnv(path.join(root,'.env')),...process.env};return {streamChat:true,adminEmail:e.TT_ADMIN_EMAIL||'',adminSite:e.TT_PAGES_ORIGIN?'https://devnnex.github.io/TURISMO-TROPICAL.COM/':'http://127.0.0.1:4173/',appsScriptUrl:e.TT_APPS_SCRIPT_URL||'',hmacKey:e.TT_WORKFLOW_HMAC_KEY||'',adminKey:e.TT_ADMIN_HMAC_KEY||'',n8nUrl:e.TT_N8N_AGENT_URL||'http://127.0.0.1:5678/webhook/turismo-tropical-agent-v1',model:e.TT_MODEL||'gpt-4o-mini',fallbackModel:e.TT_MODEL_FALLBACK||'gpt-4o-mini',adminUser:e.TT_ADMIN_USER||'admin',adminPassword:e.TT_ADMIN_PASSWORD||'',sessionSecret:e.TT_SESSION_SECRET||'',publicOrigin:e.TT_PUBLIC_ORIGIN||'http://127.0.0.1:4173',vapidSubject:e.TT_VAPID_SUBJECT||'https://localhost',whatsappVerifyToken:e.TT_WHATSAPP_VERIFY_TOKEN||'',whatsappAppSecret:e.TT_WHATSAPP_APP_SECRET||'',whatsappAccessToken:e.TT_WHATSAPP_ACCESS_TOKEN||'',whatsappPhoneNumberId:e.TT_WHATSAPP_PHONE_NUMBER_ID||'',whatsappGraphVersion:e.TT_WHATSAPP_GRAPH_VERSION||'v27.0'};};
 const voiceFiles=new Map();
 const push=createPushService({keysPath:path.join(root,'.runtime/vapid.json'),subject:config().vapidSubject,store});
 function publish(owner,type,data){for(const stream of streams){if(!store.session(stream.session.id))continue;if(owner==='__brand__'||stream.session.id===owner||owner==='__owners__'&&stream.session.role==='admin'){stream.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);}}}
 const account=createAccount({store,config,backendCall});
 const mailTimer=setInterval(()=>account.flush().catch(()=>{}),1500);
 mailTimer.unref();
 const controller=new Controller({store,config,onEvent:publish,backendCall,queueReceipt:account.queue});
 const adminRecords=createAdminRecords({store,controller,publish});
 const adminCatalog=createAdminCatalog({store,controller});
 if(backendCall||config().hmacKey)controller.catalog.start();
 const adminContexts=new Map();
 const adminAssistant=createAdminAssistant({store,api:(...args)=>controller.api(...args),config,fetchWorkflow,contexts:adminContexts,
  onChange(plan,data){
   if(plan.action==='catalog.upsert'||plan.action==='settings.patch'){
    controller.catalog.invalidate();adminCatalog.invalidate();
   }
   if(plan.action==='bookings.cancel')controller.catalog.invalidate();
   const local=plan.entity==='bookings'&&store.recordAny('bookings',plan.record_id);
   if(local&&data.status&&data.version)controller.record(local.owner,'bookings',{...local.record,status:data.status},data.version,'admin-assistant');
  }});
 function cookie(id){const sig=crypto.createHmac('sha256',config().sessionSecret).update(id).digest('base64url');return id+'.'+sig;}
 const fromPages=req=>!!process.env.TT_PAGES_ORIGIN&&req.headers.origin===process.env.TT_PAGES_ORIGIN;
 function cookieName(req){
  const panel=new URL(req.url,'http://localhost').searchParams.get('panel')==='1';
  return (fromPages(req)?'tt_pages':'tt_session')+(panel?'_admin':'');
 }
 function appToken(s,req,expiry=Date.now()+(s.role==='admin'?2:24*30)*3600000){
  const value=[s.id,expiry].join('.');
  const signature=crypto.createHmac('sha256',config().sessionSecret).update('app:'+cookieName(req)+':'+value).digest('base64url');
  return value+'.'+signature;
 }
 function session(req){
  if(fromPages(req)&&req.headers.authorization){
   const token=req.headers.authorization.replace(/^Bearer /,'');
   const [id,until]=token.split('.');
   const s=store.session(id);
   return s&&Number(until)>Date.now()&&constant(token,appToken(s,req,Number(until)))?s:null;
  }
  const name=cookieName(req)+'=';
  const raw=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name))?.slice(name.length)||'';
  const parts=raw.split('.');
  return parts.length===2 && constant(raw,cookie(parts[0])) ? store.session(parts[0]) : null;
 }
 function setCookie(res,s,req){
  const flags=fromPages(req)?'Path=/api; Secure; SameSite=None; Partitioned':
   'Path=/; SameSite=Lax'+(config().publicOrigin.startsWith('https:')?'; Secure':'');
  res.setHeader('Set-Cookie',cookieName(req)+'='+(s?cookie(s.id):'')+'; HttpOnly; '+flags+'; Max-Age='+(s?2592000:0));
 }
 function origin(req){
  const given=req.headers.origin,configured=config().publicOrigin;
  const local=!configured.startsWith('https:')&&/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(given||'')&&given===`http://${req.headers.host}`;
  if(given&&!fromPages(req)&&given!==configured&&!local)throw new GatewayError('ORIGIN_DENIED','Origen no autorizado.',false,403);
 }
 function limit(req,key,max=120){const id=key+':'+((process.env.TT_PAGES_ORIGIN&&req.headers['x-tropi-client-ip'])||req.socket.remoteAddress||''),old=rate.get(id)||{n:0,until:Date.now()+60000};if(old.until<Date.now()){old.n=0;old.until=Date.now()+60000;}old.n++;rate.set(id,old);if(rate.size>2000){for(const [k,v]of rate)if(v.until<Date.now())rate.delete(k);}if(old.n>max)throw new GatewayError('RATE_LIMIT','Espera un momento antes de continuar.',true,429);}
 const contexts=new Map();
  function operationRecoveryReply(job){
   let text='';try{const conversation=controller.assertConversation(job.owner,job.conversation_id),message=[...(conversation?.messages||[])].reverse().find(item=>item.role==='user'&&item.id===job.body.user_message_id);text=String(message?.text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}catch{}
   if(/pague|pago|transfer|comprobante|reembolso/.test(text))return 'Gracias por avisarme. Tu mensaje quedó guardado, pero todavía no puedo verificar el movimiento. No marcaré el pago como recibido ni haré otro cobro sin confirmación.';
   if(/acepto|confirmo|reserv|apartar|cotiz|precio|cupo|disponibilidad/.test(text))return 'Tu solicitud quedó guardada. No confirmaré, cobraré ni apartaré un viaje hasta verificar disponibilidad y condiciones. No necesitas enviar el mensaje otra vez.';
   return 'Tu mensaje quedó guardado en esta conversación. Ahora mismo no puedo verificar la información necesaria, así que no voy a inventar una respuesta ni confirmar cambios. Puedes continuar aquí; no hace falta reenviarlo.';
  }
  // Recover model outages locally and retain critical actions on the retryable path.
  async function handleTurn(job) {
   let plan=null,planningError=null;
   try{plan=planAdvice(job,controller);}catch(error){planningError=error;}
   try{
    if(plan)return await runAdvice({job,controller,store,config,fetchWorkflow,publish,contexts,plan});
    if(planningError)throw planningError;
    const prepared=await controller.prepare(job);
    if(!prepared.requires_model)return controller.complete(job,null);
    return await runAgentJob({job,store,controller,config,fetchWorkflow,inflight});
   }catch(error){
    const current=store.job(job.id);if(current?.status==='completed')return current.result;
    if(plan?.changeRequest)throw error;
    store.set('inference:'+job.id,{workflow:plan?'turismo-tropical-stream-v1':'turismo-tropical-agent-v1',valid:false,reason:'local_recovery',at:new Date().toISOString()});
    if(plan){
     const text=recoveryAdvice(plan);
     return controller.saveAdvice(job,{id:'reply-'+crypto.createHash('sha256').update(job.id).digest('hex').slice(0,40),role:'assistant',at:new Date().toISOString(),text});
    }
    try{
     if(!store.get('prepared:'+job.id))await controller.prepare(job);
     return await controller.complete(job,null);
    }catch(recoveryError){
     if(store.job(job.id)?.status==='completed')return store.job(job.id).result;
     store.set('inference:'+job.id,{workflow:'local-recovery',valid:false,reason:String(recoveryError.code||'RECOVERY_FAILED').slice(0,100),at:new Date().toISOString()});
     return controller.saveAdvice(job,{id:'reply-'+crypto.createHash('sha256').update(job.id).digest('hex').slice(0,40),role:'assistant',at:new Date().toISOString(),text:operationRecoveryReply(job)});
    }
   }
  }
  function worker(){clearTimeout(workerTimer);if(stopped)return;void controller.syncAdvice().catch(()=>{});const concurrency=agentConcurrency();for(const job of store.pendingJobs(concurrency,[...runningOwners])){if(runningOwners.has(job.owner)||runningOwners.size>=concurrency)continue;if(!store.runJob(job.id))continue;runningOwners.add(job.owner);(async()=>{try{await handleTurn(job);}catch(error){if(store.job(job.id)?.status!=='completed'){store.retryJob(job.id,error.code||error.message||'N8N_UNAVAILABLE');const detail={conversation_id:job.conversation_id,user_message_id:job.body.user_message_id,message:'Tu mensaje sigue guardado. Tropi continúa verificando la información; no hace falta que lo envíes otra vez.'};if(store.emit(job.owner,'chat.waiting',detail,'chat.waiting:'+job.id))publish(job.owner,'chat.waiting',detail);}}finally{runningOwners.delete(job.owner);}})();}workerTimer=setTimeout(worker,500);workerTimer.unref();}
  function agentConcurrency(){const e={...parseEnv(path.join(root,'.env')),...process.env},requested=Number(e.TT_AGENT_CONCURRENCY||6);return Math.max(1,Math.min(12,Math.floor(Number.isFinite(requested)&&requested>0?requested:6)));}
  store.recoverWhatsAppQueues();worker();
 let pushBusy=false;const pushTimer=setInterval(async()=>{if(pushBusy||stopped)return;pushBusy=true;try{for(const item of store.pendingPush()){try{const result=await (item.data.change_request ? push.sendChangeRequest(item.data) : item.data.request ? push.sendRequest(item.data) : push.sendBooking(item.data));store.finishPush(item.k,Number(result.failed||0)>0);}catch{store.finishPush(item.k,true);}}}finally{pushBusy=false;}},1200);pushTimer.unref();
 const epoch=store.get('epoch')||store.set('epoch',crypto.randomUUID());
 // Poll only while an authenticated operator is using the dashboard.
 let paymentCheckAt = 0;
 let paymentRefresh;
 function refreshPayments() {
  if (paymentRefresh || Date.now() < paymentCheckAt) return;
  paymentCheckAt = Date.now() + 60000;
  paymentRefresh = controller.refreshPayments()
   .catch(() => { console.warn('Pendiente actualizar los pagos desde el CRM.'); })
   .finally(() => { paymentRefresh = null; });
 }
 async function snapshot(s){
  const updates=[];for(const col of ['prospects','requests','customers','conversations','bookings','team'])for(const r of store.list(s.id,col,s.role==='admin')){
   const record=s.role==='admin'&&adminRecords.hidden(col,r.id)?{id:r.id,deleted:true}:r;
   updates.push({collection:col,version:r.serverVersion||1,record});
  }
  return {updates,cursor:0,cursor_epoch:epoch,brand:store.get('agency:brand')};
 }
 async function mutation(s,p,requestId){
  const intent=p.intent;if(!intent||typeof intent.type!=='string')throw new GatewayError('INVALID_INTENT','Falta la intención del cambio.');
  if(intent.type==='record.archive'){
   if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Solo la agencia puede retirar registros.',false,403);
   const validId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/.test(value);
   if(!validId(intent.id)||(Object.hasOwn(intent,'booking_id')&&intent.booking_id!==''&&!validId(intent.booking_id)))
    throw new GatewayError('INVALID_ID','La referencia del registro no es válida.');
  }
  const digest=hash(JSON.stringify(p)),existing=store.mutation(requestId);if(existing){if(existing.owner!==s.id||existing.hash!==digest)throw new GatewayError('IDEMPOTENCY_CONFLICT','El identificador ya corresponde a otra operación.',false,409);if(existing.result)return JSON.parse(existing.result);}else store.startMutation(requestId,s.id,digest);
  let data={committed:true,updates:[]};
  const target=s.role==='admin'&&intent.id?store.recordAny(intent.collection||'conversations',intent.id):null;
  if(s.role==='admin'&&intent.type==='record.archive'){
   data.updates=await adminRecords.archive(intent,requestId);
   if(!data.updates)throw new GatewayError('INVALID_CONTEXT','Este registro se gestiona desde su sección.',false,400);
  }else if(s.role==='admin'&&intent.type==='record.patch'&&['customers','prospects','team'].includes(intent.collection)){
   data.updates=await adminRecords.contact(s,intent,target,requestId);
  }else if(s.role==='admin'&&intent.type==='record.patch'&&intent.collection==='requests'){
   data.updates=await adminRecords.request(s,intent,target,requestId);
   if(!data.updates)throw new GatewayError('BOOKING_FLOW_REQUIRED','La confirmación requiere aceptación y comprobación de cupos.',false,409);
  }else if(s.role==='admin'&&target&&intent.type==='record.patch'&&intent.collection==='conversations'){
   if(controller.usesBuffer(target.record.section)){await controller.ensureBuffer(target.owner,target.record);await controller.buffer.flush(target.owner,target.record,[],requestId+'-admin-before');}
   const remote=controller.usesBuffer(target.record.section)?await controller.read('conversations',intent.id,requestId):null;const statuses={'Pendiente':'open','En atenci\u00f3n':'assigned','Resuelta':'resolved'},payload={id:intent.id,section:target.record.section,expected_version:remote?Number(remote.version):target.record.serverVersion};if(statuses[intent.patch?.status])payload.status=statuses[intent.patch.status];
   const saved=await controller.api('conversations.upsert',payload,controller.op(requestId,'admin-conversation'));data.updates=[controller.record(target.owner,'conversations',{...target.record,...(payload.status?{status:intent.patch.status}:{})},controller.usesBuffer(target.record.section)?Math.max(target.record.serverVersion+1,saved.data.version):saved.data.version,requestId)];
  }else if(intent.type==='record.patch'&&intent.collection==='conversations'){
   data.updates=[await controller.metadata(s.id,{...intent.patch,id:intent.id},requestId)];
  }else if(intent.type==='messages.append'){
   const conversation=s.role==='admin'?store.recordAny('conversations',intent.id):null;
   data.updates=await controller.append(conversation?.owner||s.id,intent.id,intent.section,intent.messages,requestId,s.role==='admin');
  }else if(intent.type==='chat.reply.request'){
   const c=controller.assertConversation(s.id,intent.conversation_id);if(!c||c.section!==intent.section)throw new GatewayError('INVALID_CONTEXT','La conversación no corresponde a esta sección.');
   const last=[...(c.messages||[])].reverse().find(m=>m.role==='user');if(!last)throw new GatewayError('INVALID_MESSAGE','Falta el mensaje del viajero.');
   const allowedActions = ['destination','suggestion','section','voice','trip-brief','advisor','my-requests','submitted','help'];
   const interaction = allowedActions.includes(intent.interaction) ? intent.interaction : 'message';
   store.addJob(requestId,s.id,c.id,{section:c.section,interaction,user_message_id:last.id,createdAt:new Date().toISOString()});
   data.job_id=requestId;
   data.reply_pending=true;
   worker();
  }else if(intent.type==='record.patch'&&intent.collection==='requests'){
   const fields = ['name','email','phone','city','section','destination','origin','date','notes','travelers'];
   const r = Object.fromEntries(fields.filter(field => Object.hasOwn(intent.patch || {},field))
    .map(field => [field,intent.patch[field]]));
   const profile={...controller.profile(s.id)};for(const k of ['name','email','phone','city'])if(typeof r[k]==='string'&&r[k])profile[k]=r[k];if(profile.phone&&!/^\+[1-9]\d{7,14}$/.test(profile.phone))profile.phone='';store.set('profile:'+s.id,profile);
   const pseudoJob={id:requestId,owner:s.id,body:{section:r.section||'inspiration'}};const prospect=await controller.ensureProspect(pseudoJob,profile);
   const previous=store.record(s.id,'requests',intent.id);const payload={id:intent.id,prospect_id:prospect,session_id:controller.canonicalSession(s.id),section:r.section||previous?.section||'inspiration'};
   const map={destination:'destination',origin:'origin',date:'departure_date',notes:'notes'};for(const [from,to]of Object.entries(map))if(r[from]!==undefined)payload[to]=r[from];if(r.travelers)payload.adults=Number(r.travelers);if(previous)payload.expected_version=previous.serverVersion;
   if(intent.patch?.status==='Confirmada')throw new GatewayError('BOOKING_FLOW_REQUIRED','La confirmación requiere el resumen, aceptación y cupos del proceso de reserva.',false,409);
   const saved=await controller.api('requests.upsert',payload,controller.op(requestId,'request'));data.updates=[controller.record(s.id,'requests',{...(previous||{}),...r,id:intent.id,createdAt:previous?.createdAt||new Date().toISOString(),status:previous?.status||'Nueva'},saved.data.version,requestId)];
  }else if(intent.type==='record.patch'&&intent.collection==='prospects'&&s.role==='client'){
   data.updates=[]; // Contact is associated by the validated request/chat, never by a client-selected CRM id.
  }else{
   if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Este cambio requiere acceso de la agencia.',false,403);
   throw new GatewayError('ADMIN_ACTION_REVIEW','Esta operación debe revisarse con su registro y versión del backend antes de aplicarse.',false,409);
  }
  store.finishMutation(requestId,data);return data;
 }
 const waSignatureValid=(raw,header,secret)=>{if(!secret||typeof header!=='string'||!/^sha256=[a-f0-9]{64}$/i.test(header))return false;const expected='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');return constant(header.toLowerCase(),expected);};
 async function acceptWhatsApp(req,res,url){
  const cfg=config();
  if(req.method==='GET'){
   const mode=url.searchParams.get('hub.mode'),token=url.searchParams.get('hub.verify_token'),challenge=url.searchParams.get('hub.challenge');
   if(mode!=='subscribe'||!cfg.whatsappVerifyToken||!challenge||!constant(token||'',cfg.whatsappVerifyToken)){res.writeHead(403,{'Cache-Control':'no-store'});res.end('Forbidden');return true;}
   res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(challenge);return true;
  }
  if(req.method!=='POST'){res.writeHead(405,{'Allow':'GET, POST'});res.end('Method not allowed');return true;}
  if(!cfg.whatsappAppSecret){res.writeHead(503);res.end('Webhook unavailable');return true;}
  let raw;try{raw=await rawBody(req);}catch{res.writeHead(413);res.end('Payload too large');return true;}
  if(!waSignatureValid(raw,req.headers['x-hub-signature-256'],cfg.whatsappAppSecret)){res.writeHead(401);res.end('Invalid signature');return true;}
  let data;try{data=JSON.parse(raw.toString('utf8'));}catch{res.writeHead(400);res.end('Invalid JSON');return true;}
  let accepted=0;
  if(data?.object==='whatsapp_business_account')for(const entry of data.entry||[])for(const change of entry.changes||[]){
   if(change.field!=='messages')continue;const value=change.value||{},phoneNumberId=String(value.metadata?.phone_number_id||'');
   if(!cfg.whatsappPhoneNumberId||phoneNumberId!==cfg.whatsappPhoneNumberId)continue;
   const contacts=value.contacts||[];
   for(const message of value.messages||[]){
    const sender=String(message.from_user_id||message.from||message.user_id||contacts.find(c=>c.wa_id||c.user_id)?.wa_id||contacts.find(c=>c.user_id)?.user_id||'');
    const messageId=String(message.id||'');if(!sender||!messageId)continue;
    const contact=contacts.find(c=>c.wa_id===sender||c.user_id===sender)||contacts[0]||{};
    const text=message.type==='text'?String(message.text?.body||'').trim():'Recibí tu mensaje. Por ahora puedo atender consultas escritas en texto; ¿me lo envías de esa forma?';
    if(!text)continue;
    if(store.enqueueWhatsApp(messageId,{sender,phone_number_id:phoneNumberId||cfg.whatsappPhoneNumberId,text:text.slice(0,6000),name:String(contact.profile?.name||'').slice(0,100),timestamp:String(message.timestamp||'')}))accepted++;
   }
  }
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true,queued:accepted}));return true;
 }
 async function routeWhatsAppInbox(){
  for(const item of store.pendingWhatsApp()){
   if(!store.claimWhatsAppInbox(item.event_id))continue;
   try{
    const p=item.payload,ownerKey='whatsapp-owner:'+crypto.createHash('sha256').update(p.sender).digest('hex');let owner=store.get(ownerKey);
    if(!owner||!store.db.prepare('SELECT id FROM sessions WHERE id=?').get(owner)){owner=store.createSession('client').id;store.set(ownerKey,owner);}
    store.db.prepare('UPDATE sessions SET expires=? WHERE id=?').run(Date.now()+30*86400000,owner);
    const conversationId='wa-conv-'+crypto.createHash('sha256').update(p.sender).digest('hex').slice(0,40),jobId='wa-job-'+crypto.createHash('sha256').update(item.event_id).digest('hex').slice(0,40),messageAt=Number(p.timestamp)>0?new Date(Number(p.timestamp)*1000).toISOString():new Date().toISOString();
    const profile=controller.profile(owner);if(p.name&&!profile.name)profile.name=p.name;if(/^\d{8,20}$/.test(p.sender)&&!profile.phone)profile.phone='+'+p.sender;profile.channel='whatsapp';store.set('profile:'+owner,profile);
    await controller.metadata(owner,{id:conversationId,section:'inspiration',sessionId:'whatsapp'},jobId+'-conversation');
    await controller.append(owner,conversationId,'inspiration',[{external_id:item.event_id,role:'user',content:p.text,sent_at:messageAt}],jobId+'-incoming');
    store.addJob(jobId,owner,conversationId,{section:'inspiration',user_message_id:item.event_id,createdAt:new Date().toISOString(),channel:'whatsapp',recipient:p.sender,phone_number_id:p.phone_number_id});
    store.finishWhatsApp(item.event_id,'routed',jobId);
   }catch(error){store.retryWhatsApp(item.event_id,error.code||error.message||'WHATSAPP_ROUTE_FAILED');}
  }
 }
 async function materializeWhatsAppReplies(){
  for(const job of store.completedWhatsAppJobs()){
   const record=(job.result?.data?.updates||[]).find(u=>u.collection==='conversations'&&u.record?.id===job.conversation_id)?.record||store.record(job.owner,'conversations',job.conversation_id);
   const reply=[...(record?.messages||[])].reverse().find(m=>m.role==='assistant');if(reply?.text&&job.body.recipient&&job.body.phone_number_id)store.queueWhatsAppReply(job.id,job.body.recipient,job.body.phone_number_id,String(reply.text).slice(0,4096));
  }
  for(const job of store.failedWhatsAppJobs())if(job.body.recipient&&job.body.phone_number_id)store.queueWhatsAppReply(job.id,job.body.recipient,job.body.phone_number_id,'Tu mensaje quedó guardado, pero el asistente está tardando. El equipo de Turismo Tropical revisará tu solicitud y te responderá pronto.');
  for(const item of store.failedWhatsAppInbounds())if(item.payload.sender&&item.payload.phone_number_id)store.queueWhatsAppReply('wa-inbound-failed-'+crypto.createHash('sha256').update(item.event_id).digest('hex').slice(0,32),item.payload.sender,item.payload.phone_number_id,'No pude procesar tu mensaje en este momento. Inténtalo nuevamente en unos minutos, por favor.');
 }
 async function sendWhatsAppReplies(){
  const cfg=config();if(!cfg.whatsappAccessToken)return;
  for(const item of store.pendingWhatsAppReplies()){
   if(!store.claimWhatsAppReply(item.id))continue;
   try{
    const response=await fetch(`https://graph.facebook.com/${cfg.whatsappGraphVersion}/${encodeURIComponent(item.phone_number_id)}/messages`,{method:'POST',headers:{Authorization:`Bearer ${cfg.whatsappAccessToken}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:item.recipient,type:'text',text:{preview_url:false,body:item.body}}),signal:AbortSignal.timeout(15000)});
    if(response.ok){store.finishWhatsAppReply(item.id);continue;}
    const retryable=response.status===429||response.status>=500;store.retryWhatsAppReply(item.id,'META_HTTP_'+response.status,retryable);
   }catch(error){store.retryWhatsAppReply(item.id,error.name==='TimeoutError'?'META_TIMEOUT':'META_NETWORK_ERROR',true);}
  }
 }
 async function handle(req,res,url){
  if(url.pathname==='/webhooks/whatsapp')return acceptWhatsApp(req,res,url);
  if(!url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/internal/'))return false;
  try{
   if(url.pathname==='/internal/voice/file' && req.method==='POST'){
    const {ticket}=await body(req),file=voiceFiles.get(ticket);
    if(!file)throw new GatewayError('UNAUTHORIZED','Audio vencido.',false,401);
    voiceFiles.delete(ticket);
    res.writeHead(200,{'Content-Type':file.type,'Content-Disposition':'attachment; filename="voz.'+file.ext+'"','Cache-Control':'no-store'});
    res.end(file.bytes);return;
   }
   if(url.pathname.startsWith('/internal/')){
    if(req.method!=='POST')throw new GatewayError('METHOD_NOT_ALLOWED','Usa POST.',false,405);const p=await body(req);
    if(url.pathname==='/internal/agent/advice'&&adminContexts.has(p.ticket)){
     const context=adminContexts.get(p.ticket);adminContexts.delete(p.ticket);return json(res,200,context);
    }
    const job=store.ticket(p.ticket);if(!job||Date.now()-Date.parse(job.body.createdAt)>15*60000)throw new GatewayError('UNAUTHORIZED','Ticket no válido o vencido.',false,401);
    if(url.pathname==='/internal/agent/advice'){
     const context=contexts.get(job.id);
     if(!context||job.status!=='running')throw new GatewayError('UNAUTHORIZED','Turno no disponible.',false,401);
     contexts.delete(job.id);
     return json(res,200,context);
    }
    if(url.pathname==='/internal/agent/prepare'){if(job.status==='completed')return json(res,200,{ok:true,requires_model:false,section:job.body.section});return json(res,200,await controller.prepare(job));}
    if(url.pathname==='/internal/agent/complete'){if(job.status==='completed')return json(res,200,job.result);let task=inflight.get(job.id);if(!task){store.set('inference:'+job.id,{model:reportedModel(p.model,config()),valid:!!p.planner,at:new Date().toISOString()});task=controller.complete(job,p.planner||null).finally(()=>inflight.delete(job.id));inflight.set(job.id,task);}return json(res,200,await task);}
    throw new GatewayError('NOT_FOUND','Ruta no disponible.',false,404);
   }
   if(fromPages(req)){
    if(!['/api/session','/api/session/check','/api/gateway','/api/voice','/api/events','/api/admin/login','/api/admin/logout','/api/admin/knowledge','/api/admin/forgot','/api/admin/reset','/api/admin/setup','/api/admin/recovery-email','/api/admin/assistant','/api/admin/catalog','/api/admin/brand'].includes(url.pathname))throw new GatewayError('FORBIDDEN','Ruta privada.',false,403);
    res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Origin',process.env.TT_PAGES_ORIGIN);
    res.setHeader('Access-Control-Allow-Credentials','true');
    if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600'});res.end();return;}
   }
   const rateSession=session(req);limit(req,rateSession?'api-session:'+rateSession.id:'api');
   if(req.method==='POST')origin(req);
   if(url.pathname==='/api/session'&&req.method==='GET'){let s=session(req),appSession; if(!s){s=store.createSession();setCookie(res,s,req);if(fromPages(req))appSession=appToken(s,req);}return json(res,200,{ok:true,data:{appSession,role:s.role,ownerSetup:url.searchParams.get('panel')==='1'&&account.setupRequired(),session_scope:hash(s.id).slice(0,16),connected:!!(backendCall||config().hmacKey),workflow:'/api/gateway',vapidPublicKey:push.publicKey,recoveryEmail:s.role==='admin'?account.address():undefined,...await snapshot(s)}});}
   if(req.method==='POST' && url.pathname==='/api/admin/forgot'){
    limit(req,'forgot',5);
    return json(res,202,{ok:true,data:account.forgot(await body(req))});
   }
   if(req.method==='POST' && ['/api/admin/reset','/api/admin/setup'].includes(url.pathname)){
    const action=url.pathname==='/api/admin/setup'?'setup':'reset';
    limit(req,action,6);
    const data=await account[action](await body(req));
    for(const stream of streams)if(stream.session.role==='admin')stream.res.end();
    setCookie(res,null,req);
    return json(res,200,{ok:true,data});
   }
   if(req.method==='POST' && url.pathname==='/api/admin/recovery-email'){
    limit(req,'recovery-email',5);
    if(session(req)?.role!=='admin')throw new GatewayError('FORBIDDEN','Solo para administración.',false,403);
    return json(res,200,{ok:true,data:await account.register(await body(req))});
   }
   if(url.pathname==='/api/admin/login'&&req.method==='POST'){
    const p=await body(req);
    const identifier=typeof p.username==='string'?p.username.trim().toLowerCase():'';
    const matches=identifier&&[account.username(),account.address()].some(value=>constant(identifier,value.toLowerCase()));
    const temporary=account.temporary();
    const privateAccess=temporary&&account.validAccess(p.access);
    limit(req,privateAccess?'login-private':'login',8);
    if(account.setupRequired()||!matches||(temporary&&!privateAccess)||!await account.verify(p.password)||temporary!==account.temporary())
      throw new GatewayError('LOGIN_FAILED','Comprueba tus datos o abre el enlace privado de acceso temporal.',false,401);
    if(temporary)return json(res,200,{ok:true,data:{resetToken:account.consumeAccess(p.access)}});
    const old=session(req);if(old){store.db.prepare('DELETE FROM subscriptions WHERE owner=?').run(old.id);store.deleteSession(old.id);}const s=store.createSession('admin');setCookie(res,s,req);return json(res,200,{ok:true,data:{appSession:fromPages(req)&&p.appSession===true?appToken(s,req):undefined,role:'admin',session_scope:hash(s.id).slice(0,16),vapidPublicKey:push.publicKey,recoveryEmail:s.role==='admin'?account.address():undefined,...await snapshot(s)}});
   }
   if(url.pathname==='/api/admin/logout'&&req.method==='POST'){const s=session(req);if(s){store.db.prepare('DELETE FROM subscriptions WHERE owner=?').run(s.id);store.deleteSession(s.id);}setCookie(res,null,req);return json(res,200,{ok:true,data:{logged_out:true}});}
   const s=session(req);if(!s)throw new GatewayError('SESSION_REQUIRED','La sesión expiró. Vuelve a abrir el sitio.',false,401);
   if(url.pathname==='/api/admin/catalog'){
    if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Solo para administración.',false,403);
    if(req.method==='GET')return json(res,200,{ok:true,data:await adminCatalog.read(url.searchParams.get('actualizar')==='1')});
    if(req.method==='POST'){
     limit(req,'catalog-write',30);
     return json(res,200,{ok:true,data:await adminCatalog.save(await body(req))});
    }
   }
   if(url.pathname==='/api/admin/brand'&&req.method==='POST'){
    if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Solo para administración.',false,403);
    const brand=validateBrand(await body(req));
    store.set('agency:brand',brand);
    publish('__brand__','brand.updated',{brand});
    return json(res,200,{ok:true,data:{brand}});
   }
   if(url.pathname==='/api/admin/assistant'&&req.method==='POST'){
    if(s.role!=='admin')throw new GatewayError('FORBIDDEN','Solo para administración.',false,403);
    limit(req,'owner-assistant',18);
    const p=await body(req);
    const data=p.proposal_id?await adminAssistant.apply(s.id,p.proposal_id):await adminAssistant.ask(s.id,p.message);
    return json(res,200,{ok:true,data});
   }
   if(url.pathname==='/api/session/check'&&req.method==='GET')return json(res,200,{ok:true,data:{active:true}});
   if(url.pathname==='/api/voice' && req.method==='POST'){
    limit(req,'voice',6);
    const type=(req.headers['content-type']||'').split(';')[0],ext={'audio/webm':'webm','audio/mp4':'mp4','audio/ogg':'ogg','audio/wav':'wav'}[type];
    if(!ext)throw new GatewayError('VOICE_FORMAT','Formato de audio incompatible.',false,415);
    const bytes=await rawBody(req,2_000_000);
    if(!bytes.length)throw new GatewayError('EMPTY_AUDIO','La grabación está vacía.',false,400);
    const ticket=crypto.randomUUID();
    voiceFiles.set(ticket,{bytes,type,ext});
    try{
     const voiceUrl=new URL(config().n8nUrl);
     voiceUrl.pathname=voiceUrl.pathname.replace(/[^/]+$/,'turismo-tropical-voz-v1');
     const response=await fetchWorkflow(voiceUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket}),signal:AbortSignal.timeout(45000)});
     const result=response.ok?await response.json():null;
     if(typeof result?.text!=='string'||!result.text.trim())throw Error();
     return json(res,200,{ok:true,data:{text:result.text.trim()}});
    }catch{throw new GatewayError('TRANSCRIPTION_FAILED','No pudimos transcribir el audio. Intenta otra vez.',true,502);}
    finally{voiceFiles.delete(ticket);}
   }
   if(url.pathname==='/api/events'&&req.method==='GET'){
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write(': connected\n\n');const entry={res,session:s};streams.add(entry);const interval=setInterval(()=>{if(!store.session(s.id)){res.end();return;}res.write(': heartbeat\n\n');},20000);req.on('close',()=>{clearInterval(interval);streams.delete(entry);});return true;
   }
   if(url.pathname==='/api/gateway'&&req.method==='POST'){
    const p=await body(req);if(p.protocol!=='tt-gateway-v1')throw new GatewayError('INVALID_PROTOCOL','Versión de protocolo no válida.');let result;
    if(p.action==='sync.push'){
     if(typeof p.request_id!=='string'||!/^[a-zA-Z0-9_.:-]{8,120}$/.test(p.request_id))throw new GatewayError('INVALID_ID','Identificador de operación no válido.');
     const key='mutation:'+s.id+':'+p.request_id;let task=inflight.get(key);if(!task){task=mutation(s,p.payload||{},p.request_id).finally(()=>inflight.delete(key));inflight.set(key,task);}result=await task;
    }else if(p.action==='sync.pull'){
    if (s.role === 'admin') refreshPayments();
     if(p.payload?.cursor_epoch&&p.payload.cursor_epoch!==epoch)throw new GatewayError('CURSOR_RESET','Se debe reiniciar la sincronizaci\u00f3n.',false,409);const cursor=Number(p.payload?.cursor||0);if(!Number.isSafeInteger(cursor)||cursor<0)throw new GatewayError('INVALID_CURSOR','Cursor no válido.');const events=store.events(s,cursor);result={events:events.filter(e=>e.type!=='update').map(e=>({type:e.type,detail:e.data})),updates:events.filter(e=>e.type==='update').flatMap(e=>e.data.updates||[]).map(update=>{
      const {collection,record}=update;
      return s.role==='admin'&&adminRecords.hidden(collection,record.id)?{...update,record:{id:record.id,deleted:true}}:update;
     }),cursor:events.length?events.at(-1).seq:Math.max(cursor,store.cursor()),cursor_epoch:epoch};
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
 const whatsappTimer=setInterval(()=>{routeWhatsAppInbox().catch(()=>{});materializeWhatsAppReplies().catch(()=>{});sendWhatsAppReplies().catch(()=>{});},1500);whatsappTimer.unref();
 return {handle,store,controller,config,push,close(){stopped=true;controller.catalog.close();clearTimeout(workerTimer);clearInterval(pushTimer);clearInterval(whatsappTimer);clearInterval(mailTimer);for(const s of streams)s.res.end();if(!providedStore)store.close();}};
}
module.exports={createGateway,parseEnv,reportedModel};
