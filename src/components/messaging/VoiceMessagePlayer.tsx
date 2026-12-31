import { Download, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { downloadMatrixMedia } from '../../matrix/encryptedMedia.ts';
import type { MediaAttachmentMeta } from '../../matrix/types.ts';
import { useMatrix } from '../../store/MatrixContext.tsx';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const s = Math.floor(sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function VoiceMessagePlayer({ media }: { media: MediaAttachmentMeta }) {
  const { client } = useMatrix();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(media.durationMs ? media.durationMs / 1000 : 0);
  const mediaDownloadKey = JSON.stringify({
    encryptedFile: media.encryptedFile,
    mxcUrl: media.mxcUrl,
    mimetype: media.mimetype,
    roomEncrypted: media.roomEncrypted,
  });

  // The serialized key avoids restarting downloads when a timeline recreates an equivalent media object.
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    if (!client) return;

    setLoading(true);
    setError(null);
    downloadMatrixMedia(client, {
      encryptedFile: media.encryptedFile,
      mxcUrl: media.mxcUrl,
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
          setError(err instanceof Error ? err.message : 'Impossible de déchiffrer le vocal.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, mediaDownloadKey]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !blobUrl) return;
    if (isPlaying) {
      el.pause();
    } else {
      try {
        await el.play();
      } catch {
        setError('Lecture audio bloquée par le navigateur.');
      }
    }
  };

  const handleSeek = (value: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  };

  const handleDownload = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = media.filename;
    a.click();
  };

  return (
    <div className="mt-1.5 min-w-[220px] max-w-xs space-y-1.5">
      {blobUrl && (
        <audio
          ref={audioRef}
          src={blobUrl}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        />
      )}

      <div className="flex items-center gap-2.5 rounded-xl border border-current/15 bg-black/5 px-2.5 py-2 dark:bg-white/5">
        <button
          type="button"
          onClick={() => void togglePlay()}
          disabled={loading || !blobUrl}
          aria-label={isPlaying ? 'Mettre en pause' : 'Lire le message vocal'}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-current/15 hover:bg-current/25 disabled:opacity-50"
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 1}
            step={0.1}
            value={Math.min(currentTime, duration > 0 ? duration : 1)}
            disabled={!blobUrl}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="Position de lecture"
            className="h-1.5 w-full cursor-pointer accent-current"
          />
          <div className="flex items-center justify-between text-[11px] opacity-80">
            <span className="font-mono tabular-nums">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
            <span>{media.encryptedFile ? 'Audio chiffré' : 'Audio'}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownload}
          disabled={!blobUrl}
          aria-label={`Télécharger ${media.filename}`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-current/10 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
      </div>

      {loading && <p className="text-[11px] opacity-70">Déchiffrement du vocal…</p>}
      {error && <p className="text-[11px] text-[#9E2A2B] dark:text-[#F4B4B5]">{error}</p>}
    </div>
  );
}
