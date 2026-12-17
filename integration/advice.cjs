'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {approvedKnowledge} = require('../agent/policy.cjs');
const {extractDiscovery,proposeDiscovery} = require('./travel-discovery.cjs');
const {catalogTurn,classifyCommercialReply,commercialReply,commercialState} = require('./commercial-continuity.cjs');
const {advisorState,contextualAnswer,conversationContext,serviceRedirect} = require('./conversation-context.cjs');
const {acceptanceIntent,normalizeCustomerText}=require('./customer-details.cjs');
const prompt = fs.readFileSync(path.join(__dirname,'../agent/advisor-prompt.md'),'utf8');
const fold = normalizeCustomerText;

// The model may advise. Only the existing transaction controller can take actions.
function needsOperation(message, section, dialog, context = null) {
  const s = fold(message).trim();
  if(dialog.booking_id&&['explicit','affirmative'].includes(acceptanceIntent(message).kind))return true;
  if(contextualAnswer(message,context))return true;
  const commercial=classifyCommercialReply(message,commercialState(dialog,context));
  if (commercial?.type==='reserve'||commercial?.type==='advance') return true;
  if (commercial) return false;
  if (/\btt-[a-f0-9]{10}\b/i.test(s)) return false;
  if ((dialog.booking_id || dialog.lookup_reference) && /cancel|elimin|borrar|editar|modific|cambiar|reprogram|anular/.test(s)) return false;
  const active = !dialog.booking_id && (dialog.offer || dialog.pending_booking_id || dialog.awaiting);
  const asksQuestion=/[¿?]|^(?:que |por que |como |donde |cual |cuando |cuanto |puedo |pueden |tienen |me explicas |explicame |cuentame |dime |y si )/.test(s);
  const answersCurrentStep=!context||!context.last_assistant||context.question?.field===(dialog.offer?'acceptance':dialog.awaiting);
  if (active && !asksQuestion && answersCurrentStep) return true;
  if (active && /(?:me llamo|mi nombre es|a nombre de|@|\b\d{1,2}\s+adultos?\b|sin menores|solo adultos)/.test(s)) return true;
  if (/acepto|confirmo|autorizo|modificar|cambiar (?:mi |la )?reserva/.test(s) && active) return true;
  if (/\b(ya pague|ya transferi|pago realizado|comprobante|reembolso|reclamo|queja|cancelar|humano|hablar con (?:un |una )?(?:asesor|persona)|necesito un asesor)\b/.test(s)) return true;
  if (/\b(cotiza\w*|cupos?|disponibilidad|apartar|reservar|reservame|reservalo|aparta(?:me|lo)|agendame|registrame|acepto las condiciones|planes publicados|opciones publicadas|salidas publicadas|tarifas?|precios?|cuanto cuesta|cuanto vale)\b/.test(s) &&
      !/^(?:¿?como (?:puedo |hago para )?|¿?donde (?:puedo )?|¿?que significa )/.test(s)) return true;
  if (/\b(mi reserva|mis reservas|otra reserva|nueva reserva|confirmo la reserva|estado de (?:la |mi )?reserva)\b/.test(s)) return true;
  if ((!context||context.question?.field==='package_choice') && dialog.offers?.length && /^(?:la |el |opcion |la opcion )?(?:\d+|primera|segunda|tercera)[.! ]*$/.test(s)) return true;
  if (/\b(?:que (?:planes|paquetes|tours|salidas|opciones) (?:tienen|ofrecen|hay|manejan)|(?:muestra\w*|ver|busco) (?:los |sus |unos |algunos )?(?:planes|paquetes|tours)(?: disponibles)?)\b/.test(s)) return true;
  if (dialog.commercial?.active && /\b(?:otra opcion|otro paquete|otra alternativa|muestrame otra|ver otros planes|ver otras opciones)\b/.test(s)) return true;
  return /^(?:(?:quiero |deseo )?(?:viajar |ir )?a )?(?:cartagena|san andres|santa marta|punta cana)[.! ]*$/.test(s)
    && ['national','international','getaways'].includes(section);
}

