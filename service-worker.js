/* Cache app assets only. Never cache API responses, credentials or private records. */
'use strict';
const TT_CACHE = 'turismo-tropical-shell-v23';
const TT_SCOPE = self.registration.scope;
const TT_ASSETS = [
  'index.html',
  'admin.html',
  'styles.css',
  'desktop.css',
  'shared.js',
  'client.js',
  'chat-experience.js',
  'chat-experience.css',
  'admin.js',
  'admin-catalog.js',
  'admin-brand.js',
  'admin-workspace.css',
  'admin-assistant.js',
  'admin-account.js',
  'gateway-client.js',
  'voice.js',
  'booking-celebration.js',
  'booking-celebration.css',
  'integration-config.js',
  'sync.js',
  'pwa.js',
  'notification-center.js',
  'pwa.css',
  'manifest.webmanifest',
  'assets/brand-mark.svg',
  'assets/dm-sans-regular.ttf',
  'assets/dm-sans-bold.ttf',
  'assets/beach.jpg',
  'assets/cartagena.jpg',
  'assets/caribe.jpg',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable-512.png',
].map((path) => new URL(path, TT_SCOPE).href);
const TT_ASSET_SET = new Set(TT_ASSETS);
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(TT_CACHE).then(async (cache) => {
      // A missing optional file must not stop installation; required shell is checked by its fetch.
      await Promise.allSettled(
        TT_ASSETS.map(async (url) => {
          const response = await fetch(url, { cache: 'reload' });
          if (response.ok) await cache.put(url, response);
        }),
      );
      await self.skipWaiting();
    }),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('turismo-tropical-shell-') && k !== TT_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url),
    scope = new URL(TT_SCOPE);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const clean = new URL(url.pathname, url.origin).href;
  const navigation = request.mode === 'navigate';
  const shell =
    navigation &&
    (url.pathname.endsWith('/') ||
      url.pathname.endsWith('/index.html') ||
      url.pathname.endsWith('/admin.html'));
  if (shell) {
    const page = url.pathname.endsWith('/admin.html') ? 'admin.html' : 'index.html';
    const key = new URL(page, TT_SCOPE).href;
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) (await caches.open(TT_CACHE)).put(key, response.clone());
          return response;
        })
        .catch(
          async () =>
            (await caches.match(key)) ||
            new Response('Sin conexión. Vuelve a abrir la agencia cuando recuperes internet.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            }),
        ),
    );
    return;
  }
  if (!TT_ASSET_SET.has(clean)) return;
  if(url.pathname.endsWith('/integration-config.js') || (url.search && /\/(?:admin(?:-account)?\.js|sync\.js|notification-center\.js|gateway-client\.js|chat-experience\.css)$/.test(url.pathname))){
    event.respondWith(fetch(request).then(async response=>{if(response.ok)(await caches.open(TT_CACHE)).put(clean,response.clone());return response;}).catch(()=>caches.match(clean)));
    return;
  }
  if(url.search)return;
  event.respondWith(
    caches.open(TT_CACHE).then(async (cache) => {
      const cached = await cache.match(clean);
      const fresh = fetch(request).then(async (response) => {
        if (response.ok) await cache.put(clean, response.clone());
        return response;
      });
      if (cached) {
        event.waitUntil(fresh.catch(() => {}));
        return cached;
      }
      return fresh;
    }),
  );
});

