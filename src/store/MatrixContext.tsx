import {
  ClientEvent,
  RoomEvent,
  RoomMemberEvent,
  SyncState,
  type MatrixClient,
} from 'matrix-js-sdk';
import {
  VerificationPhase,
  VerificationRequestEvent,
  VerifierEvent,
  type ShowSasCallbacks,
  type VerificationRequest,
  type Verifier,
} from 'matrix-js-sdk/lib/crypto-api';
import { CryptoEvent } from 'matrix-js-sdk/lib/crypto-api/CryptoEvent';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  buildKeyBackupState,
  reconcileKeyBackupState,
  reduceKeyBackupEvent,
} from '../matrix/keyBackupState.ts';
import {
  fetchKeyBackupState,
  listOwnMatrixDevices,
  loginMatrixWithPassword,
  logoutMatrixSession,
  requestTabTakeover,
  restoreStoredMatrixSession,
  stopActiveClient,
} from '../matrix/matrixManager.ts';
import {
  editEncryptedTextMessage,
  getRoomSummaries,
  markRoomRead,
  sendEncryptedTextMessage,
  toggleReaction,
} from '../matrix/messagingService.ts';
import {
  enqueueOfflineOperation,
  listQueuedOperations,
  loadCachedRooms,
  removeQueuedOperation,
  saveCachedRooms,
  updateQueuedOperation,
  type QueuedOperation,
} from '../matrix/offlineStore.ts';
import { onTakeoverRequested } from '../matrix/tabLock.ts';
import type {
  ActiveVerificationState,
  KeyBackupState,
  MatrixConnectionStatus,
  MatrixDeviceEntry,
  RoomSummary,
  StoredMatrixSession,
} from '../matrix/types.ts';
import { showOpaqueNotificationFallback } from '../services/notificationsService.ts';
import { useAuth } from './AuthContext.tsx';

interface MatrixContextValue {
  status: MatrixConnectionStatus;
  error: string | null;
  client: MatrixClient | null;
  session: StoredMatrixSession | null;
  rooms: RoomSummary[];
  devices: MatrixDeviceEntry[];
  keyBackup: KeyBackupState;
  activeVerification: ActiveVerificationState | null;
  revision: number;
  queuedCount: number;
  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;
  queueOfflineOp: (op: Omit<QueuedOperation, 'id' | 'userId' | 'createdAt' | 'attempts'>) => Promise<void>;
  loginMatrix: (params: {
    baseUrl: string;
    usernameOrId: string;
    password: string;
    deviceDisplayName?: string;
  }) => Promise<void>;
  logoutMatrix: (clearLocalKeys: boolean) => Promise<void>;
  takeoverTab: () => Promise<void>;
  refreshRooms: () => void;
  refreshDevices: () => Promise<void>;
  refreshKeyBackup: () => Promise<void>;
  trackVerificationRequest: (req: VerificationRequest) => void;
  acceptVerification: () => Promise<void>;
  startSasVerification: () => Promise<void>;
  confirmSasMatch: () => Promise<void>;
  mismatchSas: () => void;
  cancelVerification: () => Promise<void>;
  dismissVerification: () => void;
}

const DEFAULT_BACKUP_STATE: KeyBackupState = buildKeyBackupState({
  crossSigningReady: false,
  secretStorageReady: false,
  backupVersion: null,
  backupTrusted: false,
  checked: false,
});

const MatrixContext = createContext<MatrixContextValue | null>(null);

