import type { MatrixClient } from 'matrix-js-sdk';
import type { EncryptedFile } from 'matrix-js-sdk/lib/@types/media';
import { MAX_ATTACHMENT_BYTES } from './types.ts';

/**
 * Client-side encrypted media helpers strictly following the Matrix
 * Specification EncryptedFile v2 format (AES-256-CTR + SHA-256 ciphertext hash)
 * using the browser's standard W3C WebCrypto API (window.crypto.subtle).
 *
 * No proprietary cryptography is implemented here.
 */

function bytesToBase64UrlUnpadded(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToBase64Unpadded(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/=+$/, '');
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export interface EncryptedUploadPayload {
  ciphertext: Blob;
  encryptedFile: Omit<EncryptedFile, 'url'>;
}

export async function encryptBlobForMatrix(
  plaintextBuffer: ArrayBuffer,
): Promise<EncryptedUploadPayload> {
  if (!window.crypto?.subtle) {
    throw new Error('WebCrypto est indisponible dans ce navigateur (HTTPS requis).');
  }

  // Generate fresh 256-bit AES-CTR key for this attachment (never reused)
  const key = await window.crypto.subtle.generateKey(
    { name: 'AES-CTR', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );

  // Per Matrix spec: 128-bit IV with 64 random upper bits and 64 zero counter bits
  const ivBuffer = new ArrayBuffer(16);
  const iv = new Uint8Array(ivBuffer);
  window.crypto.getRandomValues(iv.subarray(0, 8));

  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-CTR', counter: iv, length: 64 },
    key,
    plaintextBuffer,
  );

  const hashBuffer = await window.crypto.subtle.digest('SHA-256', ciphertextBuffer);
  const rawKey = new Uint8Array(await window.crypto.subtle.exportKey('raw', key));

  return {
    ciphertext: new Blob([ciphertextBuffer], { type: 'application/octet-stream' }),
    encryptedFile: {
      v: 'v2',
      key: {
        kty: 'oct',
        alg: 'A256CTR',
        ext: true,
        key_ops: ['encrypt', 'decrypt'],
        k: bytesToBase64UrlUnpadded(rawKey),
      },
      iv: bytesToBase64Unpadded(iv),
      hashes: {
        sha256: bytesToBase64Unpadded(new Uint8Array(hashBuffer)),
      },
    },
  };
}

export async function decryptBlobFromMatrix(
  ciphertextBuffer: ArrayBuffer,
  fileInfo: EncryptedFile,
  mimetype: string,
): Promise<Blob> {
  if (!window.crypto?.subtle) {
    throw new Error('WebCrypto est indisponible dans ce navigateur (HTTPS requis).');
  }
  if (fileInfo.v !== 'v2' || fileInfo.key.alg !== 'A256CTR') {
    throw new Error('Format de fichier chiffré non pris en charge.');
  }

  // Verify SHA-256 integrity of ciphertext before decrypting
  const expectedHashB64 = fileInfo.hashes['sha256'];
  if (!expectedHashB64) {
    throw new Error('Empreinte SHA-256 manquante sur le fichier chiffré.');
  }
  const actualHashBuffer = await window.crypto.subtle.digest('SHA-256', ciphertextBuffer);
  const expectedHash = base64ToBytes(expectedHashB64);
  if (!constantTimeEqual(new Uint8Array(actualHashBuffer), expectedHash)) {
    throw new Error('Intégrité du fichier chiffré invalide (empreinte SHA-256 incorrecte).');
  }

  const keyBytes = base64ToBytes(fileInfo.key.k);
  const ivBytes = base64ToBytes(fileInfo.iv);
  if (ivBytes.length !== 16) {
    throw new Error('Vecteur d’initialisation invalide.');
  }

  const cryptoKey = await window.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-CTR', length: 256 },
    false,
    ['decrypt'],
  );

  const plaintextBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-CTR', counter: ivBytes, length: 64 },
    cryptoKey,
    ciphertextBuffer,
  );

  return new Blob([plaintextBuffer], { type: mimetype || 'application/octet-stream' });
}

