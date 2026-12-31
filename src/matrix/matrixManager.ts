import {
  createClient,
  type ICreateClientOpts,
  type MatrixClient,
} from 'matrix-js-sdk';
import type { CryptoApi, VerificationRequest } from 'matrix-js-sdk/lib/crypto-api';
import { decodeRecoveryKey } from 'matrix-js-sdk/lib/crypto-api/recovery-key';
import {
  clearCryptoIndexedDatabases,
  clearMatrixSession,
  loadMatrixSession,
  saveMatrixSession,
} from './sessionStore.ts';
import { clearOfflineCache } from './offlineStore.ts';
import { buildKeyBackupState } from './keyBackupState.ts';
import { broadcastTakeoverRequest, tryAcquireCryptoTabLock, type TabLockHandle } from './tabLock.ts';
import type { KeyBackupState, MatrixDeviceEntry, StoredMatrixSession } from './types.ts';

export const CRYPTO_DB_PREFIX = 'lienor-crypto';

let activeClient: MatrixClient | null = null;
let activeTabLock: TabLockHandle | null = null;
let activeSession: StoredMatrixSession | null = null;

// Ephemeral in-memory secret storage key strictly used during SSSS bootstrap/unlock calls
let transientSecretKey: Uint8Array<ArrayBuffer> | null = null;
let transientSecretKeyId: string | null = null;

export function getActiveMatrixClient(): MatrixClient | null {
  return activeClient;
}

export function getActiveMatrixSession(): StoredMatrixSession | null {
  return activeSession;
}

