'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {approvedKnowledge} = require('../agent/policy.cjs');
const {extractDiscovery} = require('./travel-discovery.cjs');
const prompt = fs.readFileSync(path.join(__dirname,'../agent/advisor-prompt.md'),'utf8');
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

// The model may advise. Only the existing transaction controller can take actions.
function needsOperation(message, section, dialog) {
  const s = fold(message).trim();
  if (/^(?:(?:muchas |mil )?gracias|feliz dia|muy amable|hasta luego|chao|adios|eso es todo|no gracias|igualmente|buen dia|buenas noches)(?:[!., ]|$)/.test(s) &&
      !/acept|confirm|cancel|cambi|modific|elimin|pague/.test(s)) return false;
  if (/\btt-[a-f0-9]{10}\b/i.test(s)) return false;
  if ((dialog.booking_id || dialog.lookup_reference) && /cancel|elimin|borrar|editar|modific|cambiar|reprogram|anular/.test(s)) return false;
  const active = !dialog.booking_id && (dialog.offer || dialog.pending_booking_id || dialog.awaiting);
  if (active && !/^(?:¿?)(?:que |por que |como |donde |cual |puedo |me explicas |y si )/.test(s)) return true;
  if (/acepto|confirmo|autorizo|modificar|cambiar (?:mi |la )?reserva/.test(s) && active) return true;
  if (/\b(ya pague|ya transferi|pago realizado|comprobante|reembolso|reclamo|queja|cancelar|humano|hablar con (?:un |una )?(?:asesor|persona)|necesito un asesor)\b/.test(s)) return true;
  if (/\b(cotiza\w*|cupos?|disponibilidad|apartar|reservar|acepto las condiciones|planes publicados|opciones publicadas|salidas publicadas|tarifas?|precios?|cuanto cuesta|cuanto vale)\b/.test(s) &&
      !/^(?:¿?como (?:puedo |hago para )?|¿?donde (?:puedo )?|¿?que significa )/.test(s)) return true;
  if (/\b(mi reserva|mis reservas|otra reserva|nueva reserva|confirmo la reserva|estado de (?:la |mi )?reserva)\b/.test(s)) return true;
  if (dialog.offers?.length && /^(?:la |el |opcion |la opcion )?(?:\d+|primera|segunda|tercera)[.! ]*$/.test(s)) return true;
  return /^(?:(?:quiero |deseo )?(?:viajar |ir )?a )?(?:cartagena|san andres|santa marta|punta cana)[.! ]*$/.test(s)
    && ['national','international','getaways'].includes(section);
}

function planAdvice(job, controller) {
  const {owner,conversation_id:id,body} = job;
  const conversation = controller.assertConversation(owner,id);
  const index = conversation?.messages.findIndex(m => m.id === body.user_message_id && m.role === 'user');
  if (!(index >= 0)) return null;
  const last = conversation.messages[index];
  const dialog = controller.dialog(owner,id);
  if (needsOperation(last.text,body.section,dialog)) return null;
  const profile = controller.profile(owner);
  const clean = text => controller.sanitize(text,profile);
  const message = clean(last.text);
  const code=last.text.match(/\bTT-[a-f0-9]{10}\b/i)?.[0].toUpperCase();
  const bookings=controller.store.list(owner,'bookings');
  const matched=bookings.find(b=>code ? b.reference===code : b.id===dialog.booking_id || b.reference===dialog.lookup_reference);
  const booking=matched ? {reference:matched.reference,destination:matched.destination,departure:matched.departure_date,
    status:matched.status,travelers:matched.travelers} : null;
  const handoff=!!(code || matched) && /cancel|elimin|borrar|editar|modific|cambiar|reprogram|anular/i.test(last.text);
  const memory = extractDiscovery(message,dialog.discovery || {});
  const history = conversation.messages.slice(0,index).slice(-14).map(m => ({
    role:m.role, text:clean(m.text).slice(0,1200)
  }));
  const requests = controller.store.list(owner,'requests').slice(0,3).map(r => ({
    destination:clean(String(r.destination || '')).slice(0,100), date:r.date, status:r.status, travelers:r.travelers
  }));
  const knowledge = approvedKnowledge(controller.store.db.prepare('SELECT data FROM knowledge LIMIT 100').all()
    .map(r => JSON.parse(r.data))).filter(k => k.section === body.section).slice(0,5);
  const input = JSON.stringify({
    today:new Date().toLocaleDateString('sv-SE',{timeZone:'America/Bogota'}),
    channel:body.channel || 'web', section:body.section, interaction:body.interaction,
    booking, booking_lookup:code&&!booking?'unverified':null, handoff, requests, knowledge, history, travel_memory:memory, pending_step:dialog.awaiting || null, message
  });
  return {context:{prompt,input},memory,booking,handoff};
}

function checkContent(text) {
  if (text.length > 5000 || /(?:https?:\/\/|<script|(?:reserva|pago|cupo|compra) (?:ha sido |esta |queda |fue )?(?:confirmad[ao]|realizad[ao]|aprobad[ao]|recibido|garantizado)|(?:hay|tenemos) (?:\d+ )?cupos|(?:he|hemos) (?:confirmado|reservado|registrado)|te confirmo (?:tu|la) reserva)/i.test(fold(text.replace(/[*_]/g,''))))
    throw Error('ADVICE_REVIEW_REQUIRED');
}

// n8n emits newline-delimited JSON. Decode across arbitrary UTF-8 and network boundaries.
async function readAdvice(response, publish) {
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
    checkContent(text);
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
module.exports = {planAdvice,runAdvice,readAdvice,needsOperation};
