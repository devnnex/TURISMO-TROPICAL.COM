/* Optimistic UI outbox for the FUTURE authenticated workflow gateway.
   It intentionally never calls Apps Script directly and never contains server credentials. */
(() => {
  'use strict';
  const defaults = {
    enabled: false,
    workflowUrl: '',
    authMode: 'session',
    credentials: 'same-origin',
    pollIntervalMs: 15000,
    pendingPollIntervalMs: 1000,
    replyTimeoutMs: 45000,
    requestTimeoutMs: 25000,
    maxAttempts: 8,
  };
  let config = { ...defaults, ...window.TT_INTEGRATION },
    sessionToken = '',
    running = false,
    timer = null,
    pollTimer = null,
    lastOrder = 0;
  const panel = document.body.classList.contains('admin-page');
  const queueKey = panel?'turismo-tropical:admin-outbox:v1:':'turismo-tropical:outbox:v1:',
    cursorKey = panel?'turismo-tropical:admin-remote-cursor:v1':'turismo-tropical:remote-cursor:v1';
  const collections = [
    'prospects',
    'requests',
    'customers',
    'conversations',
    'destinations',
    'team',
    'bookings',
  ];
  const versions = new Map();
  const volatileQueue = new Map();
  const pendingReplies = new Map();
  const pollLockKey = panel?'turismo-tropical:admin-poll-start:v1':'turismo-tropical:poll-start:v1';
  const eventChannel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(panel?'tt-admin-events-v1':'tt-sync-events-v1') : null;
  let pollPromise = null,
    pollLastStarted = 0,
    pollBackoffUntil = 0,
    pollFailures = 0,
    pollGeneration = 0;
  let storageWarning = false;
  function loadQueue() {
    const map = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(queueKey)) {
          const item = JSON.parse(localStorage.getItem(key));
          if (item?.id) map.set(item.id, item);
        }
      }
    } catch {}
    for (const [id, item] of volatileQueue) map.set(id, item);
    return [...map.values()].sort(
      (a, b) =>
        (a.order || Date.parse(a.createdAt) * 1000) - (b.order || Date.parse(b.createdAt) * 1000) ||
        a.id.localeCompare(b.id),
    );
  }
  let queue = loadQueue().map((item) => ({
    ...item,
    status: item.status === 'sending' ? 'pending' : item.status,
  }));
  function persist(item) {
    try {
      localStorage.setItem(queueKey + item.id, JSON.stringify(item));
      volatileQueue.delete(item.id);
      return true;
    } catch {
      volatileQueue.set(item.id, item);
      if (!storageWarning) {
        storageWarning = true;
        TT.toast(
          'No hay espacio para guardar la cola de sincronización. Conserva esta pestaña abierta hasta recibir confirmación.',
          'info',
        );
      }
      return false;
    }
  }
  function enabled() {
    return config.enabled === true && !!config.workflowUrl;
  }
  function emit() {
    const pending = queue.filter((x) => x.status !== 'failed').length,
      failed = queue.filter((x) => x.status === 'failed').length;
    window.dispatchEvent(
      new CustomEvent('tt:sync-state', {
        detail: { enabled: enabled(), pending, failed, online: navigator.onLine },
      }),
    );
    renderStatus();
  }
  function enqueue(intent,rollback) {
    if (!enabled()) return null;
    queue = loadQueue();
    lastOrder = Math.max(Date.now() * 1000, lastOrder + 1, ...queue.map((q) => (q.order || 0) + 1));
    const entry = {
      id: TT.id('mutation'),
      intent: structuredClone(intent),
      status: 'pending',
      attempts: 0,
      nextAttemptAt: 0,
      createdAt: new Date().toISOString(),
      order: lastOrder,
      wire: null,
      error: '',
      ...(rollback?{rollback:structuredClone(rollback)}:{}),
    };
    if (intent.type === 'chat.reply.request') {
      const conversation = (TT.read().conversations || []).find(
        (record) => record.id === intent.conversation_id,
      );
      // An optimistic welcome gets the same ID when the first server record arrives.
      entry.knownAssistantIds = (conversation?.messages || []).flatMap((message,index) =>
        message.role === 'assistant' ? [message.id || conversation.id + '.m' + index] : [],
      );
    }
    if (queue.length >= 500) {
      TT.toast('La cola de cambios está llena. Revisa la conexión antes de continuar.', 'info');
      return null;
    }
    queue.push(entry);
    persist(entry);
    emit();
    schedule(0);
    return entry.id;
  }
  function diff(oldRecord, newRecord) {
    const out = {};
    Object.keys(newRecord).forEach((key) => {
      if (
        !['_sync', 'serverVersion'].includes(key) &&
        JSON.stringify(oldRecord?.[key]) !== JSON.stringify(newRecord[key])
      )
        out[key] = newRecord[key];
    });
    return out;
  }
  function capture(before, after) {
    if (!enabled()) return;
    for (const collection of collections) {
      const oldMap = new Map((before[collection] || []).map((r) => [r.id, r]));
      for (const record of after[collection] || []) {
        const old = oldMap.get(record.id);
        if (record.demo === true) continue;
        const patch = diff(old, record);
        if (collection === 'conversations') {
          delete patch.messages;
          if (Object.keys(patch).length) enqueue({ type: 'record.patch', collection, id: record.id, patch });
          const oldIds = new Set((old?.messages || []).map((m, i) => m.id || `${record.id}.m${i}`));
          const added = (record.messages || [])
            .map((m, i) => ({ ...m, id: m.id || `${record.id}.m${i}` }))
            .filter((m) => !oldIds.has(m.id));
          if (added.length)
            enqueue({
              type: 'messages.append',
              collection,
              id: record.id,
              section: record.section,
              messages: added.map((m) => ({
                external_id: m.id,
                role: m.role,
                content: m.text,
                sent_at: m.at,
              })),
            });
        } else if (Object.keys(patch).length)
          enqueue({ type: 'record.patch', collection, id: record.id, patch });
        oldMap.delete(record.id);
      }
      for (const [id, record] of oldMap)
        if (!record.demo) enqueue({ type: 'record.archive', collection, id },panel?record:undefined);
    }
    if (JSON.stringify(before.brand) !== JSON.stringify(after.brand))
      enqueue({ type: 'brand.patch', patch: after.brand });
    for (const [id, context] of Object.entries(after.contexts || {}))
      if (JSON.stringify(before.contexts?.[id]) !== JSON.stringify(context))
        enqueue({ type: 'context.patch', id, patch: context });
  }
  function schedule(delay = 1000) {
    clearTimeout(timer);
    if (enabled()) timer = setTimeout(drain, delay);
  }
  function transientError(message, code = 'NETWORK') {
    const error = new Error(message);
    error.code = code;
    error.retryable = true;
    return error;
  }
  async function transport(action, payload, requestId) {
    if (!enabled()) throw transientError('La integración aún no está configurada.', 'NOT_CONFIGURED');
    if (config.authMode === 'bearer' && !sessionToken) {
      const error = new Error('Falta una sesión autenticada del workflow.');
      error.code = 'SESSION_REQUIRED';
      error.retryable = false;
      throw error;
    }
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      const response = await fetch(config.workflowUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ protocol: 'tt-gateway-v1', action, request_id: requestId, payload }),
        credentials: config.credentials,
        signal: controller.signal,
        redirect: 'follow',
      });
      let body;
      try {
        body = await response.json();
      } catch {
        throw transientError('El workflow no devolvió una respuesta JSON válida.', 'INVALID_RESPONSE');
      }
      if (!response.ok || body.ok !== true) {
        const error = new Error(body.error?.message || 'No fue posible sincronizar el cambio.');
        error.code = body.error?.code || `HTTP_${response.status}`;
        error.retryable = body.error?.retryable ?? (response.status === 429 || response.status >= 500);
        throw error;
      }
      return body.data || {};
    } catch (error) {
      if (error.name === 'AbortError')
        throw transientError(
          'El servidor no confirmó a tiempo. El mismo cambio se reintentará sin duplicarlo.',
          'TIMEOUT',
        );
      if (error instanceof TypeError)
        throw transientError('Sin conexión con el workflow. Tus cambios permanecen pendientes.');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  function pendingFor(collection, id) {
    return queue.filter((item) => item.intent.collection === collection && item.intent.id === id);
  }
  function applyUpdates(updates, sourceMutation) {
    if (!Array.isArray(updates) || !updates.length) return;
    TT.update(
      (data) => {
        for (const item of updates) {
          if (
            !item ||
            !collections.includes(item.collection) ||
            !item.record ||
            typeof item.record.id !== 'string'
          )
            continue;
          const record = item.record,
            version = Number(item.version || record.serverVersion || 0),
            key = `${item.collection}:${record.id}`;
          if (!Array.isArray(data[item.collection])) data[item.collection] = [];
          const index = data[item.collection].findIndex((r) => r.id === record.id),
            local = index >= 0 ? data[item.collection][index] : {};
          const prior = Math.max(versions.get(key) || 0, Number(local.serverVersion || 0));
          if (!Number.isSafeInteger(version) || version < 1 || version < prior) continue;
          versions.set(key, version);
          const overlays = pendingFor(item.collection, record.id).filter((q) => q.id !== sourceMutation);
          if (record.deleted) {
            if (!overlays.length && index >= 0) data[item.collection].splice(index, 1);
            continue;
          }
          const merged = { ...local, ...record, serverVersion: version };
          if (item.collection === 'conversations') {
            const previousIds = new Set((local.messages || []).map((m, i) => m.id || `${record.id}.m${i}`));
            const messages = new Map(
              (local.messages || []).map((m, i) => [
                m.id || `${record.id}.m${i}`,
                { ...m, id: m.id || `${record.id}.m${i}` },
              ]),
            );
            for (const m of record.messages || []) {
              if (m.id) messages.set(m.id, m);
            }
            merged.messages = [...messages.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
            if ((record.messages || []).some((m) => m.role === 'assistant' && m.id && !previousIds.has(m.id)))
              window.dispatchEvent(
                new CustomEvent('tt:chat-complete', { detail: { conversation_id: record.id } }),
              );
          }
          for (const item of overlays) if (item.intent.patch) Object.assign(merged, item.intent.patch);
          if (index >= 0) data[item.collection][index] = merged;
          else data[item.collection].push(merged);
        }
      },
      { remote: true },
    );
    window.dispatchEvent(new CustomEvent('tt:external-change'));
  }
  async function drainUnlocked() {
    if (running || !enabled()) return;
    if (!navigator.onLine) {
      emit();
      schedule(5000);
      return;
    }
    // Reload inside the cross-tab lock. Stable IDs also protect against a crash after commit.
    queue = loadQueue();
    const item = queue[0];
    if (!item || item.status === 'failed') {
      emit();
      return;
    }
    if (item.nextAttemptAt > Date.now()) {
      schedule(Math.min(item.nextAttemptAt - Date.now(), 30000));
      return;
    }
    running = true;
    item.status = 'sending';
    item.attempts++;
    item.wire = item.wire || {
      mutation_id: item.id,
      intent: item.intent,
      expected_version: versions.get(`${item.intent.collection}:${item.intent.id}`) || null,
    };
    persist(item);
    emit();
    try {
      const response = await transport('sync.push', item.wire, item.id);
      if (response.committed !== true)
        throw transientError(
          'El workflow recibió el cambio, pero todavía no confirmó su guardado.',
          'AWAITING_COMMIT',
        );
      if (item.intent.type === 'chat.reply.request' && !response.reply) {
        const conversationId = item.intent.conversation_id;
        const conversation = (TT.read().conversations || []).find((record) => record.id === conversationId);
        pendingReplies.set(conversationId, {
          startedAt: Date.now(),
          waitingNotifiedAt: 0,
          knownIds: new Set(
            item.knownAssistantIds ||
              (conversation?.messages || [])
                .filter((message) => message.role === 'assistant')
                .map((message) => message.id),
          ),
        });
        checkPendingReplies();
        if (pendingReplies.size) schedulePoll(1000);
      }
      // Remove only the acknowledged operation; preserve later changes from another tab.
      try {
        localStorage.removeItem(queueKey + item.id);
      } catch {}
      volatileQueue.delete(item.id);
      queue = loadQueue();
      applyUpdates(response.updates || [], item.id);
      if (response.reply) {
        const reply = response.reply;
        applyUpdates(
          [
            {
              collection: 'conversations',
              version: reply.version,
              record: {
                id: reply.conversation_id,
                messages: [{ id: reply.message_id, role: 'assistant', text: reply.text, at: reply.at }],
              },
            },
          ],
          item.id,
        );
      }
      window.dispatchEvent(new CustomEvent('tt:mutation-committed', { detail: { id: item.id } }));
    } catch (error) {
      queue = loadQueue();
      const pending = queue.find((q) => q.id === item.id);
      if (pending) {
        pending.error = String(error.message).slice(0, 500);
        pending.errorCode = error.code || 'UNKNOWN';
        pending.status =
          error.retryable !== false && item.attempts < config.maxAttempts ? 'retrying' : 'failed';
        pending.attempts = item.attempts;
        pending.nextAttemptAt =
          Date.now() +
          Math.min(60000, 1000 * 2 ** Math.min(item.attempts, 6)) +
          Math.floor(Math.random() * 500);
        persist(pending);
        if(pending.status==='failed'&&item.intent.type==='record.archive'&&pending.rollback){
          TT.update(data=>{
            const records=data[item.intent.collection];
            if(records&&!records.some(record=>record.id===item.intent.id))records.push(pending.rollback);
          },{remote:true});
          window.dispatchEvent(new Event('tt:external-change'));
        }
        if (pending.status === 'failed')
          TT.toast(
            panel?error.message:'Un cambio necesita revisión. Puedes reintentarlo desde el estado de sincronización.',
            'info',
          );
      }
      window.dispatchEvent(
        new CustomEvent('tt:chat-error', {
          detail: { conversation_id: item.intent.conversation_id || item.intent.id, message: error.message },
        }),
      );
    } finally {
      running = false;
      emit();
      if (queue.length) schedule(0);
    }
  }
  async function drain() {
    if (navigator.locks?.request)
      await navigator.locks.request('tt-sync-outbox', { ifAvailable: true }, async (lock) => {
        if (lock) await drainUnlocked();
        else schedule(1000);
      });
    else await drainUnlocked();
  }
  function pollInterval() {
    if (pendingReplies.size) return Math.max(1000, Number(config.pendingPollIntervalMs) || 1000);
    if (document.body.classList.contains('admin-page')) return 5000;
    return Math.max(5000, Number(config.pollIntervalMs) || 15000);
  }
  function schedulePoll(delay = pollInterval()) {
    clearTimeout(pollTimer);
    if (enabled()) pollTimer = setTimeout(pollNow, Math.max(0, delay, pollBackoffUntil - Date.now()));
  }
  function checkPendingReplies() {
    const conversations = TT.read().conversations || [];
    for (const [conversationId, pending] of pendingReplies) {
      const conversation = conversations.find((record) => record.id === conversationId);
      if ((conversation?.messages || []).some((message) => message.role === 'assistant' && message.id && !pending.knownIds.has(message.id))) {
        pendingReplies.delete(conversationId);
        window.dispatchEvent(new CustomEvent('tt:chat-complete', { detail: { conversation_id: conversationId } }));
      } else if (!pending.waitingNotifiedAt && Date.now() - pending.startedAt >= Math.max(30000, Number(config.replyTimeoutMs) || 45000)) {
        pending.waitingNotifiedAt = Date.now();
        window.dispatchEvent(new CustomEvent('tt:chat-waiting', { detail: { conversation_id: conversationId, message: 'Tropi sigue atendiendo tu mensaje. No hace falta enviarlo de nuevo; la respuesta aparecerá aquí.' } }));
      }
    }
  }
  function dispatchGatewayEvents(events, broadcast = true) {
    if (!Array.isArray(events) || !events.length) return;
    window.dispatchEvent(new CustomEvent('tt:gateway-events', { detail: events }));
    for (const event of events)
      if (event.type === 'chat.error' && event.detail?.conversation_id) {
        pendingReplies.delete(event.detail.conversation_id);
        window.dispatchEvent(new CustomEvent('tt:chat-error', { detail: event.detail }));
      }
    if (broadcast) eventChannel?.postMessage({ type: 'gateway-events', events });
  }
  async function pollUnlocked(manual) {
    if (!enabled() || document.visibilityState !== 'visible' || !navigator.onLine) return;
    const generation = pollGeneration;
    let sharedStarted = 0;
    try {
      sharedStarted = Number(localStorage.getItem(pollLockKey) || 0);
    } catch {}
    const wait = Math.max(pollLastStarted, sharedStarted) + 1000 - Date.now();
    if ((!manual && wait > 0) || pollBackoffUntil > Date.now()) {
      schedulePoll(Math.max(wait, pollBackoffUntil - Date.now()));
      return;
    }
    pollLastStarted = Date.now();
    try {
      localStorage.setItem(pollLockKey, String(pollLastStarted));
    } catch {}
    try {
      let cursor = { cursor: 0, cursor_epoch: '' };
      try {
        cursor = JSON.parse(localStorage.getItem(cursorKey) || 'null') || cursor;
      } catch {}
      const response = await transport('sync.pull', cursor, TT.id('poll'));
      if (generation !== pollGeneration || !enabled()) return;
      applyUpdates(response.updates || []);
      dispatchGatewayEvents(response.events);
      checkPendingReplies();
      pollFailures = 0;
      pollBackoffUntil = 0;
      if (response.cursor !== undefined) {
        try {
          localStorage.setItem(
            cursorKey,
            JSON.stringify({ cursor: response.cursor, cursor_epoch: response.cursor_epoch || '' }),
          );
        } catch {}
      }
    } catch (error) {
      if (generation !== pollGeneration) return;
      pollFailures++;
      pollBackoffUntil =
        Date.now() +
        (error.code === 'RATE_LIMIT' || error.code === 'HTTP_429'
          ? 15000
          : Math.min(30000, 1000 * 2 ** Math.min(pollFailures, 5)));
      if (error.code === 'CURSOR_RESET') {
        try {
          localStorage.removeItem(cursorKey);
        } catch {}
      }
      checkPendingReplies();
    }
  }
  function pollNow(manual = false) {
    clearTimeout(pollTimer);
    if (!enabled()) return Promise.resolve();
    if (pollPromise) return pollPromise;
    const operation = navigator.locks?.request
      ? navigator.locks.request('tt-sync-pull-v1', { ifAvailable: true }, async (lock) => {
          if (lock) await pollUnlocked(manual);
        })
      : pollUnlocked(manual);
    pollPromise = Promise.resolve(operation).finally(() => {
      pollPromise = null;
      checkPendingReplies();
      schedulePoll();
    });
    return pollPromise;
  }
  function retry(id) {
    queue = loadQueue();
    queue.forEach((q) => {
      if (!id || q.id === id) {
        q.status = 'pending';
        q.attempts = 0;
        q.nextAttemptAt = 0;
        q.error = '';
        /* Immutable wire is kept: retry uses the same command. */ persist(q);
      }
    });
    emit();
    schedule(10);
  }
  function renderStatus() {
    let el = document.getElementById('syncStatus');
    if (!enabled() || !queue.length) {
      el?.remove();
      return;
    }
    if (!el) {
      el = document.createElement('button');
      el.id = 'syncStatus';
      el.type = 'button';
      el.className = 'sync-status';
      el.setAttribute('aria-live', 'polite');
      el.onclick = showQueue;
      document.body.append(el);
    }
    const failures = queue.filter((q) => q.status === 'failed').length;
    el.dataset.state = failures ? 'error' : queue.length ? 'pending' : 'saved';
    el.textContent = failures
      ? `${failures} cambio(s) requieren revisión`
      : `${navigator.onLine ? 'Guardando' : 'Sin conexión'} · ${queue.length} pendiente(s)`;
  }
  function showQueue() {
    TT.modal(
      'Estado de tus cambios',
      queue.length
        ? `<p class="modal-copy">Los cambios ya se ven en pantalla. Solo se marcan sincronizados después de que el workflow confirme su guardado.</p><div class="request-list">${queue
            .slice(0, 30)
            .map(
              (q) =>
                `<article class="request-card"><strong>${TT.esc(q.intent.type)}</strong><p>${TT.esc(q.status === 'failed' ? 'Requiere revisión' : q.status === 'retrying' ? 'Reintentando' : 'Pendiente')} · Intento ${q.attempts}</p>${q.error ? `<p>${TT.esc(q.error)}</p>` : ''}</article>`,
            )
            .join(
              '',
            )}</div><div class="modal-actions"><button class="primary" id="retrySync">Reintentar cambios</button></div>`
        : '<p class="modal-copy">Todos los cambios enviados han recibido confirmación del workflow.</p>',
    );
    document.getElementById('retrySync')?.addEventListener('click', () => {
      TT.closeModal();
      retry();
    });
  }
  function configure(next) {
    const candidate = { ...config, ...next };
    if (candidate.enabled) {
      let url;
      try {
        url = new URL(candidate.workflowUrl, location.href);
      } catch {
        throw new Error('workflowUrl no válida.');
      }
      if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost')
        throw new Error('El workflow requiere HTTPS.');
      if (/script\.google(?:usercontent)?\.com/.test(url.hostname))
        throw new Error('Usa el gateway autenticado del workflow, no Apps Script desde el navegador.');
      candidate.workflowUrl = url.href;
    }
    config = candidate;
    pollGeneration++;
    clearTimeout(timer);
    clearTimeout(pollTimer);
    if (!enabled()) pendingReplies.clear();
    emit();
    if (enabled()) {
      if(panel){
        const supported=new Set(['requests','bookings','customers','prospects','conversations','team']);
        for(const item of loadQueue()){
          if(item.status==='failed'&&item.errorCode==='ADMIN_ACTION_REVIEW'&&
             ['record.patch','record.archive'].includes(item.intent.type)&&supported.has(item.intent.collection)&&
             (item.intent.type==='record.archive'||item.intent.collection!=='bookings')){
            item.status='pending';item.attempts=0;item.nextAttemptAt=0;persist(item);
          }
        }
      }
      schedule(50);
      pollNow();
    }
  }
  window.TT.sync = {
    get enabled() {
      return enabled();
    },
    configure,
    pollNow: () => pollNow(true),
    enqueue,
    requestReply: (context) => enqueue({ type: 'chat.reply.request', ...context }),
    retry,
    getStatus: () => ({
      enabled: enabled(),
      queue: structuredClone(queue),
      polling: {
        pendingReplies: pendingReplies.size,
        inFlight: !!pollPromise,
        intervalMs: pollInterval(),
        backoffUntil: pollBackoffUntil,
      },
    }),
    setSessionToken(token) {
      sessionToken = String(token || '');
    },
    applyUpdates,
  };
  window.addEventListener('tt:mutation', (event) => capture(event.detail.before, event.detail.after));
  window.addEventListener('online', () => {
    emit();
    schedule(10);
    pollNow();
  });
  window.addEventListener('offline', emit);
  window.addEventListener('storage', (event) => {
    if (event.key?.startsWith(queueKey)) {
      queue = loadQueue();
      emit();
      schedule(100);
    }
  });
  window.addEventListener('tt:chat-complete', (event) => {
    if (pendingReplies.delete(event.detail?.conversation_id)) schedulePoll();
  });
  window.addEventListener('tt:chat-error', (event) => {
    if (pendingReplies.delete(event.detail?.conversation_id)) schedulePoll();
  });
  window.addEventListener('tt:external-change', checkPendingReplies);
  eventChannel?.addEventListener('message', (event) => {
    if (event.data?.type === 'gateway-events') dispatchGatewayEvents(event.data.events, false);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      schedule(100);
      clearTimeout(pollTimer);
      pollNow();
    }
  });
  configure(config);
})();
