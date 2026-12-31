#!/usr/bin/env bun
/**
 * Scénario Matrix/E2EE réel avec Bun + matrix-js-sdk + Rust Crypto.
 * Réservé à des comptes de test ; crée des salons et des messages sur MATRIX_URL.
 *
 * MATRIX_URL=http://127.0.0.1:18008 \
 * TEST_USER_A=alice TEST_PASS_A=... TEST_USER_B=bob TEST_PASS_B=... \
 * TEST_USER_C=eve TEST_PASS_C=... bun deploy/scripts/verify-e2ee-integration.ts
 *
 * Ce script teste les messages dans les deux sens, les événements bruts, Eve,
 * et des médias image/document/audio, avec identifiants modifiés et jeton révoqué.
 * Il ne teste pas SAS/SSSS, la restauration, les appareils physiques ni le rendu React.
 * ALLOW_PLAINTEXT_INJECTION=1 active uniquement le test malveillant de laboratoire ;
 * ne pas l'utiliser en production.
 */
import {
  createClient,
  ClientEvent,
  EventType,
  MsgType,
  Preset,
  Visibility,
  type MatrixClient,
  type MatrixEvent,
} from 'matrix-js-sdk';
import {
  decryptBlobFromMatrix,
  downloadMatrixMedia,
} from '../../src/matrix/encryptedMedia.ts';
import { buildRoomTimelineMessages, sendEncryptedAttachmentMessage } from '../../src/matrix/messagingService.ts';

// The media helpers use the browser WebCrypto global; Bun provides the same primitives.
(globalThis as unknown as { window: unknown }).window = globalThis;

const baseUrl = process.env.MATRIX_URL?.replace(/\/+$/, '') ?? '';
function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variable obligatoire manquante : ${name}`);
  return value;
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const silentLogger = {
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, log() {},
  getChild() { return silentLogger; },
};
const observations: Array<Record<string, unknown>> = [];
function pass(name: string, details: Record<string, unknown> = {}) {
  observations.push({ name, status: 'PASS', ...details });
  console.log(`[PASS] ${name}${Object.keys(details).length ? ` ${JSON.stringify(details)}` : ''}`);
}
function fail(name: string, error: unknown) {
  observations.push({ name, status: 'FAIL', error: error instanceof Error ? error.message : String(error) });
  console.log(`[FAIL] ${name}: ${error instanceof Error ? error.message : String(error)}`);
}
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); pass(name); } catch (error) { fail(name, error); throw error; }
}

interface Auth {
  user_id: string;
  device_id: string;
  access_token: string;
}
async function auth(username: string, password: string, deviceName: string): Promise<Auth> {
  const response = await fetch(`${baseUrl}/_matrix/client/v3/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: username },
      password,
      initial_device_display_name: deviceName,
    }),
  });
  const data = await response.json() as Auth & { errcode?: string; error?: string };
  if (!response.ok) throw new Error(`Login ${username}: ${response.status} ${data.error ?? ''}`);
  return data;
}
async function makeClient(credentials: Auth): Promise<MatrixClient> {
  const client = createClient({
    baseUrl,
    accessToken: credentials.access_token,
    userId: credentials.user_id,
    deviceId: credentials.device_id,
    useAuthorizationHeader: true,
    logger: silentLogger as never,
  });
  await client.initRustCrypto({ useIndexedDB: false });
  client.on(ClientEvent.Sync, () => {});
  await client.startClient({ initialSyncLimit: 30 });
  return client;
}
async function api(token: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}
async function waitFor<T>(label: string, fn: () => Promise<T> | T, timeoutMs = 45000): Promise<T> {
  const end = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
      last = value;
    } catch (error) { last = error; }
    await sleep(250);
  }
  throw new Error(`Timeout ${label}: ${String(last)}`);
}
async function findMessage(client: MatrixClient, roomId: string, predicate: (event: MatrixEvent) => boolean): Promise<MatrixEvent> {
  return waitFor('decrypted timeline event', () => {
    const room = client.getRoom(roomId);
    if (!room) return null;
    const event = room.getLiveTimeline().getEvents().find((ev) => {
      if (!predicate(ev)) return false;
      if (ev.isDecryptionFailure()) throw new Error(`Decryption failure: ${ev.decryptionFailureReason}`);
      return true;
    });
    return event ?? null;
  });
}
async function rawEvent(token: string, roomId: string, eventId: string): Promise<any> {
  const result = await api(token, 'GET', `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/event/${encodeURIComponent(eventId)}`);
  if (result.status !== 200) throw new Error(`Raw event HTTP ${result.status}: ${JSON.stringify(result.data)}`);
  return result.data;
}
function assertNoPlaintext(raw: any, plaintext: string) {
  if (raw.type !== 'm.room.encrypted') throw new Error(`Server event type is ${raw.type}, expected m.room.encrypted`);
  const serialized = JSON.stringify(raw);
  if (serialized.includes(plaintext)) throw new Error('Plaintext found in raw server event');
  if (!raw.content?.ciphertext) throw new Error('Raw encrypted event has no ciphertext');
}

