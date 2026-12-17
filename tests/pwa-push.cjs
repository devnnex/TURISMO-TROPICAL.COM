/* No push leaves this process: a mocked sender validates the server contract. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createECDH, randomBytes } = require('node:crypto');
const { createPushService, validEndpoint } = require('../integration/push-service.cjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-push-test-'));
const rows = new Map(),
  sentKeys = new Set(),
  sent = [];
const store = {
  listSubscriptions: () => [...rows.values()],
  saveSubscription: (row) => rows.set(row.endpoint, row),
  removeSubscription: (endpoint, owner) => {
    if (rows.get(endpoint)?.owner_id === owner) rows.delete(endpoint);
  },
  pushWasSent: (key) => sentKeys.has(key),
  markPushSent: (key) => sentKeys.add(key),
};
function subscription(token = 'test') {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + token,
    expirationTime: null,
    keys: { p256dh: pair.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  };
}
(async () => {
  const keyPath = path.join(temp, 'keys.json');
  const service = createPushService({
    keysPath: keyPath,
    subject: 'mailto:owner@example.com',
    store,
    sendNotification: async (sub, payload, options) => {
      sent.push({ sub, payload: JSON.parse(payload), timeout: options.timeout });
      return { statusCode: 201 };
    },
  });
  const initial = fs.readFileSync(keyPath, 'utf8'),
    second = createPushService({
      keysPath: keyPath,
      subject: 'mailto:owner@example.com',
      store,
      sendNotification: async () => {},
    });
  assert.equal(second.publicKey, service.publicKey);
  assert.equal(fs.readFileSync(keyPath, 'utf8'), initial);
  assert.equal(Object.keys(service).includes('privateKey'), false);
  console.log('PASS VAPID keys are generated once, persisted privately and expose only the public key');
  for (const endpoint of [
    'http://127.0.0.1/x',
    'https://127.0.0.1/x',
    'https://fcm.googleapis.com.evil.test/fcm/send/x',
    'https://fcm.googleapis.com@127.0.0.1/x',
    'https://web.push.apple.com:444/x',
    'https://example.com/x',
  ])
    assert.throws(() => validEndpoint(endpoint));
  for (const endpoint of [
    'https://web.push.apple.com/token',
    'https://updates.push.services.mozilla.com/wpush/v2/token',
    'https://wns.notify.windows.com/w/?token=x',
  ])
    assert.doesNotThrow(() => validEndpoint(endpoint));
  console.log('PASS Web Push endpoints use a fixed HTTPS provider allowlist against SSRF');
  const sub = subscription();
  await service.subscribe({ owner_id: 'owner-one', device_id: 'device-one', subscription: sub });
  await assert.rejects(
    service.subscribe({ owner_id: 'owner-two', device_id: 'another-device', subscription: sub }),
    (error) => error.code === 'SUBSCRIPTION_OWNERSHIP',
  );
  await service.unsubscribe({ owner_id: 'owner-two', endpoint: sub.endpoint });
  assert.equal(rows.size, 1);
  console.log('PASS Subscriptions are owned, and another account cannot replace or remove them');
  const event = {
    source: 'backend',
    committed: true,
    booking: {
      id: 'booking-one',
      version: 1,
      status: 'confirmed',
      reference: 'TT-ONE',
      name: 'DO NOT INCLUDE',
      email: 'private@example.com',
    },
  };
  assert.equal((await service.sendBooking({ ...event, committed: false })).accepted, false);
  assert.equal((await service.sendBooking({ ...event, source: 'model' })).accepted, false);
  const result = await service.sendBooking(event);
  assert.equal(result.sent, 1);
  assert.equal(sent[0].timeout, 10000);
  assert.equal(sent[0].payload.booking.name, undefined);
  assert(!JSON.stringify(sent[0].payload).includes('private@example.com'));
  assert.equal((await service.sendBooking(event)).duplicates, 1);
  console.log(
    'PASS Only verified confirmations send minimal lock-screen payloads and repeat events deduplicate',
  );
  const concurrent = { ...event, booking: { ...event.booking, id: 'booking-concurrent' } };
  await Promise.all([service.sendBooking(concurrent), service.sendBooking(concurrent)]);
  assert.equal(sent.filter((s) => s.payload.booking.id === 'booking-concurrent').length, 1);
  console.log('PASS Concurrent delivery to one endpoint is coalesced');
  const lead = {source:'backend', committed:true, request:{id:'request-one',version:1,name:'Private'}};
  assert.equal((await service.sendRequest(lead)).sent,1);
  assert.equal(sent.at(-1).payload.type,'request.created');
  assert(!JSON.stringify(sent.at(-1).payload).includes('Private'));
  assert.equal((await service.sendRequest(lead)).duplicates,1);
  const changeNotice={source:'backend',committed:true,change_request:{id:'change-request-one',action:'cancel',booking_id:'booking-one',reference:'TT-BOOKING1',conversation_id:'conversation-one',verified:true,name:'Private Name',email:'private@example.com'}};
  assert.equal((await service.sendChangeRequest({...changeNotice,source:'model'})).accepted,false);
  assert.equal((await service.sendChangeRequest(changeNotice)).sent,1);
  assert.equal(sent.at(-1).payload.type,'booking.change_requested');
  assert.equal(sent.at(-1).payload.change_request.action,'cancel');
  assert.equal(sent.at(-1).payload.change_request.reference,'TT-BOOKING1');
  assert(!JSON.stringify(sent.at(-1).payload).includes('Private Name'));
  assert(!JSON.stringify(sent.at(-1).payload).includes('private@example.com'));
  assert.equal((await service.sendChangeRequest(changeNotice)).duplicates,1);
  assert.equal((await service.sendChangeRequest({...changeNotice,change_request:{...changeNotice.change_request,verified:true,booking_id:''}})).accepted,false);
  console.log('PASS Verified booking change requests send an owner alert with no customer PII and deduplicate');
  const expired = createPushService({
    keysPath: keyPath,
    subject: 'mailto:owner@example.com',
    store,
    sendNotification: async () => {
      const error = new Error('gone');
      error.statusCode = 410;
      throw error;
    },
  });
  assert.equal(
    (await expired.sendBooking({ ...event, booking: { ...event.booking, id: 'booking-expired' } })).expired,
    1,
  );
  assert.equal(rows.size, 0);
  console.log('PASS An expired provider subscription is removed on HTTP 410');
  for (let i = 0; i < 20; i++)
    await service.subscribe({
      owner_id: 'owner-limit',
      device_id: 'device-' + i,
      subscription: subscription('limit-' + i),
    });
  await assert.rejects(
    service.subscribe({
      owner_id: 'owner-limit',
      device_id: 'device-over',
      subscription: subscription('limit-over'),
    }),
    (error) => error.code === 'SUBSCRIPTION_LIMIT',
  );
  await service.subscribe({
    owner_id: 'owner-limit',
    device_id: 'device-0',
    subscription: subscription('replacement'),
  });
  assert.equal(rows.size, 20);
  console.log('PASS Each owner has at most 20 devices, with safe renewal of an existing device');
  console.log('\n7 server Web Push suites passed with an injected sender; no real notifications were sent.');
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    const resolved = path.resolve(temp);
    if (
      resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
      path.basename(resolved).startsWith('tt-push-test-')
    )
      fs.rmSync(resolved, { recursive: true, force: true });
  });
