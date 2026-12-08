const CACHE_NAME = 'cuervos-defenders-v15';
const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './manifest.json',
    './fonts/monogram.ttf',
    './js/firebase-config.js',
    './js/offline-queue.js',
    './js/ranking.js',
    './assets/cuervos-team.png',
    './assets/logo-cuervos.png',
    './assets/enfermera.jpeg',
    './assets/meca.jpg',
    './assets/gastro.jpeg',
    './assets/tics.jpeg',
    './assets/poli.jpeg',
    './assets/sheinbaun.jpg',
    './assets/politico.jpg',
    './assets/pru.jpg',
    './assets/zaid.jpeg',
    './assets/joshua.jpg',
    './assets/luis.jpg',
    './assets/julio.jpg'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);
    if (url.origin !== location.origin) return;

    event.respondWith(
        fetch(event.request)
        .then((response) => {
            if (response && response.status === 200) {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
            }
            return response;
        })
        .catch(() => caches.match(event.request))
    );
});