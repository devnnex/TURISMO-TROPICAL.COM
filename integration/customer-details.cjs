'use strict';
const {acceptanceIntent,normalizeCustomerText}=require('../agent/customer-language.cjs');
const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const e164=value=>/^\+[1-9]\d{7,14}$/.test(value);
const colombianNational=/^(?:3\d{9}|60[1-8]\d{7})$/;

function completePhone(countryCode,storedNumber){
  const national=String(storedNumber||'').replace(/[ ()-]/g,'');
  const code=countryCode.slice(1);
  if(!/^\d{7,15}$/.test(national))return null;
  if(code==='57'){
    const local=national.startsWith('57')?national.slice(2):national;
    return colombianNational.test(local)?'+57'+local:null;
  }
  if(national.startsWith(code)&&national.length-code.length>=7)return e164('+'+national)?'+'+national:null;
  return e164(countryCode+national)?countryCode+national:null;
}

function contactDetails(message,context={},current={},pending=[]) {
  const source=String(message||''),last=fold(context.last_assistant?.text||context.question?.text||'');
  const requested=context.question?.fields||[];
  const asksName=requested.includes('name')||/a nombre de|tu nombre|su nombre|nombre completo|como te llamas|quien.*titular|(?:necesito|dime|proporcion|comparte).{0,90}nombre/.test(last);
  const details={},review=[];
  const countryCode=source.trim().match(/^(?:\+|00)([1-9]\d{0,2})[.!]?$/)?.[1];
  const pendingPhone=pending.find(item=>item.field==='phone'&&!item.suggested);
  if(countryCode&&pendingPhone){
    const phone=completePhone('+'+countryCode,pendingPhone.provided);
    if(phone)details.phone=phone;
  }
  const email=source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  if(email){
    const [local,domain]=email.split('@'),provider=domain.toLowerCase();
    const typoProviders={'gmal.com':'gmail.com','gamil.com':'gmail.com','gmial.com':'gmail.com','gmail.con':'gmail.com','gmail.cmo':'gmail.com','hotmial.com':'hotmail.com','hotmail.con':'hotmail.com','outlok.com':'outlook.com','outlook.con':'outlook.com'};
    if(typoProviders[provider])review.push({field:'email',provided:email,suggested:local+'@'+typoProviders[provider]});
    else details.email=email;
  }
  const phoneMatch=[...source.matchAll(/(?:^|[\s,;:])((?:\+|00)?\d[\d ()-]{6,20}\d)(?=$|[\s,;.!?])/g)].find(match=>!/^\d{4}-\d{2}-\d{2}$/.test(match[1])&&
    (requested.includes('phone')||email||/tel[eé]fono|celular|contacto/i.test(source)||/^(?:\+|00)|^3\d{9}$/.test(match[1])));
  if(phoneMatch){
    const provided=phoneMatch[1].trim();let phone=provided.replace(/[ ()-]/g,'');
    if(phone.startsWith('00'))phone='+'+phone.slice(2);
    if(e164(phone))details.phone=phone;
    else if(phone.startsWith('57')&&colombianNational.test(phone.slice(2)))details.phone='+'+phone;
    else if(colombianNational.test(phone))review.push({field:'phone',provided,suggested:'+57'+phone});
    else if(/^\d{7,15}$/.test(phone))review.push({field:'phone',provided,suggested:null});
  }
  const labeled=source.match(/(?:me llamo|mi nombre es|a nombre de|nombre\s*:)\s*([\p{L}][\p{L} .'-]{1,80}?)(?=\s+(?:y mi|mi correo|correo|email|telefono|somos|viajamos)|[,;\n]|$)/iu)?.[1]?.trim();
  const parts=source.split(/[,;\n|]+/).map(value=>value.trim()).filter(Boolean);
  const name= labeled || ((asksName||(current.name&&email))&&parts.length>1?parts.find(part=>acceptanceIntent(part).kind==='unclear'&&/^[\p{L}][\p{L} .'-]{1,80}$/u.test(part)&&!/(?:acept|asept|confirm|condici|termin|adult|menor|nino|viaj|somos|autoriz|de acuerdo|gracias|perfecto|por favor|si |no |quiero|necesito)/i.test(fold(part))):null);
  if(name&&name.split(/\s+/).length<=6)details.name=name;
  // An explicitly repeated, previously verified local contact needs no extra question.
  return {details,review:review.filter(item=>item.suggested!==current[item.field])};
}

module.exports={acceptanceIntent,contactDetails,e164,normalizeCustomerText};