export function normalizeHomeserverUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return window.location.origin;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function normalizeMatrixUserId(input: string, baseUrl: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith('@') && trimmed.includes(':')) {
    return trimmed.toLowerCase();
  }
  try {
    const host = new URL(baseUrl).hostname;
    return `@${trimmed.toLowerCase()}:${host}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function formatReadableDeviceName(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let os = 'Navigateur';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Lienor PWA';
  if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  return `Lienor (${browser} · ${os})`;
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      await navigator.storage.persist();
    }
  } catch {
    // Best effort only (e.g. Safari iOS manages persistence heuristically).
  }
}

function buildClientOptions(session: StoredMatrixSession): ICreateClientOpts {
  return {
    baseUrl: session.baseUrl,
    accessToken: session.accessToken,
    userId: session.userId,
    deviceId: session.deviceId,
    timelineSupport: true,
    useAuthorizationHeader: true,
    cryptoCallbacks: {
      getSecretStorageKey: async ({ keys }) => {
        if (!transientSecretKey) {
          return null;
        }
        const keyIds = Object.keys(keys);
        const matchId =
          transientSecretKeyId && keyIds.includes(transientSecretKeyId)
            ? transientSecretKeyId
            : keyIds[0];
        if (!matchId) {
          return null;
        }
        return [matchId, transientSecretKey];
      },
      cacheSecretStorageKey: (keyId, _keyInfo, key) => {
        transientSecretKeyId = keyId;
        transientSecretKey = new Uint8Array(key);
      },
    },
  };
}

async function initializeSingletonClient(session: StoredMatrixSession): Promise<MatrixClient> {
  if (activeClient) {
    stopActiveClient();
  }

  const client = createClient(buildClientOptions(session));

  // Initialize Matrix Rust Crypto (vodozemac WASM) backed by IndexedDB
  await client.initRustCrypto({
    useIndexedDB: true,
    cryptoDatabasePrefix: `${CRYPTO_DB_PREFIX}-${session.userId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${session.deviceId}`,
  });

  activeClient = client;
  activeSession = session;

  void requestPersistentStorage();

  try {
    await client.startClient({
      initialSyncLimit: 30,
      lazyLoadMembers: true,
      pendingEventOrdering: 'detached' as never,
    });
  } catch (error) {
    stopActiveClient();
    throw error;
  }

  return client;
}

export function stopActiveClient(): void {
  if (activeClient) {
    try {
      activeClient.stopClient();
      activeClient.removeAllListeners();
    } catch {
      // Ignore teardown errors during unmount/tab switch.
    }
    activeClient = null;
  }
  activeSession = null;
  transientSecretKey = null;
  transientSecretKeyId = null;
  if (activeTabLock) {
    activeTabLock.release();
    activeTabLock = null;
  }
}

export async function loginMatrixWithPassword(params: {
  baseUrl: string;
  usernameOrId: string;
  password: string;
  deviceDisplayName?: string;
}): Promise<{ status: 'ok'; client: MatrixClient; session: StoredMatrixSession } | { status: 'tab_locked' }> {
  const baseUrl = normalizeHomeserverUrl(params.baseUrl);
  const lock = await tryAcquireCryptoTabLock();
  if (!lock) {
    return { status: 'tab_locked' };
  }
  activeTabLock = lock;

  try {
    const tempClient = createClient({ baseUrl });
    const deviceDisplayName = params.deviceDisplayName?.trim() || formatReadableDeviceName();
    const userIdentifier = params.usernameOrId.trim();

    const loginRes = await tempClient.login('m.login.password', {
      identifier: {
        type: 'm.id.user',
        user: userIdentifier,
      },
      password: params.password,
      initial_device_display_name: deviceDisplayName,
    });

    const session: StoredMatrixSession = {
      baseUrl,
      userId: loginRes.user_id,
      deviceId: loginRes.device_id,
      accessToken: loginRes.access_token,
      deviceDisplayName,
      createdAt: new Date().toISOString(),
    };

    const client = await initializeSingletonClient(session);
    await saveMatrixSession(session);
    return { status: 'ok', client, session };
  } catch (error) {
    if (activeClient) {
      stopActiveClient();
    } else if (activeTabLock) {
      activeTabLock.release();
      activeTabLock = null;
    }
    throw error;
  }
}

export async function restoreStoredMatrixSession(): Promise<
  | { status: 'none' }
  | { status: 'tab_locked' }
  | { status: 'ok'; client: MatrixClient; session: StoredMatrixSession }
> {
  const stored = await loadMatrixSession();
  if (!stored) {
    return { status: 'none' };
  }

  const lock = await tryAcquireCryptoTabLock();
  if (!lock) {
    return { status: 'tab_locked' };
  }
  activeTabLock = lock;

  try {
    const client = await initializeSingletonClient(stored);
    return { status: 'ok', client, session: stored };
  } catch (error) {
    if (activeTabLock) {
      activeTabLock.release();
      activeTabLock = null;
    }
    throw error;
  }
}

export async function requestTabTakeover(): Promise<void> {
  broadcastTakeoverRequest();
}

export async function logoutMatrixSession(options: { clearLocalKeys: boolean }): Promise<void> {
  const client = activeClient;
  const session = activeSession;
  let remoteLogoutError: unknown = null;
  if (client) {
    try {
      // logout(false) conserve le client actif jusqu'à la confirmation distante.
      // L'arrêt du client est déjà géré par stopActiveClient() ci-dessous.
      await client.logout(false);
    } catch (error) {
      // Continue local cleanup even if the token was already invalidated remotely.
      remoteLogoutError = error;
    }
  }
  stopActiveClient();

  // Attempt every purge, even when one storage operation fails, and never hide
  // a rejected deletion behind a successful-looking logout message.
  const cleanupTasks: Promise<void>[] = [clearMatrixSession(), clearOfflineCache()];
  if (options.clearLocalKeys && session) {
    const prefix = `${CRYPTO_DB_PREFIX}-${session.userId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${session.deviceId}`;
    cleanupTasks.push(clearCryptoIndexedDatabases(prefix));
  }
  const cleanupResults = await Promise.allSettled(cleanupTasks);
  const cleanupErrors = cleanupResults
    .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    .map((result) => result.reason instanceof Error ? result.reason.message : String(result.reason));
  if (cleanupErrors.length > 0) {
    throw new Error(`La session locale est fermée, mais la purge IndexedDB a échoué : ${cleanupErrors.join(' ; ')}`);
  }
  if (remoteLogoutError) {
    throw new Error(
      'La déconnexion distante Matrix a échoué. Les données locales ont été purgées, mais la session serveur peut rester active.',
    );
  }
}

export async function fetchKeyBackupState(client: MatrixClient): Promise<KeyBackupState> {
  const crypto: CryptoApi | undefined = client.getCrypto();
  if (!crypto) {
    return buildKeyBackupState({
      crossSigningReady: false,
      secretStorageReady: false,
      backupVersion: null,
      backupTrusted: false,
      checked: false,
    });
  }

  const [
    crossSigningReady,
    secretStorageReady,
    backupVersionResult,
    backupInfoResult,
  ] = await Promise.all([
    crypto.isCrossSigningReady().catch(() => false),
    crypto.isSecretStorageReady().catch(() => false),
    crypto
      .getActiveSessionBackupVersion()
      .then((value) => ({ value, ok: true }))
      .catch(() => ({ value: null, ok: false })),
    crypto
      .getKeyBackupInfo()
      .then((value) => ({ value, ok: true }))
      .catch(() => ({ value: null, ok: false })),
  ]);
  const backupVersion = backupVersionResult.value;
  const backupInfo = backupInfoResult.value;
  // A failed lookup is unknown, not proof that no backup exists.
  const backupChecked =
    backupVersionResult.ok && (backupVersion !== null || backupInfoResult.ok);

  let backupTrusted = false;
  if (backupInfo) {
    const trust = await crypto.isKeyBackupTrusted(backupInfo).catch(() => null);
    backupTrusted = Boolean(trust?.trusted);
  }

  // A snapshot cannot know whether the asynchronous upload queue is empty.
  // MatrixContext retains event-derived progress when reconciling this value.
  return buildKeyBackupState({
    crossSigningReady,
    secretStorageReady,
    backupVersion,
    backupTrusted,
    checked: backupChecked,
  });
}

/**
 * Bootstrap Cross-Signing, Secret Storage (SSSS), and Megolm Key Backup v1.
 * Returns the official Matrix base58 Recovery Key generated locally in WASM.
 * The recovery key is NEVER transmitted to the server.
 */
export async function setupE2EEBackupAndCrossSigning(
  client: MatrixClient,
  opts: { password?: string; resetAll?: boolean } = {},
): Promise<{ recoveryKey: string }> {
  const crypto = client.getCrypto();
  if (!crypto) {
    throw new Error('Le moteur cryptographique Rust n’est pas initialisé.');
  }

  if (!opts.resetAll) {
    const [secretStorage, backupInfo] = await Promise.all([
      crypto.getSecretStorageStatus().catch(() => null),
      crypto.getKeyBackupInfo().catch(() => null),
    ]);
    if (secretStorage?.defaultKeyId || backupInfo?.version) {
      throw new Error(
        'Une configuration SSSS ou une sauvegarde des clés existe déjà sur ce compte. Restaurez-la avec votre Recovery Key ou utilisez la réinitialisation explicite.',
      );
    }
  }

  const generated = await crypto.createRecoveryKeyFromPassphrase();
  if (!generated.encodedPrivateKey) {
    throw new Error('Impossible de générer la clé de récupération.');
  }

  transientSecretKey = new Uint8Array(generated.privateKey);
  transientSecretKeyId = null;

  try {
    await crypto.bootstrapCrossSigning({
      setupNewCrossSigning: Boolean(opts.resetAll),
      authUploadDeviceSigningKeys: async (makeRequest) => {
        if (!opts.password) {
          return makeRequest({});
        }
        return makeRequest({
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: client.getUserId() ?? '' },
          password: opts.password,
        });
      },
    });

    await crypto.bootstrapSecretStorage({
      setupNewSecretStorage: Boolean(opts.resetAll),
      setupNewKeyBackup: true,
      createSecretStorageKey: async () => generated,
    });

    await crypto.checkKeyBackupAndEnable();
    return { recoveryKey: generated.encodedPrivateKey };
  } finally {
    // Immediately wipe transient key bytes from memory
    transientSecretKey?.fill(0);
    transientSecretKey = null;
    transientSecretKeyId = null;
  }
}

/**
 * Restore Cross-Signing secrets and encrypted Megolm room keys using the
 * user's Recovery Key. Decryption executes strictly inside the browser (WASM).
 */
export async function restoreKeysWithRecoveryKey(
  client: MatrixClient,
  recoveryKeyInput: string,
): Promise<{ imported: number; total: number }> {
  const crypto = client.getCrypto();
  if (!crypto) {
    throw new Error('Le moteur cryptographique Rust n’est pas initialisé.');
  }

  const cleaned = recoveryKeyInput.trim();
  const decoded = decodeRecoveryKey(cleaned);
  transientSecretKey = new Uint8Array(decoded);
  transientSecretKeyId = null;

  try {
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
    const check = await crypto.checkKeyBackupAndEnable();
    if (!check?.backupInfo) {
      throw new Error('Aucune sauvegarde de clés chiffrée trouvée pour ce compte.');
    }
    const result = await crypto.restoreKeyBackup();
    return { imported: result.imported, total: result.total };
  } finally {
    transientSecretKey?.fill(0);
    transientSecretKey = null;
    transientSecretKeyId = null;
  }
}

export async function listOwnMatrixDevices(client: MatrixClient): Promise<MatrixDeviceEntry[]> {
  const res = await client.getDevices();
  const myUserId = client.getUserId() ?? '';
  const myDeviceId = client.getDeviceId() ?? '';
  const crypto = client.getCrypto();

  const entries: MatrixDeviceEntry[] = await Promise.all(
    res.devices.map(async (d) => {
      let verificationStatus: MatrixDeviceEntry['verificationStatus'] = 'unknown';
      if (crypto && myUserId) {
        const status = await crypto.getDeviceVerificationStatus(myUserId, d.device_id).catch(() => null);
        if (status) {
          verificationStatus = status.isVerified() ? 'verified' : 'unverified';
        }
      }
      return {
        deviceId: d.device_id,
        displayName: d.display_name || d.device_id,
        lastSeenTs: d.last_seen_ts ?? null,
        lastSeenIp: d.last_seen_ip ?? null,
        isCurrent: d.device_id === myDeviceId,
        verificationStatus,
      };
    }),
  );

  return entries.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
}

export async function deleteOwnMatrixDevice(
  client: MatrixClient,
  deviceId: string,
  password: string,
): Promise<void> {
  const userId = client.getUserId() ?? '';
  await client.deleteDevice(deviceId, {
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user: userId },
    password,
  });
}

export async function startSelfVerification(client: MatrixClient): Promise<VerificationRequest> {
  const crypto = client.getCrypto();
  if (!crypto) {
    throw new Error('Le moteur cryptographique Rust n’est pas initialisé.');
  }
  return crypto.requestOwnUserVerification();
}

export async function startUserVerificationInRoom(
  client: MatrixClient,
  targetUserId: string,
  roomId: string,
): Promise<VerificationRequest> {
  const crypto = client.getCrypto();
  if (!crypto) {
    throw new Error('Le moteur cryptographique Rust n’est pas initialisé.');
  }
  return crypto.requestVerificationDM(targetUserId, roomId);
}
