import { beforeAll, describe, expect, test } from 'bun:test';
import type { EncryptedFile } from 'matrix-js-sdk/lib/@types/media';
import {
  classifyAttachmentKind,
  decryptBlobFromMatrix,
  downloadMatrixMedia,
  encryptBlobForMatrix,
  formatFileSize,
} from '../encryptedMedia.ts';

beforeAll(() => {
  // Expose standard WebCrypto on window for Bun's runtime test environment.
  if (typeof globalThis.window === 'undefined') {
    (globalThis as unknown as { window: { crypto: Crypto } }).window = {
      crypto: globalThis.crypto,
    };
  }
});

describe('Matrix EncryptedFile v2 (WebCrypto AES-256-CTR + SHA-256)', () => {
  test('round-trips plaintext bytes accurately and produces distinct ciphertext', async () => {
    const sampleText = 'Photo souvenir en famille — Test chiffrement Lienor 2026!';
    const plaintext = new TextEncoder().encode(sampleText);

    const encrypted = await encryptBlobForMatrix(plaintext.buffer);
    expect(encrypted.encryptedFile.v).toBe('v2');
    expect(encrypted.encryptedFile.key.alg).toBe('A256CTR');
    expect(encrypted.encryptedFile.hashes['sha256']).toBeTruthy();

    const ciphertextBytes = new Uint8Array(await encrypted.ciphertext.arrayBuffer());
    expect(ciphertextBytes.byteLength).toBe(plaintext.byteLength);
    expect(new TextDecoder().decode(ciphertextBytes)).not.toBe(sampleText);

    const fileInfo: EncryptedFile = {
      ...encrypted.encryptedFile,
      url: 'mxc://lienor.local/testmedia',
    };
    const decryptedBlob = await decryptBlobFromMatrix(ciphertextBytes.buffer, fileInfo, 'text/plain');
    expect(await decryptedBlob.text()).toBe(sampleText);
  });

  test('generates a fresh key and IV on every encryption call', async () => {
    const input = new TextEncoder().encode('Contenu identique').buffer;
    const first = await encryptBlobForMatrix(input);
    const second = await encryptBlobForMatrix(input);

    expect(first.encryptedFile.key.k).not.toBe(second.encryptedFile.key.k);
    expect(first.encryptedFile.iv).not.toBe(second.encryptedFile.iv);
  });

  test('rejects tampered ciphertext via SHA-256 integrity verification', async () => {
    const plaintext = new TextEncoder().encode('Document familial privé').buffer;
    const encrypted = await encryptBlobForMatrix(plaintext);
    const tampered = new Uint8Array(await encrypted.ciphertext.arrayBuffer());
    tampered[0] = (tampered[0] ?? 0) ^ 0xff;

    const fileInfo: EncryptedFile = {
      ...encrypted.encryptedFile,
      url: 'mxc://lienor.local/tampered',
    };

    await expect(
      decryptBlobFromMatrix(tampered.buffer, fileInfo, 'application/octet-stream'),
    ).rejects.toThrow('SHA-256');
  });

  test('rejects missing SHA-256 hash and unsupported encryption version', async () => {
    const plaintext = new TextEncoder().encode('Secret').buffer;
    const encrypted = await encryptBlobForMatrix(plaintext);
    const ciphertext = await encrypted.ciphertext.arrayBuffer();

    const missingHash: EncryptedFile = {
      ...encrypted.encryptedFile,
      hashes: {},
      url: 'mxc://lienor.local/nohash',
    };
    await expect(
      decryptBlobFromMatrix(ciphertext, missingHash, 'application/octet-stream'),
    ).rejects.toThrow('SHA-256 manquante');

    const badVersion: EncryptedFile = {
      ...encrypted.encryptedFile,
      v: 'v1' as 'v2',
      url: 'mxc://lienor.local/v1',
    };
    await expect(
      decryptBlobFromMatrix(ciphertext, badVersion, 'application/octet-stream'),
    ).rejects.toThrow('non pris en charge');
  });

  test('keeps the plaintext fallback only for an explicitly unencrypted room', async () => {
    const client = {
      mxcUrlToHttp: () => 'https://media.example.test/plaintext',
      getAccessToken: () => null,
    } as never;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('plaintext', { status: 200 })) as typeof fetch;
    try {
      const blob = await downloadMatrixMedia(client, {
        encryptedFile: null,
        mxcUrl: 'mxc://localhost/plaintext',
        mimetype: 'text/plain',
        roomEncrypted: false,
      });
      expect(await blob.text()).toBe('plaintext');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('refuses plaintext media in an encrypted room before network access', async () => {
    const client = {
      mxcUrlToHttp: () => {
        throw new Error('Network resolution must not be reached');
      },
    } as never;

    await expect(
      downloadMatrixMedia(client, {
        encryptedFile: null,
        mxcUrl: 'mxc://localhost/plaintext',
        mimetype: 'text/plain',
        roomEncrypted: true,
      }),
    ).rejects.toThrow('Média non chiffré refusé');

    // An untyped/legacy caller that omits the flag must not re-enable plaintext.
    await expect(
      downloadMatrixMedia(client, {
        encryptedFile: null,
        mxcUrl: 'mxc://localhost/plaintext',
        mimetype: 'text/plain',
      } as never),
    ).rejects.toThrow('Média non chiffré refusé');
  });
});

describe('Attachment classification & size formatting', () => {
  test('classifies standard media MIME types accurately', () => {
    expect(classifyAttachmentKind('image/jpeg')).toBe('image');
    expect(classifyAttachmentKind('video/mp4')).toBe('video');
    expect(classifyAttachmentKind('audio/webm;codecs=opus')).toBe('audio');
    expect(classifyAttachmentKind('application/pdf')).toBe('file');
  });

  test('formats byte sizes cleanly in French units', () => {
    expect(formatFileSize(0)).toBe('—');
    expect(formatFileSize(512)).toBe('512 o');
    expect(formatFileSize(2048)).toBe('2.0 Ko');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 Mo');
  });
});
