import { VerificationPhase } from 'matrix-js-sdk/lib/crypto-api';
import { CheckCircle2, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { useMatrix } from '../../store/MatrixContext.tsx';

export function VerificationModal() {
  const {
    activeVerification,
    acceptVerification,
    startSasVerification,
    confirmSasMatch,
    mismatchSas,
    cancelVerification,
    dismissVerification,
  } = useMatrix();
  const [busy, setBusy] = useState(false);

  if (!activeVerification) return null;

  const sas = activeVerification.sasCallbacks?.sas;
  const isDone = activeVerification.phase === VerificationPhase.Done;
  const isCancelled = activeVerification.phase === VerificationPhase.Cancelled;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vérification cryptographique"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E2E5E0] bg-white p-6 shadow-xl dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {isDone ? (
              <CheckCircle2 className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" />
            ) : isCancelled ? (
              <ShieldAlert className="h-5 w-5 text-[#9E2A2B] dark:text-[#F29C9C]" />
            ) : (
              <ShieldCheck className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" />
            )}
            <h2 className="font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              {activeVerification.isSelfVerification
                ? 'Vérifier mon appareil'
                : 'Vérification d’identité'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void (isDone || isCancelled ? dismissVerification() : cancelVerification())}
            aria-label="Fermer"
            className="rounded-lg p-1.5 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-sm text-[#5A645F] dark:text-[#9BA39E]">
          Correspondant : <span className="font-mono text-xs">{activeVerification.otherUserId}</span>
          {activeVerification.otherDeviceId && (
            <>
              {' '}
              · Appareil :{' '}
              <span className="font-mono text-xs">{activeVerification.otherDeviceId}</span>
            </>
          )}
        </p>

        {isDone ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl border border-[#C6DDD7] bg-[#EFF6F4] p-3.5 text-sm text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]">
              Vérification réussie. Les clés de confiance ont été signées via Cross-Signing.
            </p>
            <button
              type="button"
              onClick={dismissVerification}
              className="w-full min-h-[44px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Fermer
            </button>
          </div>
        ) : isCancelled ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
              {activeVerification.error ?? 'La vérification a été interrompue.'}
            </p>
            <button
              type="button"
              onClick={dismissVerification}
              className="w-full min-h-[44px] rounded-lg border border-[#D4D9D2] px-4 text-sm font-medium dark:border-[#303532]"
            >
              Fermer
            </button>
          </div>
        ) : sas ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-[#1C2420] dark:text-[#F1F3F0]">
              Vérifiez que les 7 emojis (ou les nombres) ci-dessous sont identiques sur les deux
              appareils :
            </p>
            {sas.emoji && (
              <div className="grid grid-cols-4 gap-2 rounded-xl border border-[#E2E5E0] bg-[#F7F7F5] p-3 text-center dark:border-[#262A27] dark:bg-[#141715]">
                {sas.emoji.map(([emoji, label], idx) => (
                  <div key={`${emoji}-${idx}`} className="py-1">
                    <div className="text-2xl">{emoji}</div>
                    <div className="mt-0.5 text-[10px] text-[#5A645F] dark:text-[#9BA39E]">
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {sas.decimal && (
              <p className="text-center font-mono text-sm text-[#4F5954] dark:text-[#A8B0AB]">
                {sas.decimal.join(' · ')}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={mismatchSas}
                className="flex-1 min-h-[44px] rounded-lg border border-[#E0B4B4] px-3 text-sm font-medium text-[#9E2A2B] dark:border-[#5C2B2C] dark:text-[#F29C9C]"
              >
                Ne correspondent pas
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(confirmSasMatch)}
                className="flex-1 min-h-[44px] rounded-lg bg-[#1F4E46] px-3 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Ils correspondent
              </button>
            </div>
          </div>
        ) : activeVerification.phase === VerificationPhase.Requested &&
          !activeVerification.initiatedByMe ? (
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => void cancelVerification()}
              className="flex-1 min-h-[44px] rounded-lg border border-[#D4D9D2] px-4 text-sm font-medium dark:border-[#303532]"
            >
              Refuser
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(acceptVerification)}
              className="flex-1 min-h-[44px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Accepter
            </button>
          </div>
        ) : activeVerification.phase === VerificationPhase.Ready ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-[#4F5954] dark:text-[#A8B0AB]">
              Les deux appareils sont prêts. Lancez la comparaison d’emojis (SAS).
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(startSasVerification)}
              className="w-full min-h-[44px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Comparer les emojis
            </button>
          </div>
        ) : (
          <p className="mt-5 text-sm text-[#5A645F] dark:text-[#9BA39E]">
            En attente de confirmation depuis l’autre appareil…
          </p>
        )}
      </div>
    </div>
  );
}
