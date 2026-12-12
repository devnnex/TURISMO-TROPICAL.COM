/* Real browser tests; a trusted gateway event is simulated without backend writes. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.TEST_URL || 'http://127.0.0.1:4173';
const script = fs.readFileSync(path.join(__dirname, '../booking-celebration.js'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '../booking-celebration.css'), 'utf8');
const checks = [];
function pass(name) {
  checks.push(name);
  console.log('PASS ' + name);
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    async function load(target = page) {
      await target.goto(base + '/index.html#national');
      await target.addStyleTag({ content: styles });
      await target.addScriptTag({ content: script });
      await target.evaluate(() => {
        TT.update((data) => {
          data.clientSession = {
            id: 'celebration-session',
            threads: { national: 'celebration-conversation' },
          };
          if (!data.conversations.some((c) => c.id === 'celebration-conversation'))
            data.conversations.push({
              id: 'celebration-conversation',
              section: 'national',
              sessionId: 'celebration-session',
              name: 'Viajero de prueba',
              messages: [
                {
                  role: 'assistant',
                  text: 'La reserva se ha realizado con éxito. ¡Confirmada!',
                  at: new Date().toISOString(),
                },
              ],
              updatedAt: new Date().toISOString(),
            });
        });
        window.dispatchEvent(new CustomEvent('tt:external-change'));
      });
    }
    async function send(id, extra = {}, target = page) {
      return target.evaluate(
        ({ id, extra }) => {
          const detail = {
            committed: true,
            source: 'backend',
            section: 'national',
            conversation_id: 'celebration-conversation',
            booking: { id, reference: `TT-${id}`, status: 'confirmed', destination: 'Cartagena' },
            ...extra,
          };
          window.dispatchEvent(new CustomEvent('tt:booking-confirmed', { detail }));
        },
        { id, extra },
      );
    }
    await load();
    assert((await page.locator('#messages').textContent()).includes('reserva se ha realizado con éxito'));
    assert.equal(await page.locator('.booking-success-card').count(), 0);
    assert.equal(await page.locator('.booking-confetti').count(), 0);
    await send('uncommitted', { committed: false });
    await send('wrong-source', { source: 'model' });
    await send('wrong-state', { booking: { id: 'wrong-state', reference: 'TT-WRONG', status: 'pending' } });
    await page.evaluate(() => Promise.resolve());
    assert.equal(await page.locator('.booking-success-card').count(), 0);
    pass('Model prose, uncommitted writes and pending bookings cannot trigger success or confetti');

    await page.locator('#chatInput').focus();
    await send('verified-one');
    await page.locator('.booking-success-card[data-booking-id="verified-one"]').waitFor();
    await page.locator('.booking-confetti').waitFor();
    assert.equal(await page.locator('.booking-success-reference b').textContent(), 'TT-verified-one');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'chatInput');
    assert.equal(await page.locator('.booking-success-card').getAttribute('role'), 'status');
    await page.locator('.booking-confetti').waitFor({ state: 'detached', timeout: 5000 });
    pass('Committed confirmation displays its reference, animates briefly and preserves keyboard focus');

    await page.locator('.booking-success-close').click();
    await send('verified-one');
    await page.evaluate(() => Promise.resolve());
    assert.equal(await page.locator('.booking-success-card').count(), 0);
    await load();
    await send('verified-one');
    await page.evaluate(() => Promise.resolve());
    assert.equal(await page.locator('.booking-success-card').count(), 0);
    pass('Dismissal and a page reload do not replay the same booking celebration');

    await send('other-section', {
      section: 'international',
      conversation_id: '',
      booking: {
        id: 'other-section',
        reference: 'TT-INT',
        status: 'confirmed',
        section: 'international',
        destination: 'Punta Cana',
      },
    });
    await page.locator('.booking-pending-note').waitFor();
    assert.equal(await page.locator('.booking-confetti').count(), 0);
    assert.equal(await page.locator('#sectionPill').textContent(), 'Viajes nacionales');
    await page.locator('.booking-pending-note button').click();
    await page.locator('.booking-confirmation-dialog[open]').waitFor();
    assert((await page.locator('.booking-confirmation-dialog').textContent()).includes('TT-INT'));
    assert.equal(await page.locator('.booking-confetti').count(), 0);
    await page.locator('.booking-confirmation-dialog .booking-success-close').click();
    assert.equal(await page.locator('.booking-pending-note').count(), 0);
    pass('Another section produces a consultable notice without switching sections or interrupting the chat');

    await send('deferred-context', {
      section: 'international',
      conversation_id: '',
      booking: { id: 'deferred-context', reference: 'TT-DEFERRED', status: 'confirmed' },
    });
    await page.locator('.booking-pending-note').waitFor();
    await page.locator('[data-section="international"]').click();
    await page.locator('.booking-success-card[data-booking-id="deferred-context"]').waitFor();
    pass('A deferred confirmation can celebrate when its own section becomes visible');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await send('reduced-motion', {
      section: 'international',
      conversation_id: '',
      booking: { id: 'reduced-motion', reference: 'TT-REDUCED', status: 'confirmed' },
    });
    await page.locator('.booking-success-card[data-booking-id="reduced-motion"]').waitFor();
    assert.equal(await page.locator('.booking-confetti').count(), 0);
    assert.equal(
      await page.locator('.booking-success-card').evaluate((el) => getComputedStyle(el).animationName),
      'none',
    );
    pass('Reduced motion keeps the accessible success state without particle or entrance animation');

    await page.setViewportSize({ width: 320, height: 740 });
    await send('safe-mobile', {
      section: 'international',
      conversation_id: '',
      booking: {
        id: 'safe-mobile',
        reference: '<img src=x onerror="window.injected=true">',
        status: 'confirmed',
        destination: '<script>bad()</script>',
      },
    });
    await page.locator('.booking-success-card[data-booking-id="safe-mobile"]').waitFor();
    assert.equal(await page.evaluate(() => window.injected), undefined);
    assert.equal(await page.locator('.booking-success-card img').count(), 0);
    assert((await page.locator('.booking-success-reference').textContent()).includes('<img src=x'));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    pass('Confirmation values remain text and the success card fits a 320px screen');

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await send('hidden-page', {
      section: 'international',
      conversation_id: '',
      booking: { id: 'hidden-page', reference: 'TT-HIDDEN', status: 'confirmed' },
    });
    await page.evaluate(() => Promise.resolve());
    assert.equal(await page.locator('[data-booking-id="hidden-page"]').count(), 0);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('[data-booking-id="hidden-page"]').waitFor();
    pass('Hidden pages defer their success UI until the traveler returns');

    const second = await context.newPage();
    await load(second);
    await send('cross-tab-once', {}, page);
    // Send with the current section for the first page and the second tab.
    await send('cross-tab-once', { section: 'international', conversation_id: '' }, page);
    await page.locator('[data-booking-id="cross-tab-once"]').waitFor();
    await send('cross-tab-once', {}, second);
    await second.evaluate(() => Promise.resolve());
    assert.equal(await second.locator('[data-booking-id="cross-tab-once"]').count(), 0);
    pass('Persisted confirmation deduplication is shared across tabs');

    await page.evaluate(() =>
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request() {
            return Promise.reject(new DOMException('Locks unavailable', 'SecurityError'));
          },
        },
      }),
    );
    await send('locks-fallback', { section: 'international', conversation_id: '' }, page);
    await page.locator('[data-booking-id="locks-fallback"]').waitFor();
    pass('Unavailable browser locks fall back to visible success without breaking the chat');

    await page.evaluate(() => TTBookingCelebration.destroy());
    assert.equal(await page.locator('.booking-success-card').count(), 0);
    assert.equal(await page.locator('.booking-confetti').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`\n${checks.length} booking celebration journeys passed.`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
