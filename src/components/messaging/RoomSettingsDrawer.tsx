import {
  Lock,
  Pin,
  ShieldAlert,
  ShieldCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { startUserVerificationInRoom } from '../../matrix/matrixManager.ts';
import {
  getRoomMembersInfo,
  inviteMemberToRoom,
  kickMemberFromRoom,
  setMemberPowerLevel,
  updateRoomAvatar,
  updateRoomName,
} from '../../matrix/messagingService.ts';
import type { RoomMemberInfo, RoomSummary, TimelineMessage } from '../../matrix/types.ts';
import { useMatrix } from '../../store/MatrixContext.tsx';

export function RoomSettingsDrawer({
  room,
  messages,
  onClose,
}: {
  room: RoomSummary;
  messages: TimelineMessage[];
  onClose: () => void;
}) {
  const { client, session, refreshRooms, trackVerificationRequest } = useMatrix();
  const [members, setMembers] = useState<RoomMemberInfo[]>([]);
  const [newName, setNewName] = useState(room.name);
  const [inviteId, setInviteId] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const canManage = room.myPowerLevel >= 50;
  const isOwnerLevel = room.myPowerLevel >= 100;

  useEffect(() => {
    setNewName(room.name);
    if (!client) return;
    const matrixRoom = client.getRoom(room.roomId);
    if (!matrixRoom) return;
    void getRoomMembersInfo(client, matrixRoom).then(setMembers);
  }, [client, room.roomId, room.name, room.memberCount]);

  if (!client) return null;

  const reloadMembers = async () => {
    const matrixRoom = client.getRoom(room.roomId);
    if (matrixRoom) {
      setMembers(await getRoomMembersInfo(client, matrixRoom));
    }
    refreshRooms();
  };

  const handleRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    try {
      await updateRoomName(client, room.roomId, newName);
      setFeedback({ type: 'ok', text: 'Nom du groupe mis à jour.' });
      refreshRooms();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Erreur de renommage.' });
    }
  };

  const handleAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      await updateRoomAvatar(client, room.roomId, file);
      setFeedback({ type: 'ok', text: 'Image du groupe mise à jour.' });
      refreshRooms();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Erreur d’envoi d’avatar.' });
    }
  };

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!inviteId.trim().startsWith('@')) {
      setFeedback({ type: 'error', text: 'Saisissez un identifiant Matrix complet (@nom:domaine).' });
      return;
    }
    setFeedback(null);
    try {
      await inviteMemberToRoom(client, room.roomId, inviteId);
      setInviteId('');
      setFeedback({ type: 'ok', text: 'Membre invité.' });
      await reloadMembers();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Invitation refusée.' });
    }
  };

  const handleKick = async (userId: string) => {
    setFeedback(null);
    try {
      await kickMemberFromRoom(client, room.roomId, userId, 'Retiré par un administrateur du groupe');
      setFeedback({ type: 'ok', text: 'Membre retiré (les clés Megolm tourneront automatiquement).' });
      await reloadMembers();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Action refusée.' });
    }
  };

  const handleToggleAdmin = async (member: RoomMemberInfo) => {
    setFeedback(null);
    try {
      const nextLevel = member.powerLevel >= 50 ? 0 : 50;
      await setMemberPowerLevel(client, room.roomId, member.userId, nextLevel);
      setFeedback({
        type: 'ok',
        text: nextLevel === 50 ? 'Promu administrateur du groupe.' : 'Rétrogradé membre standard.',
      });
      await reloadMembers();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Action refusée.' });
    }
  };

  const handleVerifyMember = async (userId: string) => {
    try {
      const req = await startUserVerificationInRoom(client, userId, room.roomId);
      trackVerificationRequest(req);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible de lancer la vérification.',
      });
    }
  };

  const pinnedMessages = messages.filter((m) => m.isPinned && !m.isRedacted);

  return (
    <aside
      aria-label="Paramètres de la conversation"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-[#E2E5E0] bg-white shadow-xl dark:border-[#262A27] dark:bg-[#1A1D1B]"
    >
      <div className="flex h-16 items-center justify-between border-b border-[#E2E5E0] px-5 dark:border-[#262A27]">
        <h2 className="font-display text-lg font-medium text-[#1C2420] dark:text-[#F1F3F0]">
          Détails du salon
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="rounded-lg p-1.5 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-5">
        {/* Encryption state */}
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            room.isEncrypted
              ? 'border-[#C6DDD7] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]'
              : 'border-[#E0B4B4] bg-[#FDF2F2] text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]'
          }`}
        >
          <p className="flex items-center gap-2 font-medium">
            {room.isEncrypted ? <Lock className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
            {room.isEncrypted
              ? 'Chiffrement E2EE actif (Megolm)'
              : 'Attention : conversation non chiffrée'}
          </p>
          <p className="mt-1 text-xs opacity-85">
            {room.isEncrypted
              ? 'Le serveur Synapse ne peut lire ni les messages ni les pièces jointes.'
              : 'L’envoi est désactivé par sécurité.'}
          </p>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`rounded-lg border p-3 text-xs ${
              feedback.type === 'error'
                ? 'border-[#E0B4B4] bg-[#FDF2F2] text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]'
                : 'border-[#C6DDD7] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Group rename & avatar */}
        {canManage && !room.isDirect && (
          <section className="space-y-3 border-t border-[#E2E5E0] pt-5 dark:border-[#262A27]">
            <h3 className="text-sm font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
              Identité du groupe
            </h3>
            <form onSubmit={(e) => void handleRename(e)} className="flex gap-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="min-h-[40px] flex-1 rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#1F4E46] px-3.5 text-xs font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Enregistrer
              </button>
            </form>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1F4E46] underline underline-offset-4 dark:text-[#6DB3A5]">
              Modifier l’image du groupe
              <input type="file" accept="image/*" onChange={(e) => void handleAvatar(e)} className="sr-only" />
            </label>
          </section>
        )}

        {/* Pinned messages */}
        <section className="border-t border-[#E2E5E0] pt-5 dark:border-[#262A27]">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
            <Pin className="h-4 w-4" aria-hidden="true" />
            Messages épinglés ({pinnedMessages.length})
          </h3>
          {pinnedMessages.length === 0 ? (
            <p className="mt-2 text-xs text-[#5A645F] dark:text-[#9BA39E]">
              Aucun message épinglé.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {pinnedMessages.map((pm) => (
                <li
                  key={pm.eventId}
                  className="rounded-lg border border-[#E2E5E0] bg-[#F7F7F5] p-2.5 text-xs dark:border-[#262A27] dark:bg-[#141715]"
                >
                  <p className="font-semibold">{pm.senderName}</p>
                  <p className="mt-0.5 line-clamp-2 text-[#4F5954] dark:text-[#A8B0AB]">{pm.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Members */}
        <section className="border-t border-[#E2E5E0] pt-5 dark:border-[#262A27]">
          <h3 className="text-sm font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
            Membres ({members.length})
          </h3>

          {canManage && (
            <form onSubmit={(e) => void handleInvite(e)} className="mt-3 flex gap-2">
              <input
                value={inviteId}
                onChange={(e) => setInviteId(e.target.value)}
                placeholder="@nom:domaine.tld"
                className="min-h-[38px] flex-1 rounded-lg border border-[#D4D9D2] bg-white px-3 font-mono text-xs dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                aria-label="Inviter"
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#1F4E46] px-3 text-white dark:bg-[#5CA495] dark:text-[#121413]"
              >
                <UserPlus className="h-4 w-4" />
              </button>
            </form>
          )}

          <ul className="mt-3 divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
            {members.map((m) => {
              const isMe = m.userId === session?.userId;
              return (
                <li key={m.userId} className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                        {m.displayName} {isMe ? '(vous)' : ''}
                      </p>
                      <p className="truncate font-mono text-[11px] text-[#5A645F] dark:text-[#9BA39E]">
                        {m.userId}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#5A645F] dark:text-[#9BA39E]">
                        <span>
                          {m.powerLevel >= 100
                            ? 'Créateur'
                            : m.powerLevel >= 50
                              ? 'Administrateur'
                              : 'Membre'}
                        </span>
                        <span>·</span>
                        {m.trustStatus === 'verified' ? (
                          <span className="inline-flex items-center gap-0.5 text-[#1F4E46] dark:text-[#6DB3A5]">
                            <ShieldCheck className="h-3 w-3" /> Vérifié
                          </span>
                        ) : m.trustStatus === 'changed' ? (
                          <span className="text-[#9E2A2B] dark:text-[#F29C9C]">Clé modifiée</span>
                        ) : (
                          <span>Non vérifié</span>
                        )}
                      </p>
                    </div>

                    {!isMe && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleVerifyMember(m.userId)}
                          className="rounded-md border border-[#D4D9D2] px-2 py-1 text-[11px] font-medium hover:bg-[#EFEFED] dark:border-[#303532]"
                        >
                          Vérifier
                        </button>
                        {isOwnerLevel && m.powerLevel < 100 && (
                          <button
                            type="button"
                            onClick={() => void handleToggleAdmin(m)}
                            className="rounded-md border border-[#D4D9D2] px-2 py-1 text-[11px] font-medium hover:bg-[#EFEFED] dark:border-[#303532]"
                          >
                            {m.powerLevel >= 50 ? 'Rétrograder' : 'Admin'}
                          </button>
                        )}
                        {canManage && m.powerLevel < room.myPowerLevel && (
                          <button
                            type="button"
                            onClick={() => void handleKick(m.userId)}
                            aria-label={`Retirer ${m.displayName}`}
                            className="rounded-md p-1.5 text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C]"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </aside>
  );
}
