import {
    guardarPerfilLocal,
    obtenerPerfilLocal,
    sincronizarPerfilFirestore
} from './db.js';
import { enqueueOfflineItem } from './offline-queue.js';

// 1. Botón de recarga del App Shell con animación y refresco
const reloadBtn = document.getElementById('reloadBtn');
const reloadIcon = document.getElementById('reloadIcon');

reloadBtn?.addEventListener('click', async () => {
    reloadBtn.disabled = true;
    reloadIcon?.classList.add('is-spinning');

    try {
        if (typeof window.cargarRanking === 'function') {
            await window.cargarRanking();
        } else {
            window.dispatchEvent(new CustomEvent('appshell:reload'));
        }
    } finally {
        setTimeout(() => {
            reloadIcon?.classList.remove('is-spinning');
            reloadBtn.disabled = false;
        }, 650);
    }
});

// 2. Modal de perfil (IndexedDB v3 + Cloud Firestore + cola offline)
const profileBtn = document.getElementById('profileBtn');
const profileModal = document.getElementById('profileModal');
const profileForm = document.getElementById('profileForm');
const profileStatus = document.getElementById('profileStatus');
const closeProfileBtn = document.getElementById('closeProfileBtn');
const cancelProfileBtn = document.getElementById('cancelProfileBtn');

const abrirModalPerfil = async () => {
    if (profileStatus) {
        profileStatus.textContent = '';
        profileStatus.classList.remove('is-error');
    }

    try {
        const perfil = await obtenerPerfilLocal();
        if (perfil && profileForm) {
            profileForm.elements.nombre.value = perfil.nombre || '';
            profileForm.elements.alias.value = perfil.alias || '';
            profileForm.elements.rol.value = perfil.rol || '';
        }
    } catch (err) {
        console.warn('[Perfil] No se pudo leer IndexedDB:', err);
    }

    if (typeof profileModal?.showModal === 'function') {
        if (!profileModal.open) profileModal.showModal();
    } else {
        profileModal?.setAttribute('open', '');
    }
};

const cerrarModalPerfil = () => {
    if (typeof profileModal?.close === 'function') {
        if (profileModal.open) profileModal.close();
    } else {
        profileModal?.removeAttribute('open');
    }
};

profileBtn?.addEventListener('click', abrirModalPerfil);
closeProfileBtn?.addEventListener('click', cerrarModalPerfil);
cancelProfileBtn?.addEventListener('click', cerrarModalPerfil);

profileModal?.addEventListener('click', (event) => {
    if (event.target === profileModal) {
        cerrarModalPerfil();
    }
});

profileForm?.addEventListener('submit', async (event) => {
    event.preventDefault();

    const submitBtn = profileForm.querySelector('button[type="submit"]');
    const datos = {
        nombre: profileForm.elements.nombre.value.trim(),
        alias: profileForm.elements.alias.value.trim(),
        rol: profileForm.elements.rol.value.trim()
    };

    if (!datos.nombre) {
        if (profileStatus) {
            profileStatus.textContent = 'Ingresa tu nombre antes de guardar.';
            profileStatus.classList.add('is-error');
        }
        return;
    }

    if (submitBtn) submitBtn.disabled = true;
    if (profileStatus) {
        profileStatus.textContent = 'Guardando en IndexedDB...';
        profileStatus.classList.remove('is-error');
    }

    try {
        const guardado = await guardarPerfilLocal(datos);

        if (!navigator.onLine) {
            await enqueueOfflineItem({ type: 'profile', data: guardado });
            window.dispatchEvent(new CustomEvent('perfil:encolado'));
            if (profileStatus) {
                profileStatus.textContent = 'Sin conexión: guardado local y encolado para Firestore.';
            }
            setTimeout(cerrarModalPerfil, 700);
            return;
        }

        if (profileStatus) {
            profileStatus.textContent = 'Sincronizando con Cloud Firestore...';
        }

        try {
            await sincronizarPerfilFirestore(guardado);
            if (profileStatus) {
                profileStatus.textContent = 'Guardado y sincronizado en perfiles/usuario_activo.';
            }
            setTimeout(cerrarModalPerfil, 700);
        } catch (firestoreErr) {
            console.warn('[Perfil] Sync Firestore falló, encolando:', firestoreErr);
            await enqueueOfflineItem({ type: 'profile', data: guardado });
            window.dispatchEvent(new CustomEvent('perfil:encolado'));
            if (profileStatus) {
                profileStatus.textContent = 'Guardado local; pendiente de sincronizar en Firestore.';
                profileStatus.classList.add('is-error');
            }
        }
    } catch (dbErr) {
        console.error('[Perfil] Error al guardar en IndexedDB:', dbErr);
        if (profileStatus) {
            profileStatus.textContent = 'No se pudo guardar el perfil en IndexedDB.';
            profileStatus.classList.add('is-error');
        }
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
});