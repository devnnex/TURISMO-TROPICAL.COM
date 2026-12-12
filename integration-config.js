/* Public API configuration only. Pages serves this project's own index.html;
   navigation never redirects to another host. Private credentials stay server-side. */
window.TT_INTEGRATION = Object.freeze({
  enabled: false,
  workflowUrl: '',
  authMode: 'session',
  credentials: 'same-origin',
  pollIntervalMs: 15000,
  requestTimeoutMs: 25000,
  maxAttempts: 8,
});
