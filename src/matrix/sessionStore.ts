import type { StoredMatrixSession } from './types.ts';

/**
 * Persists only Matrix session credentials inside IndexedDB so sessions and
 * Rust Crypto keys survive browser restarts cleanly without using localStorage.
 * Never stores recovery keys, passwords, or decrypted message contents.
 */

const DB_NAME = 'lienor-matrix-session';
const DB_VERSION = 1;
const STORE_NAME = 'session';
const SESSION_KEY = 'active';

function openSessionDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB n’est pas disponible dans ce navigateur.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Impossible d’ouvrir IndexedDB.'));
  });
}

export async function saveMatrixSession(session: StoredMatrixSession): Promise<void> {
  const db = await openSessionDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(session, SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erreur de sauvegarde de session Matrix.'));
    });
  } finally {
    db.close();
  }
}

export async function loadMatrixSession(): Promise<StoredMatrixSession | null> {
  try {
    const db = await openSessionDb();
    try {
      return await new Promise<StoredMatrixSession | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(SESSION_KEY);
        req.onsuccess = () => {
          const val = req.result as StoredMatrixSession | undefined;
          if (val?.baseUrl && val.userId && val.deviceId && val.accessToken) {
            resolve(val);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearMatrixSession(): Promise<void> {
  const db = await openSessionDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Impossible de purger la session Matrix.'));
      tx.onabort = () => reject(tx.error ?? new Error('Purge de la session Matrix annulée.'));
    });
  } finally {
    db.close();
  }
}

/** Delete all Rust Crypto IndexedDB databases belonging to Lienor (used strictly on explicit logout). */
export async function clearCryptoIndexedDatabases(prefix: string): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  const namesToDelete = new Set<string>([
    `${prefix}::matrix-sdk-crypto`,
    `${prefix}::matrix-sdk-crypto-meta`,
    prefix,
  ]);
  if (typeof indexedDB.databases === 'function') {
    try {
      const all = await indexedDB.databases();
      for (const info of all) {
        if (info.name && info.name.startsWith(prefix)) {
          namesToDelete.add(info.name);
        }
      }
    } catch {
      // Some browsers restrict indexedDB.databases(); fall back to known names.
    }
  }

  await Promise.all(
    Array.from(namesToDelete).map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error ?? new Error(`Impossible de supprimer ${name}`));
          req.onblocked = () => reject(new Error(`Suppression de ${name} bloquée`));
        }),
    ),
  );
}
