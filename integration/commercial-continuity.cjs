'use strict';

const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const ordinal = new Map([
  ['primer', 1], ['primero', 1], ['primera', 1], ['uno', 1],
  ['segundo', 2], ['segunda', 2], ['dos', 2],
  ['tercer', 3], ['tercero', 3], ['tercera', 3], ['tres', 3],
  ['cuarto', 4], ['cuarta', 4], ['cuatro', 4],
  ['quinto', 5], ['quinta', 5], ['cinco', 5],
]);

function commercialState(dialog = {}) {
  const stored = dialog.commercial || {};
  const legacyOffers = Array.isArray(dialog.offers) ? dialog.offers.map(departure_id => ({departure_id})) : [];
  const offers = Array.isArray(stored.offers) && stored.offers.length ? stored.offers : legacyOffers;
  const closed = ['closed', 'completed'].includes(stored.intent);
  return {...stored, offers, active: !closed && (!!stored.active || legacyOffers.length > 0)};
}

function selectedOfferIndex(message, offers = []) {
  const text = fold(message);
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

  const index = selectedOfferIndex(text, offers);
  const rejecting = /^(?:no\s+)?(?:ese|esa|ese plan|esa opcion)\s+(?:no|no me gusta|no me interesa|no quiero)(?:\s+gracias)?$/.test(text) ||
    /^(?:no me gusta|no me interesa|no quiero)\s+(?:ese|esa|ese plan|esa opcion)(?:\s+gracias)?$/.test(text);
  if (rejecting) {
    const target = index >= 0 ? offers[index] : selected || (offers.length === 1 ? offers[0] : null);
    return target ? {type: 'reject', offer: target} : {type: 'clarify_rejection'};
  }

  const reserving = /\b(?:reservar|reserva|apartar|separar|cotizar|cotizame|quiero comprar)\b/.test(text);
  if (index >= 0) return {type: reserving ? 'reserve' : 'select', offer: offers[index], index};
  if (selected && /\b(?:ese|esa|ese plan|esa opcion)\b/.test(text) && reserving) return {type: 'reserve', offer: selected};

  const affirmative = /^(?:si|si perfecto|perfecto|de acuerdo|dale|claro|asi es|continuemos|sigamos|si por favor|quiero continuar|me interesa|adelante)$/.test(text);
  if (state.pending_question === 'availability' && affirmative) return {type: 'advance', offer: selected};
  if (state.pending_question === 'package_choice' && affirmative) return {type: 'clarify_choice'};

  const softDecline = new Set([
    'gracias', 'muchas gracias', 'no gracias', 'no esta bien', 'no esta bien gracias', 'no gracias esta bien',
    'esta bien', 'esta bien gracias', 'perfecto', 'perfecto gracias', 'no necesito mas informacion',
    'no necesito mas informacion gracias', 'no quiero mas informacion', 'no quiero mas informacion gracias',
    'no hace falta', 'no hace falta nada mas', 'no hace falta nada mas gracias', 'no es necesario',
    'no es necesario nada mas', 'no es necesario nada mas gracias', 'con eso esta bien', 'con eso esta bien gracias',
    'con eso basta', 'con eso basta gracias', 'eso es todo', 'eso es todo gracias',
  ]).has(text);
  if (softDecline) return state.pending_question&&state.pending_question!=='package_choice'?{type:'keep_current',pending_question:state.pending_question}:{type:'keep_open'};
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
        name:'De acuerdo. Para asociar la solicitud, \u00bfa nombre de qui\u00e9n la preparo?',
        contact:'Entendido. Para guardar la solicitud necesito un correo o un tel\u00e9fono con indicativo internacional.',
        consent:'Sin tu autorizaci\u00f3n no guardar\u00e9 tus datos ni iniciar\u00e9 la reserva. Podemos seguir resolviendo dudas generales.',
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

module.exports = {classifyCommercialReply, commercialReply, commercialState, explicitExit, selectedOfferIndex};
