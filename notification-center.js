/* Owner-facing inbox and explicit notification controls.
   Only committed backend events are accepted. This is not an authentication layer. */
(() => {
  'use strict';
  if (!document.body.classList.contains('admin-page')) return;
  const defaults = { gatewayUrl: '', vapidPublicKey: '', credentials: 'same-origin', getHeaders: null };
  let config = { ...defaults, ...window.TT_NOTIFICATION_CONFIG },
    preferences = { enabled: false, explicit: false },
    records = [],
    ready = false,
    registration = null,
    pushRegistered = false,
    busy = false,
    sessionToken = '',
    lastError = '',
    permission = readPermission();
  const fallbackInbox = new Map();
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('tt-owner-notifications') : null;
  const state = {};
  let audio=null;
  let audioUntil=0;
  let audioMuted=false;
  try{audioMuted=localStorage.getItem('tt:office-audio')==='muted';}catch{}
  function enableSound(){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    try{
      audio||=new Audio();
      if(audio.state==='suspended')audio.resume().catch(()=>{});
    }catch{}
  }
  function playBookingSound(message){
    if(audio?.state!=='running')return;
    const start=Math.max(audio.currentTime,audioUntil);
    audioUntil=start+2.8;
    [0,1.12,2.24].forEach(offset=>{
      [523.25,659.25,783.99].forEach((frequency,index)=>{
        const at=start+offset+index*0.11,tone=audio.createOscillator(),volume=audio.createGain();
        tone.type='sine';
        tone.frequency.setValueAtTime(frequency,at);
        volume.gain.setValueAtTime(0.001,at);
        volume.gain.exponentialRampToValueAtTime(offset===0?0.25:0.15,at+0.02);
        volume.gain.exponentialRampToValueAtTime(0.001,at+0.19);
        tone.connect(volume);volume.connect(audio.destination);
        tone.start(at);tone.stop(at+0.20);
        tone.onended=()=>{tone.disconnect();volume.disconnect();};
      });
    });
    if(!message||!window.SpeechSynthesisUtterance||!window.speechSynthesis)return;
    try{
      const voices=speechSynthesis.getVoices?.()||[];
      const voice=voices.find(v=>v.lang.toLowerCase()==='es-co')||voices.find(v=>/^es[-_](mx|us|419)$/i.test(v.lang))||
        voices.find(v=>/^es\b/i.test(v.lang));
      const spoken=new SpeechSynthesisUtterance(message);
      if(voice)spoken.voice=voice;
      spoken.lang=voice?.lang||'es-CO';spoken.volume=1;spoken.rate=0.94;
      speechSynthesis.speak(spoken);
    }catch{}
  }
  document.addEventListener('click',enableSound,{capture:true,passive:true});
  document.addEventListener('keydown',enableSound,{capture:true,passive:true});
  const icon = (name) => window.TT?.icon?.(name) || '';
  const escape = (value) =>
    window.TT?.esc?.(value) ||
    String(value ?? '').replace(
      /[&<>"']/g,
      (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
    );
  const toast = (text, type = 'info') => window.TT?.toast?.(text, type);
  function readPermission() {
    try {
      return 'Notification' in window ? Notification.permission : 'unsupported';
    } catch {
      return 'unsupported';
    }
  }
  function supported() {
    return window.isSecureContext && 'Notification' in window && 'serviceWorker' in navigator;
  }
  function db() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('turismo-tropical-notifications', 1);
      request.onupgradeneeded = () => {
        const store = request.result;
        if (!store.objectStoreNames.contains('events')) store.createObjectStore('events', { keyPath: 'key' });
        if (!store.objectStoreNames.contains('settings'))
          store.createObjectStore('settings', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function readSetting() {
    const store = await db();
    return new Promise((resolve, reject) => {
      const tx = store.transaction('settings', 'readonly'),
        request = tx.objectStore('settings').get('preferences');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => store.close();
    });
  }
  async function savePreferences() {
    const store = await db();
    return new Promise((resolve, reject) => {
      const tx = store.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ key: 'preferences', ...preferences });
      tx.oncomplete = () => {
        store.close();
        resolve();
      };
      tx.onerror = () => {
        store.close();
        reject(tx.error);
      };
    });
  }
  async function readInbox() {
    try {
      const store = await db();
      const values = await new Promise((resolve, reject) => {
        const tx = store.transaction('events', 'readonly'),
          request = tx.objectStore('events').getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => store.close();
      });
      for (const [key, value] of fallbackInbox) if (!values.some((v) => v.key === key)) values.push(value);
      records = values.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      records = [...fallbackInbox.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    renderBadge();
  }
  async function remember(notice) {
    try {
      const store = await db();
      return await new Promise((resolve, reject) => {
        let inserted = false;
        const tx = store.transaction('events', 'readwrite'),
          events = tx.objectStore('events'),
          request = events.get(notice.key);
        request.onsuccess = () => {
          if (!request.result) {
            events.put(notice);
            inserted = true;
          }
        };
        tx.oncomplete = () => {
          store.close();
          resolve(inserted);
        };
        tx.onerror = () => {
          store.close();
          reject(tx.error);
        };
      });
    } catch {
      if (fallbackInbox.has(notice.key)) return false;
      fallbackInbox.set(notice.key, notice);
      lastError =
        'Este navegador no permite conservar el historial de avisos. Los avisos del dispositivo pueden no estar disponibles.';
      return true;
    }
  }
  async function claimAudio(notice){
    if(!audio||audio.state!=='running'||audioMuted)return false;
    try{
      const connection=await db();
      return await new Promise((resolve,reject)=>{
        let claimed=false;
        const tx=connection.transaction('events','readwrite'),events=tx.objectStore('events'),request=events.get(notice.key);
        request.onsuccess=()=>{
          const existing=request.result||notice;
          if(!existing.audioPlayed){events.put({...existing,audioPlayed:true});claimed=true;}
        };
        tx.oncomplete=()=>{connection.close();resolve(claimed);};
        tx.onerror=()=>{connection.close();reject(tx.error);};
      });
    }catch{
      const existing=fallbackInbox.get(notice.key)||notice;
      if(existing.audioPlayed)return false;
      fallbackInbox.set(notice.key,{...existing,audioPlayed:true});
      return true;
    }
  }
  async function markRead() {
    try {
      const store = await db();
      await new Promise((resolve, reject) => {
        const tx = store.transaction('events', 'readwrite'),
          events = tx.objectStore('events');
        records.forEach((record) => {
          const request=events.get(record.key);
          request.onsuccess=()=>{if(request.result)events.put({...request.result,read:true});};
        });
        tx.oncomplete = () => {
          store.close();
          resolve();
        };
        tx.onerror = () => {
          store.close();
          reject(tx.error);
        };
      });
    } catch {}
    for (const [key, value] of fallbackInbox) fallbackInbox.set(key, { ...value, read: true });
    records = records.map((r) => ({ ...r, read: true }));
    renderBadge();
    channel?.postMessage({ type: 'refresh' });
  }
  function noticeFrom(detail) {
    if (detail?.request && detail.source === 'backend' && detail.committed === true) {
      const {id, destination, date} = detail.request;
      if (typeof id !== 'string' || !id || detail.request.version !== 1) return null;
      return {
        key: 'request.created:' + id, requestId:id, reference:window.TT?.reference?.(id)||id, version:1,
        destination:String(destination||''), departureDate:date, travelers:detail.request.travelers,
        createdAt:new Date().toISOString(), read:false, systemShown:false,
      };
    }
    const change=detail?.change_request;
    if (detail?.source==='backend' && detail?.committed===true && change &&
      typeof change.id==='string' && /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/.test(change.id) &&
      ['cancel','reschedule','modify'].includes(change.action) &&
      typeof change.conversation_id==='string' && typeof change.verified==='boolean' &&
      (!change.verified || typeof change.booking_id==='string' && !!change.booking_id)) {
      return {
        key:'booking.change_requested:'+change.id,changeRequestId:change.id,
        changeAction:change.action,bookingId:change.booking_id||'',conversationId:change.conversation_id,
        verified:change.verified,reference:String(change.reference||'').slice(0,100)||'Sin referencia',
        createdAt:new Date().toISOString(),read:false,systemShown:false,
      };
    }
    const b = detail?.booking;
    if (
      detail?.source !== 'backend' ||
      detail?.committed !== true ||
      !b ||
      b.status !== 'confirmed' ||
      typeof b.id !== 'string' ||
      !b.id ||
      !Number.isSafeInteger(Number(b.version)) ||
      Number(b.version) < 1
    )
      return null;
    return {
      key: `booking.confirmed:${b.id}:${Number(b.version)}`,
      bookingId: b.id,
      reference: String(b.reference || b.id).slice(0, 100),
      version: Number(b.version),
      destination: String(b.destination || '').slice(0, 160),
      departureDate:b.departure_date,
      travelers:b.travelers,
      createdAt: new Date().toISOString(),
      read: false,
      systemShown: false,
    };
  }
  async function receive(detail,fromDevice=false) {
    const notice = noticeFrom(detail);
    if (!notice) return { accepted: false };
    const inserted = await remember(notice);
    await readInbox();
    const changeLabels={cancel:'cancelar',reschedule:'reprogramar',modify:'modificar'};
    const title = notice.changeRequestId ? `Solicitud para ${changeLabels[notice.changeAction]||'modificar'} una reserva` : notice.requestId ? 'Nueva solicitud de viaje' : 'Nueva reserva confirmada';
    const age=Date.now()-Date.parse(detail.occurred_at||'');
    if(!document.getElementById('adminShell')?.hidden&&!notice.changeRequestId&&age>=-5000&&age<120000&&await claimAudio(notice)){
      const date=/^\d{4}-\d{2}-\d{2}$/.test(notice.departureDate||'')?new Date(notice.departureDate):null;
      const day=date&&Number.isFinite(+date)?' Salida el '+new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'long',timeZone:'UTC'}).format(date)+'.':'';
      const group=Number.isSafeInteger(Number(notice.travelers))&&notice.travelers>0?` ${notice.travelers} ${Number(notice.travelers)===1?'viajero':'viajeros'}.`:'';
      const reference=notice.bookingId?` Referencia ${notice.reference.split('-').join(' ')}.`:'';
      playBookingSound(`${title}.${notice.destination?' Destino '+notice.destination+'.':''}${day}${group}${reference} Los detalles están disponibles en el panel de la agencia.`);
    }
    if (!inserted) return { accepted: true, duplicate: true };
    const announcement = document.getElementById('notificationLiveAnnouncement');
    if (announcement) announcement.textContent = `${title}, referencia ${notice.reference}.`;
    if (!document.getElementById('adminShell')?.hidden)
      toast(`${title} · ${notice.reference}`, 'success');
    channel?.postMessage({ type: 'refresh' });
    if (!fromDevice&&preferences.enabled && readPermission() === 'granted') {
      const sw = await getRegistration();
      sw?.active?.postMessage({
        type: 'TT_SHOW_BOOKING_NOTIFICATION',
        request: notice.requestId ? {id:notice.requestId,version:1} : undefined,
        change_request: notice.changeRequestId ? {id:notice.changeRequestId,action:notice.changeAction,booking_id:notice.bookingId,reference:notice.reference==='Sin referencia'?'':notice.reference,conversation_id:notice.conversationId,verified:notice.verified} : undefined,
        booking: notice.requestId ? undefined : {
          id: notice.bookingId,
          reference: notice.reference,
          version: notice.version,
          status: 'confirmed',
          destination: notice.destination,
        },
        committed: true,
        source: 'backend',
      });
    }
    return { accepted: true, duplicate: false };
  }
  async function getRegistration() {
    if (registration) return registration;
    if (window.TTPWA?.ready) registration = await window.TTPWA.ready;
    else if ('serviceWorker' in navigator) registration = await navigator.serviceWorker.getRegistration();
    return registration;
  }
  function publicKeyBytes(value) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (char) =>
      char.charCodeAt(0),
    );
    if (bytes.length !== 65 || bytes[0] !== 4)
      throw new Error('La clave pública de notificaciones no es válida.');
    return bytes;
  }
  function deviceId() {
    const key = 'turismo-tropical:notification-device:v1';
    try {
      let value = localStorage.getItem(key);
      if (!value) {
        value = crypto.randomUUID();
        localStorage.setItem(key, value);
      }
      return value;
    } catch {
      return 'device-' + crypto.randomUUID();
    }
  }
  async function gateway(action, payload) {
    if (!config.gatewayUrl)
      throw new Error(
        'La recepción en segundo plano estará disponible al conectar las notificaciones de la agencia.',
      );
    const url = new URL(config.gatewayUrl, location.href);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
      throw new Error('Las notificaciones requieren una conexión segura.');
    const headers = {
      'Content-Type': 'application/json',
      ...(typeof config.getHeaders === 'function' ? config.getHeaders() : {}),
    };
    if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(url.href, {
        method: 'POST',
        credentials: config.credentials,
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          protocol: 'tt-gateway-v1',
          action,
          request_id: 'push-' + crypto.randomUUID(),
          payload: { ...payload, device_id: deviceId() },
        }),
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true)
        throw new Error(result.error?.message || 'No se pudo actualizar la recepción de notificaciones.');
      return result.data || {};
    } finally {
      clearTimeout(timeout);
    }
  }
  async function registerPush({ userGesture = false } = {}) {
    if (!preferences.enabled || readPermission() !== 'granted') return false;
    const sw = await getRegistration();
    if (!sw?.pushManager) return false;
    let subscription = await sw.pushManager.getSubscription();
    // No subscription prompt on startup. Creation is reserved for the explicit activate button.
    if (!subscription) {
      if (!userGesture || !config.vapidPublicKey || !config.gatewayUrl) return false;
      subscription = await sw.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKeyBytes(config.vapidPublicKey),
      });
    }
    if (!config.gatewayUrl) return false;
    const answer = await gateway('push.subscribe', { subscription: subscription.toJSON() });
    if (answer.subscribed !== true && answer.committed !== true)
      throw new Error('El servidor todavía no confirmó la suscripción de este dispositivo.');
    pushRegistered = true;
    lastError = '';
    return true;
  }
  async function enable() {
    if (busy) return false;
    if (navigator.userActivation && !navigator.userActivation.isActive) {
      lastError = 'Activa los avisos desde el botón de notificaciones.';
      render();
      return false;
    }
    if (!supported()) {
      showHelp();
      return false;
    }
    const current = readPermission();
    if (current === 'denied') {
      showHelp();
      return false;
    }
    busy = true;
    lastError = '';
    render();
    try {
      // Call synchronously in the click turn before awaiting registration or database work.
      const answer = current === 'granted' ? 'granted' : await Notification.requestPermission();
      permission = answer;
      if (answer !== 'granted') {
        preferences = { enabled: false, explicit: true };
        await savePreferences();
        return false;
      }
      preferences = { enabled: true, explicit: true };
      await savePreferences();
      await registerPush({ userGesture: true });
      return true;
    } catch (error) {
      lastError =
        error.name === 'AbortError'
          ? 'El registro tardó más de lo esperado. Puedes completar la activación sin volver a aceptar el permiso.'
          : String(error.message || 'No fue posible activar las notificaciones.');
      return false;
    } finally {
      busy = false;
      render();
      channel?.postMessage({ type: 'preferences' });
    }
  }
  async function disable() {
    if (busy) return;
    busy = true;
    lastError = '';
    preferences = { enabled: false, explicit: true };
    try {
      await savePreferences();
      const sw = await getRegistration(),
        subscription = await sw?.pushManager?.getSubscription();
      if (subscription) {
        if (config.gatewayUrl) {
          try {
            await gateway('push.unsubscribe', { endpoint: subscription.endpoint });
          } catch {
            lastError =
              'Avisos pausados en este dispositivo; la desconexión del servidor se reintentará al volver a activarlos.';
          }
        }
        await subscription.unsubscribe();
      }
      pushRegistered = false;
    } catch (error) {
      lastError = String(error.message || 'No fue posible guardar la preferencia.');
    } finally {
      busy = false;
      render();
      channel?.postMessage({ type: 'preferences' });
    }
  }
  function stateSnapshot() {
    return {
      ready,
      busy,
      supported: supported(),
      permission: readPermission(),
      enabled: preferences.enabled,
      subscribed: pushRegistered,
      backgroundConfigured: !!config.gatewayUrl && !!config.vapidPublicKey,
      unread: records.filter((r) => !r.read).length,
      unreadRequests:records.filter(r=>r.requestId&&!r.read).map(r=>r.requestId),
      error: lastError,
    };
  }
  function renderBadge() {
    const bell = document.getElementById('notificationsButton');
    if (!bell) return;
    bell.querySelector('.notification-dot')?.setAttribute('hidden', '');
    let badge = bell.querySelector('.notification-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'notification-badge';
      bell.append(badge);
    }
    const count = records.filter((r) => !r.read).length;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = !count;
    bell.setAttribute('aria-label', count ? `Ver notificaciones, ${count} sin leer` : 'Ver notificaciones');
    try {
      if (count) navigator.setAppBadge?.(count)?.catch?.(() => {});
      else navigator.clearAppBadge?.()?.catch?.(() => {});
    } catch {}
    window.dispatchEvent(new CustomEvent('tt:request-unread',{detail:stateSnapshot().unreadRequests}));
  }
  function render() {
    const shell = document.getElementById('adminShell');
    if (!shell) return;
    let bar = document.getElementById('notificationPermissionBar');
    if (!bar) {
      bar = document.createElement('section');
      bar.id = 'notificationPermissionBar';
      bar.className = 'notification-permission-bar';
      bar.setAttribute('aria-label', 'Notificaciones de la agencia');
      document.querySelector('.admin-topbar')?.insertAdjacentElement('afterend', bar);
    }
    if (!ready || shell.hidden) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const current = readPermission(),
      active = preferences.enabled && current === 'granted';
    let title, copy, action;
    if (!supported()) {
      bar.dataset.state = 'unavailable';
      title = 'Tus avisos, también en la app';
      copy =
        'Instala la agencia en tu dispositivo y ábrela con una conexión segura para recibir avisos compatibles.';
      action = '<button class="secondary" id="notificationHelp">Ver cómo</button>';
    } else if (current === 'denied') {
      bar.dataset.state = 'blocked';
      title = 'Notificaciones bloqueadas en el navegador';
      copy =
        'Puedes volver a permitirlas desde los ajustes del sitio. No volveremos a pedir el permiso automáticamente.';
      action = '<button class="secondary" id="notificationHelp">Cómo habilitarlas</button>';
    } else if (active) {
      bar.dataset.state = 'active';
      title = pushRegistered ? 'Notificaciones de la agencia activadas' : 'Permiso de notificaciones activo';
      copy = pushRegistered
        ? 'Este dispositivo puede recibir avisos de solicitudes y reservas en segundo plano.'
        : config.gatewayUrl && config.vapidPublicKey
          ? 'Completa la activación para recibir avisos en segundo plano.'
          : 'Recibirás avisos mientras la agencia esté abierta.';
      action =
        (config.gatewayUrl && config.vapidPublicKey && !pushRegistered
          ? '<button class="primary" id="enableNotifications">Completar activación</button>'
          : '') + '<button class="secondary" id="disableNotifications">Pausar avisos</button>';
    } else {
      bar.dataset.state = 'paused';
      title = preferences.explicit ? 'Notificaciones en pausa' : 'Que no se te escape una nueva reserva';
      copy = preferences.explicit
        ? 'Puedes volver a activarlas cuando quieras. Se conserva el permiso que ya concediste al navegador.'
        : 'Activa los avisos de este dispositivo para enterarte de las solicitudes y reservas confirmadas.';
      action = '<button class="primary" id="enableNotifications">Activar notificaciones</button>';
    }
    bar.innerHTML = `${icon('bell')}<div class="notification-permission-copy"><strong>${escape(title)}</strong><p>${escape(lastError || copy)}</p></div><div class="notification-permission-actions">${action}<button class="text-link" id="testBookingSound">Probar sonido</button><button class="text-link" id="toggleOfficeSound">${audioMuted?'Activar voz y sonido':'Silenciar voz y sonido'}</button>${window.TTPWA?.canInstall ? '<button class="secondary" id="installAgencyApp">Instalar app</button>' : ''}</div>`;
    bar.querySelectorAll('button').forEach((button) => (button.disabled = busy));
    document.getElementById('enableNotifications')?.addEventListener('click', enable);
    document.getElementById('disableNotifications')?.addEventListener('click', disable);
    document.getElementById('notificationHelp')?.addEventListener('click', showHelp);
    document.getElementById('testBookingSound')?.addEventListener('click',async()=>{
      enableSound();
      try{if(audio?.state==='suspended')await audio.resume();playBookingSound('Prueba de aviso de Turismo Tropical. Las nuevas solicitudes y reservas se anunciarán en este equipo.');}catch{}
    });
    document.getElementById('toggleOfficeSound')?.addEventListener('click',()=>{
      audioMuted=!audioMuted;
      try{localStorage.setItem('tt:office-audio',audioMuted?'muted':'active');}catch{}
      render();
    });
    document.getElementById('installAgencyApp')?.addEventListener('click', () => window.TTPWA.install());
    renderBadge();
    window.dispatchEvent(new CustomEvent('tt:notification-state', { detail: stateSnapshot() }));
  }
  function showHelp() {
    TT.modal(
      'Tus avisos, a tu manera.',
      `<p class="modal-copy">Los permisos de notificación pertenecen a este dispositivo y navegador. Solo se solicitan al pulsar “Activar notificaciones”.</p><div class="notification-install-help"><strong>Si ya los habías permitido</strong><br>No necesitas conceder el permiso de nuevo. Si pausaste los avisos dentro de la agencia, puedes reanudarlos con el mismo botón.</div><div class="notification-install-help"><strong>Si el navegador los bloqueó</strong><br>Abre los permisos de este sitio en los ajustes del navegador y permite Notificaciones. Después vuelve a la agencia.</div><div class="notification-install-help"><strong>En iPhone y iPad</strong><br>Agrega la agencia a la pantalla de inicio y ábrela como app. La disponibilidad de los avisos depende del sistema y su configuración.</div><p class="notification-inbox-note">Los avisos en segundo plano necesitan una suscripción Web Push registrada con el servidor de la agencia. No se envían desde un archivo HTML abierto directamente.</p>`,
      'NOTIFICACIONES',
    );
  }
  async function openInbox() {
    await readInbox();
    const items = records.slice(0, 100);
    TT.modal(
      'Nuevas historias por acompañar.',
      items.length
        ? `<div class="notification-inbox-list">${items.map((record) => {const change=!!record.changeRequestId;const action={cancel:'cancelar',reschedule:'reprogramar',modify:'modificar'}[record.changeAction]||'modificar';return `<article class="notification-inbox-item">${icon('ticket')}<div><h3>${change?`Cliente solicita ${action}`:record.requestId?'Solicitud de viaje':'Reserva confirmada'} · ${escape(record.reference)}</h3>${change?'<p>La reserva sigue sin cambios. El equipo debe contactar al cliente.</p>':record.destination ? `<p>${escape(record.destination)}</p>` : ''}<time>${escape(new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(record.createdAt)))}</time><button class="text-link" data-booking-notice="${escape(record.bookingId || '')}" data-request-notice="${escape(record.requestId || '')}" data-change-notice="${escape(record.changeRequestId || '')}" data-conversation-notice="${escape(record.conversationId || '')}" data-change-action="${escape(record.changeAction || '')}" data-change-reference="${escape(record.reference || '')}" data-change-verified="${record.verified===true}">Ver en la agencia ${icon('arrow-right')}</button></div></article>`}).join('')}</div><div class="notification-inbox-controls"><a href="#requests" class="text-link" data-close-modal>Ver todas las solicitudes ${icon('arrow-right')}</a><button class="text-link" id="notificationPreferences">Preferencias de avisos</button></div>`
        : `<div class="notification-empty">${icon('bell')}<strong>Todo listo para una próxima historia.</strong>Aquí verás las nuevas solicitudes y reservas confirmadas.</div><div class="notification-inbox-controls"><a href="#requests" class="text-link" data-close-modal>Ver solicitudes ${icon('arrow-right')}</a><button class="text-link" id="notificationPreferences">Preferencias de avisos</button></div>`,
      'NOTIFICACIONES DE LA AGENCIA',
    );
    document.querySelectorAll('[data-booking-notice]').forEach((button) =>
      button.addEventListener('click', () => {
        TT.closeModal();
        location.hash = 'requests';
        if (button.dataset.changeNotice) {
          const changeRequest={action:button.dataset.changeAction,reference:button.dataset.changeReference,verified:button.dataset.changeVerified==='true'};
          if (button.dataset.changeVerified==='true' && button.dataset.bookingNotice) {
            location.hash='requests';
            window.dispatchEvent(new CustomEvent('tt:open-booking',{detail:{booking_id:button.dataset.bookingNotice,changeRequest}}));
          } else {
            location.hash='conversations';
            window.dispatchEvent(new CustomEvent('tt:open-conversation',{detail:{id:button.dataset.conversationNotice,changeRequest}}));
          }
          return;
        }
        if (button.dataset.requestNotice) {
          window.dispatchEvent(new CustomEvent('tt:open-request',{detail:{id:button.dataset.requestNotice}}));
          return;
        }
        window.dispatchEvent(
          new CustomEvent('tt:open-booking', { detail: { booking_id: button.dataset.bookingNotice } }),
        );
      }),
    );
    document.getElementById('notificationPreferences')?.addEventListener('click', () => {
      TT.closeModal();
      document
        .getElementById('notificationPermissionBar')
        ?.scrollIntoView({
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'center',
        });
    });
    await markRead();
  }
  async function refreshPermission() {
    const current = readPermission();
    if (current !== permission) {
      permission = current;
      pushRegistered = false;
      if (!preferences.explicit && current === 'granted') {
        preferences.enabled = true;
        try {
          await savePreferences();
        } catch {}
      }
    }
    render();
  }
  async function configure(next = {}) {
    config = { ...config, ...next };
    pushRegistered = false;
    if (ready && preferences.enabled && readPermission() === 'granted') {
      try {
        await registerPush({ userGesture: false });
      } catch (error) {
        lastError = String(error.message);
      }
    }
    render();
    return stateSnapshot();
  }
  async function init(next) {
    if (next) config = { ...config, ...next };
    if (ready) {
      render();
      return stateSnapshot();
    }
    try {
      const saved = await readSetting();
      preferences =
        saved && typeof saved.enabled === 'boolean'
          ? { enabled: saved.enabled, explicit: !!saved.explicit }
          : { enabled: readPermission() === 'granted', explicit: false };
      await savePreferences();
    } catch {
      lastError = 'No se pudo conservar la preferencia de avisos en este navegador.';
    }
    await readInbox();
    ready = true;
    const bell = document.getElementById('notificationsButton');
    if (bell) bell.onclick = openInbox;
    const shell = document.getElementById('adminShell');
    if (shell) new MutationObserver(render).observe(shell, { attributes: true, attributeFilter: ['hidden'] });
    const live = document.createElement('div');
    live.id = 'notificationLiveAnnouncement';
    live.className = 'notification-live-announcement';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    document.body.append(live);
    render();
    if (preferences.enabled && readPermission() === 'granted') {
      try {
        await registerPush({ userGesture: false });
      } catch (error) {
        lastError = String(error.message);
        render();
      }
    }
    return stateSnapshot();
  }
  window.TTNotifications = {
    init,
    configure,
    receive,
    enable,
    disable,
    openInbox,
    getState: stateSnapshot,
    setSessionToken(token) {
      sessionToken = String(token || '');
    },
  };
  window.addEventListener('tt:request-created', event => receive(event.detail));
  window.addEventListener('tt:booking-confirmed', (event) => receive(event.detail));
  window.addEventListener('tt:booking-change-requested', event => receive(event.detail));
  window.addEventListener('tt:pwa-installable', render);
  window.addEventListener('tt:pwa-installed', render);
  window.addEventListener('focus', refreshPermission);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshPermission();
  });
  channel?.addEventListener('message', async (event) => {
    if (event.data?.type === 'preferences') {
      try {
        const saved = await readSetting();
        if (saved) preferences = { enabled: saved.enabled === true, explicit: !!saved.explicit };
      } catch {}
    }
    await readInbox();
    render();
  });
  navigator.serviceWorker?.addEventListener('message', async (event) => {
    if (event.data?.type === 'TT_NOTIFICATION_RECEIVED') {
      await receive(event.data,true);
    } else if (event.data?.type === 'TT_OPEN_NOTIFICATION') {
      location.hash = 'requests';
      if (event.data.request_id) {
        window.dispatchEvent(new CustomEvent('tt:open-request',{detail:{id:event.data.request_id}}));
        return;
      }
      if (event.data.change_request) {
        const change=event.data.change_request;
        if (change.verified===true && change.booking_id) {
          location.hash='requests';
          window.dispatchEvent(new CustomEvent('tt:open-booking',{detail:{booking_id:change.booking_id,changeRequest:change}}));
        } else {
          location.hash='conversations';
          window.dispatchEvent(new CustomEvent('tt:open-conversation',{detail:{id:change.conversation_id,changeRequest:change}}));
        }
        return;
      }
      window.dispatchEvent(
        new CustomEvent('tt:open-booking', { detail: { booking_id: event.data.booking_id } }),
      );
    } else if (event.data?.type === 'TT_PUSH_SUBSCRIPTION_CHANGED') {
      pushRegistered = false;
      render();
    }
  });
  init();
})();