// The inbox and display claim share IndexedDB with notification-center.js.
function ttNotificationDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('turismo-tropical-notifications', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function ttPreferenceEnabled() {
  const db = await ttNotificationDB();
  return new Promise((resolve) => {
    const tx = db.transaction('settings', 'readonly'),
      get = tx.objectStore('settings').get('preferences');
    get.onsuccess = () => resolve(get.result?.enabled === true);
    get.onerror = () => resolve(false);
    tx.oncomplete = () => db.close();
  });
}
function ttVerifiedBooking(value) {
    if (value?.request && value.source === 'backend' && value.committed === true) {
      const {id, destination, date} = value.request;
      if (typeof id !== 'string' || !id || value.request.version !== 1) return null;
      return {
        key: 'request.created:' + id, requestId:id, reference:id, version:1,
        destination:[destination,date].filter(Boolean).join(' · '),
        createdAt:new Date().toISOString(), read:false, systemShown:false,
      };
    }
  const change=value?.change_request;
  if (value?.source==='backend' && value?.committed===true && change &&
    typeof change.id==='string' && /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/.test(change.id) &&
    ['cancel','reschedule','modify'].includes(change.action) &&
    typeof change.conversation_id==='string' && /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/.test(change.conversation_id) &&
    typeof change.verified==='boolean' && (!change.verified || typeof change.booking_id==='string' && !!change.booking_id)) {
    return {
      key:'booking.change_requested:'+change.id,changeRequestId:change.id,changeAction:change.action,
      bookingId:change.booking_id||'',conversationId:change.conversation_id,
      reference:String(change.reference||'').slice(0,100)||'Sin referencia',verified:change.verified,
      createdAt:new Date().toISOString(),read:false,systemShown:false,
    };
  }
  const booking = value?.booking;
  if (
    value?.committed !== true ||
    !booking ||
    booking.status !== 'confirmed' ||
    typeof booking.id !== 'string' ||
    !booking.id ||
    !Number.isSafeInteger(Number(booking.version)) ||
    Number(booking.version) < 1
  )
    return null;
  return {
    key: `booking.confirmed:${booking.id}:${Number(booking.version)}`,
    bookingId: booking.id,
    reference: String(booking.reference || booking.id).slice(0, 100),
    version: Number(booking.version),
    destination: String(booking.destination || '').slice(0, 160),
    createdAt: new Date().toISOString(),
    read: false,
    systemShown: false,
  };
}
async function ttClaimDisplay(notice) {
  const db = await ttNotificationDB();
  return new Promise((resolve, reject) => {
    let claimed = false;
    const tx = db.transaction('events', 'readwrite'),
      store = tx.objectStore('events'),
      get = store.get(notice.key);
    get.onsuccess = () => {
      const existing = get.result || notice;
      if (existing.systemShown) return;
      store.put({ ...existing, systemShown: true });
      claimed = true;
    };
    tx.oncomplete = () => {
      db.close();
      resolve(claimed);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
async function ttRememberNotice(notice) {
  const db = await ttNotificationDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('events', 'readwrite'),
      store = tx.objectStore('events'),
      get = store.get(notice.key);
    get.onsuccess = () => {
      if (!get.result) store.put(notice);
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
async function ttDisplayBooking(value) {
  const notice = ttVerifiedBooking(value);
  if (!notice) return false;
  await ttRememberNotice(notice);
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.forEach((client) =>
    client.postMessage({
      type: 'TT_NOTIFICATION_RECEIVED',
      key: notice.key,
      request: notice.requestId ? value.request : undefined,
      change_request: notice.changeRequestId ? {id:notice.changeRequestId,action:notice.changeAction,booking_id:notice.bookingId,reference:notice.reference==='Sin referencia'?'':notice.reference,conversation_id:notice.conversationId,verified:notice.verified} : undefined,
      booking: notice.requestId ? undefined : {
        id: notice.bookingId,
        reference: notice.reference,
        status: 'confirmed',
        version: notice.version,
        destination: notice.destination,
          departure_date:value.booking?.departure_date,
          travelers:value.booking?.travelers,
      },
      committed: true,
      source: 'backend',
      occurred_at:value.occurred_at,
    }),
  );
  if (!(await ttPreferenceEnabled())) return false;
  if (!(await ttClaimDisplay(notice))) return false;
  // Keep names, emails and payment details off the device lock screen.
  const changeLabels={cancel:'cancelar',reschedule:'reprogramar',modify:'modificar'};
  const title=notice.changeRequestId?`Cliente solicita ${changeLabels[notice.changeAction]||'modificar'}`:notice.requestId?'Nueva solicitud de viaje':'Nueva reserva confirmada';
  const body=notice.changeRequestId?`Reserva ${notice.reference}. Abre Turismo Tropical para contactar al cliente.`:notice.requestId?'Abre la agencia para consultar los detalles del viaje.':`Turismo Tropical · ${notice.reference}. Abre la agencia para ver los detalles.`;
  await self.registration.showNotification(title, {
    body,
    icon: new URL('assets/icon-192.png', TT_SCOPE).href,
    badge: new URL('assets/icon-192.png', TT_SCOPE).href,
    tag: notice.key,
    renotify: false,
    data: {
      request_id: notice.requestId,
      change_request: notice.changeRequestId?{id:notice.changeRequestId,action:notice.changeAction,booking_id:notice.bookingId,reference:notice.reference==='Sin referencia'?'':notice.reference,conversation_id:notice.conversationId,verified:notice.verified}:undefined,
      url: notice.changeRequestId?(notice.verified?new URL('admin.html#requests',TT_SCOPE).href:new URL('admin.html#conversations',TT_SCOPE).href):notice.requestId ? new URL('admin.html#requests',TT_SCOPE).href : new URL(`admin.html#requests?booking=${encodeURIComponent(notice.bookingId)}`, TT_SCOPE).href,
      booking_id: notice.bookingId,
      key: notice.key,
    },
  });
  return true;
}
self.addEventListener('push', (event) => {
  let value;
  try {
    value = event.data?.json();
  } catch {
    return;
  }
  if (!['booking.confirmed','request.created','booking.change_requested'].includes(value?.type)) return;
  event.waitUntil(ttDisplayBooking(value).catch(() => {}));
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'TT_SHOW_BOOKING_NOTIFICATION')
    event.waitUntil(ttDisplayBooking(event.data).catch(() => {}));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const change=event.notification.data?.change_request;
  const target = new URL(change&&!change.verified?'admin.html#conversations':'admin.html#requests', TT_SCOPE);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const existing = clients.find(
        (client) =>
          new URL(client.url).origin === target.origin &&
          new URL(client.url).pathname.endsWith('/admin.html'),
      );
      if (existing) {
        await existing.focus();
        existing.postMessage({
          type: 'TT_OPEN_NOTIFICATION',
          request_id: event.notification.data?.request_id,
          booking_id: event.notification.data?.booking_id || '',
          change_request: change,
          key: event.notification.data?.key || '',
        });
        return;
      }
      await self.clients.openWindow(target.href);
    }),
  );
});
self.addEventListener('pushsubscriptionchange', (event) => {
  // Session credentials belong to the page/gateway; do not persist bearer tokens in a worker.
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) =>
        clients.forEach((client) => client.postMessage({ type: 'TT_PUSH_SUBSCRIPTION_CHANGED' })),
      ),
  );
});
