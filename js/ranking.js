import {
    collection,
    query,
    orderBy,
    limit,
    onSnapshot,
    doc,
    setDoc,
    serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import {
    getAuth,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { db } from './firebase-config.js';
import {
    enqueueOfflineItem,
    getPendingItems,
    removeQueueItem,
    markQueueItemError
} from './offline-queue.js';

const COLLECTION_NAME = 'usuarios';
const PROFILES_COLLECTION = 'perfiles';
const podiumEl = document.getElementById('podium');
const rankingBodyEl = document.getElementById('rankingBody');
const searchInputEl = document.getElementById('searchInput');
const statusBadgeEl = document.getElementById('statusBadge');
const installBtnEl = document.getElementById('installBtn');

let playersCache = [];
let deferredInstallPrompt = null;
let unsubscribeRanking = null;
let flushQueueFn = null;

function formatNumber(num) {
    return Number(num || 0).toLocaleString('es-MX');
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ? String(text) : 'Jugador';
    return div.innerHTML;
}

function renderPodium(topThree) {
    if (!topThree.length) {
        podiumEl.innerHTML = '<p class="empty-msg">Aún no hay puntajes registrados en Cuervos Defenders.</p>';
        return;
    }

    const order = [topThree[1], topThree[0], topThree[2]].filter(Boolean);
    const rankMap = new Map(topThree.map((item, idx) => [item.id, idx + 1]));

    podiumEl.innerHTML = order
        .map((player) => {
            const pos = rankMap.get(player.id);
            return `
        <article class="podium-card pos-${pos}">
          <span class="pos-pill">#${pos}</span>
          <h3 class="player-name">${escapeHtml(player.playerName)}</h3>
          <p class="player-score">${formatNumber(player.score)} <span>pts</span></p>
        </article>
      `;
        })
        .join('');
}

function renderTable(list) {
    if (!list.length) {
        rankingBodyEl.innerHTML = `
      <tr>
        <td colspan="3" class="empty-row">No se encontraron jugadores con ese nombre.</td>
      </tr>
    `;
        return;
    }

    rankingBodyEl.innerHTML = list
        .map((player) => `
      <tr>
        <td class="col-pos">#${player.globalRank}</td>
        <td class="col-name">${escapeHtml(player.playerName)}</td>
        <td class="col-score">${formatNumber(player.score)}</td>
      </tr>
    `)
        .join('');
}

function applyFilter() {
    const term = (searchInputEl.value || '').trim().toLowerCase();
    const filtered = term ?
        playersCache.filter((p) => (p.playerName || '').toLowerCase().includes(term)) :
        playersCache;

    renderTable(filtered);
}

function subscribeToRanking() {
    if (typeof unsubscribeRanking === 'function') {
        unsubscribeRanking();
        unsubscribeRanking = null;
    }

    const q = query(
        collection(db, COLLECTION_NAME),
        orderBy('puntajeMaximo', 'desc'),
        limit(50)
    );

    return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
            if (!settled) {
                settled = true;
                resolve();
            }
        };

        unsubscribeRanking = onSnapshot(
            q,
            (snapshot) => {
                playersCache = snapshot.docs.map((docSnap, index) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        globalRank: index + 1,
                        playerName: data.nombreJugador || 'Cuervo Anónimo',
                        score: Number(data.puntajeMaximo) || 0
                    };
                });

                statusBadgeEl.textContent = navigator.onLine ? 'En vivo · Firestore' : 'Modo Offline';
                statusBadgeEl.classList.toggle('status-error', !navigator.onLine);
                renderPodium(playersCache.slice(0, 3));
                applyFilter();
                finish();
            },
            (error) => {
                console.error('Error al leer Firestore:', error);
                statusBadgeEl.textContent = 'Sin conexión a Firestore';
                statusBadgeEl.classList.add('status-error');
                finish();
            }
        );
    });
}

window.cargarRanking = async function cargarRanking() {
    if (typeof flushQueueFn === 'function' && navigator.onLine) {
        await flushQueueFn();
    }
    if (!navigator.onLine) {
        statusBadgeEl.textContent = 'Modo Offline';
        statusBadgeEl.classList.add('status-error');
        renderPodium(playersCache.slice(0, 3));
        applyFilter();
        return;
    }
    await subscribeToRanking();
};

