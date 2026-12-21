const CACHE_NAME = 'cuervos-defenders-v19';
const FIREBASE_PROJECT_ID = 'tower-58d5c';
const FIRESTORE_COLLECTION = 'posts'; // Ajusta si tu colección en Firestore tiene otro nombre
const DB_NAME = 'CuervosDefendersDB';
const DB_VERSION = 3;
const STORE_NAME = 'sync-posts';
const LEGACY_STORE_NAME = 'pendingAuthQueue';
const PROFILE_STORE_NAME = 'perfil';

const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './manifest.json',
    './fonts/monogram.ttf',
    './js/db.js',
    './js/app-shell.js',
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

// --- SINCRONIZACIÓN EN SEGUNDO PLANO (Background Sync) ---

self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-posts') {
        console.log('[SW-Sync] Evento sync "sync-posts" recibido. Iniciando transmisión a Cloud Firestore...');
        event.waitUntil(sincronizarColaFirestore());
    }
});

function abrirIndexedDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, {
                    keyPath: 'id',
                    autoIncrement: true
                });
                store.createIndex('status', 'status', { unique: false });
                store.createIndex('createdAt', 'createdAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
                const legacyStore = db.createObjectStore(LEGACY_STORE_NAME, {
                    keyPath: 'id',
                    autoIncrement: true
                });
                legacyStore.createIndex('status', 'status', { unique: false });
                legacyStore.createIndex('createdAt', 'createdAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(PROFILE_STORE_NAME)) {
                db.createObjectStore(PROFILE_STORE_NAME, { keyPath: 'id' });
            }
        };

        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e.target.error);
    });
}

function obtenerPendientesDeStore(db, storeName) {
    return new Promise((resolve) => {
        if (!db.objectStoreNames.contains(storeName)) {
            resolve([]);
            return;
        }
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
    });
}

function eliminarPendienteDeStore(db, storeName, id) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

function toFirestoreValue(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') {
        return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    }
    if (typeof value === 'object') {
        const fields = {};
        for (const [k, v] of Object.entries(value)) {
            fields[k] = toFirestoreValue(v);
        }
        return { mapValue: { fields } };
    }
    return { stringValue: String(value) };
}

function construirPayloadFirestore(item) {
    const fields = {
        titulo: { stringValue: item.titulo || item.title || 'Sin título' },
        descripcion: { stringValue: item.descripcion || item.contenido || item.body || '' },
        autor: { stringValue: item.autor || item.author || item.email || 'Anónimo' },
        status: { stringValue: 'synced' },
        origen: { stringValue: 'offline-sync' },
        createdAt: { integerValue: String(item.createdAt || Date.now()) },
        syncedAt: { stringValue: new Date().toISOString() }
    };

    if (item.payload && typeof item.payload === 'object') {
        fields.payload = toFirestoreValue(item.payload);
    }

    return { fields };
}

async function sincronizarColaFirestore() {
    try {
        const db = await abrirIndexedDB();
        const pendientesSyncPosts = await obtenerPendientesDeStore(db, STORE_NAME);
        const pendientesLegacy = pendientesSyncPosts.length === 0 ?
            await obtenerPendientesDeStore(db, LEGACY_STORE_NAME) :
            [];

        const storeActivo = pendientesSyncPosts.length > 0 ? STORE_NAME : LEGACY_STORE_NAME;
        const pendientes = pendientesSyncPosts.length > 0 ? pendientesSyncPosts : pendientesLegacy;

        if (!pendientes || pendientes.length === 0) {
            console.log('[SW-Sync] No hay registros pendientes en sync-posts.');
            return;
        }

        console.log(`[SW-Sync] ${pendientes.length} registro(s) en ${storeActivo}. Enviando a Firestore (${FIREBASE_PROJECT_ID})...`);

        const endpoint = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${FIRESTORE_COLLECTION}`;

        for (const item of pendientes) {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(construirPayloadFirestore(item))
            });

            if (res.ok) {
                await eliminarPendienteDeStore(db, storeActivo, item.id);
                console.log(`[SW-Sync] Documento sincronizado y eliminado de ${storeActivo} (id: ${item.id})`);
            } else {
                const errText = await res.text();
                console.error(`[SW-Sync] Error HTTP ${res.status} al enviar id ${item.id}:`, errText);
                throw new Error(`HTTP ${res.status}`);
            }
        }

        const clients = await self.clients.matchAll();
        clients.forEach((client) => {
            client.postMessage({ type: 'SYNC_COMPLETE', collection: FIRESTORE_COLLECTION });
        });

        console.log('[SW-Sync] Sincronización con Cloud Firestore finalizada.');
    } catch (error) {
        console.error('[SW-Sync] Error en sincronización:', error);
        throw error;
    }
}