function bookingChangeAction(message, hasBookingContext = false) {
  const text = fold(String(message || '')).trim();
  if (!text) return null;
  const verbs = /\b(cancel\w*|anul\w*|elimin\w*|borr\w*|reprogram\w*|reagend\w*|aplaz\w*|pospon\w*|modific\w*|edit\w*|cambi\w*|mover\w*|reschedul\w*|chang\w*)\b/;
  const match = text.match(verbs);
  if (!match) return null;
  const verb = match[0];
  const before = text.slice(0, match.index).trim();
  if (/^(?:no|nunca)\s+(?:cancel\w*|anul\w*|elimin\w*|borr\w*|reprogram\w*|reagend\w*|aplaz\w*|pospon\w*|modific\w*|edit\w*|cambi\w*|mover\w*|reschedul\w*|chang\w*)\b/.test(text) ||
      /\b(?:no|nunca)\s+(?:(?:quiero|quisiera|deseo|necesito|solicito)(?:\s+que)?|(?:la|lo|las|los|se|me)|vayas? a|quieras?)(?:\s+(?:se|la|lo|las|los|le|les))?$/.test(before)) return null;
  const question=text.replace(/^[¿¡?\s]+/,'');
  if (/^(?:si|en caso de|que pasa si|como|que|cual|cuanto|cuando|donde|es posible|se puede|puedo|what if|how do i|can i)\b/.test(question) ||
      /\b(quiero saber|quisiera saber|me gustaria saber|necesito saber|dime como|puedes explicar|me explicas|what is|how can i)\b/.test(text)) return null;

  const direct = /^(?:por favor\s+)?(?:cancel\w*|anul\w*|elimin\w*|borr\w*|reprogram\w*|reagend\w*|aplaz\w*|pospon\w*|modific\w*|edit\w*|cambi\w*|mover\w*|reschedul\w*|chang\w*)\b/.test(text);
  const requested = /\b(quiero|quisiera|deseo|necesito|solicito|requiero|por favor|ayudame|me gustaria|puedes|podrias|voy a tener que|i want|i need|please)\b/.test(text);
  const context = hasBookingContext || /\b(reserva|reservacion|viaje|plan|salida|fecha|itinerario|booking|trip)\b|\btt-[a-f0-9]{10}\b/.test(text);
  const cancellation = /^cancel|^anul|^elimin|^borr/.test(verb);
  const rescheduling = /^reprogram|^reagend|^aplaz|^pospon|^reschedul/.test(verb) || (/^cambi|^mover|^chang/.test(verb) && /\b(fecha|dia|salida|date|departure)\b/.test(text));
  const action=cancellation?'cancel':rescheduling?'reschedule':'modify';
  if (!direct && !requested) return null;
  if (!context && !(requested && action!=='modify')) return null;
  return action;
}

