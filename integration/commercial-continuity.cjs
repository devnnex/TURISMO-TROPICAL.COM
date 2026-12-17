'use strict';
const {shortAffirmation} = require('./conversation-context.cjs');

const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const ordinal = new Map([
  ['primer', 1], ['primero', 1], ['primera', 1], ['uno', 1],
  ['segundo', 2], ['segunda', 2], ['dos', 2],
  ['tercer', 3], ['tercero', 3], ['tercera', 3], ['tres', 3],
  ['cuarto', 4], ['cuarta', 4], ['cuatro', 4],
  ['quinto', 5], ['quinta', 5], ['cinco', 5],
]);

function packageReference(message) {
  const text = fold(message).replace(/[¿?¡!.,]/g, '').trim();
  const letter = text.match(/^(?:(?:si|quiero|prefiero|elijo|me interesa) )?(?:(?:el|la) )?(?:(?:opcion|paquete|plan) )?([a-e])(?: por favor)?$/);
  return letter ? letter[1] : null;
}

function durationReference(message) {
  const text = fold(message).replace(/\b(tres|cuatro|cinco|seis|siete|ocho|nueve|diez|dos|una|uno|un)\b/g,word=>({
    un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10
  })[word]);
  const days = text.match(/\b(\d{1,2})\s*dias?\b/);
  const nights = text.match(/\b(\d{1,2})\s*noches?\b/);
  if (days || nights) return {days: days ? Number(days[1]) : null, nights: nights ? Number(nights[1]) : null};
  const pair = text.match(/^(?:el|la) de (\d{1,2})\s*(?:y|\/|,)\s*(\d{1,2})[.! ]*$/);
  if (pair) return {pair:[Number(pair[1]),Number(pair[2])]};
  return null;
}

function matchesDuration(item, duration) {
  if (duration.pair) {
    const [first,second] = duration.pair;
    return (item.days===first && item.nights===second) || (item.days===second && item.nights===first);
  }
  return (duration.days===null || item.days===duration.days) && (duration.nights===null || item.nights===duration.nights);
}

const destinations = new Map([
  ['cartagena', 'Cartagena'], ['santa marta', 'Santa Marta'], ['san andres', 'San Andrés'],
  ['eje cafetero', 'Eje Cafetero'], ['medellin', 'Medellín'], ['guatape', 'Guatapé'],
]);

function catalogDestination(message) {
  const text = fold(message);
  for (const [alias, name] of destinations) {
    if (new RegExp('\\b' + alias + '\\b').test(text)) return name;
  }
  return '';
}

function catalogDetail(text) {
  if (/\b(?:cupos?|disponibilidad|plazas?|puestos?|quedan|hay espacio)\b/.test(text)) return 'availability';
  if (/\b(?:precio\w*|tarifa\w*|cuesta|vale|valor)\b/.test(text)) return 'price';
  if (/\b(?:alimentacion|comida\w*|desayuno\w*|almuerzo\w*|cena\w*)\b/.test(text)) return 'meals';
  if (/\b(?:hotel\w*|alojamiento|hospedaje)\b/.test(text)) return 'accommodation';
  if (/\b(?:transporte|bus|avion|aereo)\b/.test(text)) return 'transport';
  if (/\b(?:actividades|itinerario|excursiones?|que visitan|que lugares|recorrido\w*)\b/.test(text)) return 'activities';
  if (/\b(?:incluye\w*|inclusiones|exclusiones)\b/.test(text)) return 'services';
  if (/\b(?:condiciones|politica|reglas)\b/.test(text)) return 'terms';
  if (/\b(?:horario\w*|a que hora|punto de encuentro|donde (?:nos )?(?:encontramos|reunimos)|fecha\w*|cuando salen?|cuando viajan|cuando regresan|regreso)\b/.test(text)) return 'schedule';
  return '';
}

