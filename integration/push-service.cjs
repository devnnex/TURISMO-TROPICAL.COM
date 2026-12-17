/* Server-only Web Push sender. Do not serve this file or keysPath to the browser.
 * Store contract (sync or async): listSubscriptions(), saveSubscription(row),
 * removeSubscription(endpoint, ownerId), pushWasSent(key), markPushSent(key).
 * listSubscriptions contains authenticated owner subscriptions only.
 * Delivery is at-least-once over the network; the service worker also deduplicates.
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { createECDH, ECDH, createHash } = require('node:crypto');

function fail(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = status;
  throw error;
}
function decodeKey(value, bytes, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(value))
    fail('INVALID_SUBSCRIPTION', `${label} no válido.`);
  const buffer = Buffer.from(value, 'base64url');
  if (buffer.length !== bytes) fail('INVALID_SUBSCRIPTION', `${label} no válido.`);
  return buffer;
}
function validEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2200)
    fail('INVALID_PUSH_ENDPOINT', 'Endpoint Web Push no válido.');
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('INVALID_PUSH_ENDPOINT', 'Endpoint Web Push no válido.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== '443')
  )
    fail('INVALID_PUSH_ENDPOINT', 'El endpoint debe ser un servicio Web Push HTTPS permitido.');
  const host = url.hostname.toLowerCase();
  const trusted =
    (host === 'fcm.googleapis.com' && url.pathname.startsWith('/fcm/send/')) ||
    (host === 'updates.push.services.mozilla.com' && /^\/wpush\/v[12]\//.test(url.pathname)) ||
    (host === 'web.push.apple.com' && url.pathname.length > 1) ||
    (/^(?:[a-z0-9-]+\.)*notify\.windows\.com$/.test(host) &&
      (url.pathname.length > 1 || url.searchParams.has('token')));
  if (!trusted) fail('INVALID_PUSH_ENDPOINT', 'El proveedor de este endpoint Web Push no está permitido.');
  return url.href;
}
function validateSubscription(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('INVALID_SUBSCRIPTION', 'Suscripción Web Push no válida.');
  const endpoint = validEndpoint(value.endpoint),
    publicKey = decodeKey(value.keys?.p256dh, 65, 'p256dh');
  if (publicKey[0] !== 4) fail('INVALID_SUBSCRIPTION', 'p256dh no válido.');
  try {
    ECDH.convertKey(publicKey, 'prime256v1', undefined, undefined, 'uncompressed');
  } catch {
    fail('INVALID_SUBSCRIPTION', 'p256dh no válido.');
  }
  decodeKey(value.keys?.auth, 16, 'auth');
  let expirationTime = null;
  if (value.expirationTime !== undefined && value.expirationTime !== null) {
    if (
      typeof value.expirationTime !== 'number' ||
      !Number.isFinite(value.expirationTime) ||
      value.expirationTime <= Date.now()
    )
      fail('EXPIRED_SUBSCRIPTION', 'La suscripción venció. Vuelve a activar este dispositivo.');
    expirationTime = value.expirationTime;
  }
  return { endpoint, expirationTime, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } };
}
function identifier(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/.test(value))
    fail('INVALID_IDENTIFIER', `${label} no válido.`);
  return value;
}
function readOrCreateKeys(keysPath) {
  const target = path.resolve(keysPath);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(target)) {
    const pair = createECDH('prime256v1');
    pair.generateKeys();
    const keys = {
      publicKey: pair.getPublicKey().toString('base64url'),
      privateKey: pair.getPrivateKey().toString('base64url'),
      created_at: new Date().toISOString(),
    };
    try {
      fs.writeFileSync(target, JSON.stringify(keys), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  let keys;
  try {
    keys = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    fail(
      'INVALID_VAPID_KEY_FILE',
      'No se pudo leer la clave VAPID privada. No se reemplazó el archivo.',
      500,
    );
  }
  const publicKey = decodeKey(keys.publicKey, 65, 'VAPID public key'),
    privateKey = decodeKey(keys.privateKey, 32, 'VAPID private key');
  const pair = createECDH('prime256v1');
  try {
    pair.setPrivateKey(privateKey);
  } catch {
    fail('INVALID_VAPID_KEY_FILE', 'Clave VAPID privada inválida.', 500);
  }
  if (!pair.getPublicKey().equals(publicKey))
    fail('INVALID_VAPID_KEY_FILE', 'Las claves VAPID no corresponden. No se reemplazó el archivo.', 500);
  return { publicKey: keys.publicKey, privateKey: keys.privateKey };
}
function createPushService({ keysPath, subject, store, sendNotification } = {}) {
  if (typeof keysPath !== 'string' || !keysPath) throw new Error('keysPath is required.');
  if (typeof subject !== 'string' || !/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s]+)$/.test(subject))
    throw new Error('Use a real operator contact mailto: address or HTTPS URL as the VAPID subject.');
  for (const method of [
    'listSubscriptions',
    'saveSubscription',
    'removeSubscription',
    'pushWasSent',
    'markPushSent',
  ])
    if (typeof store?.[method] !== 'function') throw new Error(`Push store requires ${method}().`);
  const keys = readOrCreateKeys(keysPath),
    inFlight = new Map();
  let webPushModule;
  const sender =
    sendNotification ||
    async function (subscription, payload, options) {
      webPushModule ??= import('web-push');
      return (await webPushModule).sendNotification(subscription, payload, options);
    };
  const list = async () => {
    const rows = await store.listSubscriptions();
    if (!Array.isArray(rows)) throw new Error('listSubscriptions must return an array.');
    return rows;
  };
  async function subscribe({ owner_id, device_id, subscription } = {}) {
    const owner = identifier(owner_id, 'owner_id'),
      device = identifier(device_id, 'device_id'),
      safe = validateSubscription(subscription),
      rows = await list(),
      own = rows.filter((row) => row.owner_id === owner);
    const existing = rows.find((row) => row.endpoint === safe.endpoint);
    if (existing && existing.owner_id !== owner)
      fail(
        'SUBSCRIPTION_OWNERSHIP',
        'Este dispositivo ya está asociado a otra sesión de administración.',
        409,
      );
    const replacing = own.filter((row) => row.device_id === device && row.endpoint !== safe.endpoint);
    if (!existing && own.length - replacing.length >= 20)
      fail(
        'SUBSCRIPTION_LIMIT',
        'Esta cuenta ya tiene 20 dispositivos. Pausa los avisos de uno antes de agregar otro.',
        409,
      );
    // Save first. A failed write must not remove a working subscription.
    await store.saveSubscription({
      owner_id: owner,
      device_id: device,
      endpoint: safe.endpoint,
      subscription: safe,
    });
    for (const row of replacing) await store.removeSubscription(row.endpoint, owner);
    return { committed: true, subscribed: true, public_key: keys.publicKey };
  }
  async function unsubscribe({ owner_id, endpoint } = {}) {
    const owner = identifier(owner_id, 'owner_id'),
      safe = validEndpoint(endpoint);
    await store.removeSubscription(safe, owner);
    return { committed: true, unsubscribed: true };
  }
  async function deliver(row, payload, key) {
    if (inFlight.has(key)) return { outcome: 'duplicate' };
    const task = (async () => {
      if (await store.pushWasSent(key)) return { outcome: 'duplicate' };
      let subscription;
      try {
        subscription = validateSubscription(
          typeof row.subscription === 'string' ? JSON.parse(row.subscription) : row.subscription,
        );
      } catch {
        await store.removeSubscription(row.endpoint, row.owner_id);
        return { outcome: 'expired' };
      }
      if (subscription.endpoint !== row.endpoint) {
        await store.removeSubscription(row.endpoint, row.owner_id);
        return { outcome: 'expired' };
      }
      const agent = new https.Agent({ keepAlive: false, maxSockets: 1 }),
        options = {
          vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 3600,
          urgency: 'normal',
          topic: createHash('sha256').update(key).digest('base64url').slice(0, 32),
          contentEncoding: 'aes128gcm',
          timeout: 10000,
          agent,
        };
      let timer;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => {
            agent.destroy();
            const error = new Error('Web Push delivery deadline exceeded.');
            error.code = 'PUSH_TIMEOUT';
            reject(error);
          }, 10000);
          timer.unref?.();
        });
        await Promise.race([Promise.resolve().then(() => sender(subscription, payload, options)), timeout]);
        await store.markPushSent(key);
        return { outcome: 'sent' };
      } catch (error) {
        const status = Number(error.statusCode);
        if (status === 404 || status === 410) {
          await store.removeSubscription(row.endpoint, row.owner_id);
          return { outcome: 'expired' };
        }
        return {
          outcome: 'failed',
          code:
            error.code === 'PUSH_TIMEOUT'
              ? 'PUSH_TIMEOUT'
              : status === 429
                ? 'PUSH_RATE_LIMIT'
                : 'PUSH_DELIVERY_FAILED',
        };
      } finally {
        clearTimeout(timer);
        agent.destroy();
      }
    })();
    inFlight.set(key, task);
    try {
      return await task;
    } finally {
      inFlight.delete(key);
    }
  }
  async function sendBooking(detail) {
    const booking = detail?.booking;
    if (
      detail?.source !== 'backend' ||
      detail?.committed !== true ||
      !booking ||
      booking.status !== 'confirmed' ||
      typeof booking.id !== 'string' ||
      !Number.isSafeInteger(Number(booking.version)) ||
      Number(booking.version) < 1
    )
      return { accepted: false, sent: 0 };
    const id = identifier(booking.id, 'booking_id'),
      version = Number(booking.version),
      payload = JSON.stringify({
        type: 'booking.confirmed',
        committed: true,
        source: 'backend',
        occurred_at:detail.occurred_at,
        booking: {
          id,
          version,
          status: 'confirmed',
          reference: String(booking.reference || id).slice(0, 100),
          ...(detail.occurred_at?{destination:String(booking.destination||'').slice(0,160),departure_date:booking.departure_date,travelers:booking.travelers}:{}),
        },
      });
    return deliverToOwners(id, version, payload);
  }
  async function sendRequest(detail) {
    if (detail?.committed !== true || detail.source !== 'backend' || !detail.request?.id)
      return {accepted:false, sent:0};
    const id = identifier(detail.request.id, 'request_id');
    const payload = JSON.stringify({
      type: 'request.created', committed: true, source: 'backend', occurred_at:detail.occurred_at,
      request: {id, version:1,...(detail.occurred_at?{destination:String(detail.request.destination||'').slice(0,160),date:detail.request.date,travelers:detail.request.travelers}:{})},
    });
    return deliverToOwners('request:' + id, 1, payload);
  }
  async function sendChangeRequest(detail) {
    const request=detail?.change_request;
    if (detail?.committed!==true || detail.source!=='backend' || !request ||
      !['cancel','reschedule','modify'].includes(request.action) ||
      typeof request.verified!=='boolean')
      return {accepted:false,sent:0};
    const id=identifier(request.id,'change_request_id');
    const conversationId=identifier(request.conversation_id,'conversation_id');
    const bookingId=request.booking_id?identifier(request.booking_id,'booking_id'):'';
    if (request.verified && !bookingId) return {accepted:false,sent:0};
    const reference=typeof request.reference==='string'?request.reference.slice(0,100):'';
    const payload=JSON.stringify({
      type:'booking.change_requested',committed:true,source:'backend',
      change_request:{id,action:request.action,booking_id:bookingId,reference,conversation_id:conversationId,verified:request.verified},
    });
    return deliverToOwners('change:'+id,1,payload);
  }
  async function deliverToOwners(id, version, payload) {
    const rows = (await list()).filter(
      (row) => typeof row.owner_id === 'string' && row.owner_id && typeof row.endpoint === 'string',
    );
    const summary = {
      accepted: true,
      recipients: rows.length,
      sent: 0,
      duplicates: 0,
      expired: 0,
      failed: 0,
    };
    let cursor = 0;
    async function worker() {
      while (cursor < rows.length) {
        const row = rows[cursor++],
          key = createHash('sha256').update(`${id}\n${version}\n${row.endpoint}`).digest('hex'),
          result = await deliver(row, payload, key);
        summary[result.outcome === 'duplicate' ? 'duplicates' : result.outcome]++;
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker));
    return summary;
  }
  return Object.freeze({ publicKey: keys.publicKey, subscribe, unsubscribe, sendBooking, sendRequest, sendChangeRequest });
}
module.exports = { createPushService, validateSubscription, validEndpoint };