async function main() {
  if (!baseUrl) throw new Error('Variable obligatoire manquante : MATRIX_URL');
  const aliceAuth = await auth(requiredEnv('TEST_USER_A'), requiredEnv('TEST_PASS_A'), 'integration-alice-a');
  const bobAuth = await auth(requiredEnv('TEST_USER_B'), requiredEnv('TEST_PASS_B'), 'integration-bob-a');
  const eveAuth = await auth(requiredEnv('TEST_USER_C'), requiredEnv('TEST_PASS_C'), 'integration-eve-a');
  const alice = await makeClient(aliceAuth);
  const bob = await makeClient(bobAuth);
  const clients = [alice, bob];
  try {
    await check('deux comptes distincts et Rust Crypto initialisé', async () => {
      if (aliceAuth.user_id === bobAuth.user_id) throw new Error('Alice and Bob are the same user');
      if (!alice.getCrypto() || !bob.getCrypto()) throw new Error('Rust Crypto missing');
    });

    const roomId = await waitFor('room creation', async () => {
      const result = await alice.createRoom({
        preset: Preset.PrivateChat,
        visibility: Visibility.Private,
        is_direct: true,
        invite: [bobAuth.user_id],
        initial_state: [
          { type: EventType.RoomEncryption, state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } },
          { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'invited' } },
        ],
      });
      return result.room_id;
    }, 15000);
    await bob.joinRoom(roomId);
    await waitFor('Bob room encryption state', () => bob.getRoom(roomId) && bob.isRoomEncrypted(roomId) ? true : null);
    pass('salon privé chiffré créé et Bob a rejoint', { roomId });

    await check('Eve non membre ne peut ni rejoindre ni lire', async () => {
      const join = await api(eveAuth.access_token, 'POST', `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/join`, {});
      if (![403, 404].includes(join.status)) throw new Error(`Eve join returned ${join.status}`);
      const messages = await api(eveAuth.access_token, 'GET', `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?dir=b`);
      if (![403, 404].includes(messages.status)) throw new Error(`Eve history returned ${messages.status}`);
    });

    const aliceText = `alice-secret-${Date.now()}`;
    const aliceSent = await alice.sendEvent(roomId, EventType.RoomMessage, { msgtype: MsgType.Text, body: aliceText });
    const bobEvent = await findMessage(bob, roomId, (ev) => ev.getContent()?.['body'] === aliceText);
    await check('Alice -> Bob déchiffre le message', async () => {
      if (bobEvent.getContent()['body'] !== aliceText) throw new Error('Bob plaintext mismatch');
      if (bobEvent.isDecryptionFailure()) throw new Error('Bob decryption failure');
    });
    const aliceRaw = await rawEvent(aliceAuth.access_token, roomId, aliceSent.event_id);
    await check('l’événement serveur ne contient pas le clair Alice', async () => assertNoPlaintext(aliceRaw, aliceText));

    const bobText = `bob-secret-${Date.now()}`;
    const bobSent = await bob.sendEvent(roomId, EventType.RoomMessage, { msgtype: MsgType.Text, body: bobText });
    const aliceEvent = await findMessage(alice, roomId, (ev) => ev.getContent()?.['body'] === bobText);
    await check('Bob -> Alice déchiffre la réponse', async () => {
      if (aliceEvent.getContent()['body'] !== bobText) throw new Error('Alice plaintext mismatch');
    });
    const bobRaw = await rawEvent(bobAuth.access_token, roomId, bobSent.event_id);
    await check('l’événement serveur ne contient pas le clair Bob', async () => assertNoPlaintext(bobRaw, bobText));

    // A same-client stop/start is not a supported Rust Crypto reconnection test;
    // browser persistence is tested separately with IndexedDB.

    const mediaCases = [
      { kind: 'document', name: `note-${Date.now()}.txt`, type: 'text/plain', bytes: new TextEncoder().encode('document-secret-plaintext') },
      { kind: 'audio', name: `voice-${Date.now()}.webm`, type: 'audio/webm', bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]) },
      // A valid tiny PNG; thumbnail generation is optional and non-fatal in this runtime.
      { kind: 'image', name: `pixel-${Date.now()}.png`, type: 'image/png', bytes: new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,13,73,68,65,84,8,215,99,248,207,192,240,31,0,5,0,1,255,137,153,61,29,0,0,0,0,73,69,78,68,174,66,96,130]) },
    ] as const;
    let lastMediaPath = '';
    for (const media of mediaCases) {
      const caption = `media-${media.kind}-${Date.now()}`;
      const file = new File([media.bytes], media.name, { type: media.type });
      await sendEncryptedAttachmentMessage(alice, roomId, file, caption);
      const event = await findMessage(bob, roomId, (ev) => ev.getContent()?.['body'] === caption);
      const content = event.getContent() as any;
      const encryptedFile = content.file;
      if (!encryptedFile?.url || encryptedFile.v !== 'v2') throw new Error(`${media.kind}: missing EncryptedFile v2`);
      const downloaded = await downloadMatrixMedia(bob, {
        encryptedFile,
        mxcUrl: null,
        mimetype: media.type,
        roomEncrypted: true,
      });
      const downloadedBytes = new Uint8Array(await downloaded.arrayBuffer());
      if (downloadedBytes.length !== media.bytes.length || downloadedBytes.some((byte, i) => byte !== media.bytes[i])) {
        throw new Error(`${media.kind}: decrypted bytes mismatch`);
      }
      const rawMediaEvent = await rawEvent(bobAuth.access_token, roomId, event.getId()!);
      assertNoPlaintext(rawMediaEvent, caption);
      if (JSON.stringify(rawMediaEvent).includes(media.name)) throw new Error(`${media.kind}: filename exposed in raw event`);
      const mediaPath = `/_matrix/client/v1/media/download/${encodeURIComponent(encryptedFile.url.replace('mxc://', '').split('/')[0])}/${encodeURIComponent(encryptedFile.url.replace('mxc://', '').split('/')[1])}`;
      lastMediaPath = mediaPath;
      const modifiedMediaPath = `${mediaPath.slice(0, -1)}${mediaPath.endsWith('A') ? 'B' : 'A'}`;
      const noAuth = await fetch(`${baseUrl}${mediaPath}`);
      const eveMedia = await fetch(`${baseUrl}${mediaPath}`, { headers: { Authorization: `Bearer ${eveAuth.access_token}` } });
      const modifiedMedia = await fetch(`${baseUrl}${modifiedMediaPath}`, { headers: { Authorization: `Bearer ${eveAuth.access_token}` } });
      if (![401, 403, 404].includes(noAuth.status)) throw new Error(`${media.kind}: unauthenticated media returned ${noAuth.status}`);
      if (![400, 404].includes(modifiedMedia.status)) throw new Error(`${media.kind}: modified media identifier returned ${modifiedMedia.status}`);
      pass(`${media.kind} media modified identifier rejected`, { httpStatus: modifiedMedia.status });
      observations.push({ name: `${media.kind} media server ACL`, status: 'LIMITATION', eveStatus: eveMedia.status, note: 'Synapse authenticated media requires a token but does not enforce room membership; ciphertext only without EncryptedFile metadata.' });
      const bobMediaResponse = await fetch(`${baseUrl}${mediaPath}`, { headers: { Authorization: `Bearer ${bobAuth.access_token}` } });
      if (!bobMediaResponse.ok) throw new Error(`${media.kind}: Bob media returned ${bobMediaResponse.status}`);
      const ciphertext = new Uint8Array(await bobMediaResponse.arrayBuffer());
      ciphertext[0] = (ciphertext[0] ?? 0) ^ 0xff;
      let integrityRejected = false;
      try { await decryptBlobFromMatrix(ciphertext.buffer, encryptedFile, media.type); } catch { integrityRejected = true; }
      if (!integrityRejected) throw new Error(`${media.kind}: tampered ciphertext accepted`);
      pass(`média ${media.kind} chiffré, déchiffré, authentifié et intégrité vérifiée`, { eventId: event.getId(), bytes: media.bytes.length });
    }

    await check('une URL média ne reste pas accessible avec un jeton révoqué', async () => {
      if (!lastMediaPath) throw new Error('No media URL was captured');
      const logout = await api(eveAuth.access_token, 'POST', '/_matrix/client/v3/logout', {});
      if (logout.status !== 200) throw new Error(`Eve logout returned ${logout.status}`);
      const reused = await fetch(`${baseUrl}${lastMediaPath}`, { headers: { Authorization: `Bearer ${eveAuth.access_token}` } });
      if (![401, 403].includes(reused.status)) throw new Error(`Revoked token reused media URL returned ${reused.status}`);
    });

    if (process.env.ALLOW_PLAINTEXT_INJECTION === '1') {
      // Security edge case: bypass the SDK on purpose to emulate an old/malicious client
      // sending an unencrypted attachment into an encrypted room. Laboratory only.
      const injectedPlaintext = `plaintext-injection-${Date.now()}`;
    const plainUpload = await alice.uploadContent(new Blob([injectedPlaintext], { type: 'text/plain' }), {
      type: 'text/plain', includeFilename: false,
    });
    const injectedSend = await api(aliceAuth.access_token, 'PUT', `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/injected-${Date.now()}`, {
      msgtype: MsgType.File,
      body: injectedPlaintext,
      filename: 'injected.txt',
      url: plainUpload.content_uri,
      info: { mimetype: 'text/plain', size: injectedPlaintext.length },
    });
    if (injectedSend.status !== 200) throw new Error(`Plaintext injection was rejected by Synapse: ${injectedSend.status}`);
    const injectedEvent = await findMessage(bob, roomId, (ev) => ev.getContent()?.['body'] === injectedPlaintext);
    const injectedRoom = bob.getRoom(roomId);
    if (!injectedRoom) throw new Error('Injected room missing');
    const injectedTimeline = await buildRoomTimelineMessages(bob, injectedRoom);
    const mappedInjected = injectedTimeline.find((message) => message.eventId === injectedEvent.getId());
    let fallbackRejected = false;
    try {
      await downloadMatrixMedia(bob, {
        encryptedFile: null,
        mxcUrl: plainUpload.content_uri,
        mimetype: 'text/plain',
        roomEncrypted: true,
      });
    } catch {
      fallbackRejected = true;
    }
    const blockedBody = mappedInjected?.body.includes('bloqué') ?? false;
    observations.push({
      name: 'événement et média non chiffrés dans un salon chiffré',
      status: fallbackRejected && !mappedInjected?.media && blockedBody ? 'PASS' : 'ANOMALY',
      shieldStatus: mappedInjected?.shieldStatus ?? null,
      mediaPresent: Boolean(mappedInjected?.media),
      bodyBlocked: blockedBody,
      fallbackRejected,
      rawServerType: injectedEvent.getWireType(),
    });
    console.log(`[EDGE] ${JSON.stringify(observations.at(-1))}`);

    }

    const notPassed = observations.filter((item) => item.status === 'FAIL' || item.status === 'ANOMALY');
    const limitations = observations.filter((item) => item.status === 'LIMITATION');
    console.log(`[SUMMARY] ${JSON.stringify(observations)}`);
    console.log(`[INFO] Non exécutés par ce script : SAS/SSSS, restauration, multi-appareils physiques et tests navigateur.`);
    console.log(`[RESULTAT] ${notPassed.length ? 'ÉCHEC' : limitations.length ? 'PARTIEL AVEC LIMITATIONS' : 'SCÉNARIO CLIENT RÉUSSI'} — ceci n’est pas un verdict E2EE global.`);
    if (notPassed.length > 0) process.exitCode = 1;
  } finally {
    for (const client of clients) client.stopClient();
  }
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(`[FATAL] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    console.log(`[PARTIAL] ${JSON.stringify(observations)}`);
    process.exit(1);
  },
);
