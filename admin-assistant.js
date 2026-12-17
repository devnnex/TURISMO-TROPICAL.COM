/* Reviewed knowledge: authenticated owners publish answers, never model-written facts. */
(() => {
 'use strict';
 window.renderConnectedAssistant=async()=>{
  const container=document.getElementById('adminContent');const esc=TT.esc;
  container.innerHTML=`<div class="page-heading"><div><span class="eyebrow">TROPI · TU ASESOR DE VIAJES</span><h1>Conocimiento que acompaña.</h1><p>El chat conserva el contexto de cada sección y consulta precios y cupos antes de reservar.</p></div></div><div class="integration-status">${TT.icon('shield-check')}<div><strong>Conectado con n8n y la agencia</strong><p>Las reservas requieren una oferta vigente, aceptación del viajero y confirmación del backend. El pago se verifica por separado.</p></div></div><div class="settings-grid"><section class="panel"><div class="panel-heading"><div><h2>Una respuesta revisada</h2><p>Enseña a Tropi con información que tu equipo haya comprobado.</p></div></div><form id="knowledgeForm" class="settings-form"><label>Sección<select name="section">${TT.sections.map(s=>`<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></label><label>Pregunta del viajero<input name="question" required maxlength="300" placeholder="¿Cómo me ayudan a elegir mi viaje?"></label><label>Respuesta aprobada<textarea name="answer" required maxlength="2000" rows="6" placeholder="Te acompañamos según tus preferencias y revisamos las salidas publicadas."></textarea></label><p class="form-note">Publica orientación general sin datos personales, cifras, tarifas, cupos o promesas de reserva. La aprobación dura noventa días y no cambia los precios del catálogo.</p><p id="knowledgeError" class="form-error" role="alert" hidden></p><button class="primary" type="submit">${TT.icon('check')} Aprobar y publicar respuesta</button></form></section><section class="panel"><div class="panel-heading"><div><h2>Respuestas aprobadas</h2><p>Solo se utilizan mientras sigan vigentes.</p></div></div><div id="knowledgeList"><p class="modal-copy">Consultando conocimiento…</p></div><div class="info-card"><strong>Mejora con revisión humana</strong><p>El equipo puede ampliar esta base conforme atiende nuevos casos. Cambiar el modelo conserva estas reglas y validaciones; este proceso no entrena sus pesos.</p></div></section></div>`;
  const operations=document.createElement('section');
  operations.className='panel';
  operations.innerHTML=`<form class="settings-form" id="adminAssistantForm"><div class="panel-heading"><div><h2>Asistente de la agencia</h2><p>Consulta reservas, clientes, paquetes y tarifas. Revisa cada cambio antes de guardarlo.</p></div></div><label>¿Qué quieres gestionar?<textarea name="message" rows="3" required maxlength="1700" placeholder="Ej. Busca la salida S001 o cambia la tarifa S001-ADULTO a 950.000 COP"></textarea></label><button class="primary" type="submit">${TT.icon('sparkles')} Consultar al asistente</button><div id="adminAssistantAnswer" aria-live="polite"></div></form>`;
  container.querySelector('.settings-grid').before(operations);
  const form=operations.querySelector('form'),answer=operations.querySelector('#adminAssistantAnswer'),send=form.querySelector('button');
  async function assistant(fields){
   const response=await fetch((window.TT_API_ORIGIN||'')+'/api/admin/assistant?panel=1',{
    method:'POST',credentials:'include',headers:{...TT_REMOTE.sessionHeaders(),'Content-Type':'application/json'},
    body:JSON.stringify(fields),cache:'no-store',signal:AbortSignal.timeout(50000)});
   const result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error?.message||'No fue posible completar la solicitud.');
   return result.data;
  }
  form.onsubmit=async event=>{
   event.preventDefault();
   send.disabled=true;answer.textContent='Tropi está consultando el sistema…';
   try{
    const data=await assistant({message:form.elements.message.value});
    answer.innerHTML='<p>'+esc(data.message)+'</p>';
    if(data.records?.length){
     answer.insertAdjacentHTML('beforeend','<div>'+data.records.map(row=>`<details class="info-card"><summary>${esc(row.name||TT.reference(row))}</summary><dl>${Object.entries(row).filter(([key,value])=>value!==''&&!key.endsWith('_json')).map(([key,value])=>`<dt>${esc(key)}</dt><dd>${esc(String(value))}</dd>`).join('')}</dl></details>`).join('')+'</div>');
    }
    if(data.proposal){
     const plan=data.proposal;
     answer.insertAdjacentHTML('beforeend',`<div class="info-card"><strong>${esc(TT.reference({id:plan.record_id},'REG'))}</strong><p>${esc(plan.action)}</p><ul>${plan.fields.map(item=>`<li>${esc(item.field)} · ${esc(item.before??'Sin valor')} → ${esc(item.after)}</li>`).join('')}</ul><button class="primary" type="button">Aplicar cambio</button></div>`);
     const approve=answer.querySelector('button');
     approve.onclick=async()=>{
      approve.disabled=true;send.disabled=true;
      try{answer.textContent=(await assistant({proposal_id:plan.id})).message;}
      catch(error){answer.textContent=error.message;}
      finally{send.disabled=false;}
     };
    }
   }catch(error){answer.textContent=error.message;}
   finally{send.disabled=false;}
  };
  const list=document.getElementById('knowledgeList');
  async function load(){const response=await fetch((window.TT_API_ORIGIN||'')+'/api/admin/knowledge?panel=1',{headers:TT_REMOTE.sessionHeaders(),credentials:'include',cache:'no-store'});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error?.message||'No fue posible consultar las respuestas.');if(!list.isConnected)return;list.innerHTML=result.data.records.length?result.data.records.map(r=>`<article class="info-card"><strong>${esc(r.question)}</strong><p>${esc(r.answer)}</p><small>${esc(TT.section(r.section).title)} · Vigente hasta ${esc(TT.date(r.expires_at))}</small></article>`).join(''):'<p class="modal-copy">Todavía no hay respuestas aprobadas. Puedes publicar la primera.</p>';}
  document.getElementById('knowledgeForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button'),error=document.getElementById('knowledgeError');button.disabled=true;error.hidden=true;try{const response=await fetch((window.TT_API_ORIGIN||'')+'/api/admin/knowledge?panel=1',{method:'POST',credentials:'include',headers:{...TT_REMOTE.sessionHeaders(),'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error?.message||'No fue posible publicar.');form.reset();await load();TT.toast('Respuesta aprobada y disponible para Tropi.');}catch(e){error.textContent=e.message;error.hidden=false;}finally{button.disabled=false;}};
  try{await load();}catch(e){if(list.isConnected)list.textContent=e.message;}
 };
})();
