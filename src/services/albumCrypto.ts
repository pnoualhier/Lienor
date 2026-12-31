/**
 * Client-side AES-256-GCM encryption for private family albums using standard
 * W3C WebCrypto. The album key never leaves the browser and is never sent to
 * the Lienor backend — share it directly via E2EE Matrix messaging.
 */

const ALBUM_KEYS_DB = 'lienor-album-keys';
const ALBUM_KEYS_DB_VERSION = 2;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const binary = atob(norm + pad);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generateAlbumKey(): Promise<{ keyB64: string; fingerprint: string }> {
  const raw = new Uint8Array(new ArrayBuffer(32));
  window.crypto.getRandomValues(raw);
  const hash = new Uint8Array(await window.crypto.subtle.digest('SHA-256', raw));
  return {
    keyB64: bytesToBase64Url(raw),
    fingerprint: bytesToHex(hash).slice(0, 32),
  };
}

export async function computeAlbumKeyFingerprint(keyB64: string): Promise<string> {
  const raw = base64UrlToBytes(keyB64.trim());
  const hash = new Uint8Array(await window.crypto.subtle.digest('SHA-256', raw));
  return bytesToHex(hash).slice(0, 32);
}

async function importAesGcmKey(keyB64: string): Promise<CryptoKey> {
  const raw = base64UrlToBytes(keyB64.trim());
  return window.crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptAlbumFile(
  file: File,
  keyB64: string,
): Promise<{ blob: Blob; ivB64: string; sha256B64: string }> {
  const key = await importAesGcmKey(keyB64);
  const iv = new Uint8Array(new ArrayBuffer(12));
  window.crypto.getRandomValues(iv);
  const plaintext = await file.arrayBuffer();
  const ciphertext = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  const sha = new Uint8Array(await window.crypto.subtle.digest('SHA-256', ciphertext));
  return {
    blob: new Blob([ciphertext], { type: 'application/octet-stream' }),
    ivB64: bytesToBase64Url(iv),
    sha256B64: bytesToBase64Url(sha),
  };
}

export async function decryptAlbumBlob(
  ciphertextBuffer: ArrayBuffer,
  keyB64: string,
  ivB64: string,
  expectedSha256B64: string,
  mimetype: string,
): Promise<Blob> {
  const actualSha = new Uint8Array(await window.crypto.subtle.digest('SHA-256', ciphertextBuffer));
  if (bytesToBase64Url(actualSha) !== expectedSha256B64) {
    throw new Error('Vérification d’intégrité SHA-256 échouée sur ce média.');
  }
  const key = await importAesGcmKey(keyB64);
  const iv = base64UrlToBytes(ivB64);
  const plaintext = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertextBuffer,
  );
  return new Blob([plaintext], { type: mimetype || 'application/octet-stream' });
}

function openKeyringDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const req = indexedDB.open(ALBUM_KEYS_DB, ALBUM_KEYS_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion;
      // Version 1 stored raw keys by albumId alone. Those records cannot be
      // attributed safely to an owner, so discard them and require re-unlock.
      if (oldVersion < ALBUM_KEYS_DB_VERSION && db.objectStoreNames.contains('keys')) {
        db.deleteObjectStore('keys');
      }
      if (!db.objectStoreNames.contains('keys')) {
        db.createObjectStore('keys', { keyPath: ['ownerId', 'albumId'] });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB indisponible'));
    req.onblocked = () => reject(new Error('Migration du keyring albums bloquée'));
  });
}

export async function saveLocalAlbumKey(
  ownerId: string,
  albumId: string,
  keyB64: string,
): Promise<void> {
  if (!ownerId || !albumId) {
    throw new Error('Propriétaire et album requis pour stocker une clé locale.');
  }
  const db = await openKeyringDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').put({ ownerId, albumId, keyB64: keyB64.trim() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erreur sauvegarde clé album'));
      tx.onabort = () => reject(tx.error ?? new Error('Sauvegarde de clé album annulée'));
    });
  } finally {
    db.close();
  }
}

export async function loadLocalAlbumKey(
  ownerId: string,
  albumId: string,
): Promise<string | null> {
  if (!ownerId || !albumId) return null;
  try {
    const db = await openKeyringDb();
    try {
      return await new Promise<string | null>((resolve, reject) => {
        const tx = db.transaction('keys', 'readonly');
        const req = tx.objectStore('keys').get([ownerId, albumId]);
        let key: string | null = null;
        req.onsuccess = () => {
          const res = req.result as { keyB64?: string } | undefined;
          key = res?.keyB64 ?? null;
        };
        req.onerror = () => reject(req.error ?? new Error('Lecture de clé album impossible'));
        tx.oncomplete = () => resolve(key);
        tx.onerror = () => reject(tx.error ?? new Error('Lecture de clé album impossible'));
        tx.onabort = () => reject(tx.error ?? new Error('Lecture de clé album annulée'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearLocalAlbumKeys(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openKeyringDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Impossible de purger les clés locales des albums'));
      tx.onabort = () => reject(tx.error ?? new Error('Purge des clés locales des albums annulée'));
    });
  } finally {
    db.close();
  }
}
