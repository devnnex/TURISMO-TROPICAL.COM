/* A celebration is an effect of a committed reservation, never an interpretation
   of the model's prose. The authenticated gateway owns the trusted event boundary. */
(() => {
  'use strict';
  if (window.TTBookingCelebration) return;

  const keyPrefix = 'turismo-tropical:celebration:v1:';
  const pending = new Map();
  const memorySeen = new Set();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let canvas = null;
  let frame = 0;
  let flushScheduled = false;
  let flushing = false;
  let notice = null;
  let confirmationDialog = null;
  let destroyed = false;
  const frameRequest = window.requestAnimationFrame.bind(window);
  const frameCancel = window.cancelAnimationFrame.bind(window);

  function seen(id) {
    if (memorySeen.has(id)) return true;
    try {
      return !!localStorage.getItem(keyPrefix + id);
    } catch {
      return false;
    }
  }

  function markSeen(id) {
    memorySeen.add(id);
    try {
      localStorage.setItem(keyPrefix + id, new Date().toISOString());
    } catch {
      /* In-memory dedup remains active. */
    }
  }

  function normalize(detail) {
    if (!detail || detail.committed !== true || detail.source !== 'backend') return null;
    const booking = detail.booking;
    if (!booking || booking.status !== 'confirmed') return null;
    if (typeof booking.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,119}$/.test(booking.id))
      return null;
    if (typeof booking.reference !== 'string' || !booking.reference.trim() || booking.reference.length > 160)
      return null;
    const section = detail.section || booking.section || '';
    const conversationId = detail.conversation_id || booking.conversation_id || '';
    if (
      section &&
      !['inspiration', 'national', 'international', 'getaways', 'flights', 'bookings'].includes(section)
    )
      return null;
    if (conversationId && (typeof conversationId !== 'string' || conversationId.length > 160)) return null;
    return {
      id: booking.id,
      reference: booking.reference.trim(),
      destination: typeof booking.destination === 'string' ? booking.destination.slice(0, 180) : '',
      section,
      conversationId,
    };
  }

  function currentContext() {
    try {
      return window.TurismoTropicalChat?.getContext?.() || null;
    } catch {
      return null;
    }
  }

  function canPresent(record) {
    if (
      document.visibilityState !== 'visible' ||
      !document.querySelector('.travel-page .chat-panel .chat-header')
    )
      return false;
    const context = currentContext();
    if (record.section && context?.section !== record.section) return false;
    if (record.conversationId && context?.conversation_id !== record.conversationId) return false;
    return true;
  }

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function makeSummary(record, dialog = false) {
    const card = element(
      'section',
      dialog ? 'booking-success-card booking-success-dialog-card' : 'booking-success-card',
    );
    card.dataset.bookingId = record.id;
    if (!dialog) {
      card.setAttribute('role', 'status');
      card.setAttribute('aria-live', 'polite');
      card.setAttribute('aria-atomic', 'true');
    }
    const symbol = element('span', 'booking-success-symbol', '✓');
    symbol.setAttribute('aria-hidden', 'true');
    const copy = element('div', 'booking-success-copy');
    const heading = element(dialog ? 'h2' : 'strong', 'booking-success-title', 'Tu reserva está confirmada');
    if (dialog) heading.id = 'bookingConfirmationTitle';
    const reference = element('p', 'booking-success-reference');
    reference.append(document.createTextNode('Referencia '), element('b', '', record.reference));
    copy.append(heading, reference);
    if (record.destination) copy.append(element('p', 'booking-success-destination', record.destination));
    const close = element('button', 'booking-success-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar confirmación de reserva');
    close.addEventListener('click', () => {
      if (dialog) confirmationDialog?.close();
      else card.remove();
    });
    card.append(symbol, copy, close);
    return card;
  }

  function showInline(record) {
    const panel = document.querySelector('.travel-page .chat-panel');
    const header = panel?.querySelector('.chat-header');
    if (!panel || !header) return false;
    panel.querySelector('.booking-success-card')?.remove();
    header.insertAdjacentElement('afterend', makeSummary(record));
    markSeen(record.id);
    pending.delete(record.id);
    updateNotice();
    burst(panel);
    window.dispatchEvent(new CustomEvent('tt:booking-celebrated', { detail: { booking_id: record.id } }));
    return true;
  }

  function showDetails(record) {
    // A different conversation never steals focus. This dialog opens only after
    // the traveler explicitly selects its notice.
    if (document.visibilityState !== 'visible') return;
    if (document.querySelector('dialog[open]')) return;
    confirmationDialog?.remove();
    confirmationDialog = element('dialog', 'booking-confirmation-dialog');
    confirmationDialog.setAttribute('aria-labelledby', 'bookingConfirmationTitle');
    confirmationDialog.append(makeSummary(record, true));
    confirmationDialog.addEventListener(
      'close',
      () => {
        confirmationDialog?.remove();
        confirmationDialog = null;
      },
      { once: true },
    );
    confirmationDialog.addEventListener('click', (event) => {
      if (event.target !== confirmationDialog) return;
      const rect = confirmationDialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        confirmationDialog.close();
    });
    document.body.append(confirmationDialog);
    confirmationDialog.showModal();
    markSeen(record.id);
    pending.delete(record.id);
    updateNotice();
  }

  function updateNotice() {
    for (const [id] of pending) if (seen(id)) pending.delete(id);
    notice?.remove();
    notice = null;
    if (!pending.size || document.visibilityState !== 'visible') return;
    const panel = document.querySelector('.travel-page .chat-panel');
    if (!panel) return;
    const record = pending.values().next().value;
    notice = element('aside', 'booking-pending-note');
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    const text = element(
      'p',
      '',
      pending.size === 1 ? 'Tienes una reserva confirmada.' : `Tienes ${pending.size} reservas confirmadas.`,
    );
    const button = element('button', '', 'Ver confirmación');
    button.type = 'button';
    button.addEventListener('click', () => showDetails(record));
    notice.append(text, button);
    panel.querySelector('.composer-area')?.insertAdjacentElement('beforebegin', notice);
    if (!notice.isConnected) {
      notice.remove();
      notice = null;
    }
  }

  function stopBurst() {
    if (frame) frameCancel(frame);
    frame = 0;
    canvas?.remove();
    canvas = null;
  }

  function burst(panel) {
    stopBurst();
    if (motion.matches || document.visibilityState !== 'visible') return;
    const rect = panel.getBoundingClientRect();
    const width = Math.max(1, Math.min(window.innerWidth, rect.width));
    const height = Math.max(1, Math.min(window.innerHeight, rect.height));
    if (width < 120 || height < 80) return;
    const surface = element('canvas', 'booking-confetti');
    surface.setAttribute('aria-hidden', 'true');
    surface.dataset.bookingConfetti = 'true';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    surface.width = Math.round(width * dpr);
    surface.height = Math.round(height * dpr);
    Object.assign(surface.style, {
      left: `${Math.max(0, rect.left)}px`,
      top: `${Math.max(0, rect.top)}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
    const ctx = surface.getContext('2d', { alpha: true });
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const colors = ['#03a598', '#36c6f0', '#f4a72d', '#ffe6a8', '#2458ab', '#ec6b5d'];
    const count = width < 500 ? 94 : 158;
    const particles = Array.from({ length: count }, (_, index) => {
      const side = index % 2 ? 0.07 : 0.93;
      const depth = .6 + Math.random()*.65;
      return {
        x: width * side, depth, delay: index % 3 === 0 ? 320 : 0,
        y: Math.min(height * 0.68, height - 16),
        vx: (side < .5 ? 1 : -1) * width * (.16 + Math.random() * .65),
        vy: -Math.sqrt(2 * 540 * height * (.22 + Math.random() * .54)),
        size: depth * (3 + Math.random() * 4),
        spin: (Math.random() - 0.5) * 12,
        rotation: Math.random() * Math.PI * 2,
        color: colors[index % colors.length],
        phase: Math.random() * Math.PI,
        shape: index % 6 === 0 ? 'star' : index % 4 === 0 ? 'circle' : 'ribbon',
      };
    });
    canvas = surface;
    document.body.append(surface);
    let start = 0;
    let previous = 0;
    function draw(timestamp) {
      if (destroyed || canvas !== surface || document.visibilityState !== 'visible' || motion.matches) {
        stopBurst();
        return;
      }
      if (!start) {
        start = timestamp;
        previous = timestamp;
      }
      const elapsed = timestamp - start;
      const delta = Math.min((timestamp - previous) / 1000, 0.035);
      previous = timestamp;
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = Math.min(1, Math.max(0, (2400 - elapsed) / 500));
      for (const p of particles) {
        if (elapsed < p.delay) continue;
        p.vy += 540 * delta;
        p.x += Math.cos(elapsed / 120 + p.phase) * 30 * delta;
        p.vx *= Math.exp(-0.9 * delta);
        p.x += p.vx * delta;
        p.y += p.vy * delta;
        p.rotation += p.spin * delta;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        if (p.shape === 'star') {
          const r=p.size*(1+.22*Math.sin(elapsed/90+p.phase));
          ctx.beginPath();ctx.moveTo(0,-r);
          ctx.quadraticCurveTo(0,0,r,0);ctx.quadraticCurveTo(0,0,0,r);
          ctx.quadraticCurveTo(0,0,-r,0);ctx.quadraticCurveTo(0,0,0,-r);
          ctx.fill();
        } else if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else
          ctx.fillRect(
            -p.size / 2,
            -p.size,
            p.size * (0.45 + Math.abs(Math.cos(elapsed / 190 + p.phase)) * 0.55),
            p.size * 1.8,
          );
        ctx.restore();
      }
      if (elapsed >= 2400) {
        stopBurst();
        return;
      }
      frame = frameRequest(draw);
    }
    frame = frameRequest(draw);
  }

  async function present(record) {
    const action = () => {
      if (seen(record.id)) {
        pending.delete(record.id);
        updateNotice();
        return 'duplicate';
      }
      if (!canPresent(record)) return 'deferred';
      return showInline(record) ? 'shown' : 'deferred';
    };
    if (navigator.locks?.request) {
      try {
        return await navigator.locks.request(`tt-celebration:${record.id}`, action);
      } catch {
        return action();
      }
    }
    return action();
  }

  async function flush() {
    if (flushing || destroyed) return;
    flushing = true;
    try {
      for (const record of [...pending.values()]) {
        if (canPresent(record)) await present(record);
      }
      updateNotice();
    } finally {
      flushing = false;
      if ([...pending.values()].some((record) => canPresent(record) && !seen(record.id))) scheduleFlush();
    }
  }

  function scheduleFlush() {
    if (flushScheduled || destroyed) return;
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      void flush();
    });
  }

  function consume(detail) {
    if (destroyed || !document.querySelector('.travel-page .chat-panel')) return 'ignored';
    const record = normalize(detail);
    if (!record) return 'ignored';
    if (seen(record.id)) return 'duplicate';
    pending.set(record.id, record);
    scheduleFlush();
    return canPresent(record) ? 'scheduled' : 'deferred';
  }

  function handleEvent(event) {
    consume(event.detail);
  }
  function handleVisibility() {
    if (document.visibilityState !== 'visible') stopBurst();
    else scheduleFlush();
  }
  function handleClick(event) {
    if (event.target.closest('[data-section]')) scheduleFlush();
  }
  function handleStorage(event) {
    if (event.key?.startsWith(keyPrefix)) {
      pending.delete(event.key.slice(keyPrefix.length));
      updateNotice();
    }
  }
  function destroy() {
    destroyed = true;
    stopBurst();
    pending.clear();
    notice?.remove();
    document.querySelector('.booking-success-card')?.remove();
    confirmationDialog?.remove();
    window.removeEventListener('tt:booking-confirmed', handleEvent);
    window.removeEventListener('tt:external-change', scheduleFlush);
    window.removeEventListener('tt:section-changed', scheduleFlush);
    window.removeEventListener('hashchange', scheduleFlush);
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener('resize', stopBurst);
    window.removeEventListener('pagehide', stopBurst);
    document.removeEventListener('visibilitychange', handleVisibility);
    document.removeEventListener('click', handleClick);
    motion.removeEventListener?.('change', stopBurst);
  }

  window.TTBookingCelebration = {
    consume,
    destroy,
    getStatus: () => ({ pending: pending.size, animating: !!canvas }),
  };
  window.addEventListener('tt:booking-confirmed', handleEvent);
  window.addEventListener('tt:external-change', scheduleFlush);
  window.addEventListener('tt:section-changed', scheduleFlush);
  window.addEventListener('hashchange', scheduleFlush);
  window.addEventListener('storage', handleStorage);
  window.addEventListener('resize', stopBurst, { passive: true });
  document.addEventListener('visibilitychange', handleVisibility);
  document.addEventListener('click', handleClick, { passive: true });
  motion.addEventListener?.('change', stopBurst);
  window.addEventListener('pagehide', stopBurst);
})();
