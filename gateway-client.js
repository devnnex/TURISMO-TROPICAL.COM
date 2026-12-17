/* Same-origin authenticated gateway bootstrap. No server keys enter the browser. */
(() => {
 'use strict';let events=null,current=null;const admin=document.body.classList.contains('admin-page');
 const api=window.TT_API_ORIGIN||'', credentials=api?'include':'same-origin';
 const explicitDemo=location.protocol==='file:'||new URLSearchParams(location.search).get('demo')==='1';
 function connection(state,message){window.TT_REMOTE.state=state;document.documentElement.dataset.connection=state;const caption=document.querySelector('.composer-caption>button');if(caption)caption.textContent=message;window.dispatchEvent(new CustomEvent('tt:connection-state',{detail:{state,message}}));}
 const scopeKey=admin?'tt:admin-scope':'tt:remote-scope';
 const endpoint=path=>api+path+(admin?(path.includes('?')?'&':'?')+'panel=1':'');
 const tokenKey='tt:app-session:'+(admin?'panel':'traveler');
 const tokenStore=admin?sessionStorage:localStorage;
 let appSession=api?tokenStore.getItem(tokenKey)||'':'';
 function remember(value){
  appSession=value||'';
  if(value)tokenStore.setItem(tokenKey,value);else tokenStore.removeItem(tokenKey);
  TT.sync.setSessionToken(appSession);
 }
 const sessionHeaders=()=>appSession?{Authorization:'Bearer '+appSession}:{};
 function clearScope(){
  const prefix=admin?'turismo-tropical:admin-outbox:v1:':'turismo-tropical:outbox:v1:';
  for(const key of Object.keys(localStorage))if(key.startsWith(prefix))localStorage.removeItem(key);
  localStorage.removeItem(admin?'turismo-tropical:admin-remote-cursor:v1':'turismo-tropical:remote-cursor:v1');
  localStorage.removeItem(scopeKey);
 }
 async function request(url,payload,timeout=12000){const response=await fetch(endpoint(url),{method:payload?'POST':'GET',credentials,headers:{...sessionHeaders(),...(payload?{'Content-Type':'application/json'}:{})},body:payload?JSON.stringify(payload):undefined,cache:'no-store',signal:AbortSignal.timeout(timeout)});const result=await response.json();if(!response.ok||!result.ok)throw Object.assign(new Error(result.error?.message||'No fue posible conectar con la agencia.'),{code:result.error?.code});return result.data;}
 function applyBrand(brand){
  if(!brand||JSON.stringify(TT.read().brand)===JSON.stringify(brand))return;
  TT.update(data=>{data.brand=brand;},{remote:true});
  TT.applyBrand();
 }
 function displayEvent(type,detail) {
  if(type==='brand.updated')applyBrand(detail.brand);
  if (type === 'update') TT.sync.applyUpdates(detail.updates || []);
  if (type === 'chat.delta') window.dispatchEvent(new CustomEvent('tt:chat-delta',{detail}));
  if (type === 'chat.preview') window.dispatchEvent(new CustomEvent('tt:chat-preview',{detail}));
  if (type === 'chat.failed') window.dispatchEvent(new CustomEvent('tt:chat-error',{detail}));
  if (!detail?.committed || detail.source !== 'backend') return;
  if (type === 'booking.confirmed' && detail.booking?.status === 'confirmed')
   window.dispatchEvent(new CustomEvent('tt:booking-confirmed',{detail}));
  if (type === 'request.created' && admin && current?.role === 'admin')
   window.dispatchEvent(new CustomEvent('tt:request-created',{detail}));
  if (type === 'booking.change_requested' && admin && current?.role === 'admin')
   window.dispatchEvent(new CustomEvent('tt:booking-change-requested',{detail}));
 }
 function streamWithSession(){
  const abort=new AbortController();
  async function receive(){
   try{
    const response=await fetch(endpoint('/api/events'),{headers:sessionHeaders(),credentials,signal:abort.signal,cache:'no-store'});
    if(!response.ok)throw Error();
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let pending='';
    while(!abort.signal.aborted){
     const {done,value}=await reader.read();if(done)break;
     pending+=decoder.decode(value,{stream:true});
     let split;
     while((split=pending.indexOf('\n\n'))>=0){
      const block=pending.slice(0,split);pending=pending.slice(split+2);
      const type=block.match(/^event: (.+)$/m)?.[1],data=block.match(/^data: (.+)$/m)?.[1];
      if(type&&data)displayEvent(type,JSON.parse(data));
     }
    }
   }catch{}
   if(!abort.signal.aborted){TT.sync.pollNow();setTimeout(()=>{if(!abort.signal.aborted)receive();},1800);}
  }
  receive();return {close:()=>abort.abort()};
 }
 function live() {
  events?.close();
  if(appSession){events=streamWithSession();return;}
  if (!window.EventSource || location.hostname.endsWith('.trycloudflare.com')) return;
  events = new EventSource(endpoint('/api/events'),{withCredentials:true});
  for (const type of ['update','brand.updated','chat.delta','chat.preview','chat.failed','booking.confirmed','request.created','booking.change_requested']) {
   events.addEventListener(type,event=>{
    try { displayEvent(type,JSON.parse(event.data)); }
    catch { TT.sync.pollNow(); }
   });
  }
 }
 function applySession(data){
  if(data.appSession)remember(data.appSession);
  current=data;
  const oldScope=localStorage.getItem(scopeKey);
  if(oldScope!==data.session_scope){TT.sync.configure({enabled:false});clearScope();const value=TT.seed();for(const name of ['prospects','requests','customers','conversations','bookings','team'])value[name]=[];delete value.clientSession;TT.write(value);localStorage.setItem(scopeKey,data.session_scope);}
  TT.sync.applyUpdates(data.updates||[]);
  applyBrand(data.brand);
  if(!admin){TT.update(value=>{value.clientSession=value.clientSession||{id:'cloud-'+data.session_scope,threads:{}};for(const r of value.conversations||[])if(r.section)value.clientSession.threads[r.section]=r.id;},{remote:true});window.dispatchEvent(new CustomEvent('tt:external-change'));}
  TT.sync.configure({enabled:true,credentials,workflowUrl:new URL(endpoint('/api/gateway'),location.href).href,pollIntervalMs:admin?5000:15000,requestTimeoutMs:40000});live();connection('connected','Conectado con Tropi IA');
  if(admin){window.TTAccount?.setSetup?.(data.ownerSetup);window.TTAdmin?.setAuth(data.role==='admin'&&!window.TTAccount?.resetting);if(data.role==='admin'){window.TTAdmin?.refresh();window.TTNotifications?.configure({gatewayUrl:endpoint('/api/gateway'),getHeaders:sessionHeaders,vapidPublicKey:data.vapidPublicKey,credentials});}}
 }
 window.TT_REMOTE={enabled:false,state:explicitDemo?'demo':'connecting',get role(){return current?.role||'client';},sessionHeaders,get recoveryEmail(){return current?.recoveryEmail||'';},async saveRecovery(fields){const data=await request('/api/admin/recovery-email',fields);current.recoveryEmail=data.email;},async login(form){try{
  const fields=new FormData(form),accessKey='tt:admin-temporary-access';
  const data=await request('/api/admin/login',{username:fields.get('username'),password:fields.get('pin'),appSession:!!api,access:sessionStorage.getItem(accessKey)});
  if(data.resetToken){sessionStorage.removeItem(accessKey);sessionStorage.setItem('tt:admin-reset-token',data.resetToken);location.reload();return;}
  form.reset();remember(data.appSession);applySession({...current,...data,appSession:data.appSession,connected:true});document.getElementById('loginError').hidden=true;
 }catch(error){const el=document.getElementById('loginError');el.textContent=error.message;el.hidden=false;}},async logout(){await request('/api/admin/logout',{});remember('');events?.close();TT.sync.configure({enabled:false});window.TTAdmin?.setAuth(false);clearScope();localStorage.removeItem('turismo-tropical:admin:v1');location.reload();}};
 window.TT_REMOTE.afterPasswordChange=()=>{
   remember('');
   events?.close();
   TT.sync.configure({enabled:false});
   current=null;
   window.TTAdmin?.setAuth(false);
 };
 window.TT_REMOTE.readCatalog=(refresh=false)=>request('/api/admin/catalog'+(refresh?'?actualizar=1':''),null,45000);
 window.TT_REMOTE.saveCatalog=fields=>request('/api/admin/catalog',fields,45000);
 window.TT_REMOTE.archiveTrip=async({collection,id,bookingId,requestId})=>{
  const result=await request('/api/gateway',{protocol:'tt-gateway-v1',action:'sync.push',request_id:requestId,
   payload:{intent:{type:'record.archive',collection,id,booking_id:bookingId}}},45000);
  TT.sync.applyUpdates(result.updates);
 };
 window.TT_REMOTE.saveBrand=async(fields)=>{
  const {brand}=await request('/api/admin/brand',fields);
  applyBrand(brand);
  return brand;
 };
 window.addEventListener('tt:gateway-events',e=>{for(const item of e.detail||[])displayEvent(item.type,item.detail);});
 window.addEventListener('tt:open-booking',event=>{if(!admin||current?.role!=='admin')return;const b=(TT.read().bookings||[]).find(r=>r.id===event.detail?.booking_id);if(!b){TT.toast('El detalle aún se está sincronizando. Inténtalo en unos segundos.','info');return;}const esc=TT.esc;const total=new Intl.NumberFormat('es-CO',{style:'currency',currency:b.currency||'COP'}).format(Number(b.total_minor||0)/100);const request=event.detail?.changeRequest;const contact=(TT.read().customers||[]).find(c=>c.id===b.customer_id);const labels={cancel:'cancelar',reschedule:'reprogramar',modify:'modificar'};const followup=request?`<section class="info-card"><strong>El cliente solicita ${esc(labels[request.action]||'modificar')} esta reserva</strong><p>Referencia ${esc(request.reference||b.reference||b.id)}. La solicitud está pendiente: no se ha aplicado ningún cambio. Ponte en contacto con el cliente.</p>${contact?`<p><strong>${esc(contact.name||'Cliente')}</strong><br>${esc(contact.email||'Sin correo')} · ${esc(contact.phone||'Sin teléfono')}</p>`:''}</section>`:'';TT.modal('Reserva '+TT.reference(b),`${followup}<dl class="details-grid"><div><dt>Destino</dt><dd>${esc(b.destination||'Por revisar')}</dd></div><div><dt>Estado</dt><dd>${esc(b.status==='confirmed'?'Confirmada internamente':b.status)}</dd></div><div><dt>Salida</dt><dd>${esc(b.departure_date||'')} · ${esc(b.origin||'')}</dd></div><div><dt>Viajeros</dt><dd>${esc(b.travelers||'')}</dd></div><div><dt>Total</dt><dd>${esc(total)}</dd></div><div><dt>Referencia</dt><dd>${esc(TT.reference(b))}</dd></div></dl><p class="form-note">El pago y la emisión con proveedores se gestionan por separado.</p><div class="modal-actions"><button class="text-link" type="button" data-archive-collection="bookings" data-archive-id="${esc(b.id)}">${TT.icon('trash')} Retirar reserva</button></div>`);});
 if(admin&&!explicitDemo) {
   window.TTAccount?.init(request);
   document.querySelector('.demo-login').hidden=true;
 }
 if(explicitDemo){connection('demo','Demostración de interfaz');return;}
 connection('connecting','Conectando con Tropi…');
 let pendingSession;
 function reconnect(){if(pendingSession)return pendingSession;
 pendingSession=request('/api/session').then(async data=>{
  if(!data.connected){if(data.demo===true){if(admin)document.querySelector('.demo-login').hidden=false;connection('demo','Demostración de interfaz');return;}connection('offline','El asistente no está conectado · Reintentar');return;}
  if(api&&!data.appSession&&!appSession)await request('/api/session/check');
  if(appSession)TT.sync.setSessionToken(appSession);
  window.TT_REMOTE.enabled=true;
  if(admin){const demo=document.querySelector('.demo-login');if(demo)demo.hidden=true;const pin=document.getElementById('pinInput');if(pin){pin.removeAttribute('maxlength');pin.inputMode='text';pin.placeholder='Tu contraseña de la agencia';const label=pin.closest('label');if(label?.firstChild?.nodeType===Node.TEXT_NODE)label.firstChild.textContent='Contraseña';}const intro=document.querySelector('.login-card>p');if(intro)intro.textContent='Ingresa con el usuario y la contraseña de tu agencia.';const workspace=document.querySelector('.workspace-label>span:last-child');if(workspace)workspace.textContent='EN LÍNEA';const status=document.querySelector('.demo-status');if(status)status.textContent='Conectado con la agencia';const footer=document.querySelector('.admin-footer>span:last-child');if(footer)footer.textContent='Reservas verificadas y sincronización en tiempo real.';}
  applySession(data);
 }).catch(()=>connection('offline',location.hostname.endsWith('.github.io')?'Reconectar con Tropi':'Tropi no está disponible · Reintentar')).finally(()=>{pendingSession=null;});return pendingSession;}
 window.TT_REMOTE.reconnect=reconnect;reconnect();
 window.addEventListener('online',()=>{if(window.TT_REMOTE.state==='offline')reconnect();});
 document.addEventListener('click',event=>{if(!event.target.closest('[data-action="demo-info"]')||window.TT_REMOTE.state==='demo')return;event.preventDefault();event.stopImmediatePropagation();if(window.TT_REMOTE.state==='offline'){TT.modal('Reconectemos tu conversación','<p class="modal-copy">El asistente no está disponible en este momento. Tu borrador sigue aquí; no se enviará una respuesta de ejemplo.</p><button class="primary" id="retryAssistantConnection">Reintentar conexión</button>');document.getElementById('retryAssistantConnection').onclick=()=>{document.getElementById('appModal').close();reconnect();};}else TT.modal('Tropi está conectado','<p class="modal-copy">Tu conversación llega al asistente de Turismo Tropical. Los datos del viaje se conservan en esta sección para que no tengas que repetirlos.</p><p class="modal-copy">Las opciones se consultan antes de cotizar y una reserva requiere tu aceptación.</p>');},true);
})();
