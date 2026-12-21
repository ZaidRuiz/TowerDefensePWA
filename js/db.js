import { doc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import { db as firestoreDb } from './firebase-config.js';

const DB_NAME = 'CuervosDefendersDB';
const DB_VERSION = 3;
const STORE_PERFIL = 'perfil';
const STORE_QUEUE = 'pendingAuthQueue';
const STORE_SYNC_POSTS = 'sync-posts';
const PROFILES_COLLECTION = 'perfiles';

export function abrirDB() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
            reject(new Error('IndexedDB no está disponible en este navegador.'));
            return;
        }

        const req = indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event) => {
            const db = event.target.result;

            if (!db.objectStoreNames.contains(STORE_SYNC_POSTS)) {
                const postsStore = db.createObjectStore(STORE_SYNC_POSTS, {
                    keyPath: 'id',
                    autoIncrement: true
                });
                postsStore.createIndex('status', 'status', { unique: false });
                postsStore.createIndex('createdAt', 'createdAt', { unique: false });
            }

            if (!db.objectStoreNames.contains(STORE_QUEUE)) {
                const queueStore = db.createObjectStore(STORE_QUEUE, {
                    keyPath: 'id',
                    autoIncrement: true
                });
                queueStore.createIndex('status', 'status', { unique: false });
                queueStore.createIndex('createdAt', 'createdAt', { unique: false });
            }

            if (!db.objectStoreNames.contains(STORE_PERFIL)) {
                db.createObjectStore(STORE_PERFIL, { keyPath: 'id' });
            }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export async function guardarPerfilLocal(datos) {
    const db = await abrirDB();
    const registro = {
        id: 'usuario_activo',
        nombre: datos.nombre || '',
        alias: datos.alias || '',
        rol: datos.rol || '',
        updatedAt: new Date().toISOString()
    };

    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PERFIL, 'readwrite');
        tx.objectStore(STORE_PERFIL).put(registro);
        tx.oncomplete = () => resolve(registro);
        tx.onerror = () => reject(tx.error);
    });
}

export async function obtenerPerfilLocal() {
    const db = await abrirDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PERFIL, 'readonly');
        const req = tx.objectStore(STORE_PERFIL).get('usuario_activo');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
    });
}

export async function sincronizarPerfilFirestore(perfil) {
    await setDoc(
        doc(firestoreDb, PROFILES_COLLECTION, 'usuario_activo'), {
            id: 'usuario_activo',
            nombre: perfil.nombre || '',
            alias: perfil.alias || '',
            rol: perfil.rol || '',
            updatedAt: perfil.updatedAt || new Date().toISOString(),
            actualizadoEn: serverTimestamp()
        }, { merge: true }
    );
}