function catalogTurn(message, section, dialog, context) {
  if (['flights','bookings'].includes(section) || dialog.offer || dialog.booking_id || dialog.contact_review || dialog.interpretation_review) return null;
  const text=fold(message), previous=fold(context?.last_assistant?.text);
  if (!dialog.awaiting && !dialog.selected_departure && isGreeting(text))
    return {type:'list',greeting:true};
  if (dialog.awaiting==='passengers' && !/[¿?]/.test(text)) return {type:'passengers'};
  const destination=catalogDestination(message);
  const detail=catalogDetail(text);
  const looking=/\b(?:paquetes?|planes|tours?|salidas|opciones)\b/.test(text) &&
    /\b(?:tienes?|tienen|ofrecen?|hay|busco|(?:quiero|quisiera) (?:ver|un|una)|mostra\w*|muestra\w*|publicad[oa]s?|disponibles?|para|a)\b/.test(text) &&
    !/\b(?:cancela\w*|reprogram\w*|no quiero|precio|cuanto cuesta|comprobante)\b/.test(text);
  const state=commercialState(dialog,context);
  const reserve=/\b(?:reservar|reservame|reserva|apartar|separar|agendar|me apunto)\b/.test(text) && !/[¿?]/.test(text);
  const unknown=(!destination && !dialog.awaiting && !dialog.selected_departure)
    ? text.match(/\b(?:paquetes? para|paquetes? en|viajar a|salidas? a|planes? para|planes? en|tours? en)\s+([a-z][a-z ]{1,55})[?!.]*$/)?.[1]?.trim()
    : '';
  const requestedDestination=destination || (unknown && !/^(?:mi|el|la|las|los|un|una|dos|tres|cuatro|fin|familia|parejas)\b/.test(unknown) ? unknown : '');
  if (/\b(?:otra opcion|otro paquete|otra alternativa|muestrame otra|ver otros planes|ver otras opciones)\b/.test(text))
    return {type:'list',destination:requestedDestination};
  if (detail && !reserve && (requestedDestination || state.selected || dialog.slots?.destination || /[¿?]/.test(text) ||
      /^(?:precio|cupos|tarifa|horarios?|cuanto|que|dime|cuando)\b/.test(text)))
    return {type:'details',detail,destination:requestedDestination};
  if ((looking || requestedDestination && /\b(?:conocer|informacion|que hay|que ofrecen|que tienen)\b/.test(text) ||
       /\b(?:todos los destinos|cinco destinos|catalogo|que destinos|opciones de viaje)\b/.test(text)) &&
       !reserve && !context?.question?.field?.endsWith('_confirmation'))
    return {type:'list',destination:requestedDestination};
  if (destination || requestedDestination) return {type:'destination',destination:requestedDestination};
  const askingDates=/\b(?:cuando|que fechas?|que dias?)\s+(?:salen?|es la salida|viajan|tienen|hay)\b/.test(text);
  if (section!=='inspiration') return askingDates && state.selected ? {type:'continue'} : null;
  const choosing=context?.question?.field==='package_choice' || /\b(?:paquete|plan|opcion) [a-e]\b/.test(previous);
  const letter=packageReference(message);
  const duration=choosing ? durationReference(message) : null;
  if (choosing && (letter || duration || /^\d[.! ]*$/.test(text))) {
    const index=letter ? letter.charCodeAt(0)-97 : selectedOfferIndex(message,state.offers);
    if (duration) return {type:'choice',duration};
    if (state.offers[index]?.departure_id) return {type:'choice',departureId:state.offers[index].departure_id};
    // Older advisory turns sometimes used letters with no underlying departure ID.
    // Recover only a duration stated beside that letter, then match it against inventory.
    const afterLabel=letter && previous.match(new RegExp('(?:paquete|plan|opcion) '+letter+'\\b(.*)'))?.[1];
    const segment=afterLabel && afterLabel.split(/\b(?:paquete|plan|opcion) [a-e]\b/,1)[0].slice(0,65);
    return {type:'choice',duration:segment ? durationReference(segment) : null};
  }
  if (askingDates) return state.selected ? {type:'continue',showDate:true} : {type:'list'};
  const affirmed=shortAffirmation(message)===true || /^si ambos[.! ]*$/.test(text);
  if (affirmed && /(?:voy a (?:verificar|consultar|revisar)|un momento).*(?:disponibilidad|salida)|(?:verificar|consultar|revisar).*(?:fecha|disponibilidad).*(?:momento|por favor)/.test(previous)) return {type:'continue'};
  if (affirmed && /(?:muestre|mostrarte|ver).{0,35}(?:opciones|paquetes|salidas)|hotel.{0,60}tour.{0,35}ambos/.test(previous)) return {type:'list'};
  return null;
}

