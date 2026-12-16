'use strict';

/* Local discovery only: these suggestions are geography, never bookable inventory.
 * No backend writes, model calls, personal-contact storage or inferred acceptance. */
const fold = (text) =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const numberWords = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  veinte: 20,
};
const tokenNumber = (token) =>
  Object.hasOwn(numberWords, token) ? numberWords[token] : /^\d{1,2}$/.test(token) ? Number(token) : null;
const preferences = {
  nature:
    /\b(naturaleza|natural|montana|montanas|bosque|bosques|senderismo|paisajes|ecoturismo|cascadas?|rio|rios|campo|verde)\b/g,
  beach: /\b(playa|playas|mar|costero|costera|isla|islas)\b/g,
  adventure: /\b(aventura|rafting|canotaje|parapente|rappel|caminatas?|trekking)\b/g,
  city: /\b(ciudad|ciudades|museos?|cultura|cultural|historia|historico|gastronomia)\b/g,
  relax: /\b(descanso|descansar|relajar|relajacion|tranquilo|tranquila|desconectar)\b/g,
};
const preferenceLabels = {
  nature: 'naturaleza',
  beach: 'playa',
  adventure: 'aventura',
  city: 'cultura y ciudad',
  relax: 'descanso',
};
const placeLabels = {
  barrancabermeja: 'Barrancabermeja',
  barranca: 'Barrancabermeja',
  bucaramanga: 'Bucaramanga',
  bogota: 'Bogotá',
  medellin: 'Medellín',
  cali: 'Cali',
  cartagena: 'Cartagena',
  'santa marta': 'Santa Marta',
  pereira: 'Pereira',
  manizales: 'Manizales',
  armenia: 'Armenia',
  cucuta: 'Cúcuta',
  barranquilla: 'Barranquilla',
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const finiteBudget = (value) => Number.isSafeInteger(value) && value > 0 && value <= 1000000000000;
const money = (minor, currency) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: currency || 'COP', maximumFractionDigits: 0 })
    .format(minor / 100)
    .replace(/\$\s+/g, '$') +
  ' ' +
  (currency || 'COP');
const isoDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T12:00:00Z')) &&
  new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;

