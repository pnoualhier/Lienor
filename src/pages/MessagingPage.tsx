import {
  ArrowLeft,
  KeyRound,
  Lock,
  MessageSquarePlus,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { EncryptionOnboardingModal } from '../components/messaging/EncryptionOnboardingModal.tsx';
import { MessageBubble } from '../components/messaging/MessageBubble.tsx';
import { MessageComposer } from '../components/messaging/MessageComposer.tsx';
import { NewConversationModal } from '../components/messaging/NewConversationModal.tsx';
import { RoomSettingsDrawer } from '../components/messaging/RoomSettingsDrawer.tsx';
import { VerificationModal } from '../components/messaging/VerificationModal.tsx';
import { env } from '../config/env.ts';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { deriveKeyBackupPhase, keyBackupPhaseLabel } from '../matrix/keyBackupState.ts';
import {
  buildRoomTimelineMessages,
  editEncryptedTextMessage,
  loadOlderMessages,
  markRoomRead,
  redactMessage,
  sendEncryptedAttachmentMessage,
  sendEncryptedTextMessage,
  sendTypingIndicator,
  togglePinMessage,
  toggleReaction,
} from '../matrix/messagingService.ts';
import { loadCachedTimeline, saveCachedTimeline } from '../matrix/offlineStore.ts';
import type { TimelineMessage } from '../matrix/types.ts';
import { useAuth } from '../store/AuthContext.tsx';
import { useMatrix } from '../store/MatrixContext.tsx';

export function MessagingPage() {
  const { member } = useAuth();
  const isOnline = useOnlineStatus();
  const {
    status,
    error,
    client,
    session,
    rooms,
    keyBackup,
    revision,
    queuedCount,
    onboardingOpen,
    setOnboardingOpen,
    queueOfflineOp,
    loginMatrix,
    takeoverTab,
    refreshRooms,
  } = useMatrix();

  // Matrix sign-in form state
  const [homeserver, setHomeserver] = useState(env.matrixBaseUrl || window.location.origin);
  const [username, setUsername] = useState(member?.username ?? '');
  const [password, setPassword] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Workspace state
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [roomFilter, setRoomFilter] = useState('');
  const [localSearch, setLocalSearch] = useState('');
  const [showLocalSearch, setShowLocalSearch] = useState(false);
  const [messages, setMessages] = useState<TimelineMessage[]>([]);
  const [replyTo, setReplyTo] = useState<TimelineMessage | null>(null);
  const [editing, setEditing] = useState<TimelineMessage | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.roomId === selectedRoomId) ?? null,
    [rooms, selectedRoomId],
  );

  // Rebuild decrypted timeline messages whenever room selection or Matrix revision changes,
  // hydrating from local offline cache when disconnected or before sync finishes.
  useEffect(() => {
    if (!selectedRoomId || !session?.userId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    const matrixRoom = client?.getRoom(selectedRoomId);
    if (!client || !matrixRoom) {
      void loadCachedTimeline(session.userId, selectedRoomId).then((cached) => {
        if (!cancelled) setMessages(cached);
      });
      return () => {
        cancelled = true;
      };
    }

    void buildRoomTimelineMessages(client, matrixRoom).then((list) => {
      if (!cancelled) {
        if (list.length > 0) {
          setMessages(list);
          void saveCachedTimeline(session.userId, selectedRoomId, list);
        } else {
          void loadCachedTimeline(session.userId, selectedRoomId).then((cached) => {
            if (!cancelled && cached.length > 0) setMessages(cached);
            else if (!cancelled) setMessages(list);
          });
        }
      }
    });
    if (isOnline && matrixRoom.getMyMembership() === 'join') {
      void markRoomRead(client, matrixRoom);
    }
    return () => {
      cancelled = true;
    };
  }, [client, isOnline, revision, selectedRoomId, session?.userId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, selectedRoomId]);

  const filteredRooms = useMemo(() => {
    const q = roomFilter.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) || r.lastMessagePreview.toLowerCase().includes(q),
    );
  }, [rooms, roomFilter]);

  const displayedMessages = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        !m.isDecryptionError &&
        !m.isRedacted &&
        (m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q)),
    );
  }, [messages, localSearch]);

  const handleMatrixLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError(null);
    setIsLoggingIn(true);
    try {
      await loginMatrix({
        baseUrl: homeserver,
        usernameOrId: username,
        password,
        deviceDisplayName: deviceName || undefined,
      });
      setPassword('');
    } catch (err) {
      setLoginError(
        err instanceof Error
          ? err.message
          : 'Impossible de se connecter à Matrix Synapse.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAcceptInvite = async (roomId: string) => {
    if (!client) return;
    setActionError(null);
    try {
      await client.joinRoom(roomId);
      setSelectedRoomId(roomId);
      refreshRooms();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Impossible de rejoindre le salon.');
    }
  };

  const handleDeclineInvite = async (roomId: string) => {
    if (!client) return;
    try {
      await client.leave(roomId);
      refreshRooms();
    } catch {
      // Ignore
    }
  };

  const handleSendText = async (text: string) => {
    if (!selectedRoomId) return;
    setActionError(null);
    setActionNotice(null);
    if (!selectedRoom?.isEncrypted) {
      const msg = 'Envoi bloqué : cette conversation n’est pas chiffrée.';
      setActionError(msg);
      throw new Error(msg);
    }
    if (!isOnline || !client) {
      if (editing) {
        await queueOfflineOp({
          roomId: selectedRoomId,
          kind: 'send_edit',
          targetEventId: editing.eventId,
          body: text,
        });
        setEditing(null);
      } else {
        await queueOfflineOp({
          roomId: selectedRoomId,
          kind: 'send_text',
          body: text,
          replyTo: replyTo
            ? {
                eventId: replyTo.eventId,
                senderId: replyTo.senderId,
                senderName: replyTo.senderName,
                body: replyTo.body,
              }
            : null,
        });
        setReplyTo(null);
      }
      setActionNotice('Hors ligne : message placé en file d’attente pour envoi automatique.');
      return;
    }
    if (editing) {
      await editEncryptedTextMessage(client, selectedRoomId, editing.eventId, text);
      setEditing(null);
    } else {
      await sendEncryptedTextMessage(client, selectedRoomId, text, replyTo);
      setReplyTo(null);
    }
  };

  const handleSendAttachment = async (file: File, durationMs?: number) => {
    setActionError(null);
    setActionNotice(null);
    if (!selectedRoomId) return;
    if (!isOnline || !client) {
      const msg = 'L’envoi de fichiers ou de messages vocaux chiffrés nécessite une connexion.';
      setActionError(msg);
      throw new Error(msg);
    }
    await sendEncryptedAttachmentMessage(client, selectedRoomId, file, undefined, durationMs);
  };

  const handleReact = async (m: TimelineMessage, key: string) => {
    if (!selectedRoomId) return;
    if (!isOnline || !client) {
      await queueOfflineOp({
        roomId: selectedRoomId,
        kind: 'react',
        targetEventId: m.eventId,
        key,
      });
      return;
    }
    const existing = m.reactions.find((r) => r.key === key && r.reactedByMe);
    await toggleReaction(client, selectedRoomId, m.eventId, key, existing?.myEventId ?? null);
  };

  const handleRedact = async (m: TimelineMessage) => {
    if (!client || !selectedRoomId) return;
    await redactMessage(client, selectedRoomId, m.eventId);
  };

  const handleTogglePin = async (m: TimelineMessage) => {
    if (!client || !selectedRoomId) return;
    const room = client.getRoom(selectedRoomId);
    if (!room) return;
    await togglePinMessage(client, room, m.eventId);
    refreshRooms();
  };

  const handleLoadOlder = async () => {
    if (!client || !selectedRoomId || loadingOlder) return;
    const room = client.getRoom(selectedRoomId);
    if (!room) return;
    setLoadingOlder(true);
    try {
      const more = await loadOlderMessages(client, room);
      setHasMoreHistory(more);
    } finally {
      setLoadingOlder(false);
    }
  };

  // Single-tab IndexedDB lock screen
  if (status === 'tab_locked') {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <Lock className="mx-auto h-10 w-10 text-[#1F4E46] dark:text-[#6DB3A5]" />
        <h1 className="mt-4 font-display text-3xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
          Messagerie active dans un autre onglet
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5A645F] dark:text-[#9BA39E]">
          Pour protéger vos clés de chiffrement stockées dans IndexedDB, un seul onglet peut
          exécuter le moteur cryptographique Matrix Rust à la fois.
        </p>
        <button
          type="button"
          onClick={() => void takeoverTab()}
          className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#1F4E46] px-6 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
        >
          Utiliser cet onglet
        </button>
      </div>
    );
  }

  // Real Matrix connection form when disconnected or restoring failed
  if (!client || status === 'disconnected' || status === 'error') {
    return (
      <div className="mx-auto max-w-md px-4 py-12 sm:py-20">
        <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
          Messagerie chiffrée · Matrix Synapse
        </p>
        <h1 className="mt-1 font-display text-[clamp(2rem,4vw,2.5rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Ouvrir votre messagerie
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5A645F] dark:text-[#9BA39E]">
          Connectez-vous à votre serveur Matrix privé pour initialiser le chiffrement de bout en
          bout (Rust Crypto) dans ce navigateur. Vos clés privées ne quittent jamais votre
          appareil.
        </p>

        {(loginError || error) && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]"
          >
            {loginError ?? error}
          </div>
        )}

        <form onSubmit={(e) => void handleMatrixLogin(e)} className="mt-7 space-y-4">
          <div>
            <label
              htmlFor="mx-hs"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Serveur Matrix
            </label>
            <input
              id="mx-hs"
              type="url"
              required
              value={homeserver}
              onChange={(e) => setHomeserver(e.target.value)}
              placeholder="https://lienor.votredomaine.tld"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label
              htmlFor="mx-user"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Identifiant Matrix
            </label>
            <input
              id="mx-user"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="claire ou @claire:domaine.tld"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label
              htmlFor="mx-pass"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Mot de passe
            </label>
            <input
              id="mx-pass"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label
              htmlFor="mx-device"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Nom de cet appareil (facultatif)
            </label>
            <input
              id="mx-device"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="Ex. Téléphone de Claire"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <button
            type="submit"
            disabled={isLoggingIn}
            className="w-full min-h-[44px] rounded-lg bg-[#1F4E46] px-5 text-sm font-medium text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
          >
            {isLoggingIn ? 'Connexion et initialisation E2EE…' : 'Se connecter à la messagerie'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem-3.5rem)] md:h-[calc(100vh-4rem)] overflow-hidden border-t border-[#E2E5E0] dark:border-[#262A27]">
      {/* Left sidebar: conversation list */}
      <aside
        className={`${
          selectedRoom ? 'hidden md:flex' : 'flex'
        } w-full flex-col border-r border-[#E2E5E0] bg-white md:w-80 lg:w-96 dark:border-[#262A27] dark:bg-[#161917]`}
      >
        <div className="space-y-3 border-b border-[#E2E5E0] p-4 dark:border-[#262A27]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                Messages
              </h1>
              <p className="truncate font-mono text-[11px] text-[#5A645F] dark:text-[#9BA39E]">
                {session?.userId}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                aria-label="Sécurité et clés E2EE"
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#D4D9D2] text-[#1F4E46] hover:bg-[#EFF6F4] dark:border-[#303532] dark:text-[#6DB3A5]"
              >
                <KeyRound className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                aria-label="Nouvelle conversation"
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-[#1F4E46] text-[#F7F7F5] hover:bg-[#183D37] dark:bg-[#5CA495] dark:text-[#121413]"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A645F]" />
            <input
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              placeholder="Filtrer les conversations…"
              className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] pl-9 pr-3 text-sm dark:border-[#343A36] dark:bg-[#121413]"
            />
          </div>

          {deriveKeyBackupPhase(keyBackup) !== 'confirmed' && (
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="flex w-full items-center gap-2 rounded-lg border border-[#D4B483] bg-[#FFF8EB] px-3 py-2 text-left text-xs text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Sauvegarde des clés : {keyBackupPhaseLabel(keyBackup)} · Configurer</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {filteredRooms.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#5A645F] dark:text-[#9BA39E]">
              {status === 'syncing'
                ? 'Synchronisation des salons…'
                : 'Aucune conversation pour le moment.'}
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
              {filteredRooms.map((r) => {
                const isSelected = r.roomId === selectedRoomId;
                const timeLabel = r.lastMessageTimestamp
                  ? new Date(r.lastMessageTimestamp).toLocaleDateString('fr-FR', {
                      day: '2-digit',
                      month: 'short',
                    })
                  : '';
                return (
                  <li key={r.roomId}>
                    {r.membership === 'invite' ? (
                      <div className="space-y-2 bg-[#EFF6F4]/60 p-4 dark:bg-[#162320]/60">
                        <p className="text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                          Invitation : {r.name}
                        </p>
                        {r.inviterName && (
                          <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">
                            De {r.inviterName}
                          </p>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleAcceptInvite(r.roomId)}
                            className="min-h-[34px] rounded-lg bg-[#1F4E46] px-3 text-xs font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
                          >
                            Rejoindre
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeclineInvite(r.roomId)}
                            className="min-h-[34px] rounded-lg border border-[#D4D9D2] px-3 text-xs font-medium dark:border-[#303532]"
                          >
                            Refuser
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRoomId(r.roomId);
                          setReplyTo(null);
                          setEditing(null);
                          setLocalSearch('');
                          setShowLocalSearch(false);
                        }}
                        className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#EFF6F4] dark:bg-[#1B2623]'
                            : 'hover:bg-[#F7F7F5] dark:hover:bg-[#1E2220]'
                        }`}
                      >
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8F0EE] font-display text-base font-medium text-[#1F4E46] dark:bg-[#23322E] dark:text-[#6DB3A5]">
                          {(r.name[0] ?? 'L').toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                              {r.name}
                            </p>
                            <span className="shrink-0 text-[11px] text-[#5A645F] tabular-nums dark:text-[#9BA39E]">
                              {timeLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="flex min-w-0 items-center gap-1 truncate text-xs text-[#5A645F] dark:text-[#9BA39E]">
                              {r.isEncrypted ? (
                                <Lock className="h-3 w-3 shrink-0 text-[#1F4E46] dark:text-[#6DB3A5]" />
                              ) : (
                                <ShieldAlert className="h-3 w-3 shrink-0 text-[#9E2A2B]" />
                              )}
                              <span className="truncate">
                                {r.typingUsers.length > 0
                                  ? `${r.typingUsers[0]} écrit…`
                                  : r.lastMessagePreview}
                              </span>
                            </p>
                            {r.unreadCount > 0 && (
                              <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#1F4E46] px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums dark:bg-[#5CA495] dark:text-[#121413]">
                                {r.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Right pane: active room */}
      <section
        className={`${
          selectedRoom ? 'flex' : 'hidden md:flex'
        } min-w-0 flex-1 flex-col bg-[#F7F7F5] dark:bg-[#121413]`}
      >
        {!selectedRoom ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <ShieldCheck className="h-10 w-10 text-[#1F4E46] dark:text-[#6DB3A5]" />
            <h2 className="mt-3 font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Sélectionnez une conversation
            </h2>
            <p className="mt-2 max-w-sm text-sm text-[#5A645F] dark:text-[#9BA39E]">
              Tous les échanges privés créés dans Lienor sont chiffrés de bout en bout dès leur
              création via Matrix Rust Crypto.
            </p>
          </div>
        ) : (
          <>
            {/* Room header */}
            <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#E2E5E0] bg-white px-4 dark:border-[#262A27] dark:bg-[#1A1D1B]">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedRoomId(null)}
                  aria-label="Retour aux conversations"
                  className="rounded-lg p-1.5 text-[#4F5954] hover:bg-[#EFEFED] md:hidden dark:text-[#A8B0AB]"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-lg font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                    {selectedRoom.name}
                  </h2>
                  <p className="flex items-center gap-1.5 text-xs text-[#5A645F] dark:text-[#9BA39E]">
                    {selectedRoom.isEncrypted ? (
                      <>
                        <Lock className="h-3 w-3 text-[#1F4E46] dark:text-[#6DB3A5]" />
                        Chiffrée E2EE · {selectedRoom.memberCount} membre(s)
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="h-3 w-3 text-[#9E2A2B]" />
                        Non chiffrée (envoi bloqué)
                      </>
                    )}
                    {selectedRoom.typingUsers.length > 0 && (
                      <span>· {selectedRoom.typingUsers.join(', ')} écrit…</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowLocalSearch((v) => !v)}
                  aria-label="Rechercher dans les messages déchiffrés"
                  className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg hover:bg-[#EFEFED] dark:hover:bg-[#242825]"
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  aria-label="Paramètres de la conversation"
                  className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg hover:bg-[#EFEFED] dark:hover:bg-[#242825]"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              </div>
            </header>

            {(!isOnline || status === 'reconnecting' || queuedCount > 0) && (
              <div className="flex items-center gap-2 border-b border-[#D4B483] bg-[#FFF8EB] px-4 py-2 text-xs text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]">
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                {!isOnline
                  ? `Hors connexion${queuedCount > 0 ? ` · ${queuedCount} action(s) en attente` : ''} : synchronisation automatique au retour du réseau.`
                  : queuedCount > 0
                    ? `Reconnexion : envoi de ${queuedCount} action(s) en file d’attente…`
                    : 'Reconnexion en cours au serveur Matrix…'}
              </div>
            )}

            {showLocalSearch && (
              <div className="border-b border-[#E2E5E0] bg-white px-4 py-2.5 dark:border-[#262A27] dark:bg-[#1A1D1B]">
                <input
                  value={localSearch}
                  onChange={(e) => setLocalSearch(e.target.value)}
                  placeholder="Recherche locale dans les messages déchiffrés…"
                  className="min-h-[36px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#121413]"
                />
              </div>
            )}

            {actionNotice && (
              <div
                role="status"
                className="border-b border-[#D4B483] bg-[#FFF8EB] px-4 py-2 text-xs text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]"
              >
                {actionNotice}
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                className="border-b border-[#E0B4B4] bg-[#FDF2F2] px-4 py-2 text-xs text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]"
              >
                {actionError}
              </div>
            )}

            {/* Message timeline */}
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6">
              {hasMoreHistory && messages.length > 0 && !localSearch && (
                <div className="text-center">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlder()}
                    className="rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-1.5 text-xs font-medium text-[#4F5954] hover:bg-[#EFEFED] disabled:opacity-50 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#A8B0AB]"
                  >
                    {loadingOlder ? 'Chargement…' : 'Charger les messages plus anciens'}
                  </button>
                </div>
              )}

              {displayedMessages.length === 0 ? (
                <p className="py-12 text-center text-sm text-[#5A645F] dark:text-[#9BA39E]">
                  {localSearch
                    ? 'Aucun message déchiffré ne correspond à votre recherche.'
                    : 'Aucun message dans cette conversation chiffrée.'}
                </p>
              ) : (
                displayedMessages.map((msg) => (
                  <MessageBubble
                    key={msg.localId}
                    message={msg}
                    onReply={(m) => {
                      setEditing(null);
                      setReplyTo(m);
                    }}
                    onEdit={(m) => {
                      setReplyTo(null);
                      setEditing(m);
                    }}
                    onReact={(m, key) => void handleReact(m, key)}
                    onRedact={(m) => void handleRedact(m)}
                    onTogglePin={(m) => void handleTogglePin(m)}
                  />
                ))
              )}
              <div ref={bottomRef} />
            </div>

            <MessageComposer
              isEncrypted={selectedRoom.isEncrypted}
              replyTo={replyTo}
              editing={editing}
              onClearContext={() => {
                setReplyTo(null);
                setEditing(null);
              }}
              onSendText={handleSendText}
              onSendAttachment={handleSendAttachment}
              onTyping={(typing) => {
                if (client) void sendTypingIndicator(client, selectedRoom.roomId, typing);
              }}
            />
          </>
        )}
      </section>

      {showNewModal && (
        <NewConversationModal
          onClose={() => setShowNewModal(false)}
          onCreated={(roomId) => setSelectedRoomId(roomId)}
        />
      )}
      {showSettings && selectedRoom && (
        <RoomSettingsDrawer
          room={selectedRoom}
          messages={messages}
          onClose={() => setShowSettings(false)}
        />
      )}
      {onboardingOpen && <EncryptionOnboardingModal onClose={() => setOnboardingOpen(false)} />}
      <VerificationModal />
    </div>
  );
}