export function MatrixProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<MatrixConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [client, setClient] = useState<MatrixClient | null>(null);
  const [session, setSession] = useState<StoredMatrixSession | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [devices, setDevices] = useState<MatrixDeviceEntry[]>([]);
  const [keyBackup, setKeyBackup] = useState<KeyBackupState>(DEFAULT_BACKUP_STATE);
  const [activeVerification, setActiveVerification] = useState<ActiveVerificationState | null>(null);
  const [revision, setRevision] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const { isAuthenticated } = useAuth();
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;

  const clientRef = useRef<MatrixClient | null>(null);
  const flushingQueueRef = useRef(false);
  const activeReqRef = useRef<VerificationRequest | null>(null);
  const activeVerifierRef = useRef<Verifier | null>(null);
  const syncDebounceRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const refreshQueueCount = useCallback(async (userId?: string | null) => {
    const uid = userId ?? clientRef.current?.getUserId();
    if (!uid) {
      if (mountedRef.current) setQueuedCount(0);
      return;
    }
    const list = await listQueuedOperations(uid);
    if (mountedRef.current) setQueuedCount(list.length);
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    const c = clientRef.current;
    const uid = c?.getUserId();
    if (!c || !uid || flushingQueueRef.current || !navigator.onLine) return;
    flushingQueueRef.current = true;
    try {
      const items = await listQueuedOperations(uid);
      for (const item of items) {
        try {
          if (item.kind === 'send_text' && item.body) {
            await sendEncryptedTextMessage(
              c,
              item.roomId,
              item.body,
              item.replyTo
                ? ({
                    eventId: item.replyTo.eventId,
                  } as never)
                : null,
            );
          } else if (item.kind === 'send_edit' && item.targetEventId && item.body) {
            await editEncryptedTextMessage(c, item.roomId, item.targetEventId, item.body);
          } else if (item.kind === 'react' && item.targetEventId && item.key) {
            await toggleReaction(c, item.roomId, item.targetEventId, item.key, null);
          } else if (item.kind === 'mark_read') {
            const room = c.getRoom(item.roomId);
            if (room) await markRoomRead(c, room);
          }
          await removeQueuedOperation(item.id);
        } catch (err) {
          const nextAttempts = item.attempts + 1;
          const errMessage = err instanceof Error ? err.message : 'Erreur d’envoi';
          await updateQueuedOperation({
            ...item,
            attempts: nextAttempts,
            lastError: errMessage,
          });
          if (nextAttempts >= 5 && mountedRef.current) {
            setError(
              `Une action en attente hors ligne a échoué après ${nextAttempts} tentatives (${errMessage}). Vérifiez la connexion et le chiffrement.`,
            );
          }
        }
      }
    } finally {
      flushingQueueRef.current = false;
      await refreshQueueCount(uid);
    }
  }, [refreshQueueCount]);

  const queueOfflineOp = useCallback(
    async (op: Omit<QueuedOperation, 'id' | 'userId' | 'createdAt' | 'attempts'>) => {
      const uid = clientRef.current?.getUserId() ?? session?.userId;
      if (!uid) {
        throw new Error('Session Matrix requise pour mettre une opération en file d’attente.');
      }
      await enqueueOfflineOperation({ ...op, userId: uid });
      await refreshQueueCount(uid);
    },
    [refreshQueueCount, session?.userId],
  );

  const bumpRevisionAndRooms = useCallback(() => {
    const c = clientRef.current;
    if (!c || !mountedRef.current) return;
    if (syncDebounceRef.current !== null) {
      window.clearTimeout(syncDebounceRef.current);
    }
    syncDebounceRef.current = window.setTimeout(() => {
      if (!mountedRef.current || !clientRef.current) return;
      const nextRooms = getRoomSummaries(clientRef.current);
      setRooms(nextRooms);
      setRevision((r) => r + 1);
      const uid = clientRef.current.getUserId();
      if (uid && nextRooms.length > 0) {
        void saveCachedRooms(uid, nextRooms);
      }
    }, 60);
  }, []);

  const refreshRooms = useCallback(() => {
    if (clientRef.current) {
      setRooms(getRoomSummaries(clientRef.current));
      setRevision((r) => r + 1);
    }
  }, []);

  const refreshKeyBackup = useCallback(async () => {
    if (!clientRef.current) return;
    const state = await fetchKeyBackupState(clientRef.current);
    if (mountedRef.current) {
      setKeyBackup((previous) => reconcileKeyBackupState(state, previous));
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!clientRef.current) return;
    try {
      const list = await listOwnMatrixDevices(clientRef.current);
      if (mountedRef.current) {
        setDevices(list);
      }
    } catch {
      // Transient offline state.
    }
  }, []);

  const attachVerifierListeners = useCallback((verifier: Verifier, req: VerificationRequest) => {
    activeVerifierRef.current = verifier;
    const updateSas = (sas: ShowSasCallbacks) => {
      if (!mountedRef.current) return;
      setActiveVerification({
        id: req.transactionId ?? `${req.otherUserId}-${Date.now()}`,
        otherUserId: req.otherUserId,
        otherDeviceId: req.otherDeviceId ?? null,
        isSelfVerification: req.isSelfVerification,
        initiatedByMe: req.initiatedByMe,
        phase: req.phase,
        sasCallbacks: sas,
        error: null,
        pending: req.pending,
      });
    };
    verifier.on(VerifierEvent.ShowSas, updateSas);
    verifier.on(VerifierEvent.Cancel, () => {
      if (!mountedRef.current) return;
      setActiveVerification((prev) =>
        prev
          ? {
              ...prev,
              phase: VerificationPhase.Cancelled,
              sasCallbacks: null,
              pending: false,
              error: 'Vérification annulée.',
            }
          : null,
      );
    });
    const existingSas = verifier.getShowSasCallbacks();
    if (existingSas) {
      updateSas(existingSas);
    }
  }, []);

  const trackVerificationRequest = useCallback(
    (req: VerificationRequest) => {
      activeReqRef.current = req;
      const syncState = () => {
        if (!mountedRef.current) return;
        if (req.verifier && activeVerifierRef.current !== req.verifier) {
          attachVerifierListeners(req.verifier, req);
        }
        setActiveVerification({
          id: req.transactionId ?? `${req.otherUserId}-${Date.now()}`,
          otherUserId: req.otherUserId,
          otherDeviceId: req.otherDeviceId ?? null,
          isSelfVerification: req.isSelfVerification,
          initiatedByMe: req.initiatedByMe,
          phase: req.phase,
          sasCallbacks: req.verifier?.getShowSasCallbacks() ?? null,
          error: null,
          pending: req.pending,
        });
        if (req.phase === VerificationPhase.Done) {
          void refreshKeyBackup();
          void refreshDevices();
          bumpRevisionAndRooms();
        }
      };

      req.on(VerificationRequestEvent.Change, syncState);
      syncState();
    },
    [attachVerifierListeners, bumpRevisionAndRooms, refreshDevices, refreshKeyBackup],
  );

  const wireClientListeners = useCallback(
    (c: MatrixClient) => {
      clientRef.current = c;

      c.on(ClientEvent.Sync, (state) => {
        if (!mountedRef.current) return;
        if (state === SyncState.Prepared || state === SyncState.Syncing) {
          setStatus('ready');
          setError(null);
          bumpRevisionAndRooms();
          void flushOfflineQueue();
          if (state === SyncState.Prepared) {
            void refreshKeyBackup();
            void refreshDevices();
          }
        } else if (state === SyncState.Reconnecting) {
          setStatus('reconnecting');
        } else if (state === SyncState.Error) {
          setStatus('reconnecting');
          setError('Synchronisation interrompue. Reconnexion automatique en cours…');
        }
      });

      c.on(RoomEvent.Timeline, (event, room, toStartOfTimeline) => {
        bumpRevisionAndRooms();
        if (toStartOfTimeline || !room) return;
        const sender = event.getSender();
        const myId = c.getUserId();
        if (
          sender &&
          sender !== myId &&
          event.getType() === 'm.room.encrypted' &&
          document.visibilityState !== 'visible'
        ) {
          const isDirect = room.getJoinedMemberCount() <= 2;
          showOpaqueNotificationFallback(isDirect ? 'direct' : 'group', '/messages');
        }
      });
      c.on(RoomEvent.Redaction, () => bumpRevisionAndRooms());
      c.on(RoomEvent.Receipt, () => bumpRevisionAndRooms());
      c.on(RoomEvent.Name, () => bumpRevisionAndRooms());
      c.on(RoomEvent.MyMembership, (_room, membership) => {
        bumpRevisionAndRooms();
        if (membership === 'invite' && document.visibilityState !== 'visible') {
          showOpaqueNotificationFallback('invite', '/messages');
        }
      });
      c.on(RoomMemberEvent.Typing, () => bumpRevisionAndRooms());

      c.on(CryptoEvent.KeyBackupStatus, (enabled) => {
        if (mountedRef.current) {
          setKeyBackup((previous) => reduceKeyBackupEvent(previous, { type: 'status', enabled }));
        }
        void refreshKeyBackup();
      });
      c.on(CryptoEvent.KeyBackupSessionsRemaining, (remaining) => {
        if (mountedRef.current) {
          setKeyBackup((previous) =>
            reduceKeyBackupEvent(previous, { type: 'sessionsRemaining', remaining }),
          );
        }
      });
      c.on(CryptoEvent.KeyBackupFailed, (errCode) => {
        if (mountedRef.current) {
          setKeyBackup((previous) => reduceKeyBackupEvent(previous, { type: 'failed', errCode }));
        }
        void refreshKeyBackup();
      });
      c.on(CryptoEvent.UserTrustStatusChanged, () => {
        bumpRevisionAndRooms();
        void refreshDevices();
      });
      c.on(CryptoEvent.DevicesUpdated, () => {
        void refreshDevices();
      });
      c.on(CryptoEvent.VerificationRequestReceived, (req) => {
        trackVerificationRequest(req);
      });
    },
    [
      bumpRevisionAndRooms,
      flushOfflineQueue,
      refreshDevices,
      refreshKeyBackup,
      trackVerificationRequest,
    ],
  );

  const attemptRestore = useCallback(async () => {
    if (!isAuthenticatedRef.current) {
      if (mountedRef.current) setStatus('disconnected');
      return;
    }
    setStatus('restoring');
    setError(null);
    try {
      const res = await restoreStoredMatrixSession();
      if (!mountedRef.current) return;
      if (res.status === 'none') {
        setStatus('disconnected');
        return;
      }
      if (res.status === 'tab_locked') {
        setStatus('tab_locked');
        return;
      }
      setSession(res.session);
      setClient(res.client);
      const cached = await loadCachedRooms(res.session.userId);
      if (mountedRef.current && cached.length > 0) {
        setRooms(cached);
      }
      void refreshQueueCount(res.session.userId);
      wireClientListeners(res.client);
      setStatus('syncing');
    } catch (err) {
      if (!mountedRef.current) return;
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Échec de restauration de la session Matrix.');
    }
  }, [refreshQueueCount, wireClientListeners]);

  useEffect(() => {
    mountedRef.current = true;

    const handleOnline = () => {
      void flushOfflineQueue();
    };
    window.addEventListener('online', handleOnline);

    const unsubTakeover = onTakeoverRequested(() => {
      if (clientRef.current) {
        stopActiveClient();
        clientRef.current = null;
        if (mountedRef.current) {
          setClient(null);
          setStatus('tab_locked');
        }
      }
    });

    return () => {
      mountedRef.current = false;
      window.removeEventListener('online', handleOnline);
      unsubTakeover();
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current);
      }
      stopActiveClient();
      clientRef.current = null;
    };
  }, [attemptRestore, flushOfflineQueue]);

  useEffect(() => {
    if (!isAuthenticated) {
      if (clientRef.current) {
        stopActiveClient();
        clientRef.current = null;
        if (mountedRef.current) {
          setClient(null);
          setSession(null);
          setRooms([]);
          setStatus('disconnected');
        }
      }
      return;
    }
    if (!clientRef.current) {
      void attemptRestore();
    }
  }, [isAuthenticated, attemptRestore]);

  const loginMatrix = useCallback(
    async (params: {
      baseUrl: string;
      usernameOrId: string;
      password: string;
      deviceDisplayName?: string;
    }) => {
      setStatus('connecting');
      setError(null);
      try {
        const res = await loginMatrixWithPassword(params);
        if (res.status === 'tab_locked') {
          setStatus('tab_locked');
          return;
        }
        setSession(res.session);
        setClient(res.client);
        wireClientListeners(res.client);
        setStatus('syncing');
      } catch (err) {
        setStatus('disconnected');
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Connexion Matrix refusée. Vérifiez vos identifiants et l’URL du serveur.';
        setError(message);
        throw new Error(message);
      }
    },
    [wireClientListeners],
  );

  const logoutMatrix = useCallback(async (clearLocalKeys: boolean) => {
    try {
      await logoutMatrixSession({ clearLocalKeys });
      setError(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'La déconnexion Matrix a échoué.');
      throw error;
    } finally {
      // The local SDK client is stopped even when remote logout or a purge fails.
      clientRef.current = null;
      activeReqRef.current = null;
      activeVerifierRef.current = null;
      setClient(null);
      setSession(null);
      setRooms([]);
      setDevices([]);
      setKeyBackup(DEFAULT_BACKUP_STATE);
      setActiveVerification(null);
      setStatus('disconnected');
    }
  }, []);

  const takeoverTab = useCallback(async () => {
    await requestTabTakeover();
    await new Promise((resolve) => window.setTimeout(resolve, 260));
    await attemptRestore();
  }, [attemptRestore]);

  const acceptVerification = useCallback(async () => {
    const req = activeReqRef.current;
    if (!req) return;
    await req.accept();
  }, []);

  const startSasVerification = useCallback(async () => {
    const req = activeReqRef.current;
    if (!req) return;
    const verifier = await req.startVerification('m.sas.v1');
    attachVerifierListeners(verifier, req);
    void verifier.verify().catch(() => {
      // Handled by VerifierEvent.Cancel
    });
  }, [attachVerifierListeners]);

  const confirmSasMatch = useCallback(async () => {
    const sas = activeVerifierRef.current?.getShowSasCallbacks();
    if (!sas) return;
    await sas.confirm();
  }, []);

  const mismatchSas = useCallback(() => {
    activeVerifierRef.current?.getShowSasCallbacks()?.mismatch();
  }, []);

  const cancelVerification = useCallback(async () => {
    const req = activeReqRef.current;
    if (req) {
      await req.cancel().catch(() => undefined);
    }
    setActiveVerification(null);
    activeReqRef.current = null;
    activeVerifierRef.current = null;
  }, []);

  const dismissVerification = useCallback(() => {
    setActiveVerification(null);
    activeReqRef.current = null;
    activeVerifierRef.current = null;
  }, []);

  const value = useMemo(
    () => ({
      status,
      error,
      client,
      session,
      rooms,
      devices,
      keyBackup,
      activeVerification,
      revision,
      queuedCount,
      onboardingOpen,
      setOnboardingOpen,
      queueOfflineOp,
      loginMatrix,
      logoutMatrix,
      takeoverTab,
      refreshRooms,
      refreshDevices,
      refreshKeyBackup,
      trackVerificationRequest,
      acceptVerification,
      startSasVerification,
      confirmSasMatch,
      mismatchSas,
      cancelVerification,
      dismissVerification,
    }),
    [
      status,
      error,
      client,
      session,
      rooms,
      devices,
      keyBackup,
      activeVerification,
      revision,
      queuedCount,
      onboardingOpen,
      queueOfflineOp,
      loginMatrix,
      logoutMatrix,
      takeoverTab,
      refreshRooms,
      refreshDevices,
      refreshKeyBackup,
      trackVerificationRequest,
      acceptVerification,
      startSasVerification,
      confirmSasMatch,
      mismatchSas,
      cancelVerification,
      dismissVerification,
    ],
  );

  return <MatrixContext.Provider value={value}>{children}</MatrixContext.Provider>;
}

export function useMatrix(): MatrixContextValue {
  const ctx = useContext(MatrixContext);
  if (!ctx) {
    throw new Error('useMatrix doit être utilisé à l’intérieur de MatrixProvider.');
  }
  return ctx;
}
