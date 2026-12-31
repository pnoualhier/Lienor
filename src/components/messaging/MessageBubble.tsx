import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  CornerUpLeft,
  Download,
  FileText,
  Lock,
  Pencil,
  Pin,
  ShieldAlert,
  ShieldCheck,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { downloadMatrixMedia, formatFileSize } from '../../matrix/encryptedMedia.ts';
import { QUICK_REACTIONS, type MediaAttachmentMeta, type TimelineMessage } from '../../matrix/types.ts';
import { useMatrix } from '../../store/MatrixContext.tsx';
import { VoiceMessagePlayer } from './VoiceMessagePlayer.tsx';

function EncryptedMediaView({ media }: { media: MediaAttachmentMeta }) {
  if (media.kind === 'audio') {
    return <VoiceMessagePlayer media={media} />;
  }
  return <GenericEncryptedMediaView media={media} />;
}

function GenericEncryptedMediaView({ media }: { media: MediaAttachmentMeta }) {
  const { client } = useMatrix();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    if (!client || (media.kind !== 'image' && media.kind !== 'video')) {
      return;
    }

    setLoading(true);
    setError(null);
    downloadMatrixMedia(client, {
      encryptedFile: media.kind === 'image' ? media.thumbnailFile ?? media.encryptedFile : media.encryptedFile,
      mxcUrl: media.kind === 'image' ? media.thumbnailMxcUrl ?? media.mxcUrl : media.mxcUrl,
      mimetype: media.mimetype,
      roomEncrypted: media.roomEncrypted,
    })
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setBlobUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erreur de déchiffrement du média.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, media]);

  const handleDownload = async () => {
    if (!client) return;
    setError(null);
    setLoading(true);
    try {
      const blob = await downloadMatrixMedia(client, {
        encryptedFile: media.encryptedFile,
        mxcUrl: media.mxcUrl,
        mimetype: media.mimetype,
        roomEncrypted: media.roomEncrypted,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = media.filename;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Téléchargement impossible.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-1.5 space-y-2">
      {media.kind === 'image' && blobUrl && (
        <button
          type="button"
          onClick={() => void handleDownload()}
          className="block overflow-hidden rounded-xl border border-black/10 dark:border-white/10"
        >
          <img
            src={blobUrl}
            alt={media.filename}
            className="max-h-72 w-auto max-w-full object-cover"
          />
        </button>
      )}
      {media.kind === 'video' && blobUrl && (
        <video
          src={blobUrl}
          controls
          className="max-h-72 w-full rounded-xl border border-black/10 dark:border-white/10"
        />
      )}
      <div className="flex items-center gap-2.5 rounded-xl border border-black/10 bg-black/5 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
        <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{media.filename}</p>
          <p className="text-[11px] opacity-75">
            {formatFileSize(media.size)} · {media.encryptedFile ? 'Chiffré côté client' : 'Non chiffré'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={loading}
          aria-label={`Télécharger ${media.filename}`}
          className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
        >
          <Download className="h-4 w-4" />
        </button>
      </div>
      {loading && <p className="text-[11px] opacity-70">Déchiffrement en cours…</p>}
      {error && <p className="text-[11px] text-[#9E2A2B] dark:text-[#F4B4B5]">{error}</p>}
    </div>
  );
}

export function MessageBubble({
  message,
  onReply,
  onEdit,
  onReact,
  onRedact,
  onTogglePin,
}: {
  message: TimelineMessage;
  onReply: (m: TimelineMessage) => void;
  onEdit: (m: TimelineMessage) => void;
  onReact: (m: TimelineMessage, key: string) => void;
  onRedact: (m: TimelineMessage) => void;
  onTogglePin: (m: TimelineMessage) => void;
}) {
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const formattedTime = new Date(message.timestamp).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className={`group flex flex-col ${message.isOwn ? 'items-end' : 'items-start'}`}>
      <div
        className={`relative max-w-[85%] rounded-2xl px-4 py-2.5 sm:max-w-[70%] ${
          message.isOwn
            ? 'bg-[#1F4E46] text-[#F7F7F5] dark:bg-[#2E6257] dark:text-[#F1F3F0]'
            : 'border border-[#E2E5E0] bg-white text-[#1C2420] dark:border-[#2A2F2C] dark:bg-[#1A1D1B] dark:text-[#F1F3F0]'
        }`}
      >
        {!message.isOwn && (
          <p className="mb-1 text-xs font-semibold text-[#1F4E46] dark:text-[#6DB3A5]">
            {message.senderName}
          </p>
        )}

        {message.replyTo && (
          <div className="mb-2 rounded-lg border border-current/15 bg-black/5 px-2.5 py-1.5 text-xs opacity-90 dark:bg-white/5">
            <p className="font-semibold">{message.replyTo.senderName}</p>
            <p className="truncate opacity-80">{message.replyTo.body}</p>
          </div>
        )}

        {message.isPinned && (
          <p className="mb-1 inline-flex items-center gap-1 text-[11px] opacity-80">
            <Pin className="h-3 w-3" aria-hidden="true" />
            Épinglé
          </p>
        )}

        {message.isRedacted ? (
          <p className="text-sm italic opacity-70">Message supprimé</p>
        ) : message.isDecryptionError ? (
          <div className="flex items-start gap-2 text-sm">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#F4B4B5]" aria-hidden="true" />
            <div>
              <p>{message.body}</p>
              {message.shieldReason && (
                <p className="mt-0.5 text-xs opacity-80">{message.shieldReason}</p>
              )}
            </div>
          </div>
        ) : (
          <>
            {message.media ? (
              <EncryptedMediaView media={message.media} />
            ) : (
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.body}</p>
            )}
          </>
        )}

        <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 text-[11px] opacity-75">
          {message.shieldStatus === 'verified' ? (
            <span title="Chiffré et appareil vérifié">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            </span>
          ) : message.shieldStatus === 'violation' || message.shieldStatus === 'decryption_error' ? (
            <span
              title={message.shieldReason ?? 'Alerte sécurité'}
              className="text-[#F4B4B5]"
            >
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
            </span>
          ) : message.shieldStatus === 'unencrypted' ? (
            <span
              title={message.shieldReason ?? 'Non chiffré'}
              className="font-medium text-[#E0B4B4]"
            >
              Non chiffré
            </span>
          ) : (
            <span title={message.shieldReason ?? 'Chiffré · appareil non vérifié'}>
              <Lock className="h-3 w-3" aria-hidden="true" />
            </span>
          )}

          {message.isEdited && <span>modifié</span>}
          <span className="tabular-nums">{formattedTime}</span>

          {message.isOwn && (
            <span
              title={
                message.deliveryStatus === 'read'
                  ? `Lu par ${message.readBy.map((r) => r.displayName).join(', ')}`
                  : message.deliveryStatus === 'sending'
                    ? 'Envoi en attente…'
                    : message.deliveryStatus === 'failed'
                      ? 'Échec d’envoi'
                      : 'Envoyé'
              }
            >
              {message.deliveryStatus === 'read' ? (
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : message.deliveryStatus === 'sending' ? (
                <Clock className="h-3 w-3" aria-hidden="true" />
              ) : message.deliveryStatus === 'failed' ? (
                <AlertCircle className="h-3.5 w-3.5 text-[#9E2A2B] dark:text-[#F4B4B5]" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </span>
          )}
        </div>
      </div>

      {/* Reactions row */}
      {message.reactions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {message.reactions.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => onReact(message, r.key)}
              title={r.senders.join(', ')}
              className={`inline-flex min-h-[26px] items-center gap-1 rounded-full border px-2 text-xs transition-colors ${
                r.reactedByMe
                  ? 'border-[#1F4E46] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#5CA495] dark:bg-[#1B2B27] dark:text-[#A9D1C7]'
                  : 'border-[#E2E5E0] bg-white text-[#4F5954] dark:border-[#2A2F2C] dark:bg-[#1A1D1B] dark:text-[#A8B0AB]'
              }`}
            >
              <span>{r.key}</span>
              <span className="tabular-nums">{r.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Action bar (revealed on hover/focus) */}
      {!message.isRedacted && (
        <div className="mt-1 flex items-center gap-1 opacity-70 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
          <button
            type="button"
            onClick={() => setShowEmojiPicker((v) => !v)}
            aria-label="Réagir"
            className="rounded-md p-1 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onReply(message)}
            aria-label="Répondre"
            className="rounded-md p-1 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
          >
            <CornerUpLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onTogglePin(message)}
            aria-label={message.isPinned ? 'Désépingler' : 'Épingler'}
            className="rounded-md p-1 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
          >
            <Pin className="h-3.5 w-3.5" />
          </button>
          {message.isOwn && !message.media && !message.isDecryptionError && (
            <button
              type="button"
              onClick={() => onEdit(message)}
              aria-label="Modifier"
              className="rounded-md p-1 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {message.isOwn && (
            <button
              type="button"
              onClick={() => onRedact(message)}
              aria-label="Supprimer"
              className="rounded-md p-1 text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C] dark:hover:bg-[#2A1819]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {showEmojiPicker && (
        <div className="mt-1 flex items-center gap-1 rounded-full border border-[#E2E5E0] bg-white px-2 py-1 shadow-sm dark:border-[#2A2F2C] dark:bg-[#1A1D1B]">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                setShowEmojiPicker(false);
                onReact(message, emoji);
              }}
              className="rounded-full p-1 text-base hover:bg-[#EFEFED] dark:hover:bg-[#242825]"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
