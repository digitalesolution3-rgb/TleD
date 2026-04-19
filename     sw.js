// sw.js - Service Worker pour PhysiQ BF
// Progressive Web App avec mode hors-ligne et synchronisation

const CACHE_NAME = 'physiq-bf-v1.0.0';
const OFFLINE_URL = '/offline.html';

// Ressources à mettre en cache immédiatement (cache statique)
const STATIC_CACHE_URLS = [
  '/',
  '/offline.html',
  'https://fonts.googleapis.com/css2?family=Space+Mono:ital,wght@0,400;0,700;1,400&family=Syne:wght@400;600;700;800&display=swap',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-storage-compat.js'
];

// URLs API à ne pas intercepter (toujours aller sur le réseau)
const API_URLS = [
  'https://api.anthropic.com',
  'https://firestore.googleapis.com',
  'https://identitytoolkit.googleapis.com',
  'https://firebasestorage.googleapis.com'
];

// ==================== INSTALLATION ====================
self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installation');
  
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      console.log('[Service Worker] Mise en cache des ressources statiques');
      await cache.addAll(STATIC_CACHE_URLS);
      
      // Mettre en cache la page offline
      const offlineResponse = new Response(
        `<!DOCTYPE html>
        <html lang="fr">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>PhysiQ BF - Hors-ligne</title>
          <style>
            * { margin:0; padding:0; box-sizing:border-box; }
            body {
              font-family: system-ui, -apple-system, sans-serif;
              background: linear-gradient(135deg, #070b12 0%, #0d1422 100%);
              color: #e8edf5;
              min-height: 100vh;
              display: flex;
              align-items: center;
              justify-content: center;
              padding: 20px;
            }
            .offline-card {
              background: #111927;
              border: 1px solid #1e2d44;
              border-radius: 24px;
              padding: 32px;
              max-width: 400px;
              text-align: center;
            }
            .offline-icon { font-size: 64px; margin-bottom: 20px; }
            h1 { font-size: 1.8rem; margin-bottom: 12px; }
            p { color: #6b7a99; line-height: 1.6; margin-bottom: 20px; }
            .btn {
              display: inline-block;
              background: linear-gradient(135deg, #00e5ff, #0099bb);
              color: #000;
              padding: 12px 24px;
              border-radius: 10px;
              text-decoration: none;
              font-weight: bold;
            }
            .retry-btn { margin-top: 16px; background: none; border: 1px solid #1e2d44; color: #6b7a99; }
          </style>
        </head>
        <body>
          <div class="offline-card">
            <div class="offline-icon">📡</div>
            <h1>Mode hors-ligne</h1>
            <p>Tu n'as pas accès à Internet pour le moment.<br>Les cours que tu as déjà consultés sont disponibles !</p>
            <button class="btn" onclick="location.reload()">🔄 Réessayer</button>
            <br>
            <button class="btn retry-btn" onclick="window.location.href='/'">🏠 Aller à l'accueil</button>
          </div>
          <script>
            // Écouter la reconnexion
            window.addEventListener('online', () => location.reload());
          </script>
        </body>
        </html>`,
        { headers: { 'Content-Type': 'text/html' } }
      );
      await cache.put(OFFLINE_URL, offlineResponse);
      
      // Forcer l'activation immédiate
      await self.skipWaiting();
    })()
  );
});

// ==================== ACTIVATION ====================
self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activation');
  
  event.waitUntil(
    (async () => {
      // Nettoyer les anciens caches
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Suppression ancien cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
      
      // Prendre le contrôle de tous les clients
      await self.clients.claim();
    })()
  );
});

// ==================== INTERCEPTION DES REQUÊTES ====================
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  
  // Ne pas intercepter les requêtes API (toujours aller sur le réseau)
  if (API_URLS.some(apiUrl => url.href.includes(apiUrl))) {
    event.respondWith(fetch(event.request));
    return;
  }
  
  // Stratégie: Cache d'abord, puis réseau (fallback)
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      
      // Essayer de servir depuis le cache
      const cachedResponse = await cache.match(event.request);
      if (cachedResponse) {
        console.log('[Service Worker] Cache hit:', event.request.url);
        
        // Rafraîchir le cache en arrière-plan (stale-while-revalidate)
        event.waitUntil(
          (async () => {
            try {
              const networkResponse = await fetch(event.request);
              if (networkResponse && networkResponse.status === 200) {
                await cache.put(event.request, networkResponse.clone());
              }
            } catch (error) {
              console.log('[Service Worker] Rafraîchissement impossible (hors-ligne)');
            }
          })()
        );
        
        return cachedResponse;
      }
      
      // Pas dans le cache, essayer le réseau
      try {
        console.log('[Service Worker] Network fetch:', event.request.url);
        const networkResponse = await fetch(event.request);
        
        // Mettre en cache les réponses réussies
        if (networkResponse && networkResponse.status === 200) {
          await cache.put(event.request, networkResponse.clone());
        }
        
        return networkResponse;
      } catch (error) {
        console.log('[Service Worker] Network failed, fallback:', event.request.url);
        
        // Fallback pour les pages HTML
        if (event.request.mode === 'navigate') {
          return cache.match(OFFLINE_URL);
        }
        
        // Fallback pour les images
        if (event.request.destination === 'image') {
          return new Response(
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#1e2d44"/><text x="100" y="110" text-anchor="middle" fill="#6b7a99" font-size="14">Image non disponible</text></svg>',
            { headers: { 'Content-Type': 'image/svg+xml' } }
          );
        }
        
        // Fallback générique
        return new Response('Contenu non disponible hors-ligne', { status: 404 });
      }
    })()
  );
});

