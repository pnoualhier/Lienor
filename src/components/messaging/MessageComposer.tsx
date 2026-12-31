import { Mic, Paperclip, Send, ShieldAlert, Smile, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { formatFileSize } from '../../matrix/encryptedMedia.ts';
import { MAX_ATTACHMENT_BYTES, QUICK_REACTIONS, type TimelineMessage } from '../../matrix/types.ts';
import { VoiceRecorder } from './VoiceRecorder.tsx';

export function MessageComposer({
  isEncrypted,
  replyTo,
  editing,
  onClearContext,
  onSendText,
  onSendAttachment,
  onTyping,
}: {
  isEncrypted: boolean;
  replyTo: TimelineMessage | null;
  editing: TimelineMessage | null;
  onClearContext: () => void;
  onSendText: (text: string) => Promise<void>;
  onSendAttachment: (file: File, durationMs?: number) => Promise<void>;
  onTyping: (isTyping: boolean) => void;
}) {
  const [text, setText] = useState(editing?.body ?? '');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [showEmojis, setShowEmojis] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastEditIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (editing && lastEditIdRef.current !== editing.eventId) {
      lastEditIdRef.current = editing.eventId;
      setText(editing.body);
    } else if (!editing && lastEditIdRef.current !== null) {
      lastEditIdRef.current = null;
    }
  }, [editing]);

  // HARD SECURITY GUARD: never allow composing/sending in an unencrypted room.
  if (!isEncrypted) {
    return (
      <div className="border-t border-[#E0B4B4] bg-[#FDF2F2] p-4 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
        <p className="flex items-center gap-2 font-medium">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          Envoi bloqué : cette conversation n’est pas chiffrée de bout en bout.
        </p>
      </div>
    );
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError(`Fichier trop volumineux (${formatFileSize(file.size)}). Limite : 50 Mo.`);
      return;
    }
    setError(null);
    setPendingFile(file);
  };

  const submit = async () => {
    if (sending) return;
    setError(null);
    setSending(true);
    try {
      if (pendingFile) {
        await onSendAttachment(pendingFile);
        setPendingFile(null);
      }
      if (text.trim()) {
        await onSendText(text.trim());
        setText('');
        onTyping(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’envoi.');
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className="border-t border-[#E2E5E0] bg-white px-3 py-3 pb-safe sm:px-4 dark:border-[#262A27] dark:bg-[#1A1D1B]">
      {(replyTo || editing) && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#EFF6F4] px-3 py-2 text-xs text-[#1F4E46] dark:bg-[#1B2623] dark:text-[#A9D1C7]">
          <div className="min-w-0">
            <p className="font-semibold">
              {editing ? 'Modification du message' : `Réponse à ${replyTo?.senderName}`}
            </p>
            <p className="truncate opacity-80">{editing?.body ?? replyTo?.body}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onClearContext();
              if (editing) setText('');
            }}
            aria-label="Annuler"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {pendingFile && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 py-2 text-xs dark:border-[#303532] dark:bg-[#141715]">
          <span className="truncate">
            Pièce jointe (sera chiffrée avant envoi) : <strong>{pendingFile.name}</strong> (
            {formatFileSize(pendingFile.size)})
          </span>
          <button
            type="button"
            onClick={() => setPendingFile(null)}
            aria-label="Retirer la pièce jointe"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showEmojis && (
        <div className="mb-2 flex flex-wrap gap-1.5 rounded-lg border border-[#E2E5E0] bg-[#F7F7F5] p-2 dark:border-[#262A27] dark:bg-[#141715]">
          {[...QUICK_REACTIONS, '😊', '🥰', '🎉', '🏡', '☀️', '🌟'].map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                setText((prev) => `${prev}${em}`);
                setShowEmojis(false);
              }}
              className="rounded-md px-2 py-1 text-lg hover:bg-white dark:hover:bg-[#242825]"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mb-2 text-xs text-[#9E2A2B] dark:text-[#F4B4B5]">
          {error}
        </p>
      )}

      {recordingVoice ? (
        <VoiceRecorder
          onCancel={() => setRecordingVoice(false)}
          onSendVoice={async (file, durationMs) => {
            await onSendAttachment(file, durationMs);
          }}
        />
      ) : (
        <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Joindre un fichier chiffré"
            className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#D4D9D2] text-[#4F5954] hover:bg-[#EFEFED] dark:border-[#303532] dark:text-[#A8B0AB] dark:hover:bg-[#242825]"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.odt"
            onChange={handleFileChange}
            className="sr-only"
          />

          <button
            type="button"
            onClick={() => setShowEmojis((v) => !v)}
            aria-label="Insérer un emoji"
            className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#D4D9D2] text-[#4F5954] hover:bg-[#EFEFED] dark:border-[#303532] dark:text-[#A8B0AB] dark:hover:bg-[#242825]"
          >
            <Smile className="h-4 w-4" />
          </button>

          <textarea
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              onTyping(e.target.value.length > 0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Écrire un message chiffré…"
            className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-[#D4D9D2] bg-[#F7F7F5] px-3.5 py-2.5 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
          />

          {text.trim() || pendingFile ? (
            <button
              type="submit"
              disabled={sending}
              aria-label="Envoyer"
              className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl bg-[#1F4E46] text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-50 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              <Send className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRecordingVoice(true)}
              aria-label="Enregistrer un message vocal"
              className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl bg-[#1F4E46] text-[#F7F7F5] hover:bg-[#183D37] dark:bg-[#5CA495] dark:text-[#121413]"
            >
              <Mic className="h-4 w-4" />
            </button>
          )}
        </form>
      )}
    </div>
  );
}
