import {
    collection,
    query,
    orderBy,
    limit,
    onSnapshot
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import { db } from './firebase-config.js';

const COLLECTION_NAME = 'usuarios';
const podiumEl = document.getElementById('podium');
const rankingBodyEl = document.getElementById('rankingBody');
const searchInputEl = document.getElementById('searchInput');
const statusBadgeEl = document.getElementById('statusBadge');
const installBtnEl = document.getElementById('installBtn');

let playersCache = [];
let deferredInstallPrompt = null;

function formatNumber(num) {
    return Number(num || 0).toLocaleString('es-MX');
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ? String(text) : 'Jugador';
    return div.innerHTML;
}

function renderPodium(topThree) {
    if (!podiumEl) return;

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
    if (!rankingBodyEl) return;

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
    if (!searchInputEl) return;

    const term = (searchInputEl.value || '').trim().toLowerCase();
    const filtered = term ?
        playersCache.filter((p) => (p.playerName || '').toLowerCase().includes(term)) :
        playersCache;

    renderTable(filtered);
}

function subscribeToRanking() {
    if (!podiumEl && !rankingBodyEl) return;

    const q = query(
        collection(db, COLLECTION_NAME),
        orderBy('puntajeMaximo', 'desc'),
        limit(50)
    );

    onSnapshot(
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

            if (statusBadgeEl) {
                statusBadgeEl.textContent = 'En vivo · Firestore';
                statusBadgeEl.classList.remove('status-error');
            }
            renderPodium(playersCache.slice(0, 3));
            applyFilter();
        },
        (error) => {
            console.error('Error al leer Firestore:', error);
            if (statusBadgeEl) {
                statusBadgeEl.textContent = 'Sin conexión a Firestore';
                statusBadgeEl.classList.add('status-error');
            }
        }
    );
}

if (searchInputEl) {
    searchInputEl.addEventListener('input', applyFilter);
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtnEl) {
        installBtnEl.hidden = false;
    }
});

if (installBtnEl) {
    installBtnEl.addEventListener('click', async() => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        installBtnEl.hidden = true;
    });
}

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
            console.error('Error al registrar Service Worker:', err);
        });
    });
}

subscribeToRanking();