function parseBudget(text) {
  const s = fold(text);
  let pesos = null;
  // Money parsing only around explicit currency/budget language; never treat ages as amounts.
  if (!/presupuesto|millones?|\bmil\b|\bcop\b|pesos|dolares|usd|euros|eur|\$/.test(s)) return null;
  let m = s.match(
    /(\d+(?:[.,]\d+)?|un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s*(?:millones?|millon)\b/,
  );
  if (m) {
    const n = numberWords[m[1]] ?? Number(m[1].replace(',', '.'));
    pesos = Math.round(n * 1000000);
  }
  if (pesos === null) {
    m = s.match(/(\d{1,3}(?:[.,]\d+)?)\s*mil\b/);
    if (m) pesos = Math.round(Number(m[1].replace(',', '.')) * 1000);
  }
  if (pesos === null) {
    m = s.match(
      /(?:presupuesto(?:\s+(?:es|de|son|seria|ahora|hasta|maximo)){0,3}\s*[:=]?\s*\$?\s*|\$\s*)(\d[\d., ]{1,17})/,
    );
    if (!m) m = s.match(/(\d[\d.,]{1,17})\s*(?:pesos|cop|usd|dolares|eur|euros)\b/);
    if (m) {
      let n = m[1].trim().replace(/\s/g, '');
      if (/^\d{1,3}(?:[.,]\d{3})+$/.test(n)) n = n.replace(/[.,]/g, '');
      else if (/^\d+[.,]\d{1,2}$/.test(n)) n = n.replace(',', '.');
      else n = n.replace(/,/g, '');
      pesos = Number(n);
    }
  }
  const minor = Math.round(Number(pesos) * 100);
  if (!finiteBudget(minor)) return null;
  const currency = /\busd\b|dolares/.test(s)
    ? 'USD'
    : /\beur\b|euros/.test(s)
      ? 'EUR'
      : /pesos|\bcop\b/.test(s)
        ? 'COP'
        : null;
  const budget_scope = /por persona|por cada persona|cada uno|cada una|por viajero|por cabeza/.test(s)
    ? 'per_person'
    : /en total|total para|para (?:los|las) (?:dos|tres|cuatro|\d+)|para todos|entre todos|todo el grupo|para ambos/.test(
          s,
        )
      ? 'total'
      : null;
  return { budget_minor: minor, currency, budget_scope };
}

function extractDiscovery(text, previous = {}) {
  const original = String(text || '').slice(0, 6000),
    s = fold(original),
    memory = {
      ...clone(previous),
      preferences: Array.isArray(previous.preferences) ? [...previous.preferences] : [],
      party_total: previous.party_total ?? null,
      adults: previous.adults ?? null,
      child_ages: Array.isArray(previous.child_ages) ? [...previous.child_ages] : [],
      children_count: previous.children_count ?? null,
      budget_minor: previous.budget_minor ?? null,
      currency: previous.currency ?? null,
      budget_scope: previous.budget_scope ?? null,
      origin: previous.origin ?? null,
      days: previous.days ?? null,
      departure_date: previous.departure_date ?? null,
      return_date: previous.return_date ?? null,
      dates_text: previous.dates_text ?? null,
      selected_region: previous.selected_region ?? null,
      transport: previous.transport ?? null,
    };
  for (const [key, regex] of Object.entries(preferences)) {
    const mentions = [...s.matchAll(regex)];
    for (const match of mentions) {
      const before = s.slice(Math.max(0, match.index - 28), match.index);
      const negated =
        /(?:no (?:quiero|prefiero|busco|me interesa|me gusta)|sin|nada de|excepto|menos)\s*(?:la |el |de |las |los )?$/.test(
          before,
        );
      if (negated) memory.preferences = memory.preferences.filter((p) => p !== key);
      else if (!memory.preferences.includes(key)) memory.preferences.push(key);
    }
  }
  if (/(?:mejor|cambiemos|cambio de idea|ahora prefiero|prefiero)\b/.test(s)) {
    const positive = Object.entries(preferences)
      .filter(([key, regex]) =>
        [...s.matchAll(regex)].some(
          (match) =>
            !/(?:no quiero|sin|nada de)\s*(?:la |el )?$/.test(
              s.slice(Math.max(0, match.index - 20), match.index),
            ),
        ),
      )
      .map(([key]) => key);
    if (positive.length) memory.preferences = positive;
  }
  const origin = s.match(
    /(?:desde|salimos de|salgo de|partimos de|mi ciudad (?:es|de salida es)|origen(?: es)?(?: de)?)\s+([a-z][a-z ]{1,55}?)(?=\s+(?:somos|viajamos|mi presupuesto|presupuesto|con |para |el |la |y (?:somos|viajamos|mi|quiero)|en \d)|[,;.!]|$)/,
  );
  if (origin) {
    const candidate = origin[1].trim().replace(/\s+y$/, '');
    memory.origin = placeLabels[candidate] || candidate.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  // Preserve explicit totals separately from adults: “2 viajamos” is not “2 adultos”.
  const countToken =
    '(\\d{1,2}|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte)';
  let total =
    s.match(
      new RegExp(
        '(?:somos|viajamos|vamos|van)\\s+' + countToken + '(?:\\s*(?:personas|viajeros|en total))?\\b',
      ),
    ) || s.match(new RegExp('\\b' + countToken + '\\s+(?:viajamos|vamos|personas|viajeros)\\b'));
  if (total) {
    const number = tokenNumber(total[1]);
    if (number > 0) {
      if (previous.party_total && previous.party_total !== number) {
        memory.adults = null;
        memory.children_count = null;
        memory.child_ages = [];
      }
      memory.party_total = number;
    }
  }
  const adult = s.match(new RegExp('\\b' + countToken + '\\s+adultos?\\b'));
  if (adult) {
    memory.adults = tokenNumber(adult[1]);
    if (/solo adultos|sin (?:ninos|menores)|no (?:hay|viajan|van) menores/.test(s)) {
      memory.child_ages = [];
      memory.children_count = 0;
      memory.party_total = memory.adults;
    }
  }
  const childCount = s.match(new RegExp('\\b' + countToken + '\\s+(?:ninos|ninas|menores|hijos|hijas)\\b'));
  if (childCount) memory.children_count = tokenNumber(childCount[1]);
  const ages = [...s.matchAll(/(?:nino|nina|menor|hijo|hija|bebe)\s+(?:de\s+)?(\d{1,2})\s*anos?\b/g)]
    .map((m) => Number(m[1]))
    .filter((n) => n >= 0 && n <= 17);
  if (ages.length) {
    memory.child_ages = ages;
    memory.children_count = ages.length;
  }
  if (/solo adultos|sin (?:ninos|menores)|no (?:hay|viajan|van) menores/.test(s)) {
    memory.child_ages = [];
    memory.children_count = 0;
    if (memory.party_total && !memory.adults) memory.adults = memory.party_total;
  }
  if (/viajo sol[oa]|voy sol[oa]/.test(s)) {
    memory.party_total = 1; /* Age is still not assumed. */
  }
  if (memory.adults && memory.children_count !== null)
    memory.party_total = memory.adults + memory.children_count;
  const budget = parseBudget(original);
  if (budget) {
    memory.budget_minor = budget.budget_minor;
    memory.currency = budget.currency || memory.currency;
    memory.budget_scope = budget.budget_scope;
  }
  if (/por persona|por cada persona|cada uno|cada una|por viajero/.test(s) && memory.budget_minor)
    memory.budget_scope = 'per_person';
  else if (
    /en total|para todos|entre todos|para ambos|para (?:los|las) (?:dos|tres|cuatro|\d+)/.test(s) &&
    memory.budget_minor
  )
    memory.budget_scope = 'total';
  if (/\bcop\b|pesos colombianos/.test(s) && memory.budget_minor) memory.currency = 'COP';
  const duration = s.match(new RegExp('\\b' + countToken + '\\s+dias?\\b'));
  if (duration) memory.days = tokenNumber(duration[1]);
  else if (/fin de semana/.test(s)) memory.days = null;
  const dates = [...s.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((m) => m[0]).filter(isoDate);
  if (dates.length) {
    memory.departure_date = dates[0];
    memory.return_date = dates[1] || null;
    memory.dates_text = null;
  }
  if (dates.length === 0) {
    const month = s.match(
      /\b(?:en|para|durante|a finales de|a principios de|a mediados de)\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de)?(?:\s+(20\d{2}))?\b/,
    );
    if (month) {
      memory.dates_text = month[1] + (month[2] ? ' ' + month[2] : '');
      memory.departure_date = null;
      memory.return_date = null;
    } else if (
      /no tengo fecha|fechas flexibles|soy flexible|somos flexibles|sin fecha|cualquier fecha/.test(s)
    ) {
      memory.dates_text = 'flexible';
      memory.departure_date = null;
      memory.return_date = null;
    }
  }
  if (memory.return_date && memory.departure_date && memory.return_date < memory.departure_date) {
    memory.date_error = 'return_before_departure';
    memory.return_date = null;
  } else delete memory.date_error;
  if (
    /\b(santander|san gil|chicamocha)\b/.test(s) &&
    !/no (?:quiero|prefiero|me interesa) (?:santander|san gil|chicamocha)/.test(s)
  )
    memory.selected_region = 'Santander';
  if (
    /\b(eje cafetero|salento|quindio)\b/.test(s) &&
    !/no (?:quiero|prefiero|me interesa) (?:el )?(?:eje cafetero|salento|quindio)/.test(s)
  )
    memory.selected_region = 'Eje Cafetero';
  if (/\b(santa marta)\b/.test(s) && !/no (?:quiero|prefiero|me interesa) santa marta/.test(s))
    memory.selected_region = 'Santa Marta';
  if (/\b(cartagena)\b/.test(s) && !/no (?:quiero|prefiero|me interesa) cartagena/.test(s))
    memory.selected_region = 'Cartagena';
  if (/\b(en bus|por tierra|terrestre|en carro|carro propio|auto propio)\b/.test(s))
    memory.transport = 'ground';
  if (
    /\b(en avion|aereo|volar|vuelo)\b/.test(s) &&
    !/no (?:quiero |prefiero )?(?:en avion|volar|vuelo)/.test(s)
  )
    memory.transport = 'air';
  if (
    /\b(cualquier transporte|me da igual el transporte|indiferente el transporte|comparar ambos|ambas opciones)\b/.test(
      s,
    )
  )
    memory.transport = 'flexible';
  if (/\b(cambiemos de destino|otro destino|cambio de region|otra region)\b/.test(s))
    memory.selected_region = null;
  if (
    JSON.stringify(memory.preferences) !== JSON.stringify(previous.preferences || []) &&
    previous.selected_region &&
    !/santander|san gil|chicamocha|eje cafetero|salento|quindio|santa marta|cartagena/.test(s)
  )
    memory.selected_region = null;
  return memory;
}

function destinationsFor(memory) {
  if (memory.preferences.includes('nature') || memory.preferences.includes('adventure'))
    return [
      {
        destination: 'San Gil y el cañón del Chicamocha, Santander',
        reason: memory.preferences.includes('adventure')
          ? 'combinan paisajes con actividades de aventura que podemos explorar'
          : 'permiten explorar paisajes, ríos y actividades al aire libre',
      },
      {
        destination: 'Eje Cafetero',
        reason: 'ofrece paisajes de montaña, fincas y caminos para un viaje centrado en naturaleza',
      },
    ];
  if (memory.preferences.includes('beach'))
    return [
      { destination: 'Santa Marta y su entorno', reason: 'permite combinar costa y paisajes naturales' },
      { destination: 'Cartagena y su costa', reason: 'combina ambiente caribeño con historia' },
    ];
  if (memory.preferences.includes('city'))
    return [
      { destination: 'Bogotá', reason: 'permite explorar museos, cultura e historia' },
      { destination: 'Medellín', reason: 'ofrece vida urbana y visitas culturales' },
    ];
  return [];
}

function proposeDiscovery({ message, memory = {}, catalog } = {}) {
  const next = extractDiscovery(message, memory),
    questions = [],
    ack = [];
  const priorTurn =
    Number(memory.discovery_turn || 0) > 0 ||
    ['origin', 'budget_minor', 'party_total', 'adults', 'days', 'dates_text', 'departure_date'].some(
      (key) => memory[key] !== null && memory[key] !== undefined,
    ) ||
    (memory.preferences || []).length > 0;
  const changed = (key) =>
    JSON.stringify(next[key]) !== JSON.stringify(memory[key] ?? (Array.isArray(next[key]) ? [] : null));
  const changedFields = [
    'preferences',
    'origin',
    'party_total',
    'adults',
    'children_count',
    'child_ages',
    'budget_minor',
    'currency',
    'budget_scope',
    'days',
    'dates_text',
    'departure_date',
    'return_date',
    'selected_region',
    'transport',
  ].filter(changed);
  if (next.preferences.length && (!priorTurn || changed('preferences')))
    ack.push(
      `buscas ${next.preferences
        .map((p) => preferenceLabels[p])
        .filter(Boolean)
        .join(' y ')}`,
    );
  if (next.origin && (!priorTurn || changed('origin'))) ack.push(`sales de ${next.origin}`);
  if (
    next.party_total &&
    (!priorTurn ||
      changed('party_total') ||
      changed('adults') ||
      changed('children_count') ||
      changed('child_ages'))
  ) {
    if (next.adults !== null && next.children_count === 0)
      ack.push(`${next.adults} adulto${next.adults === 1 ? '' : 's'}, sin menores`);
    else
      ack.push(
        `viajan ${next.party_total} persona${next.party_total === 1 ? '' : 's'}${next.children_count > 0 ? `, con ${next.children_count} menor${next.children_count === 1 ? '' : 'es'}` : ''}`,
      );
  }
  if (
    next.budget_minor &&
    (!priorTurn || changed('budget_minor') || changed('currency') || changed('budget_scope'))
  ) {
    const amount = next.currency
      ? money(next.budget_minor, next.currency)
      : new Intl.NumberFormat('es-CO').format(next.budget_minor / 100);
    ack.push(
      `${priorTurn ? 'el presupuesto queda en' : 'tienes un presupuesto de'} ${amount}${next.budget_scope === 'total' ? ' para todo el grupo' : next.budget_scope === 'per_person' ? ' por persona' : ''}`,
    );
  }
  if (next.days && (!priorTurn || changed('days'))) ack.push(`${next.days} días de viaje`);
  if (
    (next.departure_date || next.dates_text) &&
    (!priorTurn || changed('departure_date') || changed('dates_text') || changed('return_date'))
  )
    ack.push(
      next.departure_date
        ? `salida el ${next.departure_date}${next.return_date ? ' y regreso el ' + next.return_date : ''}`
        : next.dates_text === 'flexible'
          ? 'fechas flexibles'
          : `para ${next.dates_text}`,
    );
  if (next.selected_region && changed('selected_region')) ack.push(`priorizamos ${next.selected_region}`);
  if (next.transport && changed('transport'))
    ack.push(
      next.transport === 'ground'
        ? 'prefieres transporte terrestre'
        : next.transport === 'air'
          ? 'prefieres viajar en avión'
          : 'compararemos opciones de transporte',
    );
  let reply = ack.length
    ? `${priorTurn ? 'Perfecto, actualizo tu idea' : 'Ya tengo una buena base'}: ${ack.join(', ')}.`
    : priorTurn
      ? 'Sigamos afinando esa idea.'
      : 'Vamos a buscar una idea que encaje contigo.';
  const recommendations = destinationsFor(next);
  const recommendationSignature = JSON.stringify(recommendations.map((r) => r.destination));
  const showRecommendations =
    recommendations.length &&
    (!priorTurn || (memory.recommendation_signature !== recommendationSignature && changed('preferences')));
  if (showRecommendations)
    reply +=
      '\n\nComo ideas para explorar, ' +
      recommendations.map((r) => `${r.destination}: ${r.reason}`).join('; ') +
      '. Son orientaciones generales, todavía no planes con precio o cupos confirmados.';
  if (next.budget_minor && !next.currency)
    questions.push({ field: 'budget_currency', text: '¿En qué moneda está ese presupuesto?' });
  else if (next.budget_minor && !next.budget_scope)
    questions.push({
      field: 'budget_scope',
      text: `¿Los ${money(next.budget_minor, next.currency)} son para todo el grupo o por persona?`,
    });
  if (!next.origin) questions.push({ field: 'origin', text: '¿Desde qué ciudad saldrían?' });
  if (!next.party_total && !next.adults)
    questions.push({ field: 'party_total', text: '¿Cuántas personas viajarían?' });
  if (!next.departure_date && !next.dates_text && !next.days)
    questions.push({
      field: 'dates',
      text: '¿Cuántos días te gustaría viajar y para qué época lo tienes en mente?',
    });
  else if (!next.departure_date && !next.dates_text)
    questions.push({ field: 'dates', text: '¿Para qué fecha o época te gustaría viajar?' });
  if (next.party_total && next.adults === null)
    questions.push({
      field: 'party_composition',
      text: '¿Todos los viajeros son adultos o van menores? Si van menores, dime sus edades.',
    });
  else if (next.children_count > next.child_ages.length)
    questions.push({ field: 'child_ages', text: '¿Qué edades tendrán los menores al momento de viajar?' });
  if (!next.preferences.length)
    questions.push({
      field: 'preferences',
      text: '¿Qué te gustaría disfrutar más: naturaleza, playa, cultura o descanso?',
    });
  const discoveryComplete = !!(
    next.origin &&
    (next.party_total || next.adults) &&
    next.adults !== null &&
    next.children_count !== null &&
    next.children_count === next.child_ages.length &&
    next.preferences.length &&
    next.budget_minor &&
    next.currency &&
    next.budget_scope &&
    (next.days || next.departure_date || next.dates_text)
  );
  if (discoveryComplete && !next.selected_region && recommendations.length)
    questions.push({
      field: 'region',
      text:
        next.preferences.includes('nature') || next.preferences.includes('adventure')
          ? '¿Te atrae más explorar Santander o el Eje Cafetero?'
          : `¿Cuál de estas ideas prefieres explorar: ${recommendations.map((r) => r.destination).join(' o ')}?`,
    });
  if (discoveryComplete && !next.transport)
    questions.push({
      field: 'transport',
      text: '¿Prefieres desplazarte por tierra, en avión o comparar ambas opciones?',
    });
  const selected = questions.slice(0, 2);
  if (selected.length) reply += '\n\n' + selected.map((q) => q.text).join(' ');
  else
    reply +=
      next.selected_region && next.transport
        ? `\n\nLa idea queda enfocada en ${next.selected_region}. El siguiente paso es verificar si hay una opción concreta que encaje con ese recorrido y transporte, sin dar por confirmados rutas, precios ni cupos.`
        : '\n\nCon esa base podemos comparar una región y la forma de llegar. Aún no estamos aceptando una reserva ni dando por disponible un plan.';
  next.discovery_turn = Number(memory.discovery_turn || 0) + 1;
  if (showRecommendations) next.recommendation_signature = recommendationSignature;
  return {
    memory: next,
    reply,
    questions: selected,
    changed_fields: changedFields,
    recommendations_presented: !!showRecommendations,
    discovery_complete: discoveryComplete,
    question_count: selected.length,
    recommendations,
    recommendation_source: 'general_geography',
    inventory_checked: false,
    needs_planner: false,
    ready_for_inventory: !!(next.origin && (next.party_total || next.adults) && next.preferences.length),
    catalog_supplied: Array.isArray(catalog) && catalog.length > 0,
    can_confirm: false,
  };
}
function mentionsPartySize(text, total) {
  return fold(text).split(/[^a-z0-9]+/).some(token => tokenNumber(token) === total);
}
module.exports = { extractDiscovery, proposeDiscovery, mentionsPartySize };
