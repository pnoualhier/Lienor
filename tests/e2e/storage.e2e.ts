import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // The storage tests do not exercise the API; prevent Vite proxy noise while
  // keeping the application shell in its fail-closed module state.
  await page.route('**/api/v1/modules', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });
});

test('album keys are isolated by owner and purge clears the keyring', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const moduleName = '/src/services/albumCrypto.ts';
    const albumCrypto = await import(moduleName);
    await albumCrypto.saveLocalAlbumKey('owner-a', 'album-x', 'key-a');
    await albumCrypto.saveLocalAlbumKey('owner-b', 'album-x', 'key-b');
    const ownerA = await albumCrypto.loadLocalAlbumKey('owner-a', 'album-x');
    const ownerB = await albumCrypto.loadLocalAlbumKey('owner-b', 'album-x');
    const otherAlbum = await albumCrypto.loadLocalAlbumKey('owner-a', 'album-y');
    await albumCrypto.clearLocalAlbumKeys();
    const afterPurge = await albumCrypto.loadLocalAlbumKey('owner-a', 'album-x');
    return { ownerA, ownerB, otherAlbum, afterPurge };
  });
  expect(result).toEqual({
    ownerA: 'key-a',
    ownerB: 'key-b',
    otherAlbum: null,
    afterPurge: null,
  });
});

test('legacy unscoped album keys are discarded during the v2 migration', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('lienor-album-keys', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('keys', { keyPath: 'albumId' });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('keys', 'readwrite');
        tx.objectStore('keys').put({ albumId: 'album-x', keyB64: 'legacy-secret' });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });

    const moduleName = '/src/services/albumCrypto.ts';
    const albumCrypto = await import(moduleName);
    const legacyValue = await albumCrypto.loadLocalAlbumKey('owner-a', 'album-x');
    await albumCrypto.saveLocalAlbumKey('owner-a', 'album-x', 'new-owner-key');
    const currentValue = await albumCrypto.loadLocalAlbumKey('owner-a', 'album-x');
    return { legacyValue, currentValue };
  });
  expect(result).toEqual({ legacyValue: null, currentValue: 'new-owner-key' });
});

test('legacy offline timelines are purged during the v2 privacy migration', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('lienor-offline-cache', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('timelines', { keyPath: 'key' });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('timelines', 'readwrite');
        tx.objectStore('timelines').put({
          key: 'user-a::room-a',
          userId: 'user-a',
          roomId: 'room-a',
          messages: [
            {
              eventId: 'legacy-event',
              body: 'legacy plaintext',
              media: { encryptedFile: { key: { k: 'legacy-media-secret' } } },
            },
          ],
          updatedAt: 1,
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });

    const moduleName = '/src/matrix/offlineStore.ts';
    const offlineStore = await import(moduleName);
    const cached = await offlineStore.loadCachedTimeline('user-a', 'room-a');
    const raw = await new Promise<{ record: unknown; version: number }>((resolve, reject) => {
      const request = indexedDB.open('lienor-offline-cache');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('timelines', 'readonly');
        const get = tx.objectStore('timelines').get('user-a::room-a');
        let record: unknown = null;
        get.onsuccess = () => {
          record = get.result ?? null;
        };
        tx.oncomplete = () => {
          const version = db.version;
          db.close();
          resolve({ record, version });
        };
        tx.onerror = () => reject(tx.error);
      };
    });
    return { cached, ...raw };
  });
  expect(result).toEqual({ cached: [], record: null, version: 2 });
});
