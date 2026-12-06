/* Manifest-only installation: no worker, offline cache, or lesson changes. */
(function () {
  'use strict';
  if (window.PadhAIInstall) return;
  let host = window;
  try {
    if (window.parent !== window && window.parent.location.origin === window.location.origin) host = window.parent;
  } catch (_) {}

  if (!host.PadhAIInstall) {
    let pending = null;
    let busy = false;
    let installed = host.matchMedia('(display-mode: standalone)').matches || host.navigator.standalone === true;
    const subscribers = new Set();
    const notify = () => subscribers.forEach(fn => fn(installed));
    host.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      pending = event;
      notify();
    });
    host.addEventListener('appinstalled', () => {
      installed = true;
      pending = null;
      notify();
    });
    host.PadhAIInstall = {
      subscribe(fn) { subscribers.add(fn); fn(installed); return () => subscribers.delete(fn); },
      async request() {
        if (installed) return 'installed';
        if (busy) return 'busy';
        if (!pending) return 'manual';
        const event = pending;
        pending = null;
        busy = true;
        try {
          await event.prompt();
          const choice = await event.userChoice;
          return choice.outcome;
        } catch (_) {
          return 'manual';
        } finally { busy = false; }
      }
    };
  }
  window.PadhAIInstall = host.PadhAIInstall;
  const controller = host.PadhAIInstall;
  let isInstalled = false;
  controller.subscribe(installed => {
    isInstalled = installed;
    document.querySelectorAll('[data-padhai-install]').forEach(button => { button.hidden = installed; });
  });
  const observer = new MutationObserver(() => {
    document.querySelectorAll('[data-padhai-install]').forEach(button => {
      button.hidden = isInstalled;
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  function showHelp() {
    let dialog = document.getElementById('padhaiInstallHelp');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'padhaiInstallHelp';
      dialog.className = 'install-help';
      dialog.setAttribute('aria-labelledby', 'padhaiInstallTitle');
      const ios = /iPad|iPhone|iPod/.test(host.navigator.userAgent) || (host.navigator.platform === 'MacIntel' && host.navigator.maxTouchPoints > 1);
      const preview = host.location.hostname === 'localhost' || /^(id-preview|preview|project--)/.test(host.location.hostname);
      dialog.innerHTML = '<h2 id="padhaiInstallTitle">Install PadhAI</h2><p></p><a class="pill" href="https://pdhai.lovable.app" target="_blank" rel="noopener">Open PadhAI</a><form method="dialog"><button class="pill" type="submit">Close</button></form>';
      const text = dialog.querySelector('p');
      if (text) text.textContent = preview
        ? 'Open the published PadhAI site in your phone browser to install it.'
        : ios
          ? 'In Safari, tap Share, then Add to Home Screen and Add.'
          : 'Open your browser menu and choose Install app or Add to Home screen. If unavailable, try Chrome on Android.';
      const link = dialog.querySelector('a');
      if (link) link.hidden = !preview;
      document.body.appendChild(dialog);
    }
    dialog.showModal();
  }
  document.addEventListener('click', async event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('[data-padhai-install]');
    if (!(button instanceof HTMLButtonElement)) return;
    button.disabled = true;
    try {
      const result = await controller.request();
      if (result === 'manual') showHelp();
      if (result === 'installed') button.hidden = true;
    } finally { button.disabled = false; }
  });
})();