// ==================== SYNCHRONISATION EN ARRIÈRE-PLAN ====================
// Stocker les actions à synchroniser
let pendingActions = [];

self.addEventListener('sync', (event) => {
  console.log('[Service Worker] Sync event:', event.tag);
  
  if (event.tag === 'sync-quiz-results') {
    event.waitUntil(syncQuizResults());
  }
  
  if (event.tag === 'sync-user-progress') {
    event.waitUntil(syncUserProgress());
  }
});

async function syncQuizResults() {
  console.log('[Service Worker] Synchronisation des résultats de quiz');
  
  try {
    // Récupérer les clients (onglets ouverts)
    const clients = await self.clients.matchAll();
    clients.forEach(client => {
      client.postMessage({
        type: 'SYNC_START',
        message: 'Synchronisation des résultats en cours...'
      });
    });
    
    // Ici, vous pouvez implémenter l'envoi des données stockées en IndexedDB
    // vers Firebase Firestore
    
    clients.forEach(client => {
      client.postMessage({
        type: 'SYNC_COMPLETE',
        message: 'Synchronisation terminée !'
      });
    });
    
    return true;
  } catch (error) {
    console.error('[Service Worker] Sync failed:', error);
    return false;
  }
}

async function syncUserProgress() {
  console.log('[Service Worker] Synchronisation de la progression');
  // Logique similaire pour la progression utilisateur
  return true;
}

// ==================== NOTIFICATIONS PUSH ====================
self.addEventListener('push', (event) => {
  console.log('[Service Worker] Push notification reçue');
  
  let data = {
    title: 'PhysiQ BF',
    body: 'Nouveau contenu disponible !',
    icon: '/icon-192.png',
    tag: 'physiq-notification'
  };
  
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data.body = event.data.text();
    }
  }
  
  const options = {
    body: data.body,
    icon: data.icon || '/icon-192.png',
    badge: '/badge-72.png',
    vibrate: [200, 100, 200],
    data: {
      url: data.url || '/',
      dateOfArrival: Date.now()
    },
    actions: [
      { action: 'open', title: '📖 Voir' },
      { action: 'close', title: '❌ Fermer' }
    ]
  };
  
  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// Gestion du clic sur notification
self.addEventListener('notificationclick', (event) => {
  console.log('[Service Worker] Notification click');
  
  event.notification.close();
  
  const urlToOpen = event.notification.data?.url || '/';
  
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        includeUncontrolled: true,
        type: 'window'
      });
      
      let matchingClient = null;
      for (const client of allClients) {
        if (client.url.includes(urlToOpen)) {
          matchingClient = client;
          break;
        }
      }
      
      if (matchingClient) {
        await matchingClient.focus();
      } else {
        await self.clients.openWindow(urlToOpen);
      }
    })()
  );
});

// ==================== MESSAGES DU CLIENT ====================
self.addEventListener('message', (event) => {
  console.log('[Service Worker] Message reçu:', event.data);
  
  switch (event.data.type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;
      
    case 'CACHE_NOW':
      event.waitUntil(
        (async () => {
          const cache = await caches.open(CACHE_NAME);
          await cache.add(event.data.url);
        })()
      );
      break;
      
    case 'GET_CACHE_SIZE':
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const keys = await cache.keys();
        event.source.postMessage({
          type: 'CACHE_SIZE',
          size: keys.length
        });
      })();
      break;
      
    case 'CLEAR_CACHE':
      event.waitUntil(
        (async () => {
          const cache = await caches.open(CACHE_NAME);
          const keys = await cache.keys();
          await Promise.all(keys.map(key => cache.delete(key)));
          event.source.postMessage({
            type: 'CACHE_CLEARED',
            size: keys.length
          });
        })()
      );
      break;
  }
});

// ==================== GESTION DES ERREURS ====================
self.addEventListener('error', (event) => {
  console.error('[Service Worker] Error:', event.error);
});

self.addEventListener('unhandledrejection', (event) => {
  console.error('[Service Worker] Unhandled rejection:', event.reason);
});

// ==================== MISE À JOUR AUTOMATIQUE ====================
self.addEventListener('periodicsync', (event) => {
  console.log('[Service Worker] Periodic sync:', event.tag);
  
  if (event.tag === 'update-content') {
    event.waitUntil(updateContent());
  }
});

async function updateContent() {
  console.log('[Service Worker] Mise à jour périodique du contenu');
  
  try {
    // Vérifier les nouvelles vidéos/sujets
    const cache = await caches.open(CACHE_NAME);
    
    // Mettre à jour les données depuis Firebase (si connecté)
    const clients = await self.clients.matchAll();
    clients.forEach(client => {
      client.postMessage({
        type: 'CHECK_UPDATES',
        message: 'Recherche de nouveaux contenus...'
      });
    });
    
    return true;
  } catch (error) {
    console.error('[Service Worker] Update failed:', error);
    return false;
  }
}