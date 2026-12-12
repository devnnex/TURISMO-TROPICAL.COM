/* Public configuration only. No Apps Script keys, HMAC secrets or n8n API keys here.
   Keep disabled until the authenticated workflow gateway is implemented. */
window.TT_INTEGRATION = Object.freeze({
  enabled: false,
  workflowUrl: '',
  authMode: 'session',
  credentials: 'same-origin',
  pollIntervalMs: 15000,
  requestTimeoutMs: 25000,
  maxAttempts: 8,
});
