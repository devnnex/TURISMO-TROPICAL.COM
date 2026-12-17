/* Real browser tests; notification/Push APIs are mocked, so no OS prompts or pushes occur. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createECDH } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.start_url, './index.html?source=pwa', 'installed app must open the traveler chat');
const ec = createECDH('prime256v1');
ec.generateKeys();
const vapidPublicKey = ec.getPublicKey().toString('base64url');
const mockInit = ({ initialPermission = 'default', configured = false, publicKey = '' }) => {
  if (location.protocol === 'about:') return;
  window.__permission = localStorage.getItem('test-native-permission') || initialPermission;
  window.__permissionRequests = Number(localStorage.getItem('test-permission-requests') || 0);
  window.__subscribeCalls = 0;
  window.__workerMessages = [];
  class TestNotification {
    static get permission() {
      return window.__permission;
    }
    static async requestPermission() {
      window.__permissionRequests++;
      localStorage.setItem('test-permission-requests', String(window.__permissionRequests));
      window.__permission = 'granted';
      localStorage.setItem('test-native-permission', 'granted');
      return 'granted';
    }
  }
  Object.defineProperty(window, 'Notification', { value: TestNotification, configurable: true });
  const subscription = () => ({
    endpoint: 'https://push.example.test/device',
    toJSON: () => ({
      endpoint: 'https://push.example.test/device',
      keys: { p256dh: 'TEST_PUBLIC_KEY', auth: 'TEST_AUTH' },
    }),
    async unsubscribe() {
      localStorage.removeItem('test-subscription');
      return true;
    },
  });
  const registration = {
    active: { postMessage: (message) => window.__workerMessages.push(message) },
    pushManager: {
      async getSubscription() {
        return localStorage.getItem('test-subscription') ? subscription() : null;
      },
      async subscribe() {
        window.__subscribeCalls++;
        localStorage.setItem('test-subscription', 'yes');
        return subscription();
      },
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      ready: Promise.resolve(registration),
      register: async () => registration,
      getRegistration: async () => registration,
      addEventListener() {},
    },
    configurable: true,
  });
  window.TT_NOTIFICATION_CONFIG = configured
    ? { gatewayUrl: '/test-gateway', vapidPublicKey: publicKey }
    : {};
};
const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="manifest" href="manifest.webmanifest"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="pwa.css"><script defer src="shared.js"></script><script defer src="pwa.js"></script><script defer src="notification-center.js"></script></head><body class="admin-page"><div id="adminShell"><div class="admin-main"><header class="admin-topbar"><h1>Agencia de prueba</h1><button id="notificationsButton" class="icon-button">Avisos<span class="notification-dot"></span></button></header><main id="adminContent"></main></div></div><dialog id="appModal" class="modal"><header class="modal-header"><div><span id="modalEyebrow"></span><h2 id="modalTitle"></h2></div><button data-close-modal>Cerrar</button></header><div id="modalBody"></div></dialog><div id="toastStack" role="status"></div></body></html>`;
const gatewayRequests = [];
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/test-gateway') {
    let raw = '';
    req.on('data', (x) => (raw += x));
    req.on('end', () => {
      const body = JSON.parse(raw);
      gatewayRequests.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          data: {
            committed: true,
            subscribed: body.action === 'push.subscribe',
            unsubscribed: body.action === 'push.unsubscribe',
          },
        }),
      );
    });
    return;
  }
  if (pathname === '/' || pathname === '/admin.html' || pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  const types = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ttf': 'font/ttf',
  };
  res.writeHead(200, {
    'Content-Type': types[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
});
async function test() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const errors = [];
  let count = 0;
  const pass = (name) => {
    count++;
    console.log('PASS ' + name);
  };
  try {
    async function contextFor(options = {}) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        reducedMotion: 'reduce',
      });
      await context.addInitScript(mockInit, { ...options, publicKey: vapidPublicKey });
      context.on('page', (page) => page.on('pageerror', (error) => errors.push(String(error))));
      return context;
    }
    const context = await contextFor(),
      page = await context.newPage();
    await page.goto(base + '/admin.html');
    await page.waitForFunction(() => TTNotifications.getState().ready);
    assert.equal(await page.evaluate(() => window.__permissionRequests), 0);
    assert(await page.locator('#enableNotifications').isVisible());
    pass('Loading the admin never requests notification permission');
    await page.locator('#enableNotifications').click();
    await page.waitForFunction(() => TTNotifications.getState().enabled && !TTNotifications.getState().busy);
    assert.equal(await page.evaluate(() => window.__permissionRequests), 1);
    await page.reload();
    await page.waitForFunction(() => TTNotifications.getState().ready);
    assert.equal(await page.evaluate(() => window.__permissionRequests), 1);
    assert.equal(await page.locator('#enableNotifications').count(), 0);
    assert(await page.locator('#disableNotifications').isVisible());
    pass('Explicit activation is remembered; a granted permission is not requested again');
    await page.locator('#disableNotifications').click();
    await page.waitForFunction(() => !TTNotifications.getState().enabled && !TTNotifications.getState().busy);
    await page.reload();
    await page.waitForFunction(() => TTNotifications.getState().ready);
    assert(!(await page.evaluate(() => TTNotifications.getState().enabled)));
    await page.locator('#enableNotifications').click();
    await page.waitForFunction(() => TTNotifications.getState().enabled);
    assert.equal(await page.evaluate(() => window.__permissionRequests), 1);
    pass('Pausing and reactivating app alerts preserves the granted browser permission');
    const valid = {
      source: 'backend',
      committed: true,
      booking: {
        id: 'booking-verified',
        reference: 'TT-VERIFIED',
        status: 'confirmed',
        version: 1,
        destination: 'Cartagena',
      },
    };
    await page.evaluate(async (valid) => {
      await TTNotifications.receive({ ...valid, committed: false });
      await TTNotifications.receive({ ...valid, source: 'model' });
      await TTNotifications.receive({ ...valid, booking: { ...valid.booking, status: 'pending' } });
    }, valid);
    assert.equal(await page.evaluate(() => TTNotifications.getState().unread), 0);
    assert.equal(await page.evaluate(() => window.__workerMessages.length), 0);
    pass('Uncommitted events, model statements and pending reservations cannot notify owners');
    await page.evaluate(async (valid) => {
      await TTNotifications.receive(valid);
      await TTNotifications.receive(valid);
    }, valid);
    assert.equal(await page.evaluate(() => TTNotifications.getState().unread), 1);
    assert.equal(await page.evaluate(() => window.__workerMessages.length), 1);
    await page.reload();
    await page.waitForFunction(() => TTNotifications.getState().ready);
    await page.evaluate((valid) => TTNotifications.receive(valid), valid);
    assert.equal(await page.evaluate(() => TTNotifications.getState().unread), 1);
    assert.equal(await page.evaluate(() => window.__workerMessages.length), 0);
    pass('Reservation ID/version deduplication survives browser reload');
    await page.locator('#notificationsButton').click();
    await page.locator('#appModal').waitFor({ state: 'visible' });
    assert((await page.locator('#modalBody').textContent()).includes('TT-VERIFIED'));
    await page.waitForFunction(() => TTNotifications.getState().unread === 0);
    assert(await page.locator('.notification-badge').isHidden());
    await page.locator('[data-close-modal]').first().click();
    pass('Verified reservations appear in the inbox and read state clears the badge');
    const changeNotice={source:'backend',committed:true,change_request:{id:'change-request-one',action:'reschedule',booking_id:'booking-verified',reference:'TT-VERIFIED',conversation_id:'conversation-one',verified:true}};
    await page.evaluate((notice)=>{
      window.__openedChange=null;
      window.addEventListener('tt:open-booking',event=>window.__openedChange=event.detail,{once:true});
      return TTNotifications.receive(notice);
    },changeNotice);
    await page.waitForFunction(()=>window.__workerMessages.some(message=>message.change_request?.id==='change-request-one'));
    await page.locator('#notificationsButton').click();
    const changeButton=page.locator('[data-change-notice="change-request-one"]');
    await changeButton.waitFor();
    assert((await changeButton.evaluate(el=>el.closest('.notification-inbox-item').textContent)).includes('reprogramar'));
    await changeButton.click();
    await page.waitForFunction(()=>window.__openedChange?.changeRequest?.action==='reschedule');
    assert.equal(await page.evaluate(()=>window.__openedChange.booking_id),'booking-verified');
    pass('Booking change requests appear in the owner inbox and open the verified reservation');
    const unresolved={source:'backend',committed:true,change_request:{id:'change-request-unresolved',action:'cancel',booking_id:'',reference:'Sin referencia',conversation_id:'conversation-unresolved',verified:false}};
    await page.evaluate((notice)=>{
      window.__openedConversation=null;
      window.addEventListener('tt:open-conversation',event=>window.__openedConversation=event.detail,{once:true});
      return TTNotifications.receive(notice);
    },unresolved);
    await page.locator('#notificationsButton').click();
    await page.locator('[data-change-notice="change-request-unresolved"]').click();
    await page.waitForFunction(()=>window.__openedConversation?.id==='conversation-unresolved');
    pass('An unresolved booking change alert opens its customer conversation without exposing personal data');
    const page2 = await context.newPage();
    await page2.goto(base + '/admin.html');
    await page2.waitForFunction(() => TTNotifications.getState().ready);
    const concurrent = {
      ...valid,
      booking: { ...valid.booking, id: 'booking-concurrent', reference: 'TT-CONCURRENT' },
    };
    const priorForwards=await page.evaluate(()=>window.__workerMessages.length);
    await Promise.all([
      page.evaluate((v) => TTNotifications.receive(v), concurrent),
      page2.evaluate((v) => TTNotifications.receive(v), concurrent),
    ]);
    const forwards =
      (await page.evaluate(() => window.__workerMessages.length)) +
      (await page2.evaluate(() => window.__workerMessages.length));
    assert.equal(forwards-priorForwards, 1);
    pass('Atomic IndexedDB claims deduplicate concurrent delivery to two admin tabs');
    await context.close();
    const granted = await contextFor({ initialPermission: 'granted', configured: true }),
      gpage = await granted.newPage();
    await gpage.goto(base + '/admin.html');
    await gpage.waitForFunction(() => TTNotifications.getState().ready);
    assert.equal(await gpage.evaluate(() => window.__permissionRequests), 0);
    assert.equal(await gpage.evaluate(() => window.__subscribeCalls), 0);
    await gpage.locator('#enableNotifications').click();
    await gpage.waitForFunction(() => TTNotifications.getState().subscribed);
    assert.equal(await gpage.evaluate(() => window.__permissionRequests), 0);
    assert.equal(await gpage.evaluate(() => window.__subscribeCalls), 1);
    assert(
      gatewayRequests.some(
        (r) =>
          r.action === 'push.subscribe' &&
          r.payload.subscription.endpoint === 'https://push.example.test/device',
      ),
    );
    pass('VAPID subscription is created by gesture and registered with the authenticated gateway');
    await gpage.reload();
    await gpage.waitForFunction(() => TTNotifications.getState().subscribed);
    assert.equal(await gpage.evaluate(() => window.__subscribeCalls), 0);
    assert.equal(await gpage.evaluate(() => window.__permissionRequests), 0);
    await gpage.locator('#disableNotifications').click();
    await gpage.waitForFunction(
      () => !TTNotifications.getState().enabled && !TTNotifications.getState().busy,
    );
    assert(gatewayRequests.some((r) => r.action === 'push.unsubscribe'));
    pass('Existing subscriptions are reused without a prompt; pausing revokes the endpoint');
    await granted.close();
    const denied = await contextFor({ initialPermission: 'denied' }),
      dpage = await denied.newPage();
    await dpage.goto(base + '/admin.html');
    await dpage.waitForFunction(() => TTNotifications.getState().ready);
    await dpage.locator('#notificationHelp').click();
    assert((await dpage.locator('#modalBody').textContent()).includes('ajustes'));
    assert.equal(await dpage.evaluate(() => window.__permissionRequests), 0);
    pass('A denied permission shows recovery guidance instead of repeatedly prompting');
    await denied.close();
    const native = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      }),
      npage = await native.newPage();
    npage.on('pageerror', (error) => errors.push(String(error)));
    await npage.goto(base + '/admin.html');
    await npage.waitForFunction(() => TTPWA?.supported);
    await npage.evaluate(() => TTPWA.ready);
    await npage.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert(
      await npage.evaluate(
        async () => !!(await caches.match(new URL('assets/icon-192.png', location.href).href)),
      ),
    );
    await native.setOffline(true);
    await npage.goto(base + '/admin.html');
    assert((await npage.locator('h1').textContent()).includes('Agencia de prueba'));
    pass('The real service worker installs an offline shell and local PWA icons');
    await native.close();
    assert.deepEqual(errors, []);
    console.log(
      `\n${count} PWA/notification journeys passed. No real notification permission was requested.`,
    );
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
