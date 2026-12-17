const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.TEST_URL || 'http://127.0.0.1:4173';
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        reducedMotion: 'reduce',
      }),
      page = await context.newPage();
    await context.route('**/api/session', (r) =>
      r.fulfill({ json: { ok: true, data: { connected: false, demo: true } } }),
    );
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    let mode = 'uncommitted',
      commands = [];
    let pulls = 0,
      activePulls = 0,
      maxActivePulls = 0,
      pullDelay = 0,
      asyncReply = null,
      asyncPulls = 0;
    await context.route('**/test-workflow', async (route) => {
      const request = route.request().postDataJSON();
      if (request.action === 'sync.pull') {
        pulls++;
        activePulls++;
        maxActivePulls = Math.max(maxActivePulls, activePulls);
        if (pullDelay) await new Promise((resolve) => setTimeout(resolve, pullDelay));
        const data = { updates: [], cursor: 0, cursor_epoch: 'test-epoch', events: [] };
        if (asyncReply && ++asyncPulls >= 2) {
          data.updates = [
            {
              collection: 'conversations',
              version: 6,
              record: {
                id: asyncReply,
                messages: [
                  {
                    id: 'server-polled-reply',
                    role: 'assistant',
                    text: 'Respuesta recibida por polling adaptativo.',
                    at: new Date().toISOString(),
                  },
                ],
              },
            },
          ];
          data.events = [
            {
              type: 'booking.confirmed',
              detail: {
                source: 'backend',
                committed: true,
                booking: { id: 'polled-booking', version: 1, status: 'confirmed', reference: 'TT-POLLED' },
              },
            },
          ];
          asyncReply = null;
        }
        try {
          return await route.fulfill({ json: { ok: true, data } });
        } finally {
          activePulls--;
        }
      }
      commands.push(request);
      if (mode === 'uncommitted') return route.fulfill({ json: { ok: true, data: { committed: false } } });
      if (mode === 'conflict')
        return route.fulfill({
          json: {
            ok: false,
            error: { code: 'VERSION_CONFLICT', message: 'Changed on server', retryable: false },
          },
        });
      const data = { committed: true, updates: [] };
      if (mode === 'reply-before-ack' && request.payload.intent.type === 'chat.reply.request') {
        await page.evaluate(
          (id) =>
            TT.sync.applyUpdates([
              {
                collection: 'conversations',
                version: 7,
                record: {
                  id,
                  messages: [
                    {
                      id: 'server-before-ack',
                      role: 'assistant',
                      text: 'Respuesta que llega antes del acuse.',
                      at: new Date().toISOString(),
                    },
                  ],
                },
              },
            ]),
          request.payload.intent.conversation_id,
        );
        data.reply_pending = true;
        return route.fulfill({ json: { ok: true, data } });
      }
      if (mode === 'async' && request.payload.intent.type === 'chat.reply.request') {
        asyncReply = request.payload.intent.conversation_id;
        asyncPulls = 0;
        data.reply_pending = true;
        return route.fulfill({ json: { ok: true, data } });
      }
      if (mode === 'stalled' && request.payload.intent.type === 'chat.reply.request') {
        data.reply_pending = true;
        return route.fulfill({ json: { ok: true, data } });
      }
      if (request.payload.intent.type === 'chat.reply.request')
        data.reply = {
          conversation_id: request.payload.intent.conversation_id,
          message_id: 'server-reply-one',
          text: 'Respuesta del gateway de prueba.',
          at: new Date().toISOString(),
          version: 4,
        };
      return route.fulfill({ json: { ok: true, data } });
    });
    await page.goto(base);
    await page.evaluate(() =>
      TT.sync.configure({
        enabled: true,
        workflowUrl: location.origin + '/test-workflow',
        pollIntervalMs: 60000,
      }),
    );
    await page.evaluate(() =>
      TT.update((d) =>
        d.requests.push({
          id: 'optimistic-request',
          name: 'Visible inmediatamente',
          email: 'test@example.com',
          destination: 'Cartagena',
          status: 'Nueva',
          notes: 'Primer cambio',
        }),
      ),
    );
    assert.equal(
      await page.evaluate(() => TT.read().requests.find((r) => r.id === 'optimistic-request').name),
      'Visible inmediatamente',
    );
    await page.waitForFunction(() => TT.sync.getStatus().queue[0]?.status === 'retrying');
    assert.equal(await page.evaluate(() => TT.sync.getStatus().queue.length), 1);
    const stableId = commands[0].request_id,
      wire = JSON.stringify(commands[0].payload);
    console.log('PASS UI updates immediately; an accepted but uncommitted response stays pending');
    await page.reload();
    assert.equal(await page.evaluate(() => TT.sync.getStatus().queue.length), 1);
    assert.equal(await page.evaluate(() => TT.sync.enabled), false);
    mode = 'success';
    await page.evaluate(() => {
      TT.sync.configure({
        enabled: true,
        workflowUrl: location.origin + '/test-workflow',
        pollIntervalMs: 60000,
      });
      TT.sync.retry();
    });
    await page.waitForFunction(() => TT.sync.getStatus().queue.length === 0);
    assert.equal(commands.at(-1).request_id, stableId);
    assert.equal(JSON.stringify(commands.at(-1).payload), wire);
    console.log('PASS Durable outbox survives reload and retries the same immutable command');
    await page.evaluate(() => TT.sync.configure({ enabled: false }));
    await page.evaluate(() =>
      TT.sync.applyUpdates([
        {
          collection: 'requests',
          version: 4,
          record: {
            id: 'remote-record',
            name: 'Canonical name',
            notes: 'Canonical note',
            destination: 'Demo',
            status: 'Nueva',
          },
        },
      ]),
    );
    await page.reload();
    await page.evaluate(() =>
      TT.sync.applyUpdates([
        { collection: 'requests', version: 3, record: { id: 'remote-record', name: 'Stale name' } },
      ]),
    );
    assert.equal(
      await page.evaluate(() => TT.read().requests.find((r) => r.id === 'remote-record').name),
      'Canonical name',
    );
    console.log('PASS Older remote versions cannot overwrite a newer record after reload');
    await context.setOffline(true);
    await page.evaluate(() => {
      TT.sync.configure({
        enabled: true,
        workflowUrl: location.origin + '/test-workflow',
        pollIntervalMs: 60000,
      });
      TT.update((d) => {
        d.requests.find((r) => r.id === 'remote-record').notes = 'New local edit while offline';
      });
      TT.sync.applyUpdates([
        {
          collection: 'requests',
          version: 5,
          record: { id: 'remote-record', name: 'Server name', notes: 'Old remote note' },
        },
      ]);
    });
    assert.equal(
      await page.evaluate(() => TT.read().requests.find((r) => r.id === 'remote-record').notes),
      'New local edit while offline',
    );
    assert.equal(
      await page.evaluate(() => TT.read().requests.find((r) => r.id === 'remote-record').name),
      'Server name',
    );
    await context.setOffline(false);
    await page.evaluate(() => TT.sync.retry());
    await page.waitForFunction(() => TT.sync.getStatus().queue.length === 0);
    console.log('PASS Remote updates preserve newer offline field edits and resume on reconnection');
    commands = [];
    await page.locator('#chatInput').fill('Consulta real para el gateway de prueba.');
    await page.locator('#chatForm').evaluate((f) => f.requestSubmit());
    await page.waitForFunction(() =>
      document.getElementById('messages').textContent.includes('Respuesta del gateway de prueba.'),
    );
    assert.deepEqual(
      commands.slice(0, 3).map((c) => c.payload.intent.type),
      ['record.patch', 'messages.append', 'chat.reply.request'],
    );
    assert(await page.locator('#typingIndicator').isHidden());
    console.log('PASS Gateway mode sends ordered intents and displays its reply instead of a demo response');
    await page.evaluate(() => TT.sync.configure({ pollIntervalMs: 15000 }));
    pullDelay = 1300;
    maxActivePulls = 0;
    await page.evaluate(() => Promise.all(Array.from({ length: 5 }, () => TT.sync.pollNow())));
    assert.equal(maxActivePulls, 1);
    pullDelay = 0;
    console.log('PASS Concurrent pollNow calls share one network request without overlapping polls');
    mode = 'async';
    await page.evaluate(() => {
      window.__gatewayEvents = [];
      window.__emptyPollRenders = 0;
      window.addEventListener('tt:gateway-events', (event) => window.__gatewayEvents.push(...event.detail));
      window.addEventListener('tt:external-change', () => window.__emptyPollRenders++);
      const conversation = TT.read().conversations.find((c) =>
        (c.messages || []).some((m) => m.text === 'Respuesta del gateway de prueba.'),
      );
      TT.sync.requestReply({ conversation_id: conversation.id, section: conversation.section });
    });
    await page.waitForFunction(() => TT.sync.getStatus().polling.pendingReplies === 1);
    assert.equal(await page.evaluate(() => TT.sync.getStatus().polling.intervalMs), 1000);
    await page.waitForFunction(() =>
      TT.read().conversations.some((c) => (c.messages || []).some((m) => m.id === 'server-polled-reply')),
    );
    assert.equal(await page.evaluate(() => TT.sync.getStatus().polling.pendingReplies), 0);
    assert.equal(await page.evaluate(() => TT.sync.getStatus().polling.intervalMs), 15000);
    assert.equal(
      await page.evaluate(() => window.__gatewayEvents.filter((e) => e.type === 'booking.confirmed').length),
      1,
    );
    const afterReplyPulls = pulls;
    await new Promise((resolve) => setTimeout(resolve, 1400));
    assert.equal(pulls, afterReplyPulls);
    await page.evaluate(() => document.body.classList.add('admin-page'));
    assert.equal(await page.evaluate(() => TT.sync.getStatus().polling.intervalMs), 5000);
    await page.evaluate(() => document.body.classList.remove('admin-page'));
    console.log(
      'PASS An acknowledged chat polls every second until reply, forwards booking events, then returns to 15s client / 5s admin idle',
    );
    const renderCount = await page.evaluate(() => window.__emptyPollRenders);
    await page.evaluate(() => TT.sync.pollNow());
    assert.equal(await page.evaluate(() => window.__emptyPollRenders), renderCount);
    console.log('PASS Empty background polls do not rerender the conversation interface');
    mode = 'reply-before-ack';
    await page.evaluate(() => {
      const conversation = TT.read().conversations.find((c) =>
        (c.messages || []).some((m) => m.id === 'server-polled-reply'),
      );
      TT.sync.requestReply({ conversation_id: conversation.id, section: conversation.section });
    });
    await page.waitForFunction(() => TT.sync.getStatus().queue.length === 0);
    assert.equal(await page.evaluate(() => TT.sync.getStatus().polling.pendingReplies), 0);
    console.log(
      'PASS A reply arriving before its mutation acknowledgment does not leave a phantom pending poll',
    );
    mode = 'stalled';
    await page.evaluate(() => {
      window.__chatWaiting = 0;
      window.addEventListener('tt:chat-waiting', () => window.__chatWaiting++);
      const conversation = TT.read().conversations.find((c) =>
        (c.messages || []).some((m) => m.id === 'server-polled-reply'),
      );
      TT.sync.requestReply({ conversation_id: conversation.id, section: conversation.section });
    });
    await page.waitForFunction(() => TT.sync.getStatus().polling.pendingReplies === 1);
    await page.evaluate(() => {
      window.__realDateNow = Date.now.bind(Date);
      Date.now = () => window.__realDateNow() + 60000;
    });
    await page.waitForFunction(() => window.__chatWaiting === 1, { timeout: 5000 });
    assert.equal(await page.evaluate(() => TT.sync.getStatus().polling.pendingReplies), 1);
    await page.evaluate(() => {
      Date.now = window.__realDateNow;
      delete window.__realDateNow;
    });
    asyncReply = await page.evaluate(() =>
      TT.read().conversations.find((c) => (c.messages || []).some((m) => m.id === 'server-polled-reply')).id,
    );
    await page.evaluate(
      (conversationId) => {
        TT.sync.applyUpdates([{
          collection: 'conversations',
          version: 9,
          record: {
            id: conversationId,
            messages: [{ id: 'server-late-reply', role: 'assistant', text: 'Respuesta que llegó después de la espera.', at: new Date().toISOString() }],
          },
        }]);
      },
      asyncReply,
    );
    await page.waitForFunction(() => TT.sync.getStatus().polling.pendingReplies === 0);
    assert.equal(await page.evaluate(() => window.__chatWaiting), 1);
    console.log('PASS A slow reply shows a waiting status and remains pending until the answer arrives');
    mode = 'conflict';
    await page.evaluate(() =>
      TT.update((d) => {
        d.requests.find((r) => r.id === 'remote-record').notes = 'Conflicting edit';
      }),
    );
    await page.waitForFunction(() => TT.sync.getStatus().queue[0]?.status === 'failed');
    assert.equal(
      await page.evaluate(() => TT.read().requests.find((r) => r.id === 'remote-record').notes),
      'Conflicting edit',
    );
    assert.equal(await page.evaluate(()=>TT.sync.getStatus().queue[0].errorCode),'VERSION_CONFLICT');
    assert.equal(await page.locator('#syncStatus').count(),0);
    assert.equal(await page.getByText('Un cambio necesita revisión.',{exact:false}).count(),0);
    console.log('PASS A version conflict remains in the internal queue without showing technical status in the panel');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('\n10 synchronization journeys passed with a mocked authenticated gateway.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
