export function registerPwa({
  navigatorObj = globalThis.navigator,
  windowObj = globalThis.window,
  installBtn = null,
} = {}) {
  let deferredPrompt = null;

  function syncInstallBtn() {
    if (!installBtn) return;
    installBtn.classList.toggle('hidden', !deferredPrompt);
  }

  if (windowObj?.addEventListener) {
    windowObj.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredPrompt = event;
      syncInstallBtn();
    });
    windowObj.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      syncInstallBtn();
    });
  }

  installBtn?.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    syncInstallBtn();
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // Ignoruj anulowanie instalacji PWA
    }
  });

  syncInstallBtn();

  let registrationPromise = null;
  if (navigatorObj?.serviceWorker?.register && windowObj) {
    const startRegister = () => {
      try {
        registrationPromise = navigatorObj.serviceWorker
          .register('./sw.js', { scope: './' })
          .catch(() => null);
      } catch {
        registrationPromise = Promise.resolve(null);
      }
    };
    if (windowObj.document?.readyState === 'complete') {
      startRegister();
    } else {
      windowObj.addEventListener?.('load', startRegister, { once: true });
    }
  }

  return {
    getRegistration: () => registrationPromise,
    canInstall: () => deferredPrompt !== null,
  };
}
