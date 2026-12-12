/* Progressive enhancement only: never prompts for installation or permissions on load. */
(() => {
  'use strict';
  let installPrompt = null;
  const supported = 'serviceWorker' in navigator && window.isSecureContext;
  const ready = supported
    ? navigator.serviceWorker
        .register(new URL('service-worker.js', document.baseURI), { scope: './' })
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null)
    : Promise.resolve(null);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    window.dispatchEvent(new CustomEvent('tt:pwa-installable'));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.dispatchEvent(new CustomEvent('tt:pwa-installed'));
  });
  window.TTPWA = {
    ready,
    get supported() {
      return supported;
    },
    get installed() {
      return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    },
    get canInstall() {
      return !!installPrompt;
    },
    async install() {
      if (!installPrompt) return { outcome: 'unavailable' };
      const prompt = installPrompt;
      installPrompt = null;
      await prompt.prompt();
      return prompt.userChoice;
    },
  };
})();