function planAdvice(job, controller) {
  const {owner,conversation_id:id,body} = job;
  const conversation = controller.assertConversation(owner,id);
  const index = conversation?.messages.findIndex(m => m.id === body.user_message_id && m.role === 'user');
  if (!(index >= 0)) return null;
  const last = conversation.messages[index];
  const redirect=serviceRedirect(last.text);
  if(redirect)return {serviceReply:redirect,context:{}};
  controller.captureTurn(job);
  const dialog = controller.dialog(owner,id);
  const profile = controller.profile(owner);
  const clean = text => controller.sanitize(text,profile);
  const message = clean(last.text);
  const replyContext=conversationContext(conversation,last.id,dialog);
  const commercialContext=commercialState(dialog,replyContext),commercialAction=classifyCommercialReply(last.text,commercialContext);
  const code=last.text.match(/\bTT-[a-f0-9]{10}\b/i)?.[0].toUpperCase();
  const bookings=controller.store.list(owner,'bookings');
  const byReference=code&&bookings.find(b=>String(b.reference||'').toUpperCase()===code);
  const byDialog=bookings.find(b=>b.id===dialog.booking_id || b.reference===dialog.lookup_reference);
  const onlyBooking=!code&&!byDialog&&bookings.length===1?bookings[0]:null;
  const matched=code?byReference:(byDialog||onlyBooking);
  const booking=matched ? {reference:matched.reference,destination:matched.destination,departure:matched.departure_date,
    status:matched.status,travelers:matched.travelers} : null;
  const changeAction=bookingChangeAction(last.text,!!(dialog.booking_id||dialog.lookup_reference||dialog.pending_booking_id));
  if (changeAction) {
    const changeRequest={id:'change-'+createHash('sha256').update(job.id).digest('hex').slice(0,32),action:changeAction,
      booking_id:matched?.id||'',reference:matched?.reference||code||'',conversation_id:id,verified:!!matched};
    const memory=extractDiscovery(message,dialog.discovery||{});
    return {changeRequest,changeMemory:memory,booking,context:{changeRequest}};
  }
  if(contextualAnswer(last.text,replyContext))return null;
  if(catalogTurn(last.text,body.section,dialog,replyContext))return null;
  const meaning=acceptanceIntent(last.text).kind;
  if(replyContext.question?.field==='data_review' && (dialog.contact_review||dialog.interpretation_review) && !/[¿?]/.test(last.text))return null;
  if(dialog.offer && replyContext.last_assistant?.id===dialog.offer.message_id &&
     ['explicit','affirmative','negative','conditional','unclear'].includes(meaning) && !/[¿?]/.test(last.text))return null;
  if(commercialAction&&dialog.offer&&['select','reserve','reject'].includes(commercialAction.type))return null;
  if(commercialAction&&commercialAction.type!=='reserve'&&commercialAction.type!=='advance')
    return {commercialReply:commercialReply(commercialAction),commercialAction,commercialContext,context:{}};
  if (needsOperation(last.text,body.section,dialog,replyContext)) return null;
  const handoff=!!(code || matched) && /cancel|elimin|borrar|editar|modific|cambiar|reprogram|anular/i.test(last.text);
  const memory = extractDiscovery(message,dialog.discovery || {});
  const history = conversation.messages.slice(0,index).slice(-14).map(m => ({
    role:m.role, text:dialog.passenger_message_ids?.includes(m.id)?'[nombres de pasajeros omitidos]':clean(m.text).slice(0,1200)
  }));
  const requests = controller.store.list(owner,'requests').slice(0,3).map(r => ({
    destination:clean(String(r.destination || '')).slice(0,100), date:r.date, status:r.status, travelers:r.travelers
  }));
  const knowledge = approvedKnowledge(controller.store.db.prepare('SELECT data FROM knowledge LIMIT 100').all()
    .map(r => JSON.parse(r.data))).filter(k => k.section === body.section).slice(0,5);
  const reviewedAnswer = !dialog.awaiting && !dialog.offer && !dialog.commercial?.active && !matched && !code
    && knowledge.find(item => fold(item.question)===fold(message));
  if(reviewedAnswer) return {serviceReply:reviewedAnswer.answer,context:{}};
  const state=advisorState(dialog,profile,replyContext);
  if(state.pending_question)state.pending_question={...state.pending_question,text:clean(state.pending_question.text)};
  const input = JSON.stringify({
    today:new Date().toLocaleDateString('sv-SE',{timeZone:'America/Bogota'}),
    channel:body.channel || 'web', section:body.section, interaction:body.interaction,
    booking, booking_lookup:code&&!booking?'unverified':null, handoff, requests, knowledge, history, travel_memory:memory,
    conversation_state:state,
    last_assistant:replyContext.last_assistant?{...replyContext.last_assistant,text:clean(replyContext.last_assistant.text).slice(-1800)}:null,
    pending_step:replyContext.question?.field || null, message
  });
  return {context:{prompt,input},memory,booking,handoff};
}

function checkContent(text) {
  if (text.length > 5000 || /(?:https?:\/\/|<script|(?:reserva|pago|cupo|compra) (?:ha sido |esta |queda |fue )?(?:confirmad[ao]|realizad[ao]|aprobad[ao]|recibido|garantizado)|(?:hay|tenemos) (?:\d+ )?cupos|(?:he|hemos) (?:confirmado|reservado|registrado)|te confirmo (?:tu|la) reserva)/i.test(fold(text.replace(/[*_]/g,''))))
    throw Error('ADVICE_REVIEW_REQUIRED');
}

// n8n emits newline-delimited JSON. Decode across arbitrary UTF-8 and network boundaries.
async function readAdvice(response, publish, validate=checkContent) {
  if (!response.ok || !response.body) throw Error('ADVICE_HTTP');
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let buffer = '', text = '', started = false, ended = false, last = 0;
  function consume(line) {
    if (!line.trim()) return;
    const frame = JSON.parse(line);
    if (ended) throw Error('ADVICE_EXTRA_FRAME');
    if (frame.type === 'begin' && !started) { started=true; return; }
    if (frame.type === 'end' && started) { ended=true; return; }
    if (!started || frame.type !== 'item' || typeof frame.content !== 'string') throw Error('ADVICE_FRAME');
    text += frame.content;
    validate(text);
    if (text.trim() && Date.now()-last >= 36) {
      last=Date.now();
      publish(text.trimStart());
    }
  }
  for await (const bytes of response.body) {
    buffer += decoder.decode(bytes,{stream:true});
    if (buffer.length > 512000) throw Error('ADVICE_SIZE');
    const lines=buffer.split('\n');
    buffer=lines.pop();
    for (const line of lines) consume(line);
  }
  consume(buffer+decoder.decode());
  if (!ended || !text.trim()) throw Error('ADVICE_INCOMPLETE');
  return text.trim();
}

