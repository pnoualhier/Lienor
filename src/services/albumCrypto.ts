/**
 * Client-side AES-256-GCM encryption for private family albums using standard
 * W3C WebCrypto. The album key never leaves the browser and is never sent to
 * the Lienor backend — share it directly via E2EE Matrix messaging.
 */

const ALBUM_KEYS_DB = 'lienor-album-keys';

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
    const req = indexedDB.open(ALBUM_KEYS_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('keys')) {
        req.result.createObjectStore('keys', { keyPath: 'albumId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB indisponible'));
  });
}

export async function saveLocalAlbumKey(albumId: string, keyB64: string): Promise<void> {
  const db = await openKeyringDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('keys', 'readwrite');
    tx.objectStore('keys').put({ albumId, keyB64: keyB64.trim() });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Erreur sauvegarde clé album'));
    };
  });
}

export async function loadLocalAlbumKey(albumId: string): Promise<string | null> {
  try {
    const db = await openKeyringDb();
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction('keys', 'readonly');
      const req = tx.objectStore('keys').get(albumId);
      req.onsuccess = () => {
        const res = req.result as { keyB64?: string } | undefined;
        resolve(res?.keyB64 ?? null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function clearLocalAlbumKeys(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(ALBUM_KEYS_DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Impossible de purger les clés locales des albums'));
    req.onblocked = () => reject(new Error('Purge des clés locales des albums bloquée'));
  });
}
