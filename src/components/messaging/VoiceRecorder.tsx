import { Mic, Send, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const MAX_VOICE_SECONDS = 300; // 5 minutes

function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function formatSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function VoiceRecorder({
  onCancel,
  onSendVoice,
}: {
  onCancel: () => void;
  onSendVoice: (file: File, durationMs: number) => Promise<void>;
}) {
  const [phase, setPhase] = useState<'starting' | 'recording' | 'preview' | 'sending' | 'error'>(
    'starting',
  );
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordedBlobRef = useRef<Blob | null>(null);
  const recordedMimeRef = useRef<{ mimeType: string; ext: string }>({ mimeType: '', ext: 'webm' });
  const durationMsRef = useRef<number>(0);
  const startedAtRef = useRef<number>(0);
  const previewUrlRef = useRef<string | null>(null);

  const stopTracks = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        if (!cancelled) {
          setError('L’enregistrement vocal n’est pas pris en charge par ce navigateur.');
          setPhase('error');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const chosen = pickSupportedAudioMime();
        recordedMimeRef.current = chosen;
        const recorder = chosen.mimeType
          ? new MediaRecorder(stream, { mimeType: chosen.mimeType })
          : new MediaRecorder(stream);

        recorderRef.current = recorder;
        chunksRef.current = [];
        startedAtRef.current = Date.now();

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const elapsed = Math.max(500, Date.now() - startedAtRef.current);
          durationMsRef.current = elapsed;
          const mime = recorder.mimeType || chosen.mimeType || 'audio/webm';
          const blob = new Blob(chunksRef.current, { type: mime });
          recordedBlobRef.current = blob;
          if (previewUrlRef.current) {
            URL.revokeObjectURL(previewUrlRef.current);
          }
          const url = URL.createObjectURL(blob);
          previewUrlRef.current = url;
          setPreviewUrl(url);
          setSeconds(Math.round(elapsed / 1000));
          setPhase('preview');
          stopTracks();
        };

        recorder.start(250);
        setPhase('recording');
        timerRef.current = window.setInterval(() => {
          const elapsedSec = Math.floor((Date.now() - startedAtRef.current) / 1000);
          setSeconds(elapsedSec);
          if (elapsedSec >= MAX_VOICE_SECONDS && recorder.state === 'recording') {
            recorder.stop();
          }
        }, 250);
      } catch (err) {
        // getUserMedia may have succeeded before MediaRecorder construction/start failed.
        stopTracks();
        if (!cancelled) {
          setError(
            err instanceof DOMException && err.name === 'NotAllowedError'
              ? 'Accès au microphone refusé. Autorisez le micro dans votre navigateur.'
              : 'Impossible d’accéder au microphone sur cet appareil.',
          );
          setPhase('error');
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        try {
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        } catch {
          // Ignore teardown errors
        }
      }
      stopTracks();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const handleStop = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleDiscard = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    stopTracks();
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    recordedBlobRef.current = null;
    onCancel();
  };

  const handleSend = async () => {
    const blob = recordedBlobRef.current;
    if (!blob || phase === 'sending') return;
    setPhase('sending');
    setError(null);
    try {
      const ext = recordedMimeRef.current.ext;
      const mime = blob.type || recordedMimeRef.current.mimeType || 'audio/webm';
      const filename = `vocal-lienor-${Date.now()}.${ext}`;
      const file = new File([blob], filename, { type: mime });
      await onSendVoice(file, durationMsRef.current);
      handleDiscard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’envoi chiffré du message vocal.');
      setPhase('preview');
    }
  };

  if (phase === 'error') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] px-3 py-2.5 text-xs text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
        <span>{error}</span>
        <button
          type="button"
          onClick={handleDiscard}
          className="min-h-[32px] rounded-lg border border-current/30 px-2.5 font-medium"
        >
          Fermer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-[#1F4E46]/25 bg-[#EFF6F4] px-3 py-2.5 dark:border-[#5CA495]/30 dark:bg-[#1B2623]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-[#1C2420] dark:text-[#F1F3F0]">
          <Mic
            className={`h-4 w-4 shrink-0 ${
              phase === 'recording'
                ? 'text-[#9E2A2B] dark:text-[#F29C9C]'
                : 'text-[#1F4E46] dark:text-[#6DB3A5]'
            }`}
            aria-hidden="true"
          />
          <span className="font-medium">
            {phase === 'starting'
              ? 'Activation du micro…'
              : phase === 'recording'
                ? 'Enregistrement'
                : phase === 'sending'
                  ? 'Chiffrement et envoi…'
                  : 'Aperçu avant envoi'}
          </span>
          <span className="font-mono text-xs tabular-nums text-[#4F5954] dark:text-[#A8B0AB]">
            {formatSeconds(seconds)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleDiscard}
            disabled={phase === 'sending'}
            aria-label="Supprimer l’enregistrement"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#D4D9D2] bg-white text-[#9E2A2B] hover:bg-[#FDF2F2] disabled:opacity-50 dark:border-[#303532] dark:bg-[#141715] dark:text-[#F29C9C]"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          {phase === 'recording' ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label="Arrêter l’enregistrement"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#9E2A2B] px-3 text-xs font-medium text-white hover:bg-[#822122]"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              Arrêter
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={phase !== 'preview'}
              aria-label="Envoyer le message vocal chiffré"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1F4E46] px-3 text-xs font-medium text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-50 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Envoyer
            </button>
          )}
        </div>
      </div>

      {phase === 'preview' && previewUrl && (
        <audio controls src={previewUrl} className="h-9 w-full" preload="metadata" />
      )}

      {error && (
        <p role="alert" className="text-xs text-[#9E2A2B] dark:text-[#F4B4B5]">
          {error}
        </p>
      )}
    </div>
  );
}
