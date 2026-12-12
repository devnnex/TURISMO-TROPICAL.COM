'use strict';
const assert = require('node:assert/strict');
const { ConversationBuffer } = require('../integration/conversation-buffer.cjs');
const clone = (value) => JSON.parse(JSON.stringify(value));
class MemoryStore {
  constructor() {
    this.rows = new Map();
  }
  get(key, fallback = null) {
    return this.rows.has(key) ? clone(this.rows.get(key)) : fallback;
  }
  set(key, value) {
    this.rows.set(key, clone(value));
    return value;
  }
}
const conversation = { id: 'conversation-buffer-test', section: 'inspiration', messages: [] };
const receipt = (version = 1) => ({
  ok: true,
  data: { committed: true, version, changes: [{ entity: 'conversations', id: conversation.id, version }] },
});
const canonicalSession = (owner) => 'canonical-' + owner;
(async () => {
  const store = new MemoryStore(),
    calls = [];
  let release;
  const blocked = new Promise((resolve) => (release = resolve));
  const api = async (action, payload, id) => {
    calls.push({ action, payload: clone(payload), id });
    await blocked;
    return receipt();
  };
  const buffer = new ConversationBuffer({ store, api, canonicalSession });
  const immediate = buffer.init('owner-one', conversation, 'init-event-one');
  assert.equal(immediate.done, false);
  assert.equal(store.get('buffer-init:' + conversation.id).owner, 'owner-one');
  const a = buffer.ensure('owner-one', conversation.id),
    b = buffer.ensure('owner-one', conversation.id);
  assert.equal(a, b);
  assert.equal(calls.length, 1);
  release();
  await Promise.all([a, b]);
  assert.equal(store.get('buffer-init:' + conversation.id).done, true);
  assert.throws(
    () => buffer.ensure('another-owner', conversation.id),
    (e) => e.code === 'FORBIDDEN',
  );
  assert.throws(
    () => buffer.init('owner-one', { ...conversation, section: 'national' }, 'new-section'),
    (e) => e.code === 'CONTEXT_CONFLICT',
  );
  assert(!calls.some((c) => c.action === 'records.get'));
  console.log(
    'PASS Initialization persists immediately, coalesces requests, avoids records.get and enforces owner/section',
  );
  const retryStore = new MemoryStore(),
    retryCalls = [];
  let failInit = true;
  const retryApi = async (action, payload, id) => {
    retryCalls.push({ action, payload: clone(payload), id });
    if (failInit) {
      failInit = false;
      throw new Error('Response lost after backend commit');
    }
    return receipt();
  };
  const first = new ConversationBuffer({ store: retryStore, api: retryApi, canonicalSession });
  first.init('owner-one', conversation, 'first-job');
  await assert.rejects(() => first.ensure('owner-one', conversation.id));
  const restarted = new ConversationBuffer({ store: retryStore, api: retryApi, canonicalSession });
  await restarted.ensure('owner-one', conversation.id);
  assert.equal(retryCalls.length, 2);
  assert.deepEqual(retryCalls[0], retryCalls[1]);
  assert.equal(retryStore.get('buffer-init:' + conversation.id).done, true);
  console.log('PASS Restart retries the same immutable initialization after a lost response');
  const batchCalls = [];
  let version = 1;
  const batchBuffer = new ConversationBuffer({
    store: new MemoryStore(),
    canonicalSession,
    api: async (action, payload, id) => {
      batchCalls.push({ action, payload: clone(payload), id });
      return receipt(++version);
    },
  });
  batchBuffer.init('owner-one', conversation, 'batch-init');
  await batchBuffer.ensure('owner-one', conversation.id);
  const messages = Array.from({ length: 26 }, (_, i) => ({
    id: 'buffer-message-' + i,
    role: i % 2 ? 'assistant' : 'user',
    text: 'Example ' + i,
    at: new Date(Date.UTC(2027, 0, 1, 12, 0, i)).toISOString(),
  }));
  const local = {
    ...conversation,
    messages: [{ role: 'assistant', text: 'Welcome without durable id' }, ...messages],
  };
  const last = await batchBuffer.flush('owner-one', local, [messages[0]], 'flush-first');
  assert.equal(last.data.version, 5);
  assert.deepEqual(
    batchCalls.filter((c) => c.action === 'messages.append').map((c) => c.payload.messages.length),
    [12, 12, 2],
  );
  const same = await batchBuffer.flush('owner-one', local, [], 'flush-repeat');
  assert.equal(same.data.version, 5);
  assert.equal(batchCalls.filter((c) => c.action === 'messages.append').length, 3);
  console.log(
    'PASS Flush deduplicates history and extras, skips ID-less welcomes, batches at 12 and never replays acknowledged IDs',
  );
  const lostStore = new MemoryStore(),
    lostCalls = [],
    commits = new Map();
  let lose = true;
  const lostApi = async (action, payload, id) => {
    lostCalls.push({ action, payload: clone(payload), id });
    if (action === 'conversations.upsert') return receipt();
    if (!commits.has(id)) commits.set(id, { payload: clone(payload), response: receipt(7) });
    else assert.deepEqual(commits.get(id).payload, payload);
    if (lose) {
      lose = false;
      throw new Error('Lost append response');
    }
    return commits.get(id).response;
  };
  const beforeRestart = new ConversationBuffer({ store: lostStore, api: lostApi, canonicalSession });
  beforeRestart.init('owner-one', conversation, 'lost-init');
  await beforeRestart.ensure('owner-one', conversation.id);
  await assert.rejects(() =>
    beforeRestart.flush(
      'owner-one',
      { ...conversation, messages: [{ id: 'lost-message', role: 'user', text: 'Exact content' }] },
      [],
      'lost-first',
    ),
  );
  assert.deepEqual(lostStore.get('sent:' + conversation.id, {}), {});
  const afterRestart = new ConversationBuffer({ store: lostStore, api: lostApi, canonicalSession });
  const recovered = await afterRestart.flush(
    'owner-one',
    { ...conversation, messages: [{ id: 'lost-message', role: 'user', text: 'Exact content' }] },
    [],
    'lost-retry',
  );
  assert.equal(recovered.data.version, 7);
  assert.equal(commits.size, 1);
  const appends = lostCalls.filter((c) => c.action === 'messages.append');
  assert.deepEqual(appends[0], appends[1]);
  assert.equal(lostStore.get('sent:' + conversation.id)['lost-message'], true);
  await assert.rejects(
    () =>
      afterRestart.flush(
        'owner-one',
        { ...conversation, messages: [{ id: 'lost-message', role: 'user', text: 'Changed content' }] },
        [],
        'reuse',
      ),
    (e) => e.code === 'MESSAGE_ID_REUSED',
  );
  console.log(
    'PASS Lost append response survives restart with stable content/timestamp/operation id and rejects reused IDs',
  );
  let uncommitted = false;
  const guardStore = new MemoryStore();
  const guard = new ConversationBuffer({
    store: guardStore,
    canonicalSession,
    api: async (action) =>
      action === 'conversations.upsert' ? receipt() : { ok: true, data: { committed: uncommitted } },
  });
  guard.init('owner-one', conversation, 'guard-init');
  await guard.ensure('owner-one', conversation.id);
  await assert.rejects(
    () =>
      guard.flush(
        'owner-one',
        { ...conversation, messages: [{ id: 'guard-message', role: 'user', text: 'Pending' }] },
        [],
        'guard-first',
      ),
    (e) => e.code === 'BUFFER_UNCOMMITTED',
  );
  assert.deepEqual(guardStore.get('sent:' + conversation.id, {}), {});
  console.log('PASS Accepted but uncommitted responses do not mark any message sent');
  console.log('\n5 conversation buffer suites passed using injected APIs only.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
