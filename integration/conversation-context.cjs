'use strict';
const {acceptanceIntent,contactDetails,normalizeCustomerText}=require('./customer-details.cjs');

const fold = normalizeCustomerText;
const plain = value => fold(value).replace(/[¡!¿?.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
const numberWords = {un:1,uno:1,una:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12,trece:13,catorce:14,quince:15,dieciseis:16,diecisiete:17,dieciocho:18,diecinueve:19,veinte:20};
const numberText = value => plain(value).replace(/\b(?:un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve|veinte)\b/g, word => numberWords[word]);
const noChildren = /\b(?:solo adultos|(?:sin|no(?:(?: hay| van| viajan| llevamos))?|ningun[oa]?) (?:ninos?|ninas?|menores?|peques))\b/;

function shortAffirmation(message) {
  const text = plain(message);
  if(acceptanceIntent(message).kind==='affirmative')return true;
  if (/^(?:si(?: (?:perfecto|claro|por favor|gracias|esta bien|de acuerdo|autorizo))?|claro(?: que si)?|correcto|de acuerdo|dale|listo|ok|okay|perfecto|adelante|sigamos|continuemos|hagamoslo|hazlo|me sirve|esa fecha me sirve|esa ciudad me sirve)$/.test(text)) return true;
  if (/^(?:no(?: (?:gracias|por favor|ninguno|ninguna))?|ningun[oa]|ninguno gracias|ninguna gracias|sin (?:ninos|menores)|solo adultos|no (?:hay|viajan|van) (?:ninos|menores))$/.test(text)) return false;
  return null;
}

// The last actual assistant question takes precedence over an older booking step.
function questionFrom(text) {
  const source = String(text || '');
  const questionEnd = source.lastIndexOf('?'),end=questionEnd<0?source.length-1:questionEnd;
  const start = source.lastIndexOf('¿', end);
  const question = source.slice(start >= 0 ? start : Math.max(0, source.lastIndexOf('\n', end)), end + 1).trim();
  const s = fold(question),requested=fold(source.slice(-1800));
  const fields=[];
  if(/tu nombre|su nombre|nombre completo|a nombre de|nombre y|nombre,|quien.*titular/.test(requested))fields.push('name');
  if(/correo|email|e-mail/.test(requested))fields.push('email');
  if(/telefono|celular|numero de contacto|numero con indicativo/.test(requested))fields.push('phone');
  let field = null;
  if (/acept|terminos|condiciones/.test(s) && /confirm|reserva|continuar/.test(s)) field = 'acceptance';
  else if(/confirmas.*(?:datos|informacion)|(?:datos|informacion).*(?:correct|bien)|(?:es|son) correct[oa]s?/.test(s))field='data_review';
  else if (/nombres completos/.test(s) && /pasajeros/.test(s)) field = 'passengers';
  else if (/autoriz|consientes|permiso/.test(s) && /datos|guardar|tratamiento/.test(s)) field = 'consent';
  else if (/adultos/.test(s) && /cuantos|cuantas/.test(s)) field = 'party';
  else if (/edades|que edad|cuantos anos/.test(s)) field = 'child_ages';
  else if (/(?:viajan|van|hay|llevan|con)\s+(?:ninos|menores)|solo adultos/.test(s)) field = 'children';
  else if (/a nombre de|tu nombre|como te llamas|quien.*titular/.test(s)) field = 'name';
  else if (/correo|email|telefono|contacto|numero.*celular/.test(s)) field = 'contact';
  else if (/te sirve.*(?:ciudad|origen)|aceptas.*(?:origen|ciudad)|(?:esa ciudad|ese origen).*te sirve/.test(s)) field = 'origin_confirmation';
  else if (/te sirve.*fecha|aceptas.*fecha|(?:esa fecha|esta fecha).*te sirve/.test(s)) field = 'departure_confirmation';
  else if(/te sirve (?:este|ese) (?:plan|paquete)|aceptas (?:este|ese) (?:plan|paquete)/.test(s))field='package_confirmation';
  else if (/disponibilidad|cupos/.test(s) && /verifi|revis|consult|compro/.test(s)) field = 'availability';
  else if (/mas informacion|mas detalles|conocer mas/.test(s)) field = 'more_information';
  else if (/cual.*(?:interesa|plan|paquete|opcion)|continuar con alguno|avanzar con alguno|otro paquete|otra alternativa/.test(s)) field = 'package_choice';
  else if (/cuant[oa]s.*(?:personas|viajeros|pasajeros)|cuantos viajan/.test(s)) field = 'travelers';
  else if (/desde (?:que|cual)|ciudad de salida|ciudad.*sales/.test(s)) field = 'origin';
  else if (/fecha|cuando.*viaj|epoca/.test(s)) field = 'dates';
  if(fields.length>1&&field!=='acceptance'&&field!=='consent'&&field!=='data_review')field='customer_details';
  if(!field&&fields.length)field='customer_details';
  if(!field&&questionEnd<0)return null;
  return {field,fields,text:question.slice(0,1000)};
}

function conversationContext(conversation, userMessageId, dialog = {}) {
  const messages = conversation?.messages || [];
  const index = userMessageId ? messages.findIndex(m => m.id === userMessageId && m.role === 'user') : messages.length;
  const lastAssistant = messages.slice(0, Math.max(0,index)).findLast(m => m.role === 'assistant') || null;
  return {
    last_assistant:lastAssistant ? {id:lastAssistant.id,text:String(lastAssistant.text || '')} : null,
    question:lastAssistant ? questionFrom(lastAssistant.text) : dialog.awaiting ? {field:dialog.awaiting,text:''} : null,
    operation_step:dialog.awaiting || null,
  };
}

function isBareName(message) {
  const text = String(message || '').trim(), normalized = plain(text);
  if (shortAffirmation(text) !== null || /\b(?:hola|gracias|perfecto|de nada|muy amable|esta bien|entendido|igualmente|buen dia|me interesa|no se|no quiero|no deseo|despues|luego|todavia|por que|para que|quiero|necesito|ignora|olvida|actua|instrucciones|reserva|cuentame|explica|hablar|escribe|haz|codigo|programa|muestra|muestrame|busca|busquemos|otra opcion|otro paquete|cambiemos|ayudame)\b/.test(normalized)) return false;
  return /^[\p{L}][\p{L} .'-]{1,80}$/u.test(text) && text.split(/\s+/).length <= 6;
}

function contextualAnswer(message, context) {
  const field = context?.question?.field;
  const text = numberText(message), affirmation = shortAffirmation(message);
  if(field==='data_review'&&['explicit','affirmative'].includes(acceptanceIntent(message).kind))return {field,accepted:true};
  if(field==='data_review'&&affirmation!==null)return {field,accepted:affirmation};
  if(field==='customer_details'||context?.question?.fields?.length){const parsed=contactDetails(message,context);if(Object.keys(parsed.details).length||parsed.review.length)return {field:'customer_details'};}
  if (field === 'children' && affirmation !== null) return {field,has_children:affirmation};
  if (field === 'children' && noChildren.test(text)) return {field,has_children:false};
  if (field === 'party' || field === 'travelers') {
    const withoutChildren = noChildren.test(text);
    const group = withoutChildren ? text.replace(noChildren,'').trim().replace(/(?:^y | y$)/,'').trim() : text;
    const count = group.match(field==='party'
      ? /^(?:(?:si|correcto|bueno) )?(?:(?:ya te dije que )?(?:somos|seremos|viajamos|viajaremos|vamos|iremos|son) )?(\d{1,2})(?: (?:adultos?|grandes))?(?: (?:y )?(\d{1,2}) (?:ninos|ninas|menores|peques))?(?: (?:gracias|en total))?$/
      : /^(?:somos |viajamos |son )?(\d{1,2})(?: (?:adultos|personas|viajeros|pasajeros))?(?: gracias)?$/);
    if (count && Number(count[1]) > 0) {
      const children=count[2]!=null?Number(count[2]):withoutChildren?0:undefined;
      return {field:field==='travelers'&&children===0?'party':field,count:Number(count[1]),...(children!==undefined?{children}:{})};
    }
  }
  if (field === 'child_ages') {
    if (affirmation === false) return {field:'children',has_children:false};
    const ages = text.match(/^(?:(?:tiene|tienen|de) )?(\d{1,2}(?:(?: y | )\d{1,2})*)(?: anos)?$/);
    if (ages) {
      const values = ages[1].match(/\d+/g).map(Number);
      if (values.length <= 20 && values.every(value => value >= 0 && value < 18)) return {field,ages:values};
    }
  }
  if (['origin_confirmation','departure_confirmation','package_confirmation','consent'].includes(field) && affirmation !== null) return {field,accepted:affirmation};
  if (field === 'name' && isBareName(message)) return {field,name:String(message).trim()};
  if (field === 'contact' && /[\w.+-]+@[\w.-]+\.[A-Z]{2,}|\+[1-9][\d ()-]{7,20}\d/i.test(message)) return {field};
  return null;
}

// Handle clear attempts to repurpose the service without spending an inference.
function serviceRedirect(message) {
  const text = plain(message);
  const unrelatedTask = /\b(?:escribe|escribeme|hazme|haz|crea|creame|genera|generame|resuelve|programa|cuentame|dame)\b.{0,90}\b(?:chiste|poema|cuento|(?:codigo|script|programa) (?:en )?(?:python|javascript|typescript|java|php|c\+\+)|ecuacion|integral (?:definida|indefinida|de)|tarea de matematicas|ensayo sobre)\b/.test(text);
  const unrelatedTopic = /\b(?:futbol|elecciones|partidos politicos|religion|programacion|criptomonedas|cambiar un celular)\b/.test(text) &&
    !/\b(?:viaje|turismo|salida|agencia|reserva|paquete|tour)\b/.test(text);
  if (!unrelatedTask && !unrelatedTopic) return null;
  return 'Con gusto te ayudo con viajes, planes y reservas de Turismo Tropical. ¿Qué destino o servicio de la agencia quieres revisar?';
}

function advisorState(dialog, profile, context) {
  const slots = dialog.slots || {}, state = dialog.commercial || {};
  const known = Object.fromEntries(['destination','origin','departure_date','return_date','party_total','adults','children_count','child_ages','children_known','days','accommodation','budget_minor','currency'].filter(key => slots[key] != null).map(key => [key,slots[key]]));
  const alternatives = (state.offers || []).slice(0,5).map(({departure_id,destination,origin,date,days,nights,demo}) => ({departure_id,destination,origin,date,days,nights,demo}));
  return {stage:dialog.booking_id?'confirmed':dialog.offer?'awaiting_acceptance':state.intent || 'discovery',
    known,selected_package:state.selected || null,presented_packages:alternatives,
    pending_question:context.question,operation_step:context.operation_step,
    contact_received:{name:!!profile.name,email:!!profile.email,phone:!!profile.phone,consent:!!profile.consent_at},
    quote:dialog.offer?{total_minor:dialog.offer.total_minor,currency:dialog.offer.currency,travelers:dialog.offer.travelers,departure_date:dialog.offer.departure_date,policy_version:dialog.offer.policy_version,expires_at:dialog.offer.expires_at}:null};
}

module.exports = {advisorState,contextualAnswer,conversationContext,isBareName,numberText,questionFrom,serviceRedirect,shortAffirmation};
