import type { ReplyPreview, RoomSummary, TimelineMessage } from './types.ts';

/**
 * Dedicated IndexedDB cache for Lienor offline UX.
 *
 * Security boundaries:
 * - Strictly separate from `lienor-crypto-*` (never touches Rust Crypto keys).
 * - Never stores passwords, Matrix access tokens, Bearer tokens, or MFA data.
 * - Stores only already-decrypted text snapshots for offline reading on this
 *   trusted device; media objects and their key material are never cached.
 *   The database is purged on explicit logout.
 */

const DB_NAME = 'lienor-offline-cache';
const DB_VERSION = 2;
const MAX_CACHED_MESSAGES_PER_ROOM = 150;

export type QueuedOperationKind = 'send_text' | 'send_edit' | 'react' | 'mark_read';

export interface QueuedOperation {
  id: string;
  userId: string;
  roomId: string;
  kind: QueuedOperationKind;
  body?: string;
  replyTo?: ReplyPreview | null;
  targetEventId?: string;
  key?: string;
  createdAt: number;
  attempts: number;
  lastError?: string | null;
}

export interface CachedProfileSnapshot {
  id: string;
  username: string;
  displayName: string;
  firstName: string;
  lastName: string;
  role: string;
  matrixUserId: string | null;
  bio: string | null;
  cachedAt: number;
}

interface TimelineRecord {
  key: string; // `${userId}::${roomId}`
  userId: string;
  roomId: string;
  messages: TimelineMessage[];
  updatedAt: number;
}

interface RoomsRecord {
  userId: string;
  rooms: RoomSummary[];
  updatedAt: number;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion;
      // Version 1 could persist complete media objects, including raw keys.
      // Clear legacy decrypted timelines once; online Matrix sync restores them.
      if (oldVersion > 0 && oldVersion < DB_VERSION && db.objectStoreNames.contains('timelines')) {
        req.transaction?.objectStore('timelines').clear();
      }
      if (!db.objectStoreNames.contains('rooms')) {
        db.createObjectStore('rooms', { keyPath: 'userId' });
      }
      if (!db.objectStoreNames.contains('timelines')) {
        db.createObjectStore('timelines', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('profiles')) {
        db.createObjectStore('profiles', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erreur ouverture cache hors ligne'));
  });
}

async function withStore<T>(
  storeName: 'rooms' | 'timelines' | 'profiles' | 'outbox',
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    let result!: T;
    req.onsuccess = () => {
      result = req.result;
    };
    req.onerror = () => {
      // The transaction abort/error handlers provide the final promise result.
    };
    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? req.error ?? new Error('Erreur IndexedDB'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Transaction IndexedDB annulée'));
    };
  });
}

export async function saveCachedRooms(userId: string, rooms: RoomSummary[]): Promise<void> {
  try {
    const record: RoomsRecord = { userId, rooms, updatedAt: Date.now() };
    await withStore('rooms', 'readwrite', (store) => store.put(record));
  } catch {
    // Non-fatal in private browsing or restricted storage environments
  }
}

export async function loadCachedRooms(userId: string): Promise<RoomSummary[]> {
  try {
    const record = await withStore<RoomsRecord | undefined>('rooms', 'readonly', (store) =>
      store.get(userId),
    );
    return record?.rooms ?? [];
  } catch {
    return [];
  }
}

/**
 * Cached timelines are display-only text snapshots. Matrix media metadata can
 * contain the raw EncryptedFile key and IV; never persist that key material in
 * this separate, non-crypto database.
 */
export function sanitizeTimelineForCache(messages: TimelineMessage[]): TimelineMessage[] {
  return messages.map((message) => ({ ...message, media: null }));
}

export async function saveCachedTimeline(
  userId: string,
  roomId: string,
  messages: TimelineMessage[],
): Promise<void> {
  try {
    const trimmed = sanitizeTimelineForCache(messages.slice(-MAX_CACHED_MESSAGES_PER_ROOM));
    const record: TimelineRecord = {
      key: `${userId}::${roomId}`,
      userId,
      roomId,
      messages: trimmed,
      updatedAt: Date.now(),
    };
    await withStore('timelines', 'readwrite', (store) => store.put(record));
  } catch {
    // Non-fatal
  }
}

export async function loadCachedTimeline(
  userId: string,
  roomId: string,
): Promise<TimelineMessage[]> {
  try {
    const record = await withStore<TimelineRecord | undefined>('timelines', 'readonly', (store) =>
      store.get(`${userId}::${roomId}`),
    );
    return record?.messages ?? [];
  } catch {
    return [];
  }
}

export async function saveCachedProfile(profile: CachedProfileSnapshot): Promise<void> {
  try {
    await withStore('profiles', 'readwrite', (store) => store.put(profile));
  } catch {
    // Non-fatal
  }
}

export async function loadCachedProfile(id: string): Promise<CachedProfileSnapshot | null> {
  try {
    const record = await withStore<CachedProfileSnapshot | undefined>(
      'profiles',
      'readonly',
      (store) => store.get(id),
    );
    return record ?? null;
  } catch {
    return null;
  }
}

export async function enqueueOfflineOperation(
  op: Omit<QueuedOperation, 'id' | 'createdAt' | 'attempts'>,
): Promise<QueuedOperation> {
  const full: QueuedOperation = {
    ...op,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    createdAt: Date.now(),
    attempts: 0,
    lastError: null,
  };
  await withStore('outbox', 'readwrite', (store) => store.put(full));
  return full;
}

export async function listQueuedOperations(userId?: string): Promise<QueuedOperation[]> {
  try {
    const all = await withStore<QueuedOperation[]>('outbox', 'readonly', (store) => store.getAll());
    const filtered = userId ? all.filter((item) => item.userId === userId) : all;
    return filtered.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function removeQueuedOperation(id: string): Promise<void> {
  try {
    await withStore('outbox', 'readwrite', (store) => store.delete(id));
  } catch {
    // Ignore
  }
}

export async function updateQueuedOperation(op: QueuedOperation): Promise<void> {
  try {
    await withStore('outbox', 'readwrite', (store) => store.put(op));
  } catch {
    // Ignore
  }
}

export async function clearOfflineCache(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['rooms', 'timelines', 'profiles', 'outbox'], 'readwrite');
      for (const storeName of ['rooms', 'timelines', 'profiles', 'outbox']) {
        tx.objectStore(storeName).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Impossible de purger le cache hors ligne'));
      tx.onabort = () => reject(tx.error ?? new Error('Purge du cache hors ligne annulée'));
    });
  } finally {
    db.close();
  }
}
