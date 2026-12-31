import {
  Copy,
  Download,
  ImagePlus,
  KeyRound,
  Lock,
  MessageSquare,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  computeAlbumKeyFingerprint,
  decryptAlbumBlob,
  encryptAlbumFile,
  generateAlbumKey,
  loadLocalAlbumKey,
  saveLocalAlbumKey,
} from '../services/albumCrypto.ts';
import { moduleFetch, moduleFetchBlob } from '../services/modulesApi.ts';
import { useAuth } from '../store/AuthContext.tsx';

interface AlbumSummary {
  id: string;
  title: string;
  description: string | null;
  event_tag: string | null;
  event_date: string | null;
  encryption_key_fingerprint: string;
  created_by_id: string;
  my_role: string;
  media_count: number;
  created_at: string;
}

interface AlbumMediaSummary {
  id: string;
  album_id: string;
  uploader_id: string;
  original_filename: string;
  mimetype: string;
  size_bytes: number;
  iv_b64: string;
  sha256_b64: string;
  caption: string | null;
  created_at: string;
  comments: Array<{ id: string; author_id: string; body: string; created_at: string }>;
  reactions: Array<{ emoji: string; member_id: string }>;
}

function AlbumMediaCard({
  media,
  albumKey,
  accessToken,
  onRefresh,
}: {
  media: AlbumMediaSummary;
  albumKey: string;
  accessToken: string;
  onRefresh: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    moduleFetchBlob(`/albums/media/${media.id}/blob`, accessToken)
      .then((buf) => decryptAlbumBlob(buf, albumKey, media.iv_b64, media.sha256_b64, media.mimetype))
      .then((blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setBlobUrl(created);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Déchiffrement impossible.');
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [accessToken, albumKey, media]);

  const handleComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    await moduleFetch(`/albums/media/${media.id}/comments`, accessToken, {
      method: 'POST',
      body: JSON.stringify({ body: comment.trim() }),
    });
    setComment('');
    onRefresh();
  };

  const handleReact = async (emoji: string) => {
    await moduleFetch(`/albums/media/${media.id}/reactions`, accessToken, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    onRefresh();
  };

  const handleDownload = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = media.original_filename;
    a.click();
  };

  return (
    <article className="overflow-hidden rounded-2xl border border-[#E2E5E0] bg-white dark:border-[#262A27] dark:bg-[#1A1D1B]">
      {blobUrl ? (
        media.mimetype.startsWith('video/') ? (
          <video src={blobUrl} controls className="aspect-video w-full bg-black object-contain" />
        ) : (
          <img
            src={blobUrl}
            alt={media.caption ?? media.original_filename}
            className="aspect-[4/3] w-full object-cover"
          />
        )
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center bg-[#EFEFED] p-4 text-xs text-[#5A645F] dark:bg-[#141715]">
          {error ?? 'Déchiffrement local AES-256-GCM…'}
        </div>
      )}
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{media.original_filename}</p>
            {media.caption && (
              <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">{media.caption}</p>
            )}
          </div>
          <button
            type="button"
            disabled={!blobUrl}
            onClick={handleDownload}
            aria-label="Télécharger"
            className="rounded-lg p-1.5 hover:bg-[#EFEFED] disabled:opacity-40 dark:hover:bg-[#242825]"
          >
            <Download className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {['❤️', '👍', '😊'].map((emoji) => {
            const count = media.reactions.filter((r) => r.emoji === emoji).length;
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => void handleReact(emoji)}
                className="rounded-full border border-[#E2E5E0] px-2 py-0.5 text-xs hover:bg-[#EFEFED] dark:border-[#303532]"
              >
                {emoji} {count > 0 ? count : ''}
              </button>
            );
          })}
        </div>

        {media.comments.length > 0 && (
          <ul className="space-y-1 border-t border-[#E2E5E0] pt-2 text-xs dark:border-[#262A27]">
            {media.comments.map((c) => (
              <li key={c.id} className="text-[#4F5954] dark:text-[#A8B0AB]">
                <MessageSquare className="mr-1 inline h-3 w-3 opacity-60" aria-hidden="true" />
                {c.body}
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={(e) => void handleComment(e)} className="flex gap-2">
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Ajouter un commentaire…"
            className="min-h-[34px] flex-1 rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-2.5 text-xs dark:border-[#343A36] dark:bg-[#141715]"
          />
          <button
            type="submit"
            className="min-h-[34px] rounded-lg border border-[#D4D9D2] px-3 text-xs font-medium dark:border-[#303532]"
          >
            OK
          </button>
        </form>
      </div>
    </article>
  );
}

export function AlbumsPage() {
  const { accessToken, hasPermission, member } = useAuth();
  const canCreate = hasPermission('albums:create');
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [selected, setSelected] = useState<AlbumSummary | null>(null);
  const [albumKey, setAlbumKey] = useState<string | null>(null);
  const [unlockInput, setUnlockInput] = useState('');
  const [mediaList, setMediaList] = useState<AlbumMediaSummary[]>([]);
  const [eventFilter, setEventFilter] = useState('');
  const [title, setTitle] = useState('');
  const [eventTag, setEventTag] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [createdKeyHint, setCreatedKeyHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAlbums = useCallback(async () => {
    if (!accessToken) return;
    try {
      const list = await moduleFetch<AlbumSummary[]>('/albums', accessToken);
      setAlbums(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement des albums impossible.');
    }
  }, [accessToken]);

  const loadMedia = useCallback(async () => {
    if (!accessToken || !selected) return;
    try {
      const list = await moduleFetch<AlbumMediaSummary[]>(
        `/albums/${selected.id}/media`,
        accessToken,
      );
      setMediaList(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les médias.');
    }
  }, [accessToken, selected]);

  useEffect(() => {
    void loadAlbums();
  }, [loadAlbums]);

  useEffect(() => {
    let cancelled = false;
    setAlbumKey(null);
    if (!selected || !member?.id) {
      setMediaList([]);
      return () => {
        cancelled = true;
      };
    }
    void loadLocalAlbumKey(member.id, selected.id).then((key) => {
      if (!cancelled) setAlbumKey(key);
    });
    void loadMedia();
    return () => {
      cancelled = true;
    };
  }, [selected, loadMedia, member?.id]);

  const handleCreateAlbum = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !member?.id || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { keyB64, fingerprint } = await generateAlbumKey();
      const created = await moduleFetch<AlbumSummary>('/albums', accessToken, {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          event_tag: eventTag.trim() || null,
          event_date: eventDate || null,
          encryption_key_fingerprint: fingerprint,
        }),
      });
      await saveLocalAlbumKey(member.id, created.id, keyB64);
      setCreatedKeyHint(keyB64);
      setTitle('');
      setEventTag('');
      setEventDate('');
      await loadAlbums();
      setSelected(created);
      setAlbumKey(keyB64);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création d’album impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !member?.id || !unlockInput.trim()) return;
    setError(null);
    try {
      const fp = await computeAlbumKeyFingerprint(unlockInput.trim());
      if (fp !== selected.encryption_key_fingerprint) {
        setError('Clé invalide : l’empreinte ne correspond pas à cet album.');
        return;
      }
      await saveLocalAlbumKey(member.id, selected.id, unlockInput.trim());
      setAlbumKey(unlockInput.trim());
      setUnlockInput('');
    } catch {
      setError('Format de clé invalide.');
    }
  };

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !accessToken || !selected || !albumKey) return;
    setBusy(true);
    setError(null);
    try {
      const encrypted = await encryptAlbumFile(file, albumKey);
      const fd = new FormData();
      fd.append('file', encrypted.blob, 'souvenir.enc');
      fd.append('original_filename', file.name);
      fd.append('mimetype', file.type || 'application/octet-stream');
      fd.append('iv_b64', encrypted.ivB64);
      fd.append('sha256_b64', encrypted.sha256B64);
      await moduleFetch(`/albums/${selected.id}/media`, accessToken, {
        method: 'POST',
        body: fd,
      });
      await loadMedia();
      await loadAlbums();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du chiffrement ou de l’envoi.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAlbum = async (albumId: string) => {
    if (!accessToken) return;
    await moduleFetch(`/albums/${albumId}`, accessToken, { method: 'DELETE' });
    setSelected(null);
    await loadAlbums();
  };

  const filteredAlbums = eventFilter.trim()
    ? albums.filter((a) =>
        `${a.title} ${a.event_tag ?? ''}`.toLowerCase().includes(eventFilter.trim().toLowerCase()),
      )
    : albums;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6 sm:py-14">
      <div>
        <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
          Albums chiffrés côté client (AES-256-GCM)
        </p>
        <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Albums et souvenirs
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#4F5954] dark:text-[#A8B0AB]">
          Chaque photo ou vidéo est chiffrée dans votre navigateur avant envoi. Le serveur ne
          détient jamais la clé de l’album : partagez-la uniquement via la messagerie chiffrée
          Matrix.
        </p>
      </div>

      {createdKeyHint && (
        <div className="rounded-xl border border-[#1F4E46]/30 bg-[#EFF6F4] p-4 text-xs text-[#1C2420] dark:border-[#5CA495]/30 dark:bg-[#1B2623] dark:text-[#F1F3F0]">
          <p className="font-semibold">
            Clé de votre nouvel album (à sauvegarder et partager via la messagerie E2EE) :
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 truncate rounded bg-white px-2.5 py-1.5 font-mono dark:bg-[#141715]">
              {createdKeyHint}
            </code>
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(createdKeyHint)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1F4E46] px-3 text-white dark:bg-[#5CA495] dark:text-[#121413]"
            >
              <Copy className="h-3.5 w-3.5" />
              Copier
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
          {error}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-4">
          <input
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            placeholder="Filtrer par titre ou événement…"
            className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
          />

          {filteredAlbums.length === 0 ? (
            <p className="rounded-xl border border-[#E2E5E0] bg-white p-4 text-sm text-[#5A645F] dark:border-[#262A27] dark:bg-[#1A1D1B]">
              Aucun album pour le moment.
            </p>
          ) : (
            <ul className="space-y-2">
              {filteredAlbums.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(a)}
                    className={`w-full rounded-xl border p-4 text-left transition-colors ${
                      selected?.id === a.id
                        ? 'border-[#1F4E46] bg-[#EFF6F4] dark:border-[#5CA495] dark:bg-[#1B2623]'
                        : 'border-[#E2E5E0] bg-white hover:bg-[#F7F7F5] dark:border-[#262A27] dark:bg-[#1A1D1B]'
                    }`}
                  >
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Lock className="h-3.5 w-3.5 text-[#1F4E46] dark:text-[#6DB3A5]" />
                      {a.title}
                    </p>
                    <p className="mt-1 text-xs text-[#5A645F] dark:text-[#9BA39E]">
                      {a.media_count} média(s)
                      {a.event_tag ? ` · ${a.event_tag}` : ''}
                      {a.event_date ? ` · ${a.event_date}` : ''}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {canCreate && (
            <form
              onSubmit={(e) => void handleCreateAlbum(e)}
              className="space-y-2.5 rounded-xl border border-[#E2E5E0] bg-white p-4 dark:border-[#262A27] dark:bg-[#1A1D1B]"
            >
              <p className="text-sm font-semibold">Nouvel album chiffré</p>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="Titre (ex. Été 2026)"
                className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <input
                value={eventTag}
                onChange={(e) => setEventTag(e.target.value)}
                placeholder="Événement (facultatif)"
                className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white disabled:opacity-50 dark:bg-[#5CA495] dark:text-[#121413]"
              >
                <Plus className="h-4 w-4" />
                Créer l’album
              </button>
            </form>
          )}
        </aside>

        <section className="space-y-5 lg:col-span-8">
          {!selected ? (
            <div className="rounded-2xl border border-[#E2E5E0] bg-white p-10 text-center text-sm text-[#5A645F] dark:border-[#262A27] dark:bg-[#1A1D1B]">
              Sélectionnez ou créez un album chiffré pour consulter ses souvenirs.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-medium">{selected.title}</h2>
                  <p className="font-mono text-[11px] text-[#5A645F] dark:text-[#9BA39E]">
                    Empreinte clé : {selected.encryption_key_fingerprint}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {albumKey && (selected.my_role === 'contributor' || selected.my_role === 'manager') && (
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1F4E46] px-3.5 text-xs font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]">
                      <ImagePlus className="h-4 w-4" />
                      Ajouter (chiffré)
                      <input
                        type="file"
                        accept="image/*,video/*"
                        onChange={(e) => void handleUpload(e)}
                        className="sr-only"
                      />
                    </label>
                  )}
                  {selected.my_role === 'manager' && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteAlbum(selected.id)}
                      aria-label="Supprimer l’album"
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#E0B4B4] text-[#9E2A2B]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {!albumKey ? (
                <form
                  onSubmit={(e) => void handleUnlock(e)}
                  className="space-y-3 rounded-2xl border border-[#D4B483] bg-[#FFF8EB] p-5 text-sm text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]"
                >
                  <p className="flex items-center gap-2 font-medium">
                    <KeyRound className="h-4 w-4" />
                    Cet album est verrouillé sur cet appareil.
                  </p>
                  <p className="text-xs">
                    Saisissez la clé d’album partagée par un proche pour déchiffrer ses photos et
                    vidéos localement.
                  </p>
                  <div className="flex gap-2">
                    <input
                      value={unlockInput}
                      onChange={(e) => setUnlockInput(e.target.value)}
                      required
                      placeholder="Clé base64url de l’album"
                      className="min-h-[38px] flex-1 rounded-lg border border-[#D4B483] bg-white px-3 font-mono text-xs text-[#1C2420]"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] rounded-lg bg-[#1F4E46] px-4 text-xs font-medium text-white"
                    >
                      Déverrouiller
                    </button>
                  </div>
                </form>
              ) : mediaList.length === 0 ? (
                <p className="rounded-xl border border-[#E2E5E0] bg-white p-8 text-center text-sm text-[#5A645F] dark:border-[#262A27] dark:bg-[#1A1D1B]">
                  Aucun média dans cet album chiffré.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {mediaList.map((m) =>
                    accessToken ? (
                      <AlbumMediaCard
                        key={m.id}
                        media={m}
                        albumKey={albumKey}
                        accessToken={accessToken}
                        onRefresh={() => void loadMedia()}
                      />
                    ) : null,
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
