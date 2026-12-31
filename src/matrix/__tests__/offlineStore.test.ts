import { expect, test } from 'bun:test';
import { sanitizeTimelineForCache } from '../offlineStore.ts';
import type { TimelineMessage } from '../types.ts';

test('offline timeline DTO removes media objects and their cryptographic key material', () => {
  const message = {
    eventId: 'event-1',
    body: 'Message déchiffré conservé pour lecture hors ligne',
    media: {
      kind: 'image',
      filename: 'privé.jpg',
      mxcUrl: 'mxc://example.test/private',
      encryptedFile: {
        v: 'v2',
        key: { k: 'raw-secret-key' },
        iv: 'secret-iv',
        hashes: { sha256: 'secret-hash' },
      },
      thumbnailFile: {
        v: 'v2',
        key: { k: 'raw-thumbnail-key' },
        iv: 'thumbnail-iv',
        hashes: { sha256: 'thumbnail-hash' },
      },
    },
  } as unknown as TimelineMessage;

  const cached = sanitizeTimelineForCache([message]);
  expect(cached).toHaveLength(1);
  expect(cached[0]?.media).toBeNull();
  expect(cached[0]?.body).toBe(message.body);
  expect(JSON.stringify(cached)).not.toContain('raw-secret-key');
  expect(JSON.stringify(cached)).not.toContain('secret-iv');
  expect(JSON.stringify(cached)).not.toContain('mxc://example.test/private');
  // Sanitization must not mutate the live Matrix timeline object.
  expect(message.media).not.toBeNull();
});
