import { env } from '../config/env.ts';

/**
 * Client-side notification preferences, browser capability checks,
 * opaque foreground fallback notifications, and Web Push (VAPID) subscription.
 *
 * Security & privacy invariants:
 * - Plaintext private message content is NEVER emitted in push payloads.
 * - Safari iOS requires the PWA to be installed on the Home Screen (iOS 16.4+)
 *   before PushManager becomes available.
 */

export interface NotificationPreferences {
  enabled: boolean;
  direct_messages: boolean;
  group_messages: boolean;
  mentions_only: boolean;
  invitations: boolean;
  calls_if_supported: boolean;
  silent_mode: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  include_preview: false;
}

export interface PushCapabilities {
  notificationApiSupported: boolean;
  serviceWorkerSupported: boolean;
  pushManagerSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  isIOS: boolean;
  isStandalone: boolean;
  iosNeedsInstallForPush: boolean;
}

const LOCAL_PREFS_KEY = 'lienor-notification-prefs-v1';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  enabled: true,
  direct_messages: true,
  group_messages: true,
  mentions_only: false,
  invitations: true,
  calls_if_supported: true,
  silent_mode: false,
  quiet_hours_start: null,
  quiet_hours_end: null,
  include_preview: false,
};

export function detectPushCapabilities(): PushCapabilities {
  if (typeof window === 'undefined') {
    return {
      notificationApiSupported: false,
      serviceWorkerSupported: false,
      pushManagerSupported: false,
      permission: 'unsupported',
      isIOS: false,
      isStandalone: false,
      iosNeedsInstallForPush: false,
    };
  }

  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const notificationApiSupported = 'Notification' in window;
  const serviceWorkerSupported = 'serviceWorker' in navigator;
  const pushManagerSupported = 'PushManager' in window;

  return {
    notificationApiSupported,
    serviceWorkerSupported,
    pushManagerSupported,
    permission: notificationApiSupported ? Notification.permission : 'unsupported',
    isIOS,
    isStandalone,
    iosNeedsInstallForPush: isIOS && !isStandalone,
  };
}

export function loadLocalNotificationPrefs(): NotificationPreferences {
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      ...DEFAULT_NOTIFICATION_PREFS,
      ...parsed,
      include_preview: false,
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export function saveLocalNotificationPrefs(prefs: NotificationPreferences): void {
  try {
    const safe: NotificationPreferences = { ...prefs, include_preview: false };
    window.localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(safe));
  } catch {
    // Non-fatal
  }
}

export function isWithinQuietHours(prefs: NotificationPreferences, now = new Date()): boolean {
  const { quiet_hours_start: start, quiet_hours_end: end } = prefs;
  if (!start || !end) return false;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if (sh === undefined || sm === undefined || eh === undefined || em === undefined) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  if (startMin === endMin) return false;
  return startMin < endMin
    ? current >= startMin && current < endMin
    : current >= startMin || current < endMin;
}

function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function buildApiUrl(path: string): string {
  const base = env.apiBaseUrl ? env.apiBaseUrl.replace(/\/$/, '') : '';
  return `${base}/api/v1/notifications${path}`;
}

