// Cache do app para abrir sem internet. Mude a versão a cada deploy.
// cache: 'reload' busca da rede, sem o cache HTTP do navegador (o GitHub Pages manda max-age=600).
const CACHE = 'gastos-v4';
const ARQUIVOS = ['./', 'index.html', 'app.js', 'regras.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-180.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
