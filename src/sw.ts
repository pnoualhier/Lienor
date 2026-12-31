import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';

/**
 * Lienor custom Service Worker (injectManifest strategy).
 *
 * Strict security invariants:
 * 1. NEVER import or initialize @matrix-org/matrix-sdk-crypto-wasm here.
 * 2. NEVER cache /api/*, /_matrix/*, /_synapse/*, /health, or private responses.
 * 3. Web Push notifications remain opaque by default (no plaintext private content).
 */

interface SWExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SWPushEvent extends SWExtendableEvent {
  data: {
    json: () => unknown;
    text: () => string;
  } | null;
}

interface SWNotificationClickEvent extends SWExtendableEvent {
  notification: Notification & { data?: { url?: string } };
}

interface SWWindowClient {
  url: string;
  focused: boolean;
  focus: () => Promise<SWWindowClient>;
  navigate?: (url: string) => Promise<SWWindowClient | null>;
}

interface SWGlobal {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  skipWaiting: () => Promise<void>;
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll: (opts: { type: 'window'; includeUncontrolled: boolean }) => Promise<SWWindowClient[]>;
    openWindow: (url: string) => Promise<SWWindowClient | null>;
  };
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  location: Location;
}

const sw = self as unknown as SWGlobal;

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SWGlobal).__WB_MANIFEST);

// Explicitly keep API, Matrix, Synapse admin, and health endpoints strictly NetworkOnly.
registerRoute(
  ({ url }) =>
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_matrix/') ||
    url.pathname.startsWith('/_synapse/') ||
    url.pathname === '/health',
  new NetworkOnly(),
);

// Public font assets only (non-sensitive static files)
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'lienor-google-fonts-css',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'lienor-google-fonts-files',
    plugins: [
      new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// SPA navigation fallback (never intercepts API, Matrix, Synapse, or health paths)
const navigationHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/api\//, /^\/_matrix\//, /^\/_synapse\//, /^\/health$/],
  }),
);

// Controlled updates: wait for user action before replacing the active SW.
sw.addEventListener('message', (event) => {
  const msgEvent = event as MessageEvent<{ type?: string }>;
  if (msgEvent.data?.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});

interface PushPayloadShape {
  kind?: 'direct' | 'group' | 'mention' | 'invite' | 'call' | 'test';
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  silent?: boolean;
}

const DEFAULT_NOTIFICATION_COPY: Record<string, { title: string; body: string }> = {
  direct: {
    title: 'Lienor',
    body: 'Nouveau message privé reçu.',
  },
  group: {
    title: 'Lienor',
    body: 'Nouveau message dans un groupe familial.',
  },
  mention: {
    title: 'Lienor',
    body: 'Vous avez été mentionné dans une conversation.',
  },
  invite: {
    title: 'Lienor',
    body: 'Nouvelle invitation à rejoindre une conversation.',
  },
  call: {
    title: 'Lienor',
    body: 'Appel entrant (ouvrez Lienor pour répondre).',
  },
  test: {
    title: 'Lienor',
    body: 'Notification de test reçue avec succès.',
  },
};

function sanitizeSameOriginPath(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '/messages';
  if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
    return rawUrl;
  }
  return '/messages';
}

sw.addEventListener('push', (event) => {
  const pushEvent = event as SWPushEvent;
  let parsed: PushPayloadShape = {};
  if (pushEvent.data) {
    try {
      const candidate = pushEvent.data.json();
      if (candidate && typeof candidate === 'object') {
        parsed = candidate as PushPayloadShape;
      }
    } catch {
      parsed = { kind: 'direct' };
    }
  }

  const kind = parsed.kind && DEFAULT_NOTIFICATION_COPY[parsed.kind] ? parsed.kind : 'direct';
  const fallback = DEFAULT_NOTIFICATION_COPY[kind] ?? DEFAULT_NOTIFICATION_COPY['direct']!;
  const title =
    typeof parsed.title === 'string' && parsed.title.trim().length > 0
      ? parsed.title.slice(0, 60)
      : fallback.title;
  const body =
    typeof parsed.body === 'string' && parsed.body.trim().length > 0
      ? parsed.body.slice(0, 140)
      : fallback.body;
  const targetUrl = sanitizeSameOriginPath(parsed.url);

  pushEvent.waitUntil(
    sw.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: typeof parsed.tag === 'string' ? parsed.tag : `lienor-${kind}`,
      silent: Boolean(parsed.silent),
      data: { url: targetUrl },
    }),
  );
});

sw.addEventListener('notificationclick', (event) => {
  const clickEvent = event as SWNotificationClickEvent;
  clickEvent.notification.close();
  const targetPath = sanitizeSameOriginPath(clickEvent.notification.data?.url);
  const fullTargetUrl = new URL(targetPath, sw.location.origin).href;

  clickEvent.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(sw.location.origin)) {
          if (client.navigate) {
            void client.navigate(fullTargetUrl);
          }
          return client.focus();
        }
      }
      return sw.clients.openWindow(fullTargetUrl);
    }),
  );
});