export async function uploadEncryptedMedia(
  client: MatrixClient,
  file: File,
): Promise<{
  encryptedFile: EncryptedFile;
  thumbnailFile?: EncryptedFile;
  thumbnailInfo?: { mimetype: string; w: number; h: number; size: number };
  width?: number;
  height?: number;
}> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `Fichier trop volumineux (${(file.size / 1024 / 1024).toFixed(1)} Mo). Limite : 50 Mo.`,
    );
  }

  const buffer = await file.arrayBuffer();
  const payload = await encryptBlobForMatrix(buffer);

  // Upload ONLY the encrypted ciphertext blob (never plaintext)
  const uploadRes = await client.uploadContent(payload.ciphertext, {
    type: 'application/octet-stream',
    includeFilename: false,
  });

  const encryptedFile: EncryptedFile = {
    ...payload.encryptedFile,
    url: uploadRes.content_uri,
  };

  let width: number | undefined;
  let height: number | undefined;
  let thumbnailFile: EncryptedFile | undefined;
  let thumbnailInfo: { mimetype: string; w: number; h: number; size: number } | undefined;

  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') {
    try {
      const thumb = await generateImageThumbnail(file, 480);
      if (thumb) {
        width = thumb.originalWidth;
        height = thumb.originalHeight;
        const thumbPayload = await encryptBlobForMatrix(await thumb.blob.arrayBuffer());
        const thumbUpload = await client.uploadContent(thumbPayload.ciphertext, {
          type: 'application/octet-stream',
          includeFilename: false,
        });
        thumbnailFile = {
          ...thumbPayload.encryptedFile,
          url: thumbUpload.content_uri,
        };
        thumbnailInfo = {
          mimetype: thumb.blob.type,
          w: thumb.width,
          h: thumb.height,
          size: thumb.blob.size,
        };
      }
    } catch {
      // Non-fatal: main encrypted image is already uploaded safely.
    }
  }

  return { encryptedFile, thumbnailFile, thumbnailInfo, width, height };
}

/**
 * Download private Matrix media using authenticated MSC3916 endpoints
 * (Authorization Bearer token) and decrypt locally if EncryptedFile metadata is present.
 */
export async function downloadMatrixMedia(
  client: MatrixClient,
  opts: {
    encryptedFile: EncryptedFile | null;
    mxcUrl: string | null;
    mimetype: string;
    /** Must be explicit; omitted values fail closed for plaintext media. */
    roomEncrypted: boolean;
  },
): Promise<Blob> {
  if (opts.roomEncrypted !== false && !opts.encryptedFile) {
    throw new Error('Média non chiffré refusé dans une conversation chiffrée.');
  }
  const mxc = opts.encryptedFile?.url ?? opts.mxcUrl;
  if (!mxc) {
    throw new Error('Référence média introuvable.');
  }

  const httpUrl = client.mxcUrlToHttp(mxc, undefined, undefined, undefined, false, true, true);
  if (!httpUrl) {
    throw new Error('Impossible de résoudre l’URL média authentifiée.');
  }

  const token = client.getAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(httpUrl, { headers });
  if (!res.ok) {
    throw new Error(`Téléchargement média refusé (HTTP ${res.status}).`);
  }

  const buffer = await res.arrayBuffer();
  if (opts.encryptedFile) {
    return decryptBlobFromMatrix(buffer, opts.encryptedFile, opts.mimetype);
  }
  return new Blob([buffer], { type: opts.mimetype || 'application/octet-stream' });
}

async function generateImageThumbnail(
  file: File,
  maxDim: number,
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
} | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const originalWidth = bitmap.width;
    const originalHeight = bitmap.height;
    const scale = Math.min(1, maxDim / Math.max(originalWidth, originalHeight));
    const width = Math.max(1, Math.round(originalWidth * scale));
    const height = Math.max(1, Math.round(originalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.8),
    );
    if (!blob) return null;
    return { blob, width, height, originalWidth, originalHeight };
  } finally {
    bitmap.close();
  }
}

export function classifyAttachmentKind(mimetype: string): 'image' | 'video' | 'audio' | 'file' {
  if (mimetype.startsWith('image/')) return 'image';
  if (mimetype.startsWith('video/')) return 'video';
  if (mimetype.startsWith('audio/')) return 'audio';
  return 'file';
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}
