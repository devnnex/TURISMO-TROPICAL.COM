'use strict';
const crypto=require('node:crypto');const fs=require('node:fs');const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {createCommand,postCommand}=require('./backend-client.cjs');
const {createCatalogCache,matchesDestination}=require('./catalog-cache.cjs');
const {parseDecision,emptySlots,validateAcceptance,bookingReceipt,approvedKnowledge}=require('../agent/policy.cjs');
const {proposeDiscovery,mentionsPartySize,extractDiscovery}=require('./travel-discovery.cjs');
const {ConversationBuffer}=require('./conversation-buffer.cjs');
const {catalogTurn,classifyCommercialReply,commercialState,matchesDuration,offerSnapshot,selectedOfferIndex}=require('./commercial-continuity.cjs');
const {contextualAnswer,conversationContext,isBareName,numberText}=require('./conversation-context.cjs');
const {acceptanceIntent,contactDetails,e164,normalizeCustomerText}=require('./customer-details.cjs');
const fold=normalizeCustomerText;
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
const groupSignature = slots => JSON.stringify([slots.adults ?? null, slots.child_ages || [], slots.days ?? null, slots.accommodation ?? null]);
function confirmationKey(section, message) {
 const normalized = fold(message).replace(/[¡!.,]/g, '').trim();
 if (normalized.length < 4 || !/^[a-z ]{4,50}$/.test(normalized) || /\b(?:no|sin|si|cambia\w*|otra|otro|solo|falta\w*|salvo|excepto|reserva\w*|acepto|confirmo)\b/.test(normalized)) return null;
 return hash(section + ':offer-interpretation:' + normalized);
}
const sections=['inspiration','national','international','getaways','flights','bookings'];
const money=(minor,currency='COP')=>new Intl.NumberFormat('es-CO',{style:'currency',currency,maximumFractionDigits:0}).format(Number(minor)/100);
const now=()=>new Date().toISOString();
const departureDate=new Intl.DateTimeFormat('es-CO',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const displayDate=value=>{
 const day=/^\d{4}-\d{2}-\d{2}$/.test(value||'')?Date.parse(value):NaN;
 return Number.isFinite(day)?`**${departureDate.format(day).toLocaleUpperCase('es-CO')}**`:'Fecha por definir';
};
const departureLabel = d => displayDate(d.departure_date) + (d.departure_time ? ' a las '+d.departure_time : '') +
  (d.origin && fold(d.origin)!=='por confirmar' ? ' desde '+d.origin : '');
const adultRate = offer => offer.fares.find(fare=>fare.category==='adult');

function catalogFact(offer, detail) {
 const {trip,departure,policy={}}=offer;
 switch(detail){
  case 'price': {const fare=adultRate(offer);return fare ? 'Desde **'+money(fare.amount_minor,departure.currency)+'** por persona.' : 'La tarifa individual está pendiente de publicar.';}
  case 'availability':
   if(!offer.inventory_recent)return 'Los cupos están pendientes de actualización. Puedo revisar el grupo al cotizar.';
   return offer.available ? `${offer.available} cupos disponibles en la última actualización.` : 'La salida está completa según la última actualización.';
  case 'activities': {
   let activities=[];
   try{activities=JSON.parse(trip.itinerary_json||'[]').map(item=>item.activity).filter(Boolean);}catch{}
   return activities.length ? activities.join('; ')+'.' : 'El itinerario detallado está pendiente de publicar.';
  }
  case 'schedule': return 'Salida el '+departureLabel(departure)+'. Regreso el '+displayDate(departure.return_date)+(departure.return_time?' a las '+departure.return_time:'')+'.'+(departure.meeting_point?' Punto de encuentro: '+departure.meeting_point:'');
  case 'services': return (policy.includes?'Incluye: '+policy.includes+' ':'')+(policy.excludes?'No incluye: '+policy.excludes:'') || 'Las inclusiones están pendientes de publicar.';
  case 'terms': return [policy.payment_terms,policy.changes,policy.cancellation].filter(Boolean).join(' ') || 'Las condiciones están pendientes de publicar.';
  default: return policy[detail] || 'Este dato está pendiente de publicar.';
 }
}

function passengerNames(text) {
 const names=String(text).split(/[,;\n]+/).map(name=>name.trim()).filter(Boolean);
 return names.every(name=>name.length>=3&&name.length<=150&&/^[\p{L}\p{M}][\p{L}\p{M}'’ .-]*$/u.test(name)&&/\s/.test(name)&&!/^no |^(?:si|ok|listo|vale|gracias|todos|hola)\b/i.test(fold(name))) ? names : [];
}
function missingContact({email,phone}) {
 if(!email&&!e164(phone))return '¿Me compartes tu correo electrónico para el comprobante y tu número de teléfono con indicativo de país?';
 if(!email)return '¿A qué correo electrónico debemos enviar el comprobante de la reserva?';
 if(!e164(phone))return '¿Cuál es tu número de teléfono con indicativo de país para contactarte sobre la reserva?';
 return '';
}
const contactLines=({email,phone})=>`Correo: ${email}\nTeléfono: ${phone}`;
class GatewayError extends Error{constructor(code,message,retryable=false,status=400){super(message);Object.assign(this,{code,retryable,status});}}
class Controller{
 constructor({store,config,onEvent=()=>{},backendCall,queueReceipt=()=>{}}){this.queueReceipt=queueReceipt;this.store=store;this.config=config;this.onEvent=onEvent;this.backendCall=backendCall;this.catalog=createCatalogCache({store,api:(...args)=>this.api(...args)});this.bufferLegacy=new Map();this.buffer=new ConversationBuffer({store,api:(...args)=>this.api(...args),canonicalSession:owner=>this.canonicalSession(owner)});}
 async api(action,payload,operationId,role='workflow'){
  const cfg=this.config(),key=role==='admin'?cfg.adminKey:cfg.hmacKey;
  if(!key&&!this.backendCall)throw new GatewayError('BACKEND_KEY_MISSING',role==='admin'?'Falta la clave privada de administración del backend.':'La conexión con la agencia necesita completar su clave privada.',false,503);
  const persist=!['records.list','availability.search','catalog.admin'].includes(action);
  const prior=persist&&this.store.get('api-result:'+operationId);if(prior)return prior;
  const immutableKey='cmd:'+operationId;
  let command=persist&&this.store.get(immutableKey);
  if(!command){command=createCommand(action,payload,operationId,role);if(persist)this.store.set(immutableKey,command);}
  if(command.action!==action)throw new GatewayError('LOCAL_IDEMPOTENCY_CONFLICT','El proceso cambió mientras se guardaba. Requiere revisión.',false,409);
  // A retry repeats the original immutable operation, including timestamps and versions.
  const originalPayload=JSON.parse(command.payload_json);
  let result;
  try{result=this.backendCall?await this.backendCall(action,originalPayload,operationId,role):await postCommand(cfg.appsScriptUrl,command,key,{timeoutMs:35000});}catch{throw new GatewayError('BACKEND_UNREACHABLE','La agencia está tardando en confirmar el guardado. Conservamos tu solicitud para reintentar.',true,503);}
  if(!result.ok)throw new GatewayError(result.error?.code||'BACKEND_ERROR',result.error?.message||'No se completó el registro.',result.error?.retryable===true,result.error?.http_status||400);
  if(persist)this.store.set('api-result:'+operationId,result);return result;
 }
 async refreshPayments() {
  if (!this.store.db.prepare("SELECT 1 FROM records WHERE collection='bookings' LIMIT 1").get()) return;
  const cursor = this.store.get('payments:cursor', 0);
  const response = await this.api('records.list', {entity:'bookings',cursor,limit:100}, 'payment-list-' + crypto.randomUUID());
  const {records, next_cursor, has_more} = response.data;
  for (const booking of records) {
   const local = this.store.recordAny('bookings', booking.id);
   if (!local || !booking.payment_status || booking.payment_status === local.record.payment_status) continue;
   if (Number(booking.version) < Number(local.record.version)) continue;
   const updated = {...local.record, payment_status:booking.payment_status, paid_minor:booking.paid_minor,
    balance_minor:booking.balance_minor, version:Number(booking.version)};
   this.record(local.owner, 'bookings', updated, booking.version, 'payment-' + booking.id);
  }
  this.store.set('payments:cursor', has_more ? next_cursor : 0);
 }
 async read(entity,id,job){return (await this.api('records.get',{entity,id},'read-'+hash(job+':'+entity+':'+id+':'+Date.now()).slice(0,40))).data.record;}
 profile(owner){return this.store.get('profile:'+owner,{});}
 dialog(owner,id){return this.store.get('dialog:'+owner+':'+id,{slots:{child_ages:[]},offers:[],commercial:{active:false,intent:'browsing',pending_question:null,offers:[],rejected_departure_ids:[]},cycle:0});}
 saveDialog(owner,id,d){this.store.set('dialog:'+owner+':'+id,d);}
 op(job,step){return 'web-'+hash(job+':'+step).slice(0,48);}
 canonicalSession(owner){return 'web-'+hash(owner).slice(0,36);}
 async ensureBuffer(owner,conversation){
  if(this.store.get('buffer-init:'+conversation.id))return this.buffer.ensure(owner,conversation.id);
  if(conversation.buffered){this.buffer.init(owner,conversation,'recover-'+conversation.id);return this.buffer.ensure(owner,conversation.id);}
  let task=this.bufferLegacy.get(conversation.id);if(!task){task=(async()=>{
   const remote=await this.read('conversations',conversation.id,'buffer-legacy-'+conversation.id);if(remote.session_id!==this.canonicalSession(owner))throw new GatewayError('FORBIDDEN','Esta conversación necesita verificar su sesión.',false,403);
   const response={ok:true,data:{committed:true,version:Number(remote.version),changes:[{entity:'conversations',id:conversation.id,version:Number(remote.version)}]}};
   this.store.set('buffer-init:'+conversation.id,{owner,payload:{id:conversation.id,section:conversation.section,session_id:this.canonicalSession(owner)},operationId:this.op(conversation.id,'buffer-legacy'),done:true,version:Number(remote.version),response});
   this.store.set('sent:'+conversation.id,Object.fromEntries((conversation.messages||[]).filter(m=>m.id).map(m=>[m.id,true])));return response;
  })().finally(()=>this.bufferLegacy.delete(conversation.id));this.bufferLegacy.set(conversation.id,task);}return task;
 }
 assertConversation(owner,id){const c=this.store.recordAny('conversations',id);if(c&&c.owner!==owner)throw new GatewayError('FORBIDDEN','Esta conversación no pertenece a tu sesión.',false,403);return c?.record;}
 notifyOwners(type, detail, key) {
  const eventKey = 'owners:' + key;
  this.store.db.exec('BEGIN IMMEDIATE');
  let created;
  try {
   created = this.store.emit('__owners__', type, detail, eventKey, true);
   if (created) this.store.queuePush(detail);
   this.store.db.exec('COMMIT');
  } catch (error) {
   this.store.db.exec('ROLLBACK');
   throw error;
  }
  if (created) this.onEvent('__owners__', type, detail);
 }
 publishBooking(job,booking){
  const key='booking.confirmed:'+booking.id+':'+booking.version;
  const detail={committed:true,source:'backend',booking,occurred_at:booking.confirmed_at||now(),
   conversation_id:job.conversation_id,section:job.body.section};
  this.notifyOwners('booking.confirmed',detail,key);
  if(this.store.emit(job.owner,'booking.confirmed',detail,key))this.onEvent(job.owner,'booking.confirmed',detail);
 }
 record(owner,collection,record,version,sourceId){
  const newRequest = collection === 'requests' && !this.store.record(owner,collection,record.id);
  const saved=this.store.saveRecord(owner,collection,record,version),update={collection,version:saved.serverVersion,record:saved};
  const dedupe='update:'+sourceId+':'+collection+':'+record.id+':'+saved.serverVersion;
  if(this.store.emit(owner,'update',{updates:[update]},dedupe))this.onEvent(owner,'update',{updates:[update]});
  if(!this.store.get('admin:hidden:'+collection+':'+record.id)&&this.store.emit('__owners__','update',{updates:[update]},'owners:'+dedupe,true))this.onEvent('__owners__','update',{updates:[update]});
  if (newRequest && !saved.bookingId && ['Nueva', 'En gestión'].includes(saved.status)) {
   const request = { id: saved.id, date: saved.date || '', destination: saved.destination || '', travelers:saved.travelers, version: 1 };
   this.notifyOwners('request.created', { committed: true, source: 'backend', request, occurred_at:now() }, 'request.created:' + saved.id);
  }
  return update;
 }
 usesBuffer(section){return section==='inspiration'||!!this.config().streamChat;}
 saveAdvice(job,message,handoff=false,ownerAlert=null) {
  const {owner,conversation_id:id}=job;
  const current=this.assertConversation(owner,id);
  const messages=[...current.messages.filter(m=>m.id!==message.id),message];
  const saved={...current,messages,updatedAt:message.at,...(handoff?{status:'En atención'}:{})};
  // Persist the reply and the CRM outbox together. No network wait on the next turn.
  const db=this.store.db;
  db.exec('BEGIN IMMEDIATE');
  let result;
  try {
   db.prepare('INSERT INTO chat_sync(id,owner,job_id) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET job_id=excluded.job_id,next_run=0,attempts=0').run(id,owner,job.id);
   const record=this.store.saveRecord(owner,'conversations',saved,current.serverVersion+1);
   const update={collection:'conversations',version:record.serverVersion,record};
   result={ok:true,data:{committed:true,updates:[update]}};
   this.store.finishJob(job.id,result);
   for (const recipient of [owner,'__owners__']) {
    this.store.emit(recipient,'update',{updates:[update]},'advice:'+recipient+':'+job.id,recipient==='__owners__');
   }
   if (ownerAlert?.change_request?.id) {
    const alertKey='owners:booking.change_requested:'+ownerAlert.change_request.id;
    if (this.store.emit('__owners__','booking.change_requested',ownerAlert,alertKey,true))
     this.store.queuePush(ownerAlert);
   }
   db.exec('COMMIT');
  } catch(error) {db.exec('ROLLBACK');throw error;}
  for (const recipient of [owner,'__owners__']) this.onEvent(recipient,'update',{updates:result.data.updates});
  if (ownerAlert?.change_request?.id)
   this.onEvent('__owners__','booking.change_requested',ownerAlert);
  return result;
 }
 async syncAdvice() {
  if(this.syncingAdvice)return;
  const db=this.store.db;
  const row=db.prepare('SELECT * FROM chat_sync WHERE next_run<=? ORDER BY next_run,rowid LIMIT 1').get(Date.now());
  if(!row)return;
  this.syncingAdvice=true;
  try {
   const conversation=this.assertConversation(row.owner,row.id);
   await this.ensureBuffer(row.owner,conversation);
   await this.buffer.flush(row.owner,conversation,[],row.job_id+'-chat');
   db.prepare('DELETE FROM chat_sync WHERE id=? AND job_id=?').run(row.id,row.job_id);
  } catch {
   const delay=Math.min(300000,2000*2**row.attempts);
   db.prepare('UPDATE chat_sync SET attempts=attempts+1,next_run=? WHERE id=? AND job_id=?').run(Date.now()+delay,row.id,row.job_id);
  } finally { this.syncingAdvice=false; }
 }
 async metadata(owner,record,requestId){
  const known=this.assertConversation(owner,record.id);if(known){if(record.section&&record.section!==known.section)throw new GatewayError('CONTEXT_CONFLICT','Cada sección conserva su propia conversación.',false,409);if(this.usesBuffer(known.section))void this.ensureBuffer(owner,known).catch(()=>{});return {collection:'conversations',version:known.serverVersion,record:known};}
  if(!sections.includes(record.section)||typeof record.id!=='string'||record.id.length>100)throw new GatewayError('INVALID_CONTEXT','Sección o conversación no válida.');
  const old=this.assertConversation(owner,record.id);if(old&&old.section!==record.section)throw new GatewayError('CONTEXT_CONFLICT','Cada sección conserva su propia conversación.',false,409);
  if(this.usesBuffer(record.section)){
   const canonical={id:record.id,name:'Viajero web',section:record.section,sessionId:record.sessionId||'',messages:[],updatedAt:now(),status:'Pendiente',buffered:true};
   this.buffer.init(owner,canonical,requestId);
   return this.record(owner,'conversations',canonical,1,requestId);
  }
  let remote;try{remote=await this.read('conversations',record.id,requestId);}catch(e){if(e.code!=='NOT_FOUND')throw e;}
  if(remote&&remote.session_id!==this.canonicalSession(owner))throw new GatewayError('FORBIDDEN','Conversación no disponible para esta sesión.',false,403);
  const payload={id:record.id,section:record.section,session_id:this.canonicalSession(owner)};if(remote)payload.expected_version=Number(remote.version);
  const response=await this.api('conversations.upsert',payload,this.op(requestId,'conversation'));
  const canonical={...(old||{}),id:record.id,name:old?.name||'Viajero web',section:record.section,sessionId:record.sessionId||'',messages:old?.messages||[],updatedAt:now(),status:'Pendiente'};
  return this.record(owner,'conversations',canonical,response.data.version,requestId);
 }
 async append(owner,id,section,messages,requestId,admin=false){
  const old=this.assertConversation(owner,id);if(!old)throw new GatewayError('CONVERSATION_REQUIRED','Abre primero la conversación.',true,409);if(old.section!==section)throw new GatewayError('CONTEXT_CONFLICT','La sección del mensaje no coincide.');
  if(!Array.isArray(messages)||messages.length>100)throw new GatewayError('INVALID_MESSAGE','El lote de mensajes no es válido.');
  const known=new Map((old.messages||[]).map(message=>[message.id,message]));
  const allowed=[];
  for(const message of messages.slice(0,12)){
   if(message?.role!==(admin?'operator':'user')||typeof message.external_id!=='string'||
      !/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,109}$/.test(message.external_id)||typeof message.content!=='string'||
      !message.content.trim()||message.content.length>6000)
    throw new GatewayError('INVALID_MESSAGE','El mensaje no tiene un formato válido.');
   const saved=known.get(message.external_id),content=message.content.trim();
   if(saved){
    if(saved.role!==message.role||saved.text!==content)
     throw new GatewayError('MESSAGE_CONFLICT','El identificador ya corresponde a otro mensaje.',false,409);
    continue;
   }
   known.set(message.external_id,{role:message.role,text:content});
   allowed.push({external_id:message.external_id,role:message.role,content,sent_at:now()});
  }
  if(!allowed.length)return [];
  if(this.usesBuffer(section)){
   if(!this.store.get('buffer-init:'+id)&&!old.buffered)await this.ensureBuffer(owner,old);
   const map=new Map((old.messages||[]).map(m=>[m.id,m]));for(const m of allowed)map.set(m.external_id,{id:m.external_id,role:m.role,text:m.content,at:m.sent_at});
   const saved=this.record(owner,'conversations',{...old,messages:[...map.values()],updatedAt:now()},Number(old.serverVersion||0)+1,requestId);
   if(admin){await this.ensureBuffer(owner,old);await this.buffer.flush(owner,saved.record,[],requestId+'-operator');}
   return [saved];
  }
  const response=await this.api('messages.append',{conversation_id:id,section,messages:allowed},this.op(requestId,'messages'));
  const map=new Map((old.messages||[]).map((m,i)=>[m.id||`${id}.m${i}`,{...m,id:m.id||`${id}.m${i}`} ]));for(const m of allowed)map.set(m.external_id,{id:m.external_id,role:m.role,text:m.content,at:m.sent_at});
  const v=response.data.changes.find(c=>c.entity==='conversations'&&c.id===id)?.version||old.serverVersion||1;
  return [this.record(owner,'conversations',{...old,messages:[...map.values()],updatedAt:now()},v,requestId)];
 }
 extract(text,profile,dialog,context=null){
  const numbers={uno:1,una:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10};const s=fold(text).replace(/\b(uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/g,w=>numbers[w]),slots={...dialog.slots},contact={...profile};
  const current=context||{question:{field:dialog.awaiting}},answer=contextualAnswer(text,current);
  const parsedContact=contactDetails(text,current,profile,dialog.contact_review?.items),email=parsedContact.details.email,phone=parsedContact.details.phone;
  Object.assign(contact,parsedContact.details);
  const name=String(text).match(/(?:me llamo|mi nombre es|a nombre de)\s+([\p{L}][\p{L} .'-]{1,80}?)(?=\s+(?:y mi|mi correo|correo|email|telefono|somos|viajamos)|[,;\n]|$)/iu);if(name)contact.name=name[1].trim();
  if(current.question?.field==='name'&&!email&&!phone&&isBareName(text))contact.name=String(text).trim();
  const people=s.match(/(?:somos|viajamos|para|van)\s+(\d{1,2})\s*(?:personas|adultos|viajeros)?/),adults=s.match(/(\d{1,2})\s*adultos?/);
  if(people&&answer?.field!=='party'){const total=Number(people[1]);if(Number.isSafeInteger(slots.party_total)&&slots.party_total!==total){slots.adults=null;slots.child_ages=[];slots.children_known=false;slots.accommodation=null;}slots.party_total=total;}
  if(adults)slots.adults=Number(adults[1]);
  const date=String(text).match(/\b(\d{4}-\d{2}-\d{2})\b/);if(date&&Number.isFinite(Date.parse(date[1]+'T12:00:00Z')))slots.departure_date=date[1];
  const child=s.matchAll(/(?:nino|nina|menor|hijo|hija)\s*(?:de)?\s*(\d{1,2})\s*(?:anos)?/g);const ages=[...child].map(m=>Number(m[1]));if(ages.length)slots.child_ages=ages;
  if(/sin ninos|sin menores|solo adultos|no hay menores/.test(s)){slots.child_ages=[];slots.children_known=true;}
  if(ages.length)slots.children_known=true;
  if(answer?.field==='party'){
   slots.adults=answer.count;
   if(slots.children_known)slots.party_total=slots.adults+slots.child_ages.length;
   if(answer.children!==undefined){
    slots.children_count=answer.children;
    if(!answer.children)slots.child_ages=[];
   }
  }
  if(answer?.field==='travelers'){if(slots.party_total!==answer.count){slots.adults=null;slots.child_ages=[];slots.children_known=false;}slots.party_total=answer.count;}
  if(answer?.field==='children'){
   slots.children_present=answer.has_children;slots.children_known=!answer.has_children;
   if(!answer.has_children){slots.child_ages=[];slots.children_count=0;}
  }
  if(answer?.field==='child_ages'){const remaining=Number(slots.children_count)-slots.child_ages.length;slots.child_ages=remaining>0&&slots.child_ages.length&&answer.ages.length<=remaining?[...slots.child_ages,...answer.ages]:answer.ages;slots.children_known=slots.children_count==null||slots.child_ages.length===slots.children_count;slots.children_present=true;}
  if(!context?.history&&answer?.accepted&&answer.field==='origin_confirmation'&&dialog.commercial?.selected?.origin)slots.origin=dialog.commercial.selected.origin;
  if(!context?.history&&answer?.accepted&&answer.field==='departure_confirmation'&&dialog.commercial?.selected?.date)slots.departure_date=dialog.commercial.selected.date;
  if(!context?.history&&answer?.accepted&&answer.field==='package_confirmation'&&dialog.commercial?.selected?.days)slots.days=dialog.commercial.selected.days;
  if(Number.isSafeInteger(slots.adults)&&slots.children_known)slots.party_total=slots.adults+slots.child_ages.length;
  if(/individual|viajo sol[oa]/.test(s)){slots.accommodation='single';if(/viajo sol[oa]/.test(s)){slots.adults=1;slots.children_known=true;}}
  if(/doble|triple/.test(s))slots.accommodation='double_or_triple';
  const explicitConsent=/^(?:si )?autorizo\b.{0,100}\bdatos\b/.test(numberText(text));
  if(!context?.history&&dialog.awaiting==='consent'&&(current.question?.field==='consent'||explicitConsent)&&!/[¿?]/.test(text)){
   const meaning=acceptanceIntent(text);
   const authorized=answer?.accepted===true||/^(?:si )?autorizo\b/.test(numberText(text));
   if(!['negative','conditional','uncertain'].includes(meaning.kind)&&(authorized||['explicit','affirmative'].includes(meaning.kind))){
    contact.consent_at=now();
    contact.consent_reference=dialog.conversation_id+'/'+dialog.last_user_id;
   }
  }
  return {slots,profile:contact,review:parsedContact.review,supplied:parsedContact.details};
 }
 captureTurn(job){
  if(this.store.get('captured:'+job.id))return;
  const conversation=this.assertConversation(job.owner,job.conversation_id);if(!conversation)return;
  const messages=conversation.messages||[],index=job.body.user_message_id?messages.findIndex(m=>m.id===job.body.user_message_id&&m.role==='user'):messages.findLastIndex(m=>m.role==='user');if(index<0)return;
  let dialog=this.dialog(job.owner,conversation.id),profile=this.profile(job.owner);
  const apply=(message,history=false)=>{
   const context={...conversationContext(conversation,message.id,dialog),history};
   if(context.question?.field==='passengers'||(!history&&dialog.awaiting==='passengers'&&!/[¿?]/.test(message.text)))return;
   const extracted=this.extract(message.text,profile,dialog,context),before=dialog.discovery||{},memory=extractDiscovery(fold(message.text),before);
   dialog.slots=extracted.slots;profile=extracted.profile;
   const turnAnswer=contextualAnswer(message.text,context);
   const parsedGroup=turnAnswer?.field==='party';
   for(const key of ['origin','departure_date','return_date','party_total','adults','child_ages','children_count','budget_minor','currency','days']){
    if(parsedGroup&&['party_total','adults','child_ages','children_count'].includes(key))continue;
    if(memory[key]!=null&&(dialog.slots[key]==null||JSON.stringify(memory[key])!==JSON.stringify(before[key])))dialog.slots[key]=memory[key];
   }
   if(memory.selected_region&&(!dialog.selected_departure||memory.selected_region!==before.selected_region))dialog.slots.destination=memory.selected_region;
   if(Number.isSafeInteger(dialog.slots.children_count)){
    dialog.slots.children_present=dialog.slots.children_count>0;
    dialog.slots.children_known=dialog.slots.child_ages.length===dialog.slots.children_count;
    if(Number.isSafeInteger(dialog.slots.adults))dialog.slots.party_total=dialog.slots.adults+dialog.slots.children_count;
   }
   for(const key of ['adults','party_total','child_ages','children_count'])if(dialog.slots[key]!=null)memory[key]=dialog.slots[key];
   dialog.discovery=memory;
   if(!history&&(dialog.contact_review||extracted.review.length)){
    const replaced=new Set(extracted.review.map(item=>item.field));
    const remaining=(dialog.contact_review?.items||[]).filter(item=>!extracted.supplied[item.field]&&!replaced.has(item.field));
    const items=[...remaining,...extracted.review];
    dialog.contact_review=items.length?{items,message_id:message.id,rejected:!extracted.review.length&&dialog.contact_review?.rejected}:null;
   }
   if(!history&&dialog.contact_review&&context.question?.field==='data_review'){
    const accepted=contextualAnswer(message.text,context)?.accepted;
    if(accepted===true&&dialog.contact_review.items.every(item=>item.suggested)){
     for(const item of dialog.contact_review.items)profile[item.field]=item.suggested;
     dialog.contact_review=null;
    }
    else if(accepted===false)dialog.contact_review.rejected=true;
   }
  };
  if(dialog.capture_version!==1){for(const message of messages.slice(0,index).filter(m=>m.role==='user'))apply(message,true);dialog.capture_version=1;}
  // Recover a count missed by an older parser only within this trip's collection.
  const continuingLegacy=catalogTurn(messages[index].text,job.body.section,dialog,conversationContext(conversation,messages[index].id,dialog))?.type==='continue';
  if (!dialog.slots.adults && !dialog.cycle && (continuingLegacy || ['party','children','child_ages','name','contact','consent'].includes(dialog.awaiting))) {
   const history = messages.slice(0,index);
   for (let position=history.length-1;position>=0;position--) {
    const turn=history[position];
    if(turn.role!=='user')continue;
    const previous=history.slice(0,position).findLast(item=>item.role==='assistant');
    if(!previous || !/adultos/.test(fold(previous.text)))continue;
    const recovered=contextualAnswer(turn.text,conversationContext(conversation,turn.id,dialog));
    if(recovered?.field!=='party')continue;
    const declared=dialog.slots.party_total;
    if(declared!=null&&declared!==recovered.count+(recovered.children??dialog.slots.children_count??0))break;
    dialog.slots.adults=recovered.count;
    if(dialog.slots.children_count==null&&recovered.children!=null)dialog.slots.children_count=recovered.children;
    break;
   }
  }
  const prior=JSON.stringify({slots:dialog.slots,profile}),reply=conversationContext(conversation,messages[index].id,dialog),answer=contextualAnswer(messages[index].text,reply);
  dialog.conversation_id=conversation.id;dialog.last_user_id=messages[index].id;apply(messages[index]);
  if(dialog.interpretation_review&&answer?.field==='data_review'){
   if(answer.accepted===true){Object.assign(dialog.slots,dialog.interpretation_review.slots);Object.assign(dialog.discovery,dialog.interpretation_review.slots);if(Number.isSafeInteger(dialog.slots.children_count)){dialog.slots.children_present=dialog.slots.children_count>0;dialog.slots.children_known=dialog.slots.child_ages.length===dialog.slots.children_count;}if(Number.isSafeInteger(dialog.slots.adults)&&Number.isSafeInteger(dialog.slots.children_count))dialog.slots.party_total=dialog.slots.adults+dialog.slots.children_count;}
   dialog.interpretation_review=null;
  }
  const hasData=prior!==JSON.stringify({slots:dialog.slots,profile});
  if(dialog.interpretation_review&&hasData)dialog.interpretation_review=null;
  this.store.set('profile:'+job.owner,profile);this.saveDialog(job.owner,conversation.id,dialog);this.store.set('captured:'+job.id,{has_data:hasData});
 }
 sanitize(text,profile){let value=String(text);for(const p of [profile.name,profile.email,profile.phone])if(p)value=value.split(p).join('[dato personal omitido]');return value.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[correo omitido]').replace(/\+?\d[\d ()-]{7,}\d/g,'[contacto omitido]').replace(/(?:me llamo|mi nombre es|a nombre de)\s+[^,;\n]{1,80}/gi,'[identificación recibida]');}
 async prepare(job){
  const local=this.assertConversation(job.owner,job.conversation_id);if(!local)throw new GatewayError('NOT_FOUND','Conversación no encontrada.');
  const existing=this.store.get('prepared:'+job.id);if(existing)return {ok:true,context_version:2,section:existing.section,exploration:!!existing.exploring,requires_model:existing.requires_model,body:existing.body,fallback_body:existing.fallback_body};
  this.captureTurn(job);
  const last=job.body.user_message_id?(local.messages||[]).find(m=>m.role==='user'&&m.id===job.body.user_message_id):[...(local.messages||[])].reverse().find(m=>m.role==='user');if(!last)throw new GatewayError('INVALID_MESSAGE','Falta el mensaje del viajero.');
  let dialog=this.dialog(job.owner,local.id),profile=this.profile(job.owner);dialog.commercial||={active:false,intent:'browsing',pending_question:null,offers:[],rejected_departure_ids:[]};const replyContext=conversationContext(local,last.id,dialog),answer=contextualAnswer(last.text,replyContext);
  const text=fold(last.text);let offers=[];
  const greeting=/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hola tropi)[!. ]*$/.test(text);
  const discovery=proposeDiscovery({message:last.text,memory:dialog.discovery||{}});dialog.discovery=discovery.memory;
  if(answer&&['party','travelers','children','child_ages'].includes(answer.field)){
   for(const key of ['adults','party_total','child_ages'])if(dialog.slots[key]!=null)discovery.memory[key]=dialog.slots[key];
   if(dialog.slots.children_known)discovery.memory.children_count=dialog.slots.child_ages.length;
  }
  if(local.section==='inspiration'&&!dialog.selected_departure&&!dialog.slots.destination&&discovery.memory.selected_region)
   dialog.slots.destination=discovery.memory.selected_region;
  if(answer?.accepted&&answer.field==='origin_confirmation')discovery.memory.origin=dialog.slots.origin;
  if(answer?.accepted&&answer.field==='departure_confirmation')discovery.memory.departure_date=dialog.slots.departure_date;
  if(answer?.accepted&&answer.field==='package_confirmation')discovery.memory.days=dialog.slots.days;
  for(const k of ['origin','budget_minor','currency','departure_date','return_date'])if(discovery.memory[k]!==null&&discovery.memory[k]!==undefined)dialog.slots[k]=discovery.memory[k];
  this.saveDialog(job.owner,local.id,dialog);
  const commercialAction=classifyCommercialReply(last.text,commercialState(dialog,replyContext));
  const catalogRequest=catalogTurn(last.text,local.section,dialog,replyContext);
  const exploring=!catalogRequest&&!this.config().streamChat&&local.section==='inspiration'&&!dialog.selected_departure&&!/cartagena|san andres|santa marta|punta cana|cotiz|cupos|precios|reserva|apartar|planes publicados|opciones publicadas|segund|tercer|cuart|quint|me gusta|me interesa|otro paquete|otra opcion/.test(text)&&!['reserve','advance'].includes(commercialAction?.type);
  const destination=catalogRequest?.destination || (catalogRequest?.type==='list' ? '' : dialog.slots.destination || '');
  let catalogUnavailable=false;
  if((!greeting||catalogRequest?.greeting)&&!exploring&&!['bookings','flights'].includes(local.section)&&!dialog.booking_id&&!dialog.offer){
   const search={...(['national','international'].includes(local.section)?{section:local.section}:{}),
    ...(destination?{destination}:{}),...(catalogRequest?.type==='details'?{include_full:true}:{})};
   let published=this.catalog.list(search);
   if(published===null){
    await Promise.race([this.catalog.refresh().catch(()=>{}),delay(650,undefined,{ref:false})]);
    published=this.catalog.list(search);
   }
   catalogUnavailable=published===null;
   offers=published||[];
  }
  const minimumSlots={...emptySlots(),...Object.fromEntries(Object.entries(dialog.slots).filter(([k])=>Object.prototype.hasOwnProperty.call(emptySlots(),k))),name:null,email:null,phone:null};
  const approved=this.store.db.prepare('SELECT data FROM knowledge LIMIT 100').all().map(r=>JSON.parse(r.data));
  const lastIndex=(local.messages||[]).findIndex(m=>m.id===last.id);
  const recent=(local.messages||[]).slice(0,lastIndex).slice(-6).map(m=>({role:m.role,content:
   dialog.passenger_message_ids?.includes(m.id)?'[nombres de pasajeros omitidos]':this.sanitize(m.text,profile)}));
  const context={interaction:job.body.interaction,section:local.section,message:catalogRequest?.type==='passengers'?'[nombres de pasajeros omitidos]':this.sanitize(last.text,profile),recent_messages:recent,travel_memory:discovery.memory,commercial_state:dialog.commercial,conversation_guide:exploring?{reply:discovery.reply,questions:discovery.questions,recommendations:discovery.recommendations}:null,known_slots:minimumSlots,contact_received:{name:!!profile.name,email:!!profile.email,phone:!!profile.phone,consent:!!profile.consent_at},state:dialog.booking_id?'registered':dialog.offer?'awaiting_confirmation':dialog.awaiting||'collecting',offers:offers.map(o=>({departure_id:o.departure.id,destination:o.trip.name,origin:o.departure.origin,date:o.departure.departure_date,days:o.trip.days,nights:o.trip.nights,available:o.available,demo:o.demo})),approved_knowledge:approvedKnowledge(approved).slice(0,3)};
  context.last_question=replyContext.question?{...replyContext.question,text:this.sanitize(replyContext.question.text,profile)}:null;
  context.known_slots.children_count=dialog.slots.children_count??null;
  const prompt=fs.readFileSync(path.join(__dirname,exploring?'../agent/advisor-prompt.md':'../agent/classifier-prompt.md'),'utf8');const makeBody=model=>({model,messages:[{role:'system',content:prompt},{role:'user',content:JSON.stringify(exploring?{interaction:context.interaction,message:context.message,recent_messages:recent.slice(-3),last_question:context.last_question,travel_memory:context.travel_memory,guide:context.conversation_guide}:context)}],temperature:0.2,max_tokens:exploring?600:900,...(!exploring?{response_format:{type:'json_object'}}:{})});
  const directCatalogRequest=/\b(?:planes publicados|opciones publicadas|salidas publicadas|ver planes|mostrar planes|paquetes disponibles|ver opciones|otra opcion|otro paquete|otra alternativa|muestrame otra|ver otros planes|ver otras opciones)\b/.test(text)||offers.some(o=>text.includes(fold(o.trip.name.split(' · ')[0])));
  const missingParty=dialog.awaiting==='party'&&!Number.isSafeInteger(dialog.slots.adults)&&!/\b(?:personas|viajeros|pasajeros)\b/.test(text);
  const meaning = acceptanceIntent(last.text);
  const key = dialog.offer && dialog.offer.message_id===replyContext.last_assistant?.id && meaning.kind==='unclear' && confirmationKey(local.section,last.text);
  const learnedConfirmation = key && this.store.db.prepare('SELECT 1 FROM booking_intent_examples WHERE id=? AND learned_at>?').get(key,Date.now()-90*86400000);
  const needsInterpretation=!learnedConfirmation&&!greeting&&!dialog.booking_id&&!answer&&!['reserve','advance'].includes(commercialAction?.type)&&(!this.store.get('captured:'+job.id)?.has_data||missingParty)&&!!(dialog.awaiting||dialog.offer||dialog.contact_review||dialog.interpretation_review)&&meaning.kind==='unclear';
  const requires_model=needsInterpretation||(!greeting&&!dialog.booking_id&&!dialog.awaiting&&!dialog.offer&&!directCatalogRequest&&!['reserve','advance'].includes(commercialAction?.type));
  const prepared={ok:true,section:local.section,requires_model:answer||catalogRequest||catalogUnavailable||dialog.awaiting==='consent'&&profile.consent_at?false:requires_model,body:makeBody(this.config().model),fallback_body:makeBody(this.config().fallbackModel),context,reply_context:replyContext,last_message:last,profile,dialog,offers,discovery,exploring,catalog_request:catalogRequest,catalog_unavailable:catalogUnavailable,learned_confirmation:learnedConfirmation?key:null};
  this.store.set('prepared:'+job.id,prepared);return {ok:true,context_version:2,section:prepared.section,exploration:exploring,requires_model:prepared.requires_model,body:prepared.body,fallback_body:prepared.fallback_body};
 }
 async ensureProspect(job,profile){
  const id=profile.prospect_id||'prospect-'+hash(job.owner).slice(0,32);
  const payload={id,session_id:this.canonicalSession(job.owner),section:job.body.section,name:profile.name||'',email:profile.email||'',phone:profile.phone||'',source:'web'};
  if(profile.consent_at){payload.consent_at=profile.consent_at;payload.consent_reference=profile.consent_reference;}
  const result=await this.api('prospects.session_contact',payload,this.op(job.id,'session-contact'));
  profile.prospect_id=result.data.prospect_id;this.store.set('profile:'+job.owner,profile);
  this.record(job.owner,'prospects',{id:profile.prospect_id,name:profile.name,email:profile.email,phone:profile.phone,city:profile.city||'',status:'Contactado'},result.data.version,job.id);return profile.prospect_id;
 }
 async decide(job,rawPlanner){
  const prepared=this.store.get('prepared:'+job.id);if(!prepared)throw new GatewayError('PREPARE_REQUIRED','El contexto debe verificarse primero.');
  const {last_message:last,profile}=prepared;let dialog=this.dialog(job.owner,job.conversation_id),slots=dialog.slots||{},section=job.body.section;dialog.commercial||={active:false,intent:'browsing',pending_question:null,offers:[],rejected_departure_ids:[]};
  const parsed=rawPlanner?parseDecision(JSON.stringify(rawPlanner),section):{ok:false};const plan=parsed.ok?parsed.value:null;const text=fold(last.text),replyContext=prepared.reply_context||conversationContext(this.assertConversation(job.owner,job.conversation_id),last.id,dialog),answer=contextualAnswer(last.text,replyContext),commercialAction=classifyCommercialReply(last.text,commercialState(dialog,replyContext));
  if(commercialAction?.type==='reserve'||commercialAction?.type==='advance'){
   const chosen=commercialAction.offer||dialog.commercial.selected;
   if(chosen?.departure_id){dialog.selected_departure=chosen.departure_id;dialog.commercial.selected=chosen;if(chosen.destination)slots.destination=chosen.destination;}
   dialog.commercial.active=true;dialog.commercial.intent=commercialAction.type==='reserve'?'reserving':'interested';dialog.commercial.pending_question='party';
  }
  if(plan&&plan.confidence>=0.65&&!plan.interpretation_review){for(const k of ['destination','origin','departure_date','return_date','adults','child_ages','accommodation']){const value=plan.slots[k];if(value===null||value===undefined||Array.isArray(value)&&!value.length)continue;if(slots[k]!==undefined&&slots[k]!==null&&(!Array.isArray(slots[k])||slots[k].length))continue;if(['destination','origin'].includes(k)&&!text.includes(fold(value)))continue;if(k==='adults'&&(!/adult|viajo sol/.test(text)||!new RegExp('\\b'+value+'\\b').test(text)))continue;if(['departure_date','return_date'].includes(k)&&!last.text.includes(value))continue;if(k==='child_ages'&&!value.every(age=>new RegExp('\\b'+age+'\\b').test(text)))continue;slots[k]=value;}if(slots.child_ages.length)slots.children_known=true;}
  if(!dialog.offer&&!dialog.booking_id&&dialog.commercial.selected?.destination&&slots.destination&&!fold(dialog.commercial.selected.destination).includes(fold(slots.destination))){
   dialog.selected_departure=null;dialog.offers=[];dialog.commercial.offers=[];dialog.commercial.selected=null;dialog.commercial.intent='browsing';dialog.commercial.pending_question='package_choice';dialog.commercial.rejected_departure_ids=[];
  }
  if(!dialog.offer&&!dialog.booking_id&&/\b(?:reservar|reserva|apartar|separar)\b/.test(text)&&dialog.commercial.selected){dialog.commercial.active=true;dialog.commercial.intent='reserving';}
  dialog.slots=slots;
  const conclude=(message,extra={})=>({message:message?.trim() || '¿Qué destino te interesa y desde dónde viajarías?',...extra});
  const askForContact=question=>{
   dialog.awaiting='contact';dialog.commercial.pending_question='contact';
   this.saveDialog(job.owner,job.conversation_id,dialog);
   return conclude(question);
  };
  if(dialog.contact_review){
   const review=dialog.contact_review;
   if(review.rejected||review.items.some(item=>!item.suggested)){
    const missing=review.items.filter(item=>review.rejected||!item.suggested).map(item=>item.field==='email'?'el correo correcto':
     item.suggested?'el teléfono con indicativo de país':'solo el indicativo de país del número que ya me diste (por ejemplo, +57)');
    return conclude(`¿Me compartes ${missing.join(' y ')}? Ya tengo los demás datos del viaje.`);
   }
   const values={...profile,...Object.fromEntries(review.items.map(item=>[item.field,item.suggested]))};
   const changes=review.items.map(item=>item.field==='email'?`El correo escrito fue ${item.provided}; propongo ${item.suggested}.`:`El número ${item.provided} llegó sin indicativo; propongo ${item.suggested} (Colombia).`).join('\n');
   const prompt=plan?.acceptance_candidate==='explicit'
    ? 'Entendí que quieres continuar. Confírmame este dato antes de usarlo en la reserva.'
    : 'Reviso el contacto antes de continuar:';
   return conclude(`${prompt}\n${values.name?'Titular: '+values.name+'\n':''}${values.email?'Correo: '+values.email+'\n':''}${values.phone?'Teléfono: '+values.phone+'\n':''}\n${changes}\n\n¿Confirmas que estos datos son correctos?`);
  }
  if(plan?.interpretation_review&&!dialog.offer){
   const proposed={};
   for(const key of ['adults','children_count','child_ages']){const value=plan.slots[key];if(value!=null&&(!Array.isArray(value)||value.length))proposed[key]=value;}
   for(const key of ['destination','origin'])if(plan.slots[key]&&text.includes(fold(plan.slots[key])))proposed[key]=plan.slots[key];
   if(Object.keys(proposed).length){
    dialog.interpretation_review={slots:proposed,message_id:last.id};this.saveDialog(job.owner,job.conversation_id,dialog);
    const parts=[proposed.adults!=null?proposed.adults+' adulto(s)':null,proposed.children_count!=null?proposed.children_count+' menor(es)':null,proposed.child_ages?'edades de menores: '+proposed.child_ages.join(', '):null,proposed.destination?'destino: '+proposed.destination:null,proposed.origin?'salida desde '+proposed.origin:null].filter(Boolean);
    return conclude('Entendí estos datos: '+parts.join('; ')+'. Conservo los demás detalles de tu viaje. ¿Confirmas que estos datos son correctos?');
   }
  }
  if(dialog.interpretation_review)return conclude('Para continuar necesito confirmar la interpretación anterior. ¿Confirmas que estos datos son correctos?');
  if (!dialog.offer && !dialog.booking_id && /^(y ahora|que sigue|como sigo|como hago|que hago|donde veo eso)[?.! ]*$/.test(text.replace(/^[¿¡]/,''))) {
   const action = prepared.context.interaction;
   if (action === 'my-requests' || action === 'submitted') {
    const latest = this.store.list(job.owner,'requests')[0];
    if (latest) return conclude('En Mis solicitudes puedes consultar el viaje a ' + latest.destination + '. Su estado es «' + latest.status + '». ¿Qué detalle quieres revisar?');
    return conclude('Abre el botón + y elige destino, fecha y número de viajeros para preparar tu primera solicitud.');
   }
   if (action === 'trip-brief' || action === 'advisor') return conclude('Abre el botón +, completa los datos del viaje y pulsa Guardar mi solicitud. Después puedes seguirla desde Mis solicitudes.');
  }
  if(plan?.intent==='out_of_scope')return conclude('Estoy aquí para acompañarte con turismo, viajes y reservas de Turismo Tropical. ¿Qué destino o plan te gustaría revisar?');
  if(answer?.field==='consent'&&answer.accepted===false){profile.consent_at=null;profile.consent_reference=null;this.store.set('profile:'+job.owner,profile);return conclude('Entendido. No continuaré el registro de la reserva sin tu autorización. Puedo ayudarte a resolver dudas sobre el viaje.');}
  if(answer?.accepted===false&&['origin_confirmation','departure_confirmation'].includes(answer.field))return conclude(`Entendido. Dejo la conversación al equipo para revisar ${answer.field==='origin_confirmation'?'otro origen':'otra fecha'} del plan seleccionado antes de confirmar la reserva.`,{handoff:true});
  if(/nuevo viaje|otra reserva|otro viaje/.test(text)&&dialog.booking_id){dialog={slots:{child_ages:[]},offers:[],cycle:Number(dialog.cycle||0)+1,conversation_id:job.conversation_id};this.saveDialog(job.owner,job.conversation_id,dialog);return conclude('¡Vamos por otra historia! ¿Qué destino te gustaría conocer y desde qué ciudad viajarías?');}
  if(dialog.booking_id)return conclude(`Tu reserva interna ${dialog.booking_reference} ya está registrada. Si necesitas modificarla, te acompaña el equipo; no crearé otra por repetir la confirmación.`);
  if(/humano|asesor|hablar con (una )?persona|reclamo|queja|cancelar|reembolso/.test(text)||plan?.intent==='handoff')return conclude('Claro. Dejaré tu conversación pendiente para el equipo de Turismo Tropical. Cuéntame qué necesitas revisar; no confirmaré cambios ni devoluciones sin su gestión.',{handoff:true});
  if(plan?.intent==='payment_claim'||/ya pague|ya transferi|pago realizado|comprobante/.test(text))return conclude('Gracias por avisarnos. El equipo debe verificar el movimiento antes de marcarlo como pago recibido. Tu mensaje no genera otro cobro ni otra reserva.');
  if(section==='bookings'){
    const own=this.store.list(job.owner,'bookings');return conclude(own.length?own.map(b=>`Reserva ${b.reference}: ${b.destination}, estado ${b.status==='confirmed'?'confirmada internamente':b.status}.`).join('\n'):'Todavía no veo una reserva registrada en esta sesión. Si tienes una referencia de otro canal, un asesor debe verificar tu identidad antes de consultarla.');
  }
  if(!prepared.catalog_request?.greeting&&/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hola tropi)[!. ]*$/.test(text))return conclude('¡Hola! ¿Continuamos con el viaje que estábamos preparando?');
  if(prepared.exploring&&!dialog.offer){
    const editorial=(prepared.context.approved_knowledge||[]).find(k=>k.section===section&&fold(k.question)===text);if(editorial)return conclude(editorial.answer,{conversation_mode:'reviewed_knowledge'});
    this.saveDialog(job.owner,job.conversation_id,dialog);
    const guide=prepared.discovery,reply=plan?.reply||'';
    const safe=reply.length>120&&reply.length<=1800&&!/reserva\s+(confirmada|realizada)|pago\s+(aprobado|recibido)|hay cupos|tenemos cupos|garantiza|incluye|por solo|cuesta|precio final|tarifa|tenemos margen|te alcanza|alcanza para|con ese presupuesto puedes|encaja en tu presupuesto|visa|pasaporte|https?:|<|>/i.test(reply)&&((reply.match(/\?/g)||[]).length<=2);
    const norm=fold(reply),memory=guide.memory;
    const firstTurn=!(prepared.context.recent_messages||[]).some(m=>m.role==='assistant');
    // Preserve useful prose when the answer omits the departure city or group size.
    // A conflicting itinerary still falls back to the verified guide.
    const summary = [];
    const described = extractDiscovery(reply);
    const conflicting = (memory.origin && described.origin && fold(memory.origin) !== fold(described.origin)) ||
      (memory.party_total && described.party_total && memory.party_total !== described.party_total);
    if (firstTurn && memory.origin && !norm.includes(fold(memory.origin))) summary.push('Salida desde ' + memory.origin);
    if (firstTurn && memory.party_total && !mentionsPartySize(norm,memory.party_total))
      summary.push(memory.party_total + (memory.party_total === 1 ? ' viajero' : ' viajeros'));
    const answer = summary.length ? '**' + summary.join(' · ') + '**\n\n' + reply : reply;
    const covers=!conflicting && (!firstTurn ||
      ((!memory.preferences.includes('nature') || /naturaleza|paisaje|montana|aire libre|bosque|senderismo/.test(norm)) &&
       (!memory.budget_minor || norm.replace(/[^\d]/g,'').includes(String(memory.budget_minor/100)))));
    const numbers=s=>(s.match(/\d[\d.,]*/g)||[]).map(n=>n.replace(/[.,]/g,''));const known=new Set(numbers(guide.reply+' '+JSON.stringify(memory)));if(memory.budget_minor)known.add(String(memory.budget_minor/100000000));const grounded=numbers(reply).every(n=>known.has(n));
    const completeQuestions=guide.questions.every(q=>q.field!=='budget_scope'||/por persona/.test(norm)&&/grupo|total|los dos|ambos/.test(norm))&&guide.questions.every(q=>q.field!=='dates'||/fecha|epoca|dias|cuando|mes/.test(norm));
    const useModel = safe && covers && grounded && completeQuestions && answer.length <= 1800;
    return conclude(useModel?answer:guide.reply,{conversation_mode:useModel?'model':'guided',rewrite_checks:{safe,covers,grounded,completeQuestions}});
  }
  if(dialog.offer_invalidated)return conclude('El resumen anterior necesita una revisi\u00f3n por el cambio que solicitaste. Un asesor debe preparar nuevas condiciones antes de confirmar.',{handoff:true});
  if(dialog.offer){
    const lastAssistant=replyContext.last_assistant;
    const decision=validateAcceptance({message:last.text,session_id:this.canonicalSession(job.owner),section,conversation_id:job.conversation_id,message_id:last.id,last_assistant_message_id:lastAssistant?.id,active_offer:dialog.offer,current_quote_id:dialog.quote_id,current_policy_version:dialog.offer.policy_version,current_offer_fingerprint:dialog.offer.fingerprint});
    const meaning=acceptanceIntent(last.text),summary=(this.assertConversation(job.owner,job.conversation_id).messages||[]).find(m=>m.id===dialog.offer.message_id)?.text||'';
    const offer = dialog.offer;
    const requestChanged = offer.group_signature && offer.group_signature!==groupSignature(slots);
    const dateChanged = slots.departure_date && slots.departure_date!==offer.departure_date;
    if (decision.ok && (requestChanged || dateChanged)) {
     dialog.offer_invalidated=true;
     this.saveDialog(job.owner,job.conversation_id,dialog);
     return conclude('Cambió la fecha o la composición del grupo. El equipo debe actualizar el precio y las condiciones antes de que confirmes.',{handoff:true});
    }
    if(!decision.ok&&meaning.kind==='negative')return conclude('Entendido. La reserva no se confirmará. ¿Qué duda o condición del plan quieres revisar?');
    if(!decision.ok&&meaning.kind==='conditional'){dialog.offer_invalidated=true;this.saveDialog(job.owner,job.conversation_id,dialog);return conclude('Recibí la condición que planteas. El equipo debe revisarla y presentar la propuesta ajustada antes de confirmar la reserva.',{handoff:true});}
    const contactQuestion=missingContact(profile);
    if(contactQuestion)return askForContact(contactQuestion);
    const contactFingerprint=hash(JSON.stringify([profile.name,profile.email,profile.phone]));
    if(dialog.awaiting==='contact'||(offer.contact_fingerprint&&offer.contact_fingerprint!==contactFingerprint)){
     await this.ensureProspect(job,profile);
     offer.contact_fingerprint=contactFingerprint;
     dialog.awaiting='acceptance';dialog.commercial.pending_question='acceptance';
     this.saveDialog(job.owner,job.conversation_id,dialog);
     const recap=summary.replace(/^(?:Correo|Teléfono):[^\n]*\n/gm,'').replace(/^Titular:[^\n]*/m,()=>`Titular: ${profile.name}\n${contactLines(profile)}`);
     return conclude('Actualicé el contacto que indicaste.\n\n'+(recap||contactLines(profile))+'\n\n¿Confirmas los datos y aceptas las condiciones de la reserva?',{offer:{quote_id:dialog.quote_id,policy_version:offer.policy_version}});
    }
    if (!decision.ok && meaning.kind==='unclear' &&
        (prepared.learned_confirmation || plan?.acceptance_candidate==='explicit') &&
        lastAssistant?.id===offer.message_id && Date.parse(offer.expires_at)>Date.now()) {
     return conclude(`Entendí que deseas confirmar. ¿Aceptas las condiciones de la propuesta anterior para ${offer.travelers} viajeros, con salida el ${offer.departure_date} por ${money(offer.total_minor,offer.currency)}, y autorizas que registre la reserva?`,{
      offer:{quote_id:dialog.quote_id,policy_version:offer.policy_version},
      interpretation_example:confirmationKey(section,last.text)
     });
    }
    if(!decision.ok){if(['select','reserve','reject'].includes(commercialAction?.type)||/cambi|mejor|otro|somos|adulto|nino|fecha|precio|total|viajer/.test(text)){dialog.offer_invalidated=true;this.saveDialog(job.owner,job.conversation_id,dialog);return conclude('Vamos a revisar ese cambio antes de confirmar. El resumen anterior no queda aceptado con modificaciones; un asesor debe liberar o ajustar la pre-reserva para preparar las nuevas condiciones.',{handoff:true});}const summary=(this.assertConversation(job.owner,job.conversation_id).messages||[]).find(m=>m.id===dialog.offer.message_id)?.text||'';return conclude('Para registrar este plan necesito que aceptes su resumen y condiciones vigentes. Si tienes dudas, las revisamos antes.\n\n'+summary,{offer:{quote_id:dialog.quote_id,policy_version:dialog.offer.policy_version}});}
    const b=await this.read('bookings',dialog.pending_booking_id,job.id);
    const confirmationId=this.op(job.id,'confirm');
    const result=await this.api('bookings.confirm',{booking_id:b.id,expected_version:Number(offer.booking_version??b.version),acceptance:decision.acceptance,
     contact:{email:profile.email,phone:profile.phone},...(offer.passenger_names?{passenger_names:offer.passenger_names}:{})},confirmationId);
    const receipt=bookingReceipt(result,{backend_authenticated:true,section,conversation_id:job.conversation_id,booking_id:b.id,request_id:confirmationId});if(!receipt.ok)throw new GatewayError('INVALID_BOOKING_RECEIPT','No recibimos una confirmación verificable. Tu reserva necesita revisión.',true,503);
    this.catalog.updateInventory(b.departure_id,result.data.inventory);
    const version=result.data.changes.find(c=>c.entity==='bookings'&&c.id===b.id).version;
    const booking={...b,id:b.id,reference:result.data.reference,status:'confirmed',confirmed_at:result.data.inventory?.checked_at||now(),version,customer_id:result.data.customer_id,section,conversation_id:job.conversation_id};
    dialog.booking_id=b.id;dialog.booking_reference=booking.reference;dialog.offer=null;dialog.awaiting=null;dialog.pending_booking_id=null;dialog.commercial.active=false;dialog.commercial.intent='completed';dialog.commercial.pending_question=null;dialog.commercial.booking_status='confirmed';dialog.commercial.payment_status=booking.payment_status||'unpaid';
    this.record(job.owner,'bookings',booking,version,job.id);let receiptQueued;try{receiptQueued=this.queueReceipt(booking,result.data.receipt_email?confirmationId:undefined);}catch{}dialog.commercial.receipt_status=receiptQueued?.queued?'queued':'queue_error';this.record(job.owner,'customers',{id:booking.customer_id,name:profile.name,email:profile.email,phone:profile.phone,city:profile.city||''},result.data.changes.find(c=>c.entity==='customers'&&c.id===booking.customer_id)?.version||1,job.id);
    if(b.request_id){const request=this.store.record(job.owner,'requests',b.request_id);if(request)this.record(job.owner,'requests',{...request,name:profile.name,email:profile.email,phone:profile.phone,status:'Confirmada',bookingId:b.id,reference:booking.reference},result.data.changes.find(c=>c.entity==='requests'&&c.id===b.request_id)?.version||request.serverVersion+1,job.id);}
    this.publishBooking(job,booking);
    this.saveDialog(job.owner,job.conversation_id,dialog);
    const paymentStatus=booking.payment_status==='paid'?'pagado':'pendiente de validación';
    const receiptStatus=receiptQueued?.queued?'Enviaremos el comprobante al correo que confirmaste.':'El equipo puede ayudarte con el envío del comprobante.';
    return conclude(`La reserva interna ${booking.reference} quedó registrada y confirmada en el sistema.\n\n${booking.destination}\nSalida: ${departureLabel(booking)}.\nTotal: **${money(booking.total_minor,booking.currency)}** para ${booking.travelers} viajero(s).\nEstado del pago: ${paymentStatus}. ${receiptStatus}\n\nEl sistema registró la notificación para el equipo de Turismo Tropical. El pago y la emisión con proveedores se gestionan por separado.${dialog.demo||prepared.offers.find(o=>o.departure.id===booking.departure_id)?.demo?' Este plan pertenece al inventario de demostración.':''}\n\n¿Hay algo más en lo que pueda ayudarte con tu viaje?`,{booking,interpretation_example:offer.interpretation_example});
  }
  if(section==='flights')return conclude('Puedo ayudarte a solicitar un vuelo. Las tarifas publicadas aqu\u00ed corresponden a paquetes; un asesor revisar\u00e1 origen, destino, fechas y pasajeros antes de ofrecer un tiquete independiente.',{handoff:true});
  if(prepared.catalog_unavailable)return conclude('El catálogo se está actualizando. Puedo ir anotando tus fechas y cuántas personas viajan.');
  const knowledge=approvedKnowledge(this.store.db.prepare('SELECT data FROM knowledge LIMIT 100').all().map(r=>JSON.parse(r.data))).find(k=>k.section===section&&fold(k.question)===text);if(knowledge)return conclude(knowledge.answer);
  let available=prepared.offers||[];
  if(section==='national')available=available.filter(o=>o.trip.section==='national');if(section==='international')available=available.filter(o=>o.trip.section==='international');
  const catalogRequest=prepared.catalog_request;
  if(catalogRequest?.destination || catalogRequest?.type==='list'){
   const requested=catalogRequest.destination||null;
   if(requested && dialog.selected_departure && !available.some(o=>o.departure.id===dialog.selected_departure)){
    dialog.selected_departure=null;dialog.commercial.selected=null;dialog.awaiting=null;
    dialog.passenger_names=[];dialog.commercial.rejected_departure_ids=[];
    for(const field of ['days','departure_date','return_date','accommodation']){
     if(!dialog.slots[field])continue;
     if(!last.text.includes(String(dialog.slots[field])))delete dialog.slots[field];
    }
    if(dialog.discovery){dialog.discovery.departure_date=null;dialog.discovery.return_date=null;dialog.discovery.days=null;}
   }
   slots.destination=requested;
  }
  const negativeDestination=available.find(o=>new RegExp('(?:no quiero|no deseo|excepto|menos)\\s+(?:ir a\\s+|a\\s+)?'+fold(o.trip.name.split(' · ')[0])).test(text));
  if(negativeDestination)return conclude('Entendido, no tomaré ese destino como una elección. ¿Qué lugar sí te gustaría conocer?');
  const destinationFromText=available.find(o=>text.includes(fold(o.trip.name.split(' · ')[0])));
  if(destinationFromText){
   slots.destination=destinationFromText.trip.name.split(' · ')[0];
   if(dialog.selected_departure&&!available.some(offer=>offer.departure.id===dialog.selected_departure&&fold(offer.trip.name).includes(fold(slots.destination)))){
    dialog.selected_departure=null;dialog.commercial.selected=null;dialog.commercial.intent='browsing';dialog.commercial.pending_question='package_choice';dialog.commercial.rejected_departure_ids=[];
   }
  }
  const asksAlternative=/\b(?:otra opcion|otro paquete|otra alternativa|muestrame otra|ver otros planes|ver otras opciones)\b/.test(text);
  if(asksAlternative&&!destinationFromText){
   const rejectedId=dialog.commercial.selected?.departure_id||dialog.selected_departure;
   if(rejectedId)dialog.commercial.rejected_departure_ids=[...new Set([...(dialog.commercial.rejected_departure_ids||[]),rejectedId])];
   dialog.selected_departure=null;dialog.commercial.selected=null;dialog.commercial.intent='browsing';slots.destination=null;
  }
  const desired=slots.destination?fold(slots.destination):'';
  let matching=available.filter(o=>matchesDestination(o,desired));
  if(/\b(?:otra opcion|otro paquete|otra alternativa|muestrame otra|ver otros planes|ver otras opciones)\b/.test(text)&&dialog.commercial.rejected_departure_ids?.length){const rejected=new Set(dialog.commercial.rejected_departure_ids);matching=matching.filter(o=>!rejected.has(o.departure.id));}
  const choosing=replyContext.question?.field==='package_choice'||['select','reserve'].includes(commercialAction?.type);
  const parsedOfferIndex=choosing?selectedOfferIndex(last.text,commercialState(dialog,replyContext).offers||[]):-1;
  const index=choosing?(plan?.slots.selection_index||(parsedOfferIndex>=0?parsedOfferIndex+1:Number(text.match(/^(?:la opcion|opcion|el|la)?\s*(\d{1,2})$/)?.[1]||0))):0;
  if(index&&dialog.offers?.[index-1])dialog.selected_departure=dialog.offers[index-1];
  if(dialog.commercial.selected?.departure_id&&matching.some(o=>o.departure.id===dialog.commercial.selected.departure_id))dialog.selected_departure=dialog.commercial.selected.departure_id;
  if(choosing&&plan?.slots.departure_id&&matching.some(o=>o.departure.id===plan.slots.departure_id))dialog.selected_departure=plan.slots.departure_id;
  const recoveringCatalog=catalogRequest?.type==='continue'&&!dialog.selected_departure;
  if(catalogRequest?.type==='choice'){
   const candidates=catalogRequest.duration
    ? matching.filter(offer=>matchesDuration(offer.trip,catalogRequest.duration))
    : matching.filter(offer=>offer.departure.id===catalogRequest.departureId);
   dialog.selected_departure=candidates.length===1?candidates[0].departure.id:null;
   if(candidates.length===1){
    dialog.commercial.selected=offerSnapshot(candidates[0]);
    slots.destination=candidates[0].trip.name.split(' · ')[0];
    if(catalogRequest.duration)slots.days=candidates[0].trip.days;
   }
  }
  const showCatalog=catalogRequest?.type==='list'||catalogRequest?.type==='details';
  if(!dialog.selected_departure&&matching.length===1&&desired&&!showCatalog&&catalogRequest?.type!=='choice')dialog.selected_departure=matching[0].departure.id;
  if(catalogRequest?.type==='list'){dialog.selected_departure=null;dialog.awaiting=null;}
  if(catalogRequest?.type==='details'){
   const chosen=matching.find(o=>o.departure.id===dialog.selected_departure);
   const results=chosen?[chosen]:matching.slice(0,5);
   if(results.length){
    const open=results.filter(offer=>offer.available>0);
    if(!dialog.awaiting||!chosen){
     dialog.offers=open.map(o=>o.departure.id);
     dialog.commercial={...dialog.commercial,active:open.length>0,pending_question:'package_choice',
      offers:open.map(offerSnapshot),selected:chosen&&open.length?offerSnapshot(chosen):null};
    }
    this.saveDialog(job.owner,job.conversation_id,dialog);
    return conclude(results.map(o=>`${o.trip.name}${o.demo?' · DEMO':''}\n${catalogFact(o,catalogRequest.detail)}`).join('\n\n')+
     (open.length ? '\n\n'+(dialog.awaiting&&chosen?'¿Quieres más información sobre este plan?':'¿Quieres continuar con este plan o revisar otro paquete?') : '\n\n¿Quieres consultar otra salida?'));
   }
  }
  if(!dialog.selected_departure){
    if(!matching.length){
     this.saveDialog(job.owner,job.conversation_id,dialog);
     return conclude(catalogRequest?.greeting?'¡Hola! Espero que te encuentres muy bien. Por ahora no hay salidas publicadas en esta sección. En «Viajes nacionales» puedes consultar nuestros paquetes.':'No encuentro una salida publicada que coincida con ese destino en esta sección. ¿Te muestro otras opciones o prefieres que lo revise un asesor?');
    }
    const presented=matching.slice(0,5);
    dialog.offers=presented.map(o=>o.departure.id);
    dialog.commercial={...dialog.commercial,active:true,intent:'browsing',pending_question:'package_choice',selected:null,section,
     offers:presented.map(offerSnapshot),
     rejected_departure_ids:dialog.commercial.rejected_departure_ids||[]};
    this.saveDialog(job.owner,job.conversation_id,dialog);
    const intro=catalogRequest?.greeting?'¡Hola! Espero que te encuentres muy bien. Estos son los paquetes '+(presented.every(o=>o.trip.section==='national')?'nacionales ':'')+'disponibles:':
     catalogRequest?.type==='choice'?'No pude identificar una sola salida con esa referencia. Estas son las opciones publicadas:':'Estas son las salidas publicadas:';
    const entries=presented.map((offer,i)=>{
     const label=section==='inspiration'?' ('+String.fromCharCode(65+i)+')':'';
     const rate=adultRate(offer);
     const price=rate?' · desde **'+money(rate.amount_minor,offer.departure.currency)+'** por persona':'';
     const includes=presented.length===1&&offer.policy?.includes?'\nIncluye: '+offer.policy.includes:'';
     return `${i+1}. ${offer.trip.name}${label}${offer.demo?' · EJEMPLO':''}\n${departureLabel(offer.departure)} · ${offer.trip.days} días/${offer.trip.nights} noches${price}.${includes}`;
    });
    return conclude(intro+'\n\n'+entries.join('\n\n')+'\n\n'+(presented.some(o=>o.demo)?'El catálogo incluye planes de demostración. ':'')+'¿Cuál te interesa?');
  }
  let selected=matching.find(o=>o.departure.id===dialog.selected_departure)||available.find(o=>o.departure.id===dialog.selected_departure);
  if(!selected){dialog.selected_departure=null;this.saveDialog(job.owner,job.conversation_id,dialog);return conclude('Esa salida ya no está publicada. Revisemos otra opción disponible.');}
  dialog.commercial.selected=offerSnapshot(selected);dialog.commercial.active=true;
  const departureInfo=catalogRequest?.showDate||recoveringCatalog
   ? `La salida publicada es ${selected.trip.name}, el ${departureLabel(selected.departure)}. `
   : '';
  if(slots.days&&slots.days!==selected.trip.days){dialog.awaiting='package_confirmation';dialog.commercial.pending_question='package_confirmation';this.saveDialog(job.owner,job.conversation_id,dialog);return conclude(`Tengo presentes ${slots.adults||'los'} adultos${Number.isSafeInteger(slots.children_count)?' y '+slots.children_count+' menores':''}. Pediste ${slots.days} días; la salida publicada de ${selected.trip.name} tiene ${selected.trip.days} días y ${selected.trip.nights} noches. ¿Te sirve este paquete publicado o prefieres que el equipo revise otra duración?`);}
  if(slots.origin&&fold(selected.departure.origin)!=='por confirmar'&&fold(slots.origin)!==fold(selected.departure.origin)){dialog.awaiting='origin_confirmation';dialog.commercial.pending_question='origin_confirmation';this.saveDialog(job.owner,job.conversation_id,dialog);return conclude(`La salida publicada de este plan es desde ${selected.departure.origin}. ¿Te sirve esa ciudad o prefieres que un asesor cotice otro origen?`);}
  if(slots.departure_date&&slots.departure_date!==selected.departure.departure_date){dialog.awaiting='departure_confirmation';dialog.commercial.pending_question='departure_confirmation';this.saveDialog(job.owner,job.conversation_id,dialog);return conclude(`La salida publicada de este plan es el ${selected.departure.departure_date}. ¿Te sirve esta fecha o prefieres que el equipo revise otra salida?`);}
  if(!Number.isSafeInteger(slots.adults)||slots.adults<1){dialog.awaiting='party';dialog.commercial.pending_question='party';dialog.commercial.selected={...dialog.commercial.selected,departure_id:selected.departure.id,destination:selected.trip.name,origin:selected.departure.origin,date:selected.departure.departure_date,days:selected.trip.days,nights:selected.trip.nights,demo:selected.demo};this.saveDialog(job.owner,job.conversation_id,dialog);const partyQuestion=Number.isSafeInteger(slots.party_total)&&slots.party_total>0?`Tengo anotados ${slots.party_total} viajeros. ¿Cuántos son adultos y, si viajan menores, qué edades tienen?`:`${selected.trip.name}, saliendo el ${departureLabel(selected.departure)}. ¿Cuántos adultos viajan?`;return conclude(partyQuestion);}
  if(!slots.children_known){
   dialog.awaiting=slots.children_present?'child_ages':'children';
   dialog.commercial.pending_question=dialog.awaiting;
   this.saveDialog(job.owner,job.conversation_id,dialog);
   if(!slots.children_present)return conclude(departureInfo+`Tengo anotados ${slots.adults} adulto(s). ¿Viajan menores? Si viajan, dime sus edades.`);
   const remaining=Number(slots.children_count)-slots.child_ages.length;
   return conclude(departureInfo+(slots.child_ages.length&&remaining>0
    ? `Ya tengo estas edades: ${slots.child_ages.join(', ')} años. ¿Qué edad${remaining===1?' tiene el menor restante':'es tienen los '+remaining+' menores restantes'}?`
    : `¿Qué edades tienen ${slots.children_count?'los '+slots.children_count:'los'} menores que viajarán?`));
  }
  if(slots.child_ages.some(a=>a<2||a>11)){this.saveDialog(job.owner,job.conversation_id,dialog);return conclude('La tarifa infantil publicada cubre de 2 a 11 años. Para esas edades necesitamos que un asesor revise la tarifa apropiada antes de reservar.');}
  const count=slots.adults+slots.child_ages.length;
  const needsPassengers=selected.trip.passenger_names_required===true;
  if(selected.inventory_recent&&selected.available<count){
   this.saveDialog(job.owner,job.conversation_id,dialog);
   return conclude(`La última actualización muestra ${selected.available} cupos para tu grupo de ${count}. ¿Quieres revisar otra salida?`);
  }
  if(!profile.name){dialog.awaiting='name';dialog.commercial.pending_question='name';this.saveDialog(job.owner,job.conversation_id,dialog);return conclude(departureInfo+'¿A nombre de quién preparamos la solicitud?');}
  if(needsPassengers&&dialog.awaiting==='passengers'&&catalogRequest?.type==='passengers'){
   const retry=/^(?:si|ok|continua|continuar|dale|listo|intenta (?:otra vez|de nuevo)|reintentar)[.! ]*$/.test(text);
   const prior=retry&&(this.assertConversation(job.owner,job.conversation_id).messages||[]).slice(-5,-1)
    .findLast(message=>message.role==='user'&&passengerNames(message.text).length===count);
   const names=passengerNames(prior?.text||last.text);
   if(names.length===count){
    dialog.passenger_names=names;
    dialog.passenger_message_ids=[...(dialog.passenger_message_ids||[]).slice(-15),prior?.id||last.id];
    this.saveDialog(job.owner,job.conversation_id,dialog);
   }
  }
  const contactQuestion=missingContact(profile);
  if(contactQuestion)return askForContact(contactQuestion);
  if(!profile.consent_at){dialog.awaiting='consent';dialog.commercial.pending_question='consent';this.saveDialog(job.owner,job.conversation_id,dialog);return conclude('¿Autorizas a Turismo Tropical a guardar los datos que compartiste para atender esta solicitud y gestionar la reserva? Puedes consultar la información de privacidad del sitio antes de aceptar.');}
  if(needsPassengers&&dialog.passenger_names?.length!==count){
   dialog.awaiting='passengers';dialog.commercial.pending_question='passengers';
   this.saveDialog(job.owner,job.conversation_id,dialog);
   return conclude(`Para emitir el comprobante, escribe los nombres completos de los ${count} pasajeros, separados por comas o saltos de línea. Incluye al titular si viaja.`);
  }
  selected=(await this.api('availability.get',{departure_id:selected.departure.id},this.op(job.id,'availability'))).data;
  if(selected.available<count)return conclude('El cupo cambió mientras conversábamos. Podemos revisar otra salida antes de confirmar.');
  const accommodation=slots.accommodation||(count===1?'single':'double_or_triple');
  const adultFare=selected.fares.find(f=>f.category==='adult'&&f.accommodation===accommodation),childFare=selected.fares.find(f=>f.category==='child');if(!adultFare||slots.child_ages.length&&!childFare)return conclude('Esta combinación necesita una tarifa que no está publicada. El equipo puede revisarla sin inventar un precio.');
  const prospect=await this.ensureProspect(job,profile),requestId='request-'+hash(job.owner+':'+job.conversation_id+':'+dialog.cycle).slice(0,32);
  const previousRequest=this.store.get('commercial-request:'+requestId);
  const request=await this.api('requests.upsert',{id:requestId,prospect_id:prospect,session_id:this.canonicalSession(job.owner),conversation_id:job.conversation_id,section,destination:selected.trip.name,origin:selected.departure.origin,departure_date:selected.departure.departure_date,return_date:selected.departure.return_date,adults:slots.adults,children:slots.child_ages.length,currency:selected.departure.currency,
   ...(previousRequest?{expected_version:previousRequest}:{})},this.op(job.id,'request'));
  this.store.set('commercial-request:'+requestId,request.data.version);
  const quoteId='quote-'+hash(job.id).slice(0,32),items=[{fare_id:adultFare.id,quantity:slots.adults}];if(slots.child_ages.length)items.push({fare_id:childFare.id,quantity:slots.child_ages.length});
  const quote=await this.api('quotes.upsert',{id:quoteId,prospect_id:prospect,request_id:requestId,departure_id:selected.departure.id,items,child_ages:slots.child_ages,status:'sent',
   ...(needsPassengers?{valid_until:new Date(Math.min(Date.now()+15*60000,Date.parse(selected.departure.sales_close_at)||Infinity)).toISOString()}:{})},this.op(job.id,'quote'));
  this.store.set('commercial-request:'+requestId,quote.data.changes.find(c=>c.entity==='requests')?.version||request.data.version);
  const booking=await this.api('bookings.create',{id:'booking-'+hash(quoteId).slice(0,32),quote_id:quoteId,expected_quote_version:quote.data.version,hold:!needsPassengers},this.op(job.id,'prebooking'));
  const policy=selected.policy,fingerprint=hash(JSON.stringify({quote:quoteId,total:quote.data.total_minor,policy:policy.policy_version,date:selected.departure.departure_date,party:count}));
  dialog.demo=selected.demo;dialog.quote_id=quoteId;dialog.pending_booking_id=booking.data.booking_id;dialog.awaiting='acceptance';dialog.commercial.intent='awaiting_acceptance';dialog.commercial.pending_question='acceptance';dialog.commercial.selected={...offerSnapshot(selected),price_minor:quote.data.total_minor,price_kind:'total_quote'};dialog.offer={source:'backend',displayed:false,policy_presented:true,quote_id:quoteId,policy_version:policy.policy_version,total_minor:quote.data.total_minor,currency:quote.data.currency,departure_date:selected.departure.departure_date,return_date:selected.departure.return_date,travelers:count,fingerprint,session_id:this.canonicalSession(job.owner),section,conversation_id:job.conversation_id,booking_version:booking.data.version,...(needsPassengers?{passenger_names:[...dialog.passenger_names]}:{}),shown_at:now(),expires_at:new Date(Math.min(Date.parse(booking.data.hold_expires_at)||Infinity,Date.now()+15*60000)).toISOString()};
  dialog.offer.contact_fingerprint=hash(JSON.stringify([profile.name,profile.email,profile.phone]));
  dialog.offer.group_signature=groupSignature(slots);
  this.saveDialog(job.owner,job.conversation_id,dialog);
  this.record(job.owner,'requests',{id:requestId,createdAt:now(),name:profile.name,email:profile.email,phone:profile.phone,destination:selected.trip.name,section,date:selected.departure.departure_date,travelers:count,status:'En gestión',notes:'Cotización preparada por Tropi.',sessionId:this.canonicalSession(job.owner)},quote.data.changes.find(c=>c.entity==='requests')?.version||1,job.id);
  return conclude(`Resumen de la reserva interna:\n\nTitular: ${profile.name}\n${contactLines(profile)}\nDestino y paquete: ${selected.trip.name}\nSalida: ${departureLabel(selected.departure)}; regreso ${displayDate(selected.departure.return_date)}.\nDuración: ${selected.trip.days} días y ${selected.trip.nights} noches.\n${slots.adults} adulto(s)${slots.child_ages.length?', menores de '+slots.child_ages.join(', ')+' años':''}.\n${needsPassengers?'Pasajeros: '+dialog.passenger_names.join(', ')+'.\n':''}Acomodación: ${accommodation==='single'?'individual':'doble/triple'}.\n${selected.demo?'Total de demostración':'Total cotizado'}: **${money(quote.data.total_minor,quote.data.currency)}**.\n\nIncluye: ${policy.includes}\nNo incluye: ${policy.excludes}\nCondiciones ${policy.policy_version}: ${policy.payment_terms}\nCambios: ${policy.changes}\nCancelaciones y devoluciones: ${policy.withdrawal_and_refunds}\n\n${needsPassengers?'Volveré a comprobar los cupos al confirmar.':'El cupo está bloqueado temporalmente hasta '+new Date(booking.data.hold_expires_at).toLocaleTimeString('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit'})+'.'} ${policy.disclaimer}\n\n¿Confirmas que la información es correcta y aceptas los términos y condiciones para continuar con esta reserva interna? Puedes responder con tus propias palabras.`,{offer:{quote_id:quoteId,policy_version:policy.policy_version}});
 }
 async complete(job,planner){
  if(job.status==='completed')return job.result;
  const exploring = this.store.get('prepared:'+job.id)?.exploring;
  if (this.usesBuffer(job.body.section) && !exploring && !this.config().streamChat) {
   const before = this.assertConversation(job.owner,job.conversation_id);
   await this.ensureBuffer(job.owner,before);
   await this.buffer.flush(job.owner,before,[],job.id+'-before');
  }
  let decision=this.store.get('decision:'+job.id);
  if(!decision){
   try{decision=await this.decide(job,planner);}
   catch(e){
    if(e.retryable)throw e;
    if(['INSUFFICIENT_CAPACITY','CAPACITY_CONFLICT','UNAVAILABLE','HOLD_EXPIRED','QUOTE_EXPIRED','TRIP_CHANGED'].includes(e.code)){
     const dialog=this.dialog(job.owner,job.conversation_id);
     if(dialog.offer?.passenger_names){
      dialog.offer=null;dialog.pending_booking_id=null;dialog.awaiting=null;
      this.saveDialog(job.owner,job.conversation_id,dialog);
     }
     this.catalog.updateInventory(dialog.selected_departure);
     decision={message:'La disponibilidad o la vigencia cambió. Puedo volver a consultar esta salida o mostrarte otra. ¿Qué prefieres?',review_code:e.code};
    }else if(e.code==='REQUEST_WITHDRAWN'){
     const dialog=this.dialog(job.owner,job.conversation_id);
     this.saveDialog(job.owner,job.conversation_id,{slots:{child_ages:[]},offers:[],cycle:Number(dialog.cycle||0)+1,conversation_id:job.conversation_id});
     decision={message:'La agencia retiró esa solicitud. Si quieres preparar una nueva, dime el destino y te ayudo a revisar las salidas.'};
    }else if(['BOOKING_CONTACT_REQUIRED','BOOKING_CONTACT_CHANGED'].includes(e.code)){
     const dialog=this.dialog(job.owner,job.conversation_id);
     dialog.awaiting='contact';dialog.commercial.pending_question='contact';
     this.saveDialog(job.owner,job.conversation_id,dialog);
     decision={message:'Para verificar los datos de la reserva, ¿me confirmas el correo para el comprobante y tu teléfono con indicativo de país?'};
    }else decision={message:'El equipo puede revisar este paso antes de confirmar. Tu conversación sigue guardada.',review_code:e.code};
   }
   this.store.set('decision:'+job.id,decision);
  }
  const local=this.assertConversation(job.owner,job.conversation_id),externalId='reply-'+hash(job.id).slice(0,40),text=decision.message;
  if (!decision.booking && !decision.offer && !decision.handoff && text?.trim()) {
   this.onEvent(job.owner, 'chat.preview', {
    conversation_id: local.id, user_message_id: job.body.user_message_id,
    message: {id: externalId, role: 'assistant', text, at: now()}
   });
  }
  if (this.usesBuffer(job.body.section) && exploring) await this.ensureBuffer(job.owner, local);
  // The durable chat outbox can lag a verified CRM operation without delaying the receipt.
  if(this.config().streamChat){
   this.store.db.prepare('INSERT INTO chat_sync(id,owner,job_id) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET job_id=excluded.job_id,next_run=0,attempts=0').run(local.id,job.owner,job.id);
  }
  const reply=this.config().streamChat?{data:{changes:[]}}:this.usesBuffer(job.body.section)?await this.buffer.flush(job.owner,local,[{id:externalId,role:'assistant',text,at:now()}],job.id+'-reply'):await this.api('messages.append',{conversation_id:job.conversation_id,section:job.body.section,messages:[{external_id:externalId,role:'assistant',content:text,sent_at:now()}]},this.op(job.id,'reply'));
  const message={id:externalId,role:'assistant',text,at:now()},messages=new Map((local.messages||[]).map(m=>[m.id,m]));messages.set(message.id,message);
  const remoteVersion=reply.data.changes.find(c=>c.entity==='conversations')?.version||local.serverVersion,version=this.usesBuffer(job.body.section)?Math.max(Number(local.serverVersion||0)+1,remoteVersion):remoteVersion;
  if(decision.offer){const dialog=this.dialog(job.owner,job.conversation_id);if(dialog.offer){dialog.offer.message_id=externalId;dialog.offer.displayed=true;dialog.offer.interpretation_example=decision.interpretation_example||null;this.saveDialog(job.owner,job.conversation_id,dialog);}}
  const update=this.record(job.owner,'conversations',{...local,messages:[...messages.values()],updatedAt:message.at,status:decision.handoff?'En atención':'Pendiente'},version,job.id);
  if(decision.booking)this.publishBooking(job,decision.booking);
  if(decision.booking&&decision.interpretation_example){
   this.store.db.prepare('INSERT OR REPLACE INTO booking_intent_examples VALUES (?,?)').run(decision.interpretation_example,Date.now());
   this.store.db.exec('DELETE FROM booking_intent_examples WHERE id IN (SELECT id FROM booking_intent_examples ORDER BY learned_at DESC LIMIT -1 OFFSET 500)');
  }
  const result={ok:true,data:{committed:true,updates:[update],...(decision.booking?{booking:decision.booking}:{})}};this.store.finishJob(job.id,result);return result;
 }
}
module.exports={Controller,GatewayError,hash,fold};