function isGreeting(text){
  return /^(?:hola(?: tropi)?|buenas|buenos dias|buenas tardes|buenas noches)(?:[,! .]+(?:buenos dias|buenas tardes|buenas noches|como estas))?[?!. ]*$/.test(text);
}

function offerSnapshot(offer) {
  const policy = offer.policy || {};
  return {departure_id:offer.departure.id,trip_id:offer.trip.id,destination:offer.trip.name,
    origin:offer.departure.origin,date:offer.departure.departure_date,return_date:offer.departure.return_date,
    days:offer.trip.days,nights:offer.trip.nights,available:offer.inventory_recent?offer.available:null,
    price_minor:offer.fares?.find(f=>f.category==='adult')?.amount_minor || 0,price_kind:'per_person_from',currency:offer.departure.currency,demo:offer.demo,
    policy:Object.fromEntries(['policy_version','includes','excludes','payment_terms','changes','withdrawal_and_refunds','disclaimer'].filter(key=>typeof policy[key]==='string').map(key=>[key,policy[key].slice(0,1000)])),
    consulted_at:offer.inventoryAt?new Date(offer.inventoryAt).toISOString():offer.as_of};
}

function commercialState(dialog = {}, context = null) {
  const stored = dialog.commercial || {};
  const legacyOffers = Array.isArray(dialog.offers) ? dialog.offers.map(departure_id => ({departure_id})) : [];
  const offers = Array.isArray(stored.offers) && stored.offers.length ? stored.offers : legacyOffers;
  const closed = ['closed', 'completed'].includes(stored.intent);
  return {...stored, offers, active: !closed && (!!stored.active || legacyOffers.length > 0),
    ...(context?.last_assistant?{pending_question:context.question?.field || null,operation_step:context.operation_step,last_assistant_id:context.last_assistant.id}:{})};
}

function selectedOfferIndex(message, offers = []) {
  const text = fold(message);
  const bare=text.match(/^(\d{1,2})[.! ]*$/);
  if(bare&&Number(bare[1])>0&&Number(bare[1])<=offers.length)return Number(bare[1])-1;
  const named = text.match(/\b(?:el|la|opcion|plan|paquete)\s*(primer\w*|segund\w*|tercer\w*|cuart\w*|quint\w*|uno|una|dos|tres|cuatro|cinco|\d{1,2})\b/) ||
    text.match(/\b(primer\w*|segund\w*|tercer\w*|cuart\w*|quint\w*)\b/);
  if (named) {
    const token = named[1];
    const number = ordinal.get(token) || ordinal.get(token.replace(/a$/, 'o')) || Number(token);
    if (Number.isInteger(number) && number >= 1 && number <= offers.length) return number - 1;
  }
  const referred = /\b(?:ese|esa|ese plan|esa opcion|el plan|la opcion)\b/.test(text) &&
    /\b(?:me gusta|me interesa|quiero ese|quiero esa|ese me gusta|esa me gusta|ese me interesa|esa me interesa|reservar|apartar|cotizar)\b/.test(text);
  if (referred && offers.length === 1) return 0;
  return -1;
}

