'use strict';
const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const corrections={asepto:'acepto',aceptop:'acepto',acpeto:'acepto',aceptoo:'acepto',aceto:'acepto',aseptar:'aceptar',condisiones:'condiciones',condicones:'condiciones',condicines:'condiciones',condicionesdel:'condiciones del',terminos:'terminos',confirmoo:'confirmo',comfirmo:'confirmo',confimo:'confirmo',reseva:'reserva',reserba:'reserva',adutos:'adultos',adutlos:'adultos',adultoz:'adultos',ninos:'ninos',peques:'menores',chiquitos:'menores',somo:'somos',viajamo:'viajamos',grasias:'gracias',sip:'si',sii:'si',siii:'si',sisas:'si',dalee:'dale'};
const normalizeCustomerText=value=>fold(value).replace(/\b[a-z]+\b/g,word=>corrections[word]||word);

function acceptanceIntent(message) {
  const text=normalizeCustomerText(message).replace(/[¡!¿?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
  const refusal=/\b(?:no (?:acepto|aceptamos|confirmo|confirmamos|autorizo|estoy de acuerdo)|no (?:quiero|deseo) (?:reservar|continuar|aceptar|confirmar|seguir|ese paquete|el plan|la propuesta)|no estoy segur[oa]|todavia no|aun no|no gracias|me arrepenti)\b/.test(text);
  const conditional=/\b(?:pero|siempre (?:y cuando|que)|con tal|si (?:hay|hubiera|fuera|cambian|incluyen|pueden)|a condicion|cambia|cambiar|modifica|otra fecha|otro destino|mejor somos)\b/.test(text);
  if(refusal||/^(?:no|nop|no gracias)$/.test(text)||conditional)return {kind:refusal||/^(?:no|nop|no gracias)$/.test(text)?'negative':'conditional',text};
  if(/\b(?:no se|no lo se|no estoy segur[oa]|tal vez|quizas?|no entendi|no entiendo)\b/.test(text))return {kind:'uncertain',text};
  if(/^[\s¿?]*[¿?]/.test(message)||(/[¿?]/.test(message)&&!/^(?:si|claro|de acuerdo|acepto|confirmo)/.test(text)))return {kind:'question',text};
  const explicit=/\b(?:acepto|aceptamos|confirmo|confirmamos|autorizo (?:la |mi )?reserva|estoy de acuerdo|estamos de acuerdo|de acuerdo con (?:los |las )?(?:terminos|condiciones)|puedes (?:confirmar|registrar|hacer) (?:la |mi )?reserva|procede con (?:la |mi )?reserva|haz (?:la |mi )?reserva|reservalo|confirmala)\b/.test(text);
  if(explicit)return {kind:'explicit',text};
  if (/^(?:(?:si|claro|correcto|perfecto|listo) )?(?:todo (?:esta )?(?:correcto|bien|en orden)|(?:los datos|la informacion) (?:estan|son|es|esta) (?:correctos?|bien)|asi (?:esta bien|es))(?: (?:dale|adelante|puedes continuar|sigamos|gracias|por favor))*$/.test(text))return {kind:'affirmative',text};
  const lastClause=normalizeCustomerText(String(message).split(/[,;\n]/).filter(value=>value.trim()).at(-1)||'').replace(/[¡!¿?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
  const affirmative=/^(?:si(?: (?:por favor|gracias|adelante|claro|perfecto|esta bien|todo correcto|es correcto|me sirve))?|claro(?: que si)?|de acuerdo|dale|listo|ok|okay|va|vale|de una|hagamoslo|adelante|(?:ese |este )?(?:plan |paquete )?me sirve|todo (?:esta )?(?:correcto|bien)|(?:los datos|la informacion) (?:son|estan|esta|es) (?:correctos?|bien)|esta correcto|correcto|perfecto|asi es)(?: (?:gracias|por favor))?$/;
  if(affirmative.test(text)||affirmative.test(lastClause))return {kind:'affirmative',text};
  return {kind:'unclear',text};
}


module.exports={acceptanceIntent,normalizeCustomerText};