function initViewNavigation() {
    const views = document.querySelectorAll('[data-view]');
    const navButtons = document.querySelectorAll('[data-target]');

    if (!views.length || !navButtons.length) return;

    function setActiveView(targetId) {
        if (!targetId) return;

        const exists = Array.from(views).some((view) => view.id === targetId);
        const resolvedId = exists ? targetId : 'rankingView';

        views.forEach((view) => {
            view.hidden = view.id !== resolvedId;
        });

        document.querySelectorAll('.nav-tab[data-target]').forEach((tab) => {
            const active = tab.dataset.target === resolvedId;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-pressed', String(active));
        });

        if (resolvedId === 'rankingView' && window.location.hash === '#cuenta') {
            history.replaceState(null, '', window.location.pathname + window.location.search);
        }

        window.scrollTo({ top: 0, behavior: 'instant' });
    }

    window.setActiveView = setActiveView;

    document.addEventListener('click', (event) => {
        const trigger = event.target.closest('[data-target]');
        if (!trigger) return;
        event.preventDefault();
        setActiveView(trigger.dataset.target);
    });

    const initialView = window.location.hash === '#cuenta' ? 'authView' : 'rankingView';
    setActiveView(initialView);
}

function mapAuthError(code) {
    switch (code) {
        case 'auth/invalid-email':
            return 'El correo electrónico no tiene un formato válido.';
        case 'auth/email-already-in-use':
            return 'Ese correo ya está registrado. Inicia sesión.';
        case 'auth/weak-password':
            return 'La contraseña debe tener al menos 6 caracteres.';
        case 'auth/invalid-credential':
        case 'auth/user-not-found':
        case 'auth/wrong-password':
            return 'Correo o contraseña incorrectos.';
        case 'auth/operation-not-allowed':
            return 'Habilita Correo/Contraseña en Firebase Authentication.';
        default:
            return 'No se pudo completar la operación.';
    }
}

