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
    await context.route('**/api/session', r=>r.fulfill({json:{ok:true,data:{connected: false}}}));
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    let mode = 'uncommitted',
      commands = [];
    await context.route('**/test-workflow', async (route) => {
      const request = route.request().postDataJSON();
      if (request.action === 'sync.pull')
        return route.fulfill({
          json: { ok: true, data: { updates: [], cursor: 0, cursor_epoch: 'test-epoch' } },
        });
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
    assert((await page.locator('#syncStatus').textContent()).includes('revisión'));
    console.log('PASS A version conflict remains visible for review without falsely marking it saved');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('\n6 synchronization journeys passed with a mocked authenticated gateway.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
