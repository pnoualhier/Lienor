import { Lock, Users, X } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  createEncryptedDirectRoom,
  createEncryptedGroupRoom,
} from '../../matrix/messagingService.ts';
import { useMatrix } from '../../store/MatrixContext.tsx';

export function NewConversationModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (roomId: string) => void;
}) {
  const { client, refreshRooms } = useMatrix();
  const [kind, setKind] = useState<'dm' | 'group'>('dm');
  const [directUserId, setDirectUserId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupTopic, setGroupTopic] = useState('');
  const [inviteList, setInviteList] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!client) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let roomId: string;
      if (kind === 'dm') {
        if (!directUserId.trim().startsWith('@')) {
          throw new Error('Indiquez un identifiant Matrix complet (ex. @marie:domaine.tld).');
        }
        roomId = await createEncryptedDirectRoom(client, directUserId.trim());
      } else {
        if (!groupName.trim()) {
          throw new Error('Veuillez donner un nom au groupe familial.');
        }
        const ids = inviteList
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        roomId = await createEncryptedGroupRoom(client, {
          name: groupName.trim(),
          topic: groupTopic.trim() || undefined,
          inviteUserIds: ids,
          avatarFile,
        });
      }
      refreshRooms();
      onCreated(roomId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de créer la conversation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nouvelle conversation chiffrée"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E2E5E0] bg-white p-6 shadow-xl dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
            Nouvelle conversation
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

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-[#EFEFED] p-1 dark:bg-[#141715]">
          <button
            type="button"
            onClick={() => setKind('dm')}
            className={`min-h-[38px] rounded-lg text-sm font-medium transition-colors ${
              kind === 'dm'
                ? 'bg-white text-[#1C2420] shadow-xs dark:bg-[#242825] dark:text-[#F1F3F0]'
                : 'text-[#5A645F] dark:text-[#9BA39E]'
            }`}
          >
            Individuelle
          </button>
          <button
            type="button"
            onClick={() => setKind('group')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors ${
              kind === 'group'
                ? 'bg-white text-[#1C2420] shadow-xs dark:bg-[#242825] dark:text-[#F1F3F0]'
                : 'text-[#5A645F] dark:text-[#9BA39E]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Groupe familial
          </button>
        </div>

        <p className="mt-4 flex items-center gap-2 text-xs text-[#1F4E46] dark:text-[#6DB3A5]">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Chiffrement de bout en bout activé de manière irréversible dès la création.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-[#E0B4B4] bg-[#FDF2F2] p-3 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {kind === 'dm' ? (
            <div>
              <label
                htmlFor="dm-mxid"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Identifiant Matrix du proche
              </label>
              <input
                id="dm-mxid"
                required
                placeholder="@marie:lienor.exemple.tld"
                value={directUserId}
                onChange={(e) => setDirectUserId(e.target.value)}
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 font-mono text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="group-name"
                  className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
                >
                  Nom du groupe
                </label>
                <input
                  id="group-name"
                  required
                  placeholder="Famille Martin"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                />
              </div>
              <div>
                <label
                  htmlFor="group-topic"
                  className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
                >
                  Description (facultative)
                </label>
                <input
                  id="group-topic"
                  value={groupTopic}
                  onChange={(e) => setGroupTopic(e.target.value)}
                  className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                />
              </div>
              <div>
                <label
                  htmlFor="group-invites"
                  className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
                >
                  Membres à inviter (identifiants Matrix séparés par virgule)
                </label>
                <textarea
                  id="group-invites"
                  rows={2}
                  placeholder="@marie:domaine.tld, @paul:domaine.tld"
                  value={inviteList}
                  onChange={(e) => setInviteList(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border border-[#D4D9D2] bg-white p-3 font-mono text-xs dark:border-[#343A36] dark:bg-[#141715]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                  Image du groupe (facultative)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setAvatarFile(e.target.files?.[0] ?? null)
                  }
                  className="mt-1.5 block w-full text-xs text-[#5A645F]"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-[#D4D9D2] px-4 text-sm font-medium dark:border-[#303532]"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] rounded-lg bg-[#1F4E46] px-5 text-sm font-medium text-[#F7F7F5] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              {busy ? 'Création…' : 'Créer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
