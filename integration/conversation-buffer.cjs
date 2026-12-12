'use strict';

const { createHash } = require('node:crypto');
const hash = (value) => createHash('sha256').update(String(value)).digest('hex');
const copy = (value) => JSON.parse(JSON.stringify(value));
const sections = new Set(['inspiration', 'national', 'international', 'getaways', 'flights', 'bookings']);
const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,119}$/.test(value);
function fail(code, message, retryable = false) {
  const error = new Error(message);
  Object.assign(error, { code, retryable, status: code === 'FORBIDDEN' ? 403 : 409 });
  throw error;
}
function committed(response) {
  return response?.ok === true && response.data?.committed === true;
}

/** Persistent, owner-scoped transport buffer; it never changes local UI records.
 * The injected api function owns signing, authentication and durable command replay.
 * SQLite contains queued messages; no successful Google write is claimed until acknowledged.
 */
class ConversationBuffer {
  constructor({ store, api, canonicalSession }) {
    if (!store || typeof api !== 'function' || typeof canonicalSession !== 'function')
      throw new TypeError('store, api and canonicalSession are required');
    Object.assign(this, { store, api, canonicalSession });
    this.initializing = new Map();
    this.flushing = new Map();
  }
  state(owner, id) {
    if (!validId(id) || typeof owner !== 'string' || !owner)
      fail('INVALID_CONTEXT', 'Invalid conversation context.');
    const state = this.store.get('buffer-init:' + id);
    if (!state) fail('BUFFER_NOT_INITIALIZED', 'Initialize this conversation before flushing.');
    if (state.owner !== owner) fail('FORBIDDEN', 'Conversation unavailable for this session.');
    return state;
  }
  init(owner, conversation, requestId) {
    if (
      !conversation ||
      !validId(conversation.id) ||
      !sections.has(conversation.section) ||
      typeof owner !== 'string' ||
      !owner
    )
      fail('INVALID_CONTEXT', 'Invalid conversation context.');
    const key = 'buffer-init:' + conversation.id;
    let state = this.store.get(key);
    if (state) {
      if (state.owner !== owner) fail('FORBIDDEN', 'Conversation unavailable for this session.');
      if (
        state.payload.section !== conversation.section ||
        state.payload.session_id !== this.canonicalSession(owner)
      )
        fail('CONTEXT_CONFLICT', 'A conversation cannot change session or section.');
    } else {
      state = {
        owner,
        payload: {
          id: conversation.id,
          section: conversation.section,
          session_id: this.canonicalSession(owner),
        },
        operationId: 'buffer-' + hash(owner + ':' + conversation.id + ':init').slice(0, 48),
        done: false,
        version: null,
        requestId: String(requestId || '').slice(0, 120),
      };
      this.store.set(key, state);
    }
    // Fully handled fire-and-forget: failed initialization remains durable for ensure/restart.
    void this.ensure(owner, conversation.id).catch(() => {});
    return copy(state);
  }
  ensure(owner, id) {
    const state = this.state(owner, id);
    if (state.done && state.response) return Promise.resolve(copy(state.response));
    if (this.initializing.has(id)) return this.initializing.get(id);
    const task = (async () => {
      const result = await this.api('conversations.upsert', copy(state.payload), state.operationId);
      if (!committed(result) || !Number.isSafeInteger(result.data.version) || result.data.version < 1)
        fail('BUFFER_UNCOMMITTED', 'The backend has not confirmed the conversation.', true);
      this.store.set('buffer-init:' + id, {
        ...state,
        done: true,
        version: result.data.version,
        response: copy(result),
      });
      return result;
    })().finally(() => this.initializing.delete(id));
    this.initializing.set(id, task);
    return task;
  }
  flush(owner, conversation, extraMessages = [], requestId) {
    if (!conversation || !validId(conversation.id)) fail('INVALID_CONTEXT', 'Invalid conversation.');
    const state = this.state(owner, conversation.id);
    if (state.payload.section !== conversation.section)
      fail('CONTEXT_CONFLICT', 'Message section does not match its conversation.');
    if (!Array.isArray(conversation.messages || []) || !Array.isArray(extraMessages))
      fail('INVALID_MESSAGE', 'Messages must be arrays.');
    const immutableInput = copy({ conversation, extraMessages });
    const previous = this.flushing.get(conversation.id) || Promise.resolve();
    const task = previous
      .catch(() => {})
      .then(() => this.flushNow(owner, immutableInput.conversation, immutableInput.extraMessages, requestId));
    this.flushing.set(conversation.id, task);
    task
      .finally(() => {
        if (this.flushing.get(conversation.id) === task) this.flushing.delete(conversation.id);
      })
      .catch(() => {});
    return task;
  }
  async flushNow(owner, conversation, extraMessages, requestId) {
    const state = this.state(owner, conversation.id),
      id = conversation.id;
    let last = await this.ensure(owner, id);
    last = this.store.get('buffer-last:' + id) || last;
    const candidates = new Map();
    for (const message of [...(conversation.messages || []), ...extraMessages]) {
      // A welcome without a durable ID cannot be retried safely; it stays UI-only.
      if (!message || !validId(message.id) || !['user', 'operator', 'assistant'].includes(message.role))
        continue;
      const content = typeof message.text === 'string' ? message.text.trim() : '';
      if (!content || content.length > 6000) fail('INVALID_MESSAGE', 'A message is empty or too long.');
      const key = 'buffer-message:' + id + ':' + message.id;
      let canonical = this.store.get(key);
      if (canonical) {
        if (canonical.role !== message.role || canonical.content !== content)
          fail('MESSAGE_ID_REUSED', 'A message identifier already contains different content.');
      } else {
        const sentAt = message.at || new Date().toISOString();
        if (
          typeof sentAt !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}T/.test(sentAt) ||
          !Number.isFinite(Date.parse(sentAt))
        )
          fail('INVALID_MESSAGE', 'A message timestamp is invalid.');
        canonical = { external_id: message.id, role: message.role, content, sent_at: sentAt };
        this.store.set(key, canonical);
      }
      if (
        candidates.has(message.id) &&
        JSON.stringify(candidates.get(message.id)) !== JSON.stringify(canonical)
      )
        fail('MESSAGE_ID_REUSED', 'A message identifier is not unique.');
      candidates.set(message.id, canonical);
    }
    // Replay any persisted unacknowledged batch before building a different grouping.
    let pending = this.store.get('buffer-pending:' + id);
    if (pending) {
      if (pending.owner !== owner) fail('FORBIDDEN', 'Conversation unavailable for this session.');
      last = await this.sendBatch(owner, id, pending);
    }
    const sent = this.store.get('sent:' + id, {});
    const unsent = [...candidates.values()].filter((message) => !Object.hasOwn(sent, message.external_id));
    for (let offset = 0; offset < unsent.length; offset += 12) {
      const messages = unsent.slice(offset, offset + 12);
      pending = {
        owner,
        payload: { conversation_id: id, section: state.payload.section, messages },
        operationId:
          'buffer-' + hash(id + ':messages:' + messages.map((m) => m.external_id).join('\n')).slice(0, 48),
        requestId: String(requestId || '').slice(0, 120),
      };
      this.store.set('buffer-pending:' + id, pending);
      last = await this.sendBatch(owner, id, pending);
    }
    return last;
  }
  async sendBatch(owner, id, pending) {
    this.state(owner, id);
    const response = await this.api('messages.append', copy(pending.payload), pending.operationId);
    if (!committed(response)) fail('BUFFER_UNCOMMITTED', 'The backend has not confirmed the messages.', true);
    const sent = this.store.get('sent:' + id, {});
    for (const message of pending.payload.messages) sent[message.external_id] = true;
    this.store.set('sent:' + id, sent);
    this.store.set('buffer-pending:' + id, null);
    this.store.set('buffer-last:' + id, copy(response));
    return response;
  }
}
module.exports = { ConversationBuffer };
