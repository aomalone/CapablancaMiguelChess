/* ============================================================================
   CROSS-ORIGIN ISOLATION SHIM
   ----------------------------------------------------------------------------
   Fairy-Stockfish's published WASM is a pthreads build. It needs
   SharedArrayBuffer, which browsers only expose when the page is
   "cross-origin isolated" — i.e. served with:

       Cross-Origin-Opener-Policy:   same-origin
       Cross-Origin-Embedder-Policy: require-corp

   GitHub Pages cannot set response headers. This file works around that by
   registering ITSELF as a service worker, which then re-serves every response
   with those headers attached. Same trick as the well-known coi-serviceworker;
   written out here so there's no third-party file to vendor.

   HOW TO USE — first script in <head>, before anything that touches the engine:
       <script src="coi-serviceworker.js"></script>

   On a cold first visit the page reloads ONCE (the worker can't retrofit
   headers onto the response that loaded it). After that it's transparent.

   NOT NEEDED if you serve from somewhere you control the headers — a plain
   python3 -m http.server does NOT set them, so you need this locally too.

   NOTE: this file is dual-context. The top half runs as a service worker,
   the bottom half runs in the page. `window` is what tells them apart.
   ============================================================================ */

if (typeof window === 'undefined') {

  self.addEventListener('install', () => self.skipWaiting());

  self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    /* Cache-only requests can't be re-fetched; passing them through avoids a
       console error on back/forward navigation. */
    if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;

    event.respondWith(
      fetch(req)
        .then((res) => {
          /* An opaque response (status 0) has no readable headers or body, so
             leave it exactly as-is. Under require-corp it will be blocked
             anyway unless the origin sends CORP — which is why every asset the
             app needs should be same-origin. */
          if (res.status === 0) return res;
          const headers = new Headers(res.headers);
          headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
          headers.set('Cross-Origin-Opener-Policy', 'same-origin');
          headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
          return new Response(res.body, {
            status: res.status,
            statusText: res.statusText,
            headers
          });
        })
        .catch((err) => {
          console.error('[coi] fetch failed:', err);
          return new Response('coi-serviceworker: upstream fetch failed', { status: 502 });
        })
    );
  });

} else {

  (function () {
    /* Capture this NOW — document.currentScript is null inside callbacks. */
    const selfUrl = document.currentScript && document.currentScript.src;

    const note = (msg) => {
      window.__coiStatus = msg;
      console.log('[coi] ' + msg);
    };

    if (window.crossOriginIsolated) { note('already isolated'); return; }

    if (!window.isSecureContext) {
      note('not a secure context — serve over https, or http on localhost. ' +
           'Opening the file directly with file:// will never work.');
      return;
    }
    if (!('serviceWorker' in navigator)) {
      note('no service worker support in this browser');
      return;
    }

    /* Reload guard. If something goes wrong we must not spin forever, so we
       allow exactly one reload attempt per tab session. */
    const KEY = 'coi-reload-attempted';
    const alreadyTried = sessionStorage.getItem(KEY) === '1';

    navigator.serviceWorker.register(selfUrl).then(
      (reg) => {
        note('service worker registered, scope ' + reg.scope);
        reg.addEventListener('updatefound', () => {
          if (!alreadyTried) { sessionStorage.setItem(KEY, '1'); window.location.reload(); }
        });
        /* Registered but not yet controlling this page: one reload hands over. */
        if (reg.active && !navigator.serviceWorker.controller && !alreadyTried) {
          sessionStorage.setItem(KEY, '1');
          window.location.reload();
        }
        if (navigator.serviceWorker.controller) sessionStorage.removeItem(KEY);
      },
      (err) => note('service worker registration failed: ' + err)
    );
  })();

}