async function apiJson<T>(path: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildApiUrl(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: string };
      detail?: string;
    } | null;
    throw new Error(body?.error?.message ?? body?.detail ?? `Erreur serveur (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function fetchServerVapidKey(): Promise<{ configured: boolean; public_key: string | null }> {
  const response = await fetch(buildApiUrl('/vapid-public-key'));
  if (!response.ok) {
    return { configured: false, public_key: null };
  }
  return (await response.json()) as { configured: boolean; public_key: string | null };
}

export async function fetchServerNotificationPrefs(
  accessToken: string,
): Promise<NotificationPreferences> {
  return apiJson<NotificationPreferences>('/preferences', accessToken);
}

export async function saveServerNotificationPrefs(
  accessToken: string,
  prefs: NotificationPreferences,
): Promise<NotificationPreferences> {
  return apiJson<NotificationPreferences>('/preferences', accessToken, {
    method: 'PUT',
    body: JSON.stringify({ ...prefs, include_preview: false }),
  });
}

export async function subscribeDeviceWebPush(
  accessToken: string,
  deviceLabel: string,
): Promise<{ subscribed: boolean; detail: string }> {
  const caps = detectPushCapabilities();
  if (caps.iosNeedsInstallForPush) {
    return {
      subscribed: false,
      detail: 'Sur iPhone/iPad, installez Lienor sur l’écran d’accueil pour activer les alertes push.',
    };
  }
  if (!caps.notificationApiSupported || !caps.serviceWorkerSupported || !caps.pushManagerSupported) {
    return {
      subscribed: false,
      detail: 'Notifications push non supportées par ce navigateur. Le repli intégré reste actif.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      subscribed: false,
      detail: 'Autorisation de notification refusée dans le navigateur.',
    };
  }

  const vapid = await fetchServerVapidKey();
  if (!vapid.configured || !vapid.public_key) {
    return {
      subscribed: false,
      detail: 'Permission locale accordée. Les clés VAPID serveur restent à configurer sur Debian.',
    };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapid.public_key),
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.['p256dh'];
  const auth = json.keys?.['auth'];
  if (!p256dh || !auth) {
    throw new Error('Clés de chiffrement Web Push absentes.');
  }

  await apiJson('/subscriptions', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: { p256dh, auth },
      device_label: deviceLabel || 'Navigateur PWA',
    }),
  });

  return {
    subscribed: true,
    detail: 'Notifications push chiffrées activées sur cet appareil.',
  };
}

export interface PushSubscriptionSummary {
  id: string;
  endpoint: string;
  endpoint_host: string;
  device_label: string;
  is_active: boolean;
  created_at: string;
  last_used_at: string | null;
}

export async function unsubscribeDeviceWebPush(accessToken?: string): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  const sub = await reg?.pushManager?.getSubscription().catch(() => null);
  if (!sub) return;

  let serverError: unknown = null;
  if (accessToken) {
    try {
      const subscriptions = await apiJson<PushSubscriptionSummary[]>('/subscriptions', accessToken);
      const current = subscriptions.find((item) => item.endpoint === sub.endpoint);
      if (current) {
        await apiJson(`/subscriptions/${current.id}`, accessToken, { method: 'DELETE' });
      }
    } catch (error) {
      serverError = error;
    }
  }

  // Always remove the browser subscription, even if the server is offline.
  await sub.unsubscribe().catch(() => false);
  if (serverError) throw serverError;
}

export async function triggerServerTestPush(
  accessToken: string,
): Promise<{ sent: number; failed: number; configured: boolean; detail: string }> {
  return apiJson('/test', accessToken, { method: 'POST' });
}

/**
 * Show a privacy-preserving opaque notification via Service Worker or browser Notification API
 * when a new event arrives and Web Push isn't active. Never displays plaintext message content.
 */
export function showOpaqueNotificationFallback(
  kind: 'direct' | 'group' | 'mention' | 'invite' | 'call' | 'test',
  url = '/messages',
): boolean {
  const prefs = loadLocalNotificationPrefs();
  if (!prefs.enabled) return false;
  if (kind === 'direct' && !prefs.direct_messages) return false;
  if (kind === 'group' && !prefs.group_messages) return false;
  if (kind === 'invite' && !prefs.invitations) return false;
  if (kind === 'call' && !prefs.calls_if_supported) return false;
  if (isWithinQuietHours(prefs)) return false;
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const copyMap: Record<typeof kind, string> = {
    direct: 'Nouveau message privé reçu.',
    group: 'Nouveau message dans un groupe familial.',
    mention: 'Vous avez été mentionné dans une conversation.',
    invite: 'Nouvelle invitation à rejoindre une conversation.',
    call: 'Appel entrant (ouvrez Lienor pour répondre).',
    test: 'Notification opaque de test affichée.',
  };

  try {
    const n = new Notification('Lienor', {
      body: copyMap[kind],
      icon: '/pwa-192x192.png',
      tag: `lienor-${kind}`,
      silent: prefs.silent_mode,
    });
    n.onclick = () => {
      window.focus();
      if (url.startsWith('/') && !url.startsWith('//')) {
        window.history.pushState({}, '', url);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
