const DB_NAME = 'CuervosDefendersDB';
const DB_VERSION = 3;
const STORE_NAME = 'pendingAuthQueue';
const STORE_PERFIL = 'perfil';

function openQueueDB() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
            reject(new Error('IndexedDB no está disponible en este navegador.'));
            return;
        }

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
            if (!db.objectStoreNames.contains(STORE_PERFIL)) {
                db.createObjectStore(STORE_PERFIL, { keyPath: 'id' });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function enqueueOfflineItem(item) {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const payload = {
            ...item,
            status: 'pending',
            attempts: 0,
            createdAt: Date.now()
        };
        const req = store.add(payload);

        req.onsuccess = () => resolve({...payload, id: req.result });
        req.onerror = () => reject(req.error);
    });
}

export async function getPendingItems() {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();

        req.onsuccess = () => {
            const items = (req.result || []).sort((a, b) => a.createdAt - b.createdAt);
            resolve(items);
        };
        req.onerror = () => reject(req.error);
    });
}

export async function removeQueueItem(id) {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(id);

        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

export async function markQueueItemError(id, lastError) {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(id);

        getReq.onsuccess = () => {
            const record = getReq.result;
            if (!record) {
                resolve();
                return;
            }
            record.attempts = (record.attempts || 0) + 1;
            record.lastError = lastError;
            const putReq = store.put(record);
            putReq.onsuccess = () => resolve();
            putReq.onerror = () => reject(putReq.error);
        };
        getReq.onerror = () => reject(getReq.error);
    });
}