/* Public URLs only. The published static entry opens the app next to its private gateway. */
window.TT_PUBLIC_APP_URL = 'https://pulled-kiss-kick-particle.trycloudflare.com';
if(location.hostname==='devnnex.github.io'&&!new URLSearchParams(location.search).has('demo')){
  const target=new URL(location.pathname.endsWith('admin.html')?'admin.html':'index.html',window.TT_PUBLIC_APP_URL+'/');
  target.hash=location.hash;location.replace(target.href);
}
window.TT_INTEGRATION = Object.freeze({
  enabled: false,
  workflowUrl: '',
  authMode: 'session',
  credentials: 'same-origin',
  pollIntervalMs: 15000,
  requestTimeoutMs: 25000,
  maxAttempts: 8,
});