function initAuthView() {
    const authForm = document.getElementById('authForm');
    if (!authForm) return;

    const auth = getAuth(db.app);
    const authTitle = document.getElementById('authTitle');
    const tabLogin = document.getElementById('tabLogin');
    const tabRegister = document.getElementById('tabRegister');
    const playerNameGroup = document.getElementById('playerNameGroup');
    const playerNameInput = document.getElementById('authPlayerName');
    const emailInput = document.getElementById('authEmail');
    const passwordInput = document.getElementById('authPassword');
    const submitBtn = document.getElementById('authSubmitBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const feedbackEl = document.getElementById('authFeedback');
    const queueStatusEl = document.getElementById('queueStatus');

    let mode = 'login';
    let isSyncingQueue = false;

    function setFeedback(msg, isError = false) {
        feedbackEl.textContent = msg;
        feedbackEl.classList.toggle('is-error', isError);
    }

    function redirectToRanking() {
        setFeedback('');
        if (typeof window.setActiveView === 'function') {
            window.setActiveView('rankingView');
        } else {
            document.querySelectorAll('[data-view]').forEach((view) => {
                view.hidden = view.id !== 'rankingView';
            });
        }
    }

    async function refreshQueueBadge() {
        if (!queueStatusEl) return;
        try {
            const pending = await getPendingItems();
            queueStatusEl.textContent = pending.length ?
                `Registros pendientes en cola (IndexedDB): ${pending.length}` :
                '';
            queueStatusEl.classList.remove('is-error');
        } catch {
            queueStatusEl.textContent = '';
        }
    }

    function isNetworkOrOfflineError(error) {
        if (!navigator.onLine) return true;
        const code = (error && error.code) ? error.code : '';
        return (
            code === 'auth/network-request-failed' ||
            code === 'unavailable' ||
            code === 'deadline-exceeded'
        );
    }

    async function sendRegisterToFirebase({ email, password, nombreJugador }) {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await setDoc(
            doc(db, COLLECTION_NAME, cred.user.uid), {
                nombreJugador,
                puntajeMaximo: 0,
                actualizadoEn: serverTimestamp()
            }, { merge: true }
        );
    }

    async function sendProfileToFirebase(profileData) {
        await setDoc(
            doc(db, PROFILES_COLLECTION, 'usuario_activo'), {
                id: 'usuario_activo',
                nombre: profileData.nombre || '',
                alias: profileData.alias || '',
                rol: profileData.rol || '',
                updatedAt: profileData.updatedAt || new Date().toISOString(),
                actualizadoEn: serverTimestamp()
            }, { merge: true }
        );
    }

    async function flushOfflineQueue() {
        if (isSyncingQueue || !navigator.onLine) return;
        isSyncingQueue = true;

        try {
            const items = await getPendingItems();
            if (!items.length) return;

            let syncedCount = 0;

            for (const item of items) {
                try {
                    if (item.type === 'register') {
                        await sendRegisterToFirebase(item.data);
                    } else if (item.type === 'profile') {
                        await sendProfileToFirebase(item.data);
                    }
                    await removeQueueItem(item.id);
                    syncedCount += 1;
                } catch (error) {
                    const errCode = (error && error.code) ? error.code : '';
                    if (errCode === 'auth/email-already-in-use') {
                        await removeQueueItem(item.id);
                        syncedCount += 1;
                    } else if (isNetworkOrOfflineError(error)) {
                        await markQueueItemError(item.id, errCode || 'offline');
                        break;
                    } else {
                        await markQueueItemError(item.id, errCode || 'error');
                    }
                }
            }

            await refreshQueueBadge();

            if (syncedCount > 0) {
                setFeedback(`Se sincronizaron ${syncedCount} registro(s) pendiente(s) con el servidor.`);
            }
        } finally {
            isSyncingQueue = false;
        }
    }

    flushQueueFn = flushOfflineQueue;

    function setMode(nextMode) {
        mode = nextMode;
        const isRegister = mode === 'register';

        authTitle.textContent = isRegister ? 'Crear Cuenta' : 'Iniciar Sesion';
        submitBtn.textContent = isRegister ? 'Registrarme' : 'Entrar';
        playerNameGroup.hidden = !isRegister;
        playerNameInput.required = isRegister;
        passwordInput.setAttribute('autocomplete', isRegister ? 'new-password' : 'current-password');

        tabLogin.classList.toggle('is-active', !isRegister);
        tabLogin.setAttribute('aria-selected', String(!isRegister));
        tabRegister.classList.toggle('is-active', isRegister);
        tabRegister.setAttribute('aria-selected', String(isRegister));

        setFeedback('');
    }

    tabLogin.addEventListener('click', () => setMode('login'));
    tabRegister.addEventListener('click', () => setMode('register'));

    authForm.addEventListener('submit', async(event) => {
        event.preventDefault();
        const email = emailInput.value.trim();
        const password = passwordInput.value;
        const nombreJugador = playerNameInput.value.trim();

        if (!email || !password) {
            setFeedback('Completa correo y contraseña.', true);
            return;
        }

        if (mode === 'register' && !nombreJugador) {
            setFeedback('Ingresa tu nombre para el ranking.', true);
            return;
        }

        submitBtn.disabled = true;
        setFeedback(mode === 'register' ? 'Procesando registro...' : 'Verificando credenciales...');

        try {
            if (mode === 'register') {
                if (!navigator.onLine) {
                    await enqueueOfflineItem({
                        type: 'register',
                        data: { email, password, nombreJugador }
                    });
                    await refreshQueueBadge();
                    authForm.reset();
                    setFeedback('Sin conexión: registro guardado en IndexedDB. Se enviará al volver en línea.');
                    return;
                }

                await sendRegisterToFirebase({ email, password, nombreJugador });
                authForm.reset();
                redirectToRanking();
            } else {
                if (!navigator.onLine) {
                    setFeedback('Sin conexión: inicia sesión cuando tengas internet.', true);
                    return;
                }
                await signInWithEmailAndPassword(auth, email, password);
                authForm.reset();
                redirectToRanking();
            }
        } catch (error) {
            if (mode === 'register' && isNetworkOrOfflineError(error)) {
                await enqueueOfflineItem({
                    type: 'register',
                    data: { email, password, nombreJugador }
                });
                await refreshQueueBadge();
                authForm.reset();
                setFeedback('Red inestable: registro encolado en IndexedDB para envío automático.');
            } else {
                console.error('Error de autenticación:', error);
                setFeedback(mapAuthError(error && error.code), true);
            }
        } finally {
            submitBtn.disabled = false;
        }
    });

    logoutBtn.addEventListener('click', async() => {
        await signOut(auth);
        setFeedback('Sesión cerrada.');
    });

    onAuthStateChanged(auth, (user) => {
        logoutBtn.hidden = !user;
        if (user && !feedbackEl.textContent) {
            setFeedback(`Conectado como ${user.email}`);
        }
    });

    window.addEventListener('online', () => {
        statusBadgeEl.textContent = 'En vivo · Firestore';
        statusBadgeEl.classList.remove('status-error');
        flushOfflineQueue();
    });

    window.addEventListener('offline', () => {
        statusBadgeEl.textContent = 'Modo Offline';
        statusBadgeEl.classList.add('status-error');
    });

    window.addEventListener('perfil:encolado', () => {
        refreshQueueBadge();
    });

    setMode('login');
    refreshQueueBadge();
    if (navigator.onLine) {
        flushOfflineQueue();
    }
}

searchInputEl.addEventListener('input', applyFilter);

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtnEl.hidden = false;
});

installBtnEl.addEventListener('click', async() => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtnEl.hidden = true;
});

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
            console.error('Error al registrar Service Worker:', err);
        });
    });
}

initViewNavigation();
initAuthView();
subscribeToRanking();