function explicitExit(message) {
  const text = fold(message).replace(/[¡!¿?.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /\b(?:no estoy interesado|no me interesa continuar|no deseo continuar|no quiero continuar|no quiero seguir|no deseo seguir|ya no estoy interesado|ya no me interesa|quiero terminar|deseo terminar|terminemos aqui|finaliza la conversacion|termina la conversacion|no sigamos|no continuemos)\b/.test(text);
}

function classifyCommercialReply(message, state = {}) {
  const text = fold(message).replace(/[¡!¿?.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  const offers = Array.isArray(state.offers) ? state.offers : [];
  const selected = state.selected || null;
  if(['closed','completed'].includes(state.intent)&&!explicitExit(text))return null;
  if (!state.active && !offers.length && !selected && !state.pending_question) return null;
  if (explicitExit(text)) return {type: 'close'};

  const choiceQuestion = ['package_choice','availability','more_information'].includes(state.pending_question);
  const explicitChoice = /\b(?:elijo|escojo|prefiero|me quedo con|me interesa|me gusta|quiero (?:el|la)|reserv\w*|aparta\w*)\b/.test(text);
  const bareIndex = choiceQuestion && /^\d{1,2}$/.test(text) ? Number(text)-1 : -1;
  const index = bareIndex>=0&&bareIndex<offers.length?bareIndex:(choiceQuestion||explicitChoice?selectedOfferIndex(text, offers):-1);
  const rejecting = /^(?:no\s+)?(?:ese|esa|ese plan|esa opcion)\s+(?:no|no me gusta|no me interesa|no quiero)(?:\s+gracias)?$/.test(text) ||
    /^(?:no me gusta|no me interesa|no quiero)\s+(?:ese|esa|ese plan|esa opcion|el (?:primer\w*|segund\w*|tercer\w*|cuart\w*|quint\w*))(?:\s+gracias)?$/.test(text);
  if (rejecting) {
    const target = index >= 0 ? offers[index] : selected || (offers.length === 1 ? offers[0] : null);
    return target ? {type: 'reject', offer: target} : {type: 'clarify_rejection'};
  }

  const reserving = /\b(?:reservar|reserva(?:me|lo)?|apartar|aparta(?:me|lo)?|separar|separa(?:me|lo)?|agendame|registrame|cotiza(?:r|me|lo)?|quiero comprar)\b/.test(text) &&
    !/^(?:como|puedo|se puede|que necesito|que debo|en caso de)\b/.test(text);
  if (index >= 0 && !/\b(?:no quiero|no deseo|no me gusta|no me interesa|no el|no la|excepto)\b/.test(text)) return {type: reserving ? 'reserve' : 'select', offer: offers[index], index};
  if (selected && /\b(?:ese|esa|ese plan|esa opcion)\b/.test(text) && reserving) return {type: 'reserve', offer: selected};
  if (selected && reserving && !/\b(?:no quiero|no deseo|no me interesa|cancel|reprogram|modific)/.test(text)) return {type:'reserve',offer:selected};
  if (selected && choiceQuestion && /^(?:si )?(?:ese|esa)(?: plan| opcion)?(?: es el que| es la que)? me (?:gusta|interesa)$/.test(text)) return {type:'select',offer:selected};

  const affirmative = shortAffirmation(text)===true || /^(?:quiero continuar|me interesa|asi es)$/.test(text);
  if (state.pending_question === 'availability' && affirmative) return {type: 'advance', offer: selected};
  if (state.pending_question === 'package_choice' && affirmative) return offers.length===1?{type:'select',offer:offers[0]}:{type: 'clarify_choice'};

  const softDecline = new Set([
    'de nada', 'muy amable', 'igualmente', 'entendido', 'vale',
    'gracias', 'muchas gracias', 'no gracias', 'no esta bien', 'no esta bien gracias', 'no gracias esta bien',
    'esta bien', 'esta bien gracias', 'perfecto', 'perfecto gracias', 'no necesito mas informacion',
    'no necesito mas informacion gracias', 'no quiero mas informacion', 'no quiero mas informacion gracias',
    'no hace falta', 'no hace falta nada mas', 'no hace falta nada mas gracias', 'no es necesario',
    'no es necesario nada mas', 'no es necesario nada mas gracias', 'con eso esta bien', 'con eso esta bien gracias',
    'con eso basta', 'con eso basta gracias', 'eso es todo', 'eso es todo gracias',
  ]).has(text);
  if (softDecline) {
    const pending = state.pending_question==='more_information' || !state.pending_question ? state.operation_step || (selected?'availability':null) : state.pending_question;
    return pending&&pending!=='package_choice'?{type:'keep_current',pending_question:pending}:{type:'keep_open'};
  }
  if (offers.length > 1 && /\b(?:ese|esa)\b/.test(text) && /\b(?:me gusta|me interesa|no me gusta|no me interesa)\b/.test(text)) return {type: 'clarify_choice'};
  return null;
}

function commercialReply(action) {
  if (!action) return null;
  switch (action.type) {
    case 'close': return 'Entiendo. Gracias por considerar Turismo Tropical; no insistir\u00e9. Si m\u00e1s adelante quieres retomar tu viaje, aqu\u00ed estaremos.';
    case 'keep_open': return '\u00a1Perfecto! \u00bfTe gustar\u00eda continuar con alguno de los planes que te compart\u00ed o prefieres que revisemos otro paquete tur\u00edstico?';
    case 'keep_current': {
      const prompts={
        availability:'De acuerdo. Mantengo seleccionado ese plan; cuando quieras, revisamos su disponibilidad y condiciones.',
        party:'Claro, seguimos con el plan elegido. Para avanzar, \u00bfcu\u00e1ntos adultos viajar\u00edan?',
        children:'Entendido. Para continuar con la cotizaci\u00f3n, \u00bfviajan menores? Si no, ind\u00edcame que viajan solo adultos.',
        child_ages:'Claro. \u00bfQu\u00e9 edades tienen los menores que viajar\u00e1n?',
        name:'De acuerdo. Para asociar la solicitud, \u00bfa nombre de qui\u00e9n la preparo?',
        contact:'Entendido. Para guardar la solicitud necesito un correo o un tel\u00e9fono con indicativo internacional.',
        consent:'Para continuar con el registro falta tu autorizaci\u00f3n. \u00bfAutorizas a Turismo Tropical a guardar los datos compartidos para atender esta solicitud y gestionar la reserva?',
        acceptance:'Entendido. No confirmar\u00e9 la reserva sin tu aceptaci\u00f3n expresa. Si quieres, revisamos cualquier t\u00e9rmino antes de decidir.',
      };
      return prompts[action.pending_question]||'Claro, seguimos cuando quieras. \u00bfQu\u00e9 parte del viaje quieres revisar?';
    }
    case 'select': {
      const name = String(action.offer?.destination || action.offer?.name || 'ese plan');
      const date = action.offer?.date ? ` La salida publicada es el ${action.offer.date}.` : '';
      return `\u00a1Excelente elecci\u00f3n! Seleccionaste ${name}.${date} \u00bfQuieres que verifique disponibilidad y condiciones para esa salida?`;
    }
    case 'reject': return 'Entiendo; dejamos ese plan por fuera. \u00bfQuieres que revisemos otra de las opciones o prefieres buscar un destino diferente?';
    case 'clarify_rejection': return '\u00bfCu\u00e1l plan quieres descartar? Dime su n\u00famero y revisamos otra alternativa.';
    case 'clarify_choice': return 'Claro. \u00bfCu\u00e1l de los planes te interesa? Puedes decirme el n\u00famero o el destino.';
    default: return null;
  }
}

module.exports = {catalogTurn, classifyCommercialReply, commercialReply, commercialState, explicitExit, matchesDuration, offerSnapshot, selectedOfferIndex};
