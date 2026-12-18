/* Local interactive prototype. The future workflow will receive a section-scoped payload. */
(() => {
  'use strict';
  const {icon,esc,sections,section,read,update,modal,closeModal,toast}=TT;
  const $=selector=>document.querySelector(selector);
  let active=sections.some(s=>s.id===location.hash.slice(1))?location.hash.slice(1):'inspiration';
  const threads = new Map();
  const completed = new Set();
  const idleLimit = 3 * 60 * 1000;
  let idleDeadline = 0;
  let idleTimer;
  const pending=new Set();
  const streams = new Map();
  const previews = new Map();
  const notices = new Map();
  const followUps = new Map();
  const interactions = new Map();
  function visibleConversation(conversation) {
    const preview = previews.get(conversation?.id) || streams.get(conversation?.id);
    if (!preview || conversation.messages.some(m => m.id === preview.id)) return conversation;
    return {...conversation, messages:[...conversation.messages, preview]};
  }
  const replyStatus = document.createElement('div');
  replyStatus.className = 'reply-status';
  replyStatus.setAttribute('role','status');
  $('#typingIndicator').after(replyStatus);
  function renderProgress(conversation) {
    const id = conversation?.id;
    const waiting = pending.has(id) && !previews.has(id) && !streams.has(id);
    $('#typingIndicator').hidden = !waiting;
    replyStatus.textContent = notices.get(id) || '';
    replyStatus.hidden = !replyStatus.textContent;
  }
  function isPendingTurn(detail) {
    const id = detail.conversation_id;
    if (!pending.has(id) || previews.has(id)) return false;
    const conversation = read().conversations.find(c => c.id === id);
    const lastUser = conversation?.messages.filter(m => m.role === 'user').at(-1);
    return !!lastUser?.id && lastUser.id === detail.user_message_id;
  }
  window.addEventListener('tt:chat-delta', ({detail}) => {
    if (!detail.message?.text?.trim() || !isPendingTurn(detail)) return;
    const id = detail.conversation_id;
    streams.set(id,{...detail.message,streaming:true});
    if (currentConversation()?.id === id) renderConversation();
  });
  window.addEventListener('tt:chat-preview', ({detail}) => {
    const id = detail.conversation_id;
    if (!detail.message?.text?.trim() || !isPendingTurn(detail)) return;
    notices.delete(id);
    previews.set(id, detail.message);
    if (currentConversation()?.id === id) renderConversation();
  });
  document.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (['trip-brief','my-requests','advisor','help'].includes(action)) interactions.set(active,action);
  }, true);
  window.addEventListener('tt:voice-ready', () => interactions.set(active,'voice'));
  let draftDetails={};
  let memorySession=TT.id('visitor');
  function ensureSession(){const data=read();if(!data.clientSession){update(d=>{d.clientSession={id:memorySession,threads:{}};});}return read().clientSession||{id:memorySession,threads:{}};}
  function currentConversation(sectionId=active){const data=read();const cid=threads.get(sectionId);return data.conversations.find(c=>c.id===cid);}
  function expireChat() {
    if (!idleDeadline || Date.now() < idleDeadline) return;
    idleDeadline = 0;
    threads.clear();
    completed.clear();
    pending.clear();
    streams.clear();
    previews.clear();
    notices.clear();
    followUps.clear();
    interactions.clear();
    draftDetails = {};
    window.dispatchEvent(new Event('tt:chat-reset'));
    $('#chatInput').value = '';
    $('#chatInput').style.height = 'auto';
    renderConversation();
  }
  function recordActivity() {
    expireChat();
    idleDeadline = Date.now() + idleLimit;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(expireChat, idleLimit);
  }
  function finishBooking(detail) {
    const id = detail.conversation_id;
    if (!detail.committed || detail.booking?.status !== 'confirmed' || threads.get(detail.section) !== id || !id) return;
    completed.add(id);
    followUps.delete(id);
    notices.delete(id);
    if (active === detail.section) {
      window.dispatchEvent(new Event('tt:chat-reset'));
      $('#chatInput').value = '';
      $('#chatInput').style.height = 'auto';
      renderConversation();
    }
  }
  function myRequests(){if(window.TT_REMOTE?.enabled&&TT_REMOTE.role==='client')return read().requests;const sid=read().clientSession?.id;return sid?read().requests.filter(r=>r.sessionId===sid):[];}
  function availableSections(){const data=read();return sections.filter(s=>data.contexts?.[s.id]?.enabled!==false);}
  function renderSections(){const enabled=availableSections();$('#travelSections').innerHTML=enabled.map(s=>`<button class="travel-section ${s.id===active?'active':''}" data-section="${s.id}" aria-current="${s.id===active?'page':'false'}">${icon(s.icon)}<span><strong>${s.title}</strong><small>${s.subtitle}</small></span><b class="section-active-dot"></b></button>`).join('');}
  function renderWelcome(){const s=section(active);let destinations=read().destinations.filter(d=>d.enabled && (active==='national'||active==='international'?d.section===active:true)).slice(0,3);if(active==='flights') destinations=[];
    const cards=destinations.length?`<div class="destination-cards">${destinations.map(d=>`<button class="destination-card" data-destination="${esc(d.id)}" aria-label="Explorar ${esc(d.name)}"><img src="${esc(d.image)}" alt="Paisaje de inspiración para ${esc(d.name)}" width="700" height="470"><span class="destination-eyebrow">${esc(d.country.toUpperCase())}</span><span class="destination-caption"><strong>${esc(d.name)}</strong><small>${esc(d.label)}</small>${icon('arrow-up-right')}</span></button>`).join('')}</div><span class="inspiration-caption">${icon('compass')} Un poco de inspiración para tu próxima aventura</span>`:'';
    const remoteCatalog=!!(window.TT_API_ORIGIN||window.TT_REMOTE?.enabled);
    const published=active==='flights'?'':`<button class="secondary" data-prompt="Ver paquetes disponibles">${icon('compass')} Ver paquetes disponibles</button>`;
    const own=active==='bookings'?myRequests():[];
    $('#welcomeScreen').innerHTML=`<div class="welcome"><div class="welcome-symbol">${icon(s.icon==='sparkles'?'palm':s.icon)}</div><div class="welcome-kicker">${active==='inspiration'?'HOLA, VIAJERO. SOY TROPI.':'TU VIAJE, SIEMPRE ACOMPAÑADO.'}</div><h2>${esc(s.heading)}</h2><p>${esc(s.copy)}</p>${active==='bookings'?`<button class="secondary" data-action="my-requests">${icon('ticket')} Ver mis solicitudes${own.length?` (${own.length})`:''}</button>`:remoteCatalog?published:cards}</div>`;
  }
  function messageHTML(m){const user=m.role==='user';return `<article class="message ${user?'user':'assistant'}">${!user?`<span class="message-avatar">${icon(m.role==='operator'?'headphones':'palm')}</span>`:''}<div class="message-content"><div class="message-bubble">${window.TTChatExperience?.formatText(m.text)??esc(m.text)}</div><div class="message-meta">${user?'Tú':m.role==='operator'?'Equipo Turismo Tropical':'Tropi'}<span>·</span><time>${TT.time(m.at)}</time></div>${m.cta?`<button class="secondary message-cta" data-action="trip-brief">Preparar mi solicitud ${icon('arrow-right')}</button>`:''}</div></article>`;}
  function renderComposer(closed) {
    const form = $('#chatForm');
    if (form.hasAttribute('data-chat-closed') === closed) return;
    form.toggleAttribute('data-chat-closed', closed);
    $('#chatInput').disabled = closed;
    form.querySelector('button[type=submit]').disabled = closed;
    window.dispatchEvent(new Event('tt:chat-composer-change'));
  }
  function renderConversation(options={}){const conv=currentConversation();const closed=completed.has(conv?.id);renderComposer(closed);const has=conv?.messages?.length;$('#welcomeScreen').hidden=!!has;document.body.classList.toggle('has-chat-messages',!!has);const real=!!(window.TT_REMOTE?.enabled||TT.sync?.enabled);if(window.TTChatExperience){TTChatExperience.transport();TTChatExperience.render({conversation:visibleConversation(conv),section:active,html:messageHTML,real,submitted:!!options.submitted});}else{$('#messages').innerHTML=has?`<div class="chat-context-marker">${esc(section(active).title)} · Tu conversación</div>`+conv.messages.map(messageHTML).join(''):'';scrollBottom();}if(!has)renderWelcome();renderProgress(conv);$('#suggestions').innerHTML=section(active).prompts.map(p=>`<button class="suggestion" data-prompt="${esc(p)}">${icon('sparkles')}${esc(p)}</button>`).join('');$('#sectionPill').textContent=section(active).title;$('#chatInput').placeholder=active==='flights'?'Ej. De Bogotá a Cartagena, dos personas…':active==='bookings'?'Cuéntanos sobre tu reserva…':'¿A dónde te gustaría ir?';const count=myRequests().length;$('#requestCount').textContent=count;$('#requestCount').hidden=!count;}
  function scrollBottom(){requestAnimationFrame(()=>{$('#chatScroll').scrollTop=currentConversation()?.messages.length?$('#chatScroll').scrollHeight:0;});}
  let previousFocus;
  function sidebar(open){const side=$('#travelSidebar');side.classList.toggle('open',open);$('#sidebarBackdrop').hidden=!open;$('#openSidebar').setAttribute('aria-expanded',String(open));if(open){previousFocus=document.activeElement;side.querySelector('button')?.focus();}else previousFocus?.focus();}
  function changeSection(next){if(!availableSections().some(s=>s.id===next)){toast('Esta sección no está disponible por ahora.','info');return;}active=next;interactions.set(active,'section');history.replaceState(null,'',`#${active}`);$('#chatInput').value='';$('#chatInput').style.height='auto';draftDetails={};sidebar(false);renderSections();renderConversation();}
  function demoResponse(text,sectionId){const s=section(sectionId);const lower=text.toLowerCase();let intro='';if(/familia|niñ|hij/.test(lower))intro='Un viaje en familia empieza por encontrar un plan cómodo para todos. ';else if(/pareja|román|aniversario/.test(lower))intro='Una escapada para dos suena muy bien. ';else if(/cartagena/.test(lower))intro='Cartagena puede ser el escenario de tu próxima historia: ciudad amurallada, gastronomía y playa. ';else if(/andrés|andres/.test(lower))intro='San Andrés inspira días de mar, descanso y paisajes de siete colores. ';else if(/europa/.test(lower))intro='Podemos empezar a darle forma a esa ruta por Europa. ';else if(/caribe|punta cana/.test(lower))intro='Días de playa y nuevos paisajes en el Caribe: un buen punto de partida. ';else intro='¡Vamos a darle forma a ese viaje! ';
    const details={inspiration:'¿Qué prefieres: playa, naturaleza o ciudad? Cuéntame desde dónde sales, cuántos viajan y tu presupuesto aproximado.',national:'Para preparar tu solicitud por Colombia, cuéntame ciudad de salida, fechas aproximadas y número de viajeros.',international:'Para preparar tu viaje internacional, cuéntame el país que tienes en mente, ciudad de salida, fechas y número de viajeros. Un asesor podrá revisar después requisitos y opciones vigentes.',getaways:'¿Para cuántos días te gustaría escapar? Dime tu ciudad de salida, fechas y cuántas personas van contigo.',flights:'Compárteme origen, destino, fechas, número de pasajeros y si necesitas equipaje. Así podrás preparar una solicitud de vuelo.',bookings:'Puedes consultar tus solicitudes guardadas desde “Mis solicitudes”. Si necesitas ayuda con otra reserva, prepara una solicitud con tu referencia y los cambios que necesitas.'};
    return `${intro}\n\n${details[sectionId]}`;
  }
  let checkingConnection=false;
  async function send(text, interaction=interactions.get(active)){text=String(text).trim().slice(0,3000);if(!text)return;
    expireChat();
    if (completed.has(currentConversation()?.id)) return;
    recordActivity();
    if(window.TT_REMOTE&&['connecting','offline'].includes(TT_REMOTE.state)){
      if(checkingConnection)return;
      const from=active,draft=$('#chatInput').value,conversationId=threads.get(active);
      checkingConnection=true;
      try{await TT_REMOTE.reconnect?.();}finally{checkingConnection=false;}
      expireChat();
      if(!idleDeadline||active!==from||threads.get(active)!==conversationId||$('#chatInput').value!==draft||completed.has(conversationId))return;
      if(TT_REMOTE.state!=='connected'){
        if(location.hostname.endsWith('.github.io'))document.querySelector('.composer-caption>button').click();
        else toast('Tropi no responde en este momento. Tu mensaje sigue en el cuadro de texto.','info');
        return;
      }
    }
    ensureSession();
    const conv=currentConversation();
    if (conv && pending.has(conv.id)) {
      if (!previews.has(conv.id) || followUps.has(conv.id)) {
        toast('Tropi está terminando el mensaje anterior.','info');
        return;
      }
      followUps.set(conv.id,{text,interaction,section:active});
      notices.set(conv.id,'Siguiente mensaje en espera: ' + text);
      $('#chatInput').value='';
      renderProgress(conv);
      scrollBottom();
      return;
    }
    $('#chatInput').value='';
    $('#chatInput').style.height='auto';
    enqueueTurn(active, conv?.id || TT.id('conversation'), text, interaction);
  }
  function enqueueTurn(sid, cid, text, interaction) {
    threads.set(sid,cid);
    const now = new Date().toISOString();
    update(data => {
      if (!data.clientSession) data.clientSession={id:memorySession,threads:{}};
      let conversation = data.conversations.find(c => c.id === cid);
      if (!conversation) {
        conversation = {
          id:cid, name:'Viajero web', section:sid, sessionId:data.clientSession.id,
          messages:TT.sync?.enabled ? [] : [{id:cid+'.m0',role:'assistant',text:section(sid).welcome,at:now}],
        };
        data.conversations.push(conversation);
      }
      conversation.messages.push({id:TT.id('message'),role:'user',text,at:now});
      conversation.updatedAt=now;
      conversation.status='Pendiente';
    });
    pending.add(cid);
    notices.delete(cid);
    interactions.delete(sid);
    if (active===sid) renderConversation({submitted:true});
    if (TT.sync?.enabled) {
      const queued = TT.sync.requestReply({conversation_id:cid,section:sid,interaction});
      if (queued === null) {
        pending.delete(cid);
        notices.set(cid,'No se pudo enviar. Revisa la sincronización e inténtalo de nuevo.');
        if (active===sid && !$('#chatInput').value) $('#chatInput').value=text;
        renderConversation();
      }
      return;
    }
    setTimeout(()=>{update(data=>{const c=data.conversations.find(c=>c.id===cid);if(c){c.messages.push({role:'assistant',text:demoResponse(text,sid),at:new Date().toISOString(),cta:true});c.updatedAt=new Date().toISOString();}});pending.delete(cid);if(active===sid)renderConversation();},850);
  }
  function tripForm(prefill={}){draftDetails={...draftDetails,...prefill};const ownSection=active==='inspiration'?'national':active;modal('Hagamos espacio para ese viaje.',`<p class="modal-copy">Cuéntanos lo esencial para preparar tu solicitud. ${window.TT_REMOTE?.enabled?'Se guardará como solicitud de la agencia; la reserva se confirma en el chat.':'En esta demostración se guardará en este navegador.'}</p><form id="tripForm" class="modal-form"><div class="form-grid"><label class="full">Destino o plan que tienes en mente<input name="destination" required maxlength="120" placeholder="Ej. Cartagena, una escapada en pareja…" value="${esc(draftDetails.destination||'')}"></label><label>Tipo de viaje<select name="section">${sections.filter(s=>s.id!=='inspiration').map(s=>`<option value="${s.id}" ${s.id===(draftDetails.section||ownSection)?'selected':''}>${s.title}</option>`).join('')}</select></label><label>Fecha de salida<input name="date" type="date" min="${TT.today()}" value="${esc(draftDetails.date||'')}"></label><label>¿Cuántas personas?<input name="travelers" type="number" min="1" max="50" value="${esc(draftDetails.travelers||2)}" required></label><label>Ciudad de salida<input name="origin" maxlength="100" placeholder="¿Desde dónde viajas?" value="${esc(draftDetails.origin||'')}"></label><label class="full">Tu nombre<input name="name" autocomplete="name" required maxlength="100" placeholder="¿Cómo te llamas?" value="${esc(draftDetails.name||'')}"></label><label>Correo electrónico<input name="email" type="email" autocomplete="email" required maxlength="150" placeholder="tucorreo@ejemplo.com" value="${esc(draftDetails.email||'')}"></label><label>Teléfono <span class="optional">(opcional)</span><input name="phone" type="tel" autocomplete="tel" maxlength="25" placeholder="Número de contacto" value="${esc(draftDetails.phone||'')}"></label><label class="full">Algo más que debamos saber<textarea name="notes" maxlength="1500" placeholder="Presupuesto, hotel, ocasión especial…">${esc(draftDetails.notes||'')}</textarea></label></div><p class="form-note">${window.TT_REMOTE?.enabled?'La solicitud se enviará a la agencia. No genera un cobro ni confirma una reserva.':'Esta solicitud es de demostración; no genera una reserva, un cobro ni un envío a la agencia.'}</p><div class="modal-actions"><button class="secondary" type="button" data-close-modal>Volver</button><button class="primary" type="submit">Guardar mi solicitud ${icon('arrow-right')}</button></div></form>`,'TU PRÓXIMA AVENTURA');
    $('#tripForm').addEventListener('submit',e=>{e.preventDefault();const form=e.currentTarget;if(!form.reportValidity())return;const values=Object.fromEntries(new FormData(form));if(!values.name.trim()||!values.destination.trim()){toast('Escribe tu nombre y el destino para continuar.','info');return;}const session=ensureSession();const requestId='TT-'+TT.id('').replace(/-/g,'').slice(0,8).toUpperCase();update(data=>{data.requests.unshift({...values,name:values.name.trim(),destination:values.destination.trim(),travelers:Number(values.travelers),id:requestId,status:'Nueva',sessionId:session.id,createdAt:new Date().toISOString()});const prospects=data.prospects||(data.prospects=[]);const prospect=prospects.find(c=>c.email.toLowerCase()===values.email.toLowerCase());if(!prospect)prospects.push({id:TT.id('prospect'),name:values.name.trim(),email:values.email,phone:values.phone,city:values.origin||'',status:'Nuevo',sessionId:session.id});threads.forEach(cid=>{const c=data.conversations.find(c=>c.id===cid);if(c)c.name=values.name.trim();});});interactions.set(active,'submitted');draftDetails={};renderConversation();modal('Tu idea ya tiene un comienzo.',`<div class="modal-success"><span class="success-symbol">${icon('check')}</span><h3>Solicitud guardada</h3><p>Tu plan para <strong>${esc(values.destination)}</strong> ${window.TT_REMOTE?.enabled?'quedó en tus solicitudes y se sincronizará con la agencia.':'ya está en tus solicitudes de demostración.'}</p><div class="request-reference">${requestId}</div><p>${window.TT_REMOTE?.enabled?'Esto registra una solicitud, no una reserva confirmada. Puedes revisar su estado de sincronización.':'No se ha realizado una reserva ni se ha enviado información a la agencia.'}</p><button class="primary" data-action="my-requests">Ver mis solicitudes ${icon('arrow-right')}</button></div>`);});
  }
  function showRequests(){const requests=myRequests();modal('Tus próximas historias.',requests.length?`<p class="modal-copy">Aquí puedes consultar los datos de cada viaje y el estado de tu solicitud.</p><div class="request-list">${requests.map(r=>`<article class="request-card"><div class="request-card-top"><h3>${esc(r.destination)}</h3>${TT.badge(r.status)}</div><p>${icon('calendar')} ${TT.date(r.date)} · ${r.travelers} viajero${r.travelers===1?'':'s'}</p><p>${esc(r.notes||'Sin notas adicionales.')}</p><small>${esc(r.id)} · ${section(r.section).title}</small></article>`).join('')}</div><p class="request-local-note">La agencia confirma las reservas y verifica los pagos por separado.</p>`:`<div class="empty-state">${icon('bag')}<h3>Aún no hay un viaje en tu lista.</h3><p>El primer paso es soñar un destino.<br>El siguiente, contárnoslo.</p><button class="primary" data-action="trip-brief">Preparar mi primer viaje ${icon('arrow-right')}</button></div>`,'TUS SOLICITUDES');}
  const actions={
    'trip-brief':()=>tripForm(), 'my-requests':showRequests,
    advisor:()=>tripForm({notes:'Me gustaría hablar con un asesor de la agencia.'}),
    how:()=>modal('Así empieza tu próximo viaje.',`<p class="modal-copy">De una idea a un plan, con alguien que te acompaña.</p><div class="help-steps"><div class="help-step"><span>01</span><div><strong>Elige qué quieres descubrir</strong><p>Selecciona viajes nacionales, internacionales, vuelos o una escapada en el menú.</p></div></div><div class="help-step"><span>02</span><div><strong>Cuéntaselo a Tropi</strong><p>Cada sección tiene su propia conversación. Puedes cambiar de plan y retomar tus ideas.</p></div></div><div class="help-step"><span>03</span><div><strong>Dale forma a tu solicitud</strong><p>Agrega tu destino, fechas y viajeros para guardar una solicitud de demostración.</p></div></div></div><div class="info-card"><strong>Una experiencia para explorar</strong><p>Por ahora, Tropi muestra respuestas de ejemplo. No se consultan disponibilidad ni precios en tiempo real y no se realizan reservas.</p></div>`),
    help:()=>modal('Aquí te acompañamos.',`<p class="modal-copy">Usa el menú para elegir un tipo de viaje. Cuéntale a Tropi tu idea o presiona el botón + junto al mensaje para agregar los detalles de tu plan.</p><div class="help-steps"><div class="help-step"><span>${icon('chat')}</span><div><strong>Una conversación para cada plan</strong><p>Cuando cambias de sección, Tropi mantiene el contexto de ese tipo de viaje. El historial anterior queda guardado.</p></div></div><div class="help-step"><span>${icon('headphones')}</span><div><strong>¿Prefieres atención de una persona?</strong><p>Deja una solicitud de demostración con los detalles de la ayuda que necesitas.</p></div></div></div><button class="primary" data-action="advisor">Preparar una solicitud ${icon('arrow-right')}</button>`),
    'demo-info':()=>modal('Una primera mirada a tu próximo viaje.',`<p class="modal-copy">Estás explorando la interfaz de Turismo Tropical. Tropi responde con ejemplos preparados para cada sección; todavía no está conectado a un servicio de inteligencia artificial.</p><p class="modal-copy">Los destinos y planes son ilustrativos. Las conversaciones y solicitudes se guardan solo en este navegador y no se envían a la agencia. No se realizan reservas, pagos ni consultas de disponibilidad.</p><button class="primary" data-close-modal>Seguir explorando ${icon('compass')}</button>`),
    privacy:()=>modal('Tu privacidad, desde el primer paso.',`<p class="modal-copy">Esta es una demostración local. Las conversaciones, los datos que escribas y las solicitudes se guardan en el almacenamiento de este navegador para que puedas explorar la interfaz.</p><p class="modal-copy">No hay un servidor de reservas conectado y esta interfaz no envía tus mensajes ni tus formularios a la agencia. Las fotografías y fuentes del sitio están incluidas en el proyecto.</p><p class="modal-copy">Usa datos de ejemplo. Puedes eliminar tus datos de prueba de este dispositivo con el botón de abajo. Al publicar el servicio se incorporará la política de tratamiento de datos de la agencia.</p><button class="secondary" id="clearMyData">${icon('trash')} Eliminar mis datos de prueba</button>`)
  };
  const localPrivacy=actions.privacy,localHow=actions.how;
  actions.privacy=()=>{if(!window.TT_REMOTE?.enabled)return localPrivacy();modal('Tu privacidad, desde el primer paso.','<p class="modal-copy">Los mensajes se envían al asistente de Turismo Tropical y se guardan para atender tu solicitud. Antes de asociar tus datos de contacto a una reserva, Tropi solicita tu autorización.</p><p class="modal-copy">Las consultas al modelo omiten los datos de contacto identificados. No compartas tarjetas, claves bancarias ni documentos innecesarios en el chat. Para revisar o solicitar la eliminación de tus datos, contacta al equipo de la agencia.</p>');};
  actions.how=()=>{if(!window.TT_REMOTE?.enabled)return localHow();modal('De una idea a tu próximo viaje.','<p class="modal-copy">Elige una sección y cuéntale a Tropi tus preferencias, origen, viajeros y presupuesto. Puedes conversar para comparar ideas sin repetir los datos que ya diste.</p><p class="modal-copy">Cuando quieras cotizar, revisaremos salidas publicadas y sus condiciones. Una reserva requiere cupos y tu aceptación del resumen; los pagos y la emisión se gestionan por separado.</p>');};
  document.addEventListener('click',e=>{const action=e.target.closest('[data-action]')?.dataset.action;if(action&&actions[action])actions[action]();const sec=e.target.closest('[data-section]')?.dataset.section;if(sec)changeSection(sec);const prompt=e.target.closest('[data-prompt]')?.dataset.prompt;if(prompt){if(active==='bookings'&&prompt==='Consultar mis solicitudes')showRequests();else send(prompt,'suggestion');}const did=e.target.closest('[data-destination]')?.dataset.destination;if(did){const d=read().destinations.find(x=>x.id===did);if(d){const target=d.section;if(active!==target)changeSection(target);draftDetails={destination:d.name,section:target};send(`Me gustaría conocer ${d.name}. ¿Me ayudas a planear el viaje?`,'destination');}}if(e.target.closest('#clearMyData'))TT.confirm('Eliminar tus datos de prueba','Se eliminarán tus conversaciones y solicitudes de este navegador. Los datos de ejemplo de la agencia se conservarán.',()=>{const sid=read().clientSession?.id;update(d=>{const emails=d.requests.filter(r=>r.sessionId===sid).map(r=>r.email);d.requests=d.requests.filter(r=>!sid||r.sessionId!==sid);d.conversations=d.conversations.filter(c=>!sid||c.sessionId!==sid);d.customers=d.customers.filter(c=>!emails.includes(c.email)||d.requests.some(r=>r.email===c.email));delete d.clientSession;});renderConversation();toast('Tus datos de prueba se eliminaron.');},'Eliminar datos');});
  $('#chatForm').addEventListener('submit',e=>{e.preventDefault();send($('#chatInput').value);});
  $('#chatInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send(e.currentTarget.value);}});
  $('#chatInput').addEventListener('input',e=>{recordActivity();e.currentTarget.style.height='auto';e.currentTarget.style.height=Math.min(e.currentTarget.scrollHeight,110)+'px';});
  $('#newConversation').addEventListener('click',()=>{const conv=currentConversation();if(!conv?.messages.length){toast('Todo listo para empezar una nueva historia.');$('#chatInput').focus();return;}if(pending.has(conv.id)){toast('Espera a que termine la respuesta antes de empezar otra conversación.','info');return;}TT.confirm('¿Empezamos una nueva historia?',`Abriremos una conversación nueva en «${section(active).title}». La conversación anterior seguirá en el panel de la agencia.`,()=>{threads.delete(active);completed.delete(conv.id);interactions.delete(active);draftDetails={};renderConversation();$('#chatInput').focus();},'Nueva conversación');});
  $('#openSidebar').onclick=()=>sidebar(true);$('#closeSidebar').onclick=()=>sidebar(false);$('#sidebarBackdrop').onclick=()=>sidebar(false);
  document.addEventListener('keydown',e=>{const side=$('#travelSidebar');if(e.key==='Escape'&&side.classList.contains('open'))sidebar(false);if(e.key==='Tab'&&side.classList.contains('open')){const focusable=[...side.querySelectorAll('button,a')];const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
  window.addEventListener('pageshow', expireChat);
  document.addEventListener('visibilitychange', expireChat);
  window.addEventListener('tt:booking-confirmed', ({detail}) => finishBooking(detail));
  window.addEventListener('hashchange',()=>{const target=location.hash.slice(1);if(sections.some(s=>s.id===target))changeSection(target);});
  window.addEventListener('tt:external-change',()=>{if(!availableSections().some(s=>s.id===active))active=availableSections()[0]?.id||'inspiration';renderSections();renderConversation();});
  window.addEventListener('tt:chat-complete',({detail})=>{
    const id = detail.conversation_id;
    pending.delete(id);
    notices.delete(id);
    streams.delete(id);
    previews.delete(id);
    // applyUpdates dispatches this event before the new record is visible.
    queueMicrotask(() => {
      expireChat();
      const next = followUps.get(id);
      if (next) {
        followUps.delete(id);
        if (currentConversation(next.section)?.id === id) enqueueTurn(next.section,id,next.text,next.interaction);
      }
      renderProgress(currentConversation());
    });
  });
  window.addEventListener('tt:chat-error',({detail})=>{
    const id = detail.conversation_id;
    if (!pending.has(id) || (detail.user_message_id && !isPendingTurn(detail))) return;
    pending.delete(id);
    streams.delete(id);
    previews.delete(id);
    const next = followUps.get(id);
    if (next) {
      followUps.delete(id);
      notices.set(id,'No se pudo enviar el siguiente mensaje: ' + next.text);
    } else notices.set(id,detail.message || 'No pudimos terminar la respuesta. Puedes volver a escribirnos.');
    renderConversation();
  });
  function showWaitingStatus(detail) {
    const id=detail?.conversation_id;
    if(!id||!pending.has(id))return;
    notices.set(id,detail.message||'Tropi sigue atendiendo tu mensaje. No hace falta enviarlo de nuevo; la respuesta aparecerá aquí.');
    renderProgress(currentConversation());
  }
  window.addEventListener('tt:chat-waiting',({detail})=>showWaitingStatus(detail));
  window.addEventListener('tt:gateway-events',({detail})=>{
    for (const event of detail || []) {
      if (event.type === 'chat.waiting') showWaitingStatus(event.detail);
      if (event.type === 'booking.confirmed') finishBooking(event.detail);
    }
  });
  window.addEventListener('resize',()=>{if(innerWidth>760&&$('#travelSidebar').classList.contains('open'))sidebar(false);});
  // Integration seam: call this when wiring the workflow, with no other section's history.
  window.TurismoTropicalChat={getContext(){const conv=currentConversation();return {source:'turismo-tropical-web',session_id:read().clientSession?.id||null,conversation_id:conv?.id||null,section:active,section_label:section(active).title,messages:(conv?.messages||[]).map(({role,text,at})=>({role,content:text,timestamp:at})),context:read().contexts?.[active]?.instructions||''};}};
  if(!availableSections().some(s=>s.id===active))active=availableSections()[0]?.id||'inspiration';
  renderSections();renderConversation();
})();