async function runAdvice({job,controller,store,config,fetchWorkflow,publish,contexts,plan}) {
  if(plan.serviceReply){
    const id='reply-'+createHash('sha256').update(job.id).digest('hex').slice(0,40);
    return controller.saveAdvice(job,{id,role:'assistant',at:new Date().toISOString(),text:plan.serviceReply});
  }
  if(plan.commercialReply){
    const dialog=controller.dialog(job.owner,job.conversation_id),state={...commercialState(dialog),...(plan.commercialContext||{})};
    const action=plan.commercialAction||{};
    if(action.type==='close'){state.active=false;state.intent='closed';state.pending_question=null;}
    if(action.type==='keep_open'){state.active=true;state.intent='browsing';state.pending_question='package_choice';}
    if(action.type==='select'){
      state.active=true;state.intent='interested';state.pending_question='availability';state.selected=action.offer;
      if(action.offer?.departure_id)dialog.selected_departure=action.offer.departure_id;
      if(action.offer?.destination)dialog.slots={...(dialog.slots||{}),destination:action.offer.destination};
      dialog.awaiting=null;
    }
    if(action.type==='reject'){
      state.active=true;state.intent='browsing';state.pending_question='package_choice';
      const departureId=action.offer?.departure_id;
      state.rejected_departure_ids=[...new Set([...(state.rejected_departure_ids||[]),...(departureId?[departureId]:[])])];
      if(state.selected?.departure_id===departureId){state.selected=null;dialog.selected_departure=null;dialog.awaiting=null;}
    }
    if(action.type==='clarify_rejection'||action.type==='clarify_choice'){
      state.active=true;state.intent='browsing';state.pending_question='package_choice';
    }
    state.updated_at=new Date().toISOString();dialog.commercial=state;controller.saveDialog(job.owner,job.conversation_id,dialog);
    const id='reply-'+createHash('sha256').update(job.id).digest('hex').slice(0,40);
    return controller.saveAdvice(job,{id,role:'assistant',at:new Date().toISOString(),text:plan.commercialReply},false);
  }
  if (plan.changeRequest) {
    const request=plan.changeRequest;
    const label=request.action==='cancel'?'cancelación':request.action==='reschedule'?'reprogramación':'modificación';
    const identified=request.verified&&request.reference;
    const reference=request.reference ? ` ${request.reference}` : '';
    const text=identified
      ? `Recibí tu solicitud para la ${label} de la reserva${reference}. Ya avisé al equipo para que se comunique contigo. La reserva sigue sin cambios; la gestión aún no se ha realizado.`
      : `Recibí tu solicitud de ${label}${reference}. Ya avisé al equipo para identificar la reserva y contactarte. Todavía no se ha realizado ningún cambio.${request.reference?'':' ¿Me compartes el código de reserva?'}`;
    const dialog=controller.dialog(job.owner,job.conversation_id);
    if (request.reference) dialog.lookup_reference=request.reference;
    dialog.discovery=plan.changeMemory;
    controller.saveDialog(job.owner,job.conversation_id,dialog);
    return controller.saveAdvice(job,{id:'reply-'+createHash('sha256').update(job.id).digest('hex').slice(0,40),role:'assistant',at:new Date().toISOString(),text},true,{
      committed:true,source:'backend',change_request:request,
    });
  }
  const url = new URL(config().n8nUrl);
  url.pathname = '/webhook/turismo-tropical-stream-v1';
  const id = 'reply-'+createHash('sha256').update(job.id).digest('hex').slice(0,40);
  const at = new Date().toISOString();
  const message = {id,role:'assistant',at};
  contexts.set(job.id,plan.context);
  const start = Date.now();
  let first, count = 0;
  try {
    const response = await fetchWorkflow(url.href,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ticket:job.ticket}),signal:AbortSignal.timeout(32000)});
    message.text = await readAdvice(response,text => {
      first ??= Date.now()-start;
      count++;
      publish(job.owner,'chat.delta',{conversation_id:job.conversation_id,
        user_message_id:job.body.user_message_id,message:{...message,text}});
    });
  } finally {
    contexts.delete(job.id);
  }
  store.set('inference:'+job.id,{workflow:'turismo-tropical-stream-v1',valid:true,first_ms:first,total_ms:Date.now()-start,frames:count});
  const dialog = controller.dialog(job.owner,job.conversation_id);
  if(plan.booking)dialog.lookup_reference=plan.booking.reference;
  dialog.discovery = plan.memory;
  controller.saveDialog(job.owner,job.conversation_id,dialog);
  return controller.saveAdvice(job,message,plan.handoff);
}
function recoveryAdvice(plan) {
  let input={};
  try { input=JSON.parse(plan?.context?.input||'{}'); } catch {}
  const message=String(input.message||'').trim(), text=fold(message), section=input.section||'inspiration';
  const knowledge=Array.isArray(input.knowledge)?input.knowledge:[];
  const reviewed=knowledge.find(item=>item.section===section&&fold(String(item.question||''))===text&&typeof item.answer==='string'&&item.answer.trim());
  if(reviewed)return reviewed.answer.trim().slice(0,1800);
  if(/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hola tropi)[!. ]*$/.test(text))
    return '¡Hola! Soy Tropi, de Turismo Tropical. ¿Qué destino te gustaría conocer y desde qué ciudad viajarías?';
  if(/^(?:(?:muchas |mil )?gracias|feliz dia|muy amable|hasta luego|chao|adios|eso es todo|no gracias|igualmente|buen dia|buenas noches)(?:[!., ]|$)/.test(text))
    return '¡Con gusto! Cuando quieras seguimos planeando tu viaje. ¿Hay algo más en lo que te pueda ayudar?';
  const booking=input.booking;
  if(section==='bookings') {
    if(booking?.reference)return `Veo la reserva ${booking.reference} para ${booking.destination}, con estado ${booking.status}. Si necesitas cambiarla, cuéntame qué ajuste solicitas y el equipo de Turismo Tropical te orientará.`;
    return 'Puedo ayudarte con una reserva de viaje. Compárteme el código de reserva para revisar qué gestión necesitas.';
  }
  const labels={national:'un viaje por Colombia',international:'un viaje internacional',getaways:'una escapada',flights:'un vuelo',inspiration:'tu viaje'};
  const memory=input.travel_memory||plan?.memory||{};
  const destination=String(memory.selected_region||memory.destination||booking?.destination||'').trim();
  const preference=Array.isArray(memory.preferences)&&memory.preferences.length?String(memory.preferences[0]):'';
  const preferences={nature:'naturaleza',beach:'playa',adventure:'aventura',city:'cultura y ciudad',relax:'descanso'};
  const acknowledgement=[preference&&preferences[preference],memory.origin&&`salida desde ${String(memory.origin)}`]
    .filter(Boolean).join(', ');
  if(/precio|tarifa|cu[aá]nto cuesta|cu[aá]nto vale|cupos?|disponibilidad/.test(text))
    return `Para darte un precio y disponibilidad precisos debo consultar una salida publicada; no voy a inventar esos datos. ¿Qué destino, fecha aproximada y ciudad de salida tienes en mente?`;
  if(/visa|pasaporte|requisito|vacuna|documentaci[oó]n/.test(text))
    return 'Los requisitos pueden cambiar según el destino, la nacionalidad y las fechas. Para orientarte con información vigente, dime a qué país viajarías, cuál es tu nacionalidad y para cuándo planeas el viaje.';
  if(section==='flights')
    return 'Te ayudo a preparar la solicitud del vuelo. ¿Cuál es el origen, el destino y la fecha aproximada? También dime cuántas personas viajarían.';
  if(section==='inspiration') {
    const guided=proposeDiscovery({message,memory});
    if(typeof guided.reply==='string'&&guided.reply.trim()){
      const facts=[];
      if(preferences[preference])facts.push(preferences[preference]);
      if(memory.origin)facts.push('sales desde '+String(memory.origin));
      if(Number.isSafeInteger(memory.party_total)&&memory.party_total>0)facts.push(`viajan ${memory.party_total} ${memory.party_total===1?'persona':'personas'}`);
      if(memory.dates_text)facts.push('época '+String(memory.dates_text));
      const context=facts.length?'Tengo presente que buscas '+facts.join(', ')+'.':'';
      return [context,guided.reply.trim()].filter(Boolean).join('\n\n').slice(0,1800);
    }
  }
  if(section==='international'&&destination)
    return `Sigo contigo para planear tu viaje a ${destination}${acknowledgement?`; tengo presente ${acknowledgement}`:''}. ¿En qué fecha aproximada te gustaría viajar?`;
  if(destination)
    return `Sigo contigo para organizar ${destination}${acknowledgement?` y tengo presente ${acknowledgement}`:''}. ¿Qué fecha o época tienes en mente?`;
  if(acknowledgement)
    return `Entiendo que buscas ${acknowledgement}. Para orientarte con opciones de ${labels[section]||'viaje'}, ¿qué destino tienes en mente?`;
  return `Claro, te ayudo con ${labels[section]||'tu viaje'}. Para orientarte sin asumir precios ni cupos, ¿qué destino y fechas aproximadas tienes en mente?`;
}
module.exports = {planAdvice,runAdvice,readAdvice,needsOperation,bookingChangeAction,recoveryAdvice};
