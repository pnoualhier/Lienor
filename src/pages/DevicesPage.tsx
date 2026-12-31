import { KeyRound, RefreshCw, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { EncryptionOnboardingModal } from '../components/messaging/EncryptionOnboardingModal.tsx';
import { VerificationModal } from '../components/messaging/VerificationModal.tsx';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import {
  deriveKeyBackupPhase,
  keyBackupErrorMessage,
  keyBackupPhaseLabel,
} from '../matrix/keyBackupState.ts';
import { startSelfVerification } from '../matrix/matrixManager.ts';
import { lienorApi } from '../services/apiClient.ts';
import { useAuth } from '../store/AuthContext.tsx';
import { useMatrix } from '../store/MatrixContext.tsx';
import type { DevicesListResponse } from '../types/api.ts';

function formatDate(value: string | number | null): string {
  if (!value) return 'Inconnue';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Inconnue';
  return date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

export function DevicesPage() {
  const { accessToken } = useAuth();
  const {
    client: matrixClient,
    session: matrixSession,
    devices: localMatrixDevices,
    keyBackup,
    onboardingOpen,
    setOnboardingOpen,
    refreshDevices: refreshLocalMatrixDevices,
    trackVerificationRequest,
    logoutMatrix,
  } = useMatrix();
  const [data, setData] = useState<DevicesListResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmLogoutWithoutBackup, setConfirmLogoutWithoutBackup] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const backupPhase = deriveKeyBackupPhase(keyBackup);
  const backupErrorMessage = keyBackupErrorMessage(keyBackup);

  const loadDevices = useCallback(async () => {
    if (!accessToken) return;
    setIsLoading(true);
    setFeedback(null);
    try {
      const response = await lienorApi.listDevices(accessToken);
      setData(response);
      if (matrixClient) {
        await refreshLocalMatrixDevices();
      }
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, matrixClient, refreshLocalMatrixDevices]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  if (!accessToken) return null;

  const handleRevokeSession = async (sessionId: string) => {
    setFeedback(null);
    try {
      const res = await lienorApi.revokeSession(accessToken, sessionId);
      setFeedback({ type: 'ok', text: res.message });
      await loadDevices();
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleRevokeMatrixDevice = async (deviceId: string) => {
    setFeedback(null);
    try {
      const res = await lienorApi.revokeMatrixDevice(accessToken, deviceId);
      setFeedback({ type: 'ok', text: res.message });
      await loadDevices();
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleRevokeAllOthers = async () => {
    setFeedback(null);
    try {
      const res = await lienorApi.revokeOtherDevices(accessToken);
      setFeedback({ type: 'ok', text: res.message });
      await loadDevices();
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleSelfVerify = async () => {
    if (!matrixClient) return;
    setFeedback(null);
    try {
      const req = await startSelfVerification(matrixClient);
      trackVerificationRequest(req);
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Impossible de lancer la vérification.',
      });
    }
  };

  const handleSafeMatrixLogout = async (force = false) => {
    if (backupPhase !== 'confirmed' && !force) {
      setConfirmLogoutWithoutBackup(true);
      return;
    }
    setConfirmLogoutWithoutBackup(false);
    try {
      await logoutMatrix(true);
      setFeedback({ type: 'ok', text: 'Session Matrix locale fermée et clés locales purgées.' });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Sécurité</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            Appareils connectés
          </h1>
          <p className="mt-2 max-w-xl text-sm text-[#5A645F] dark:text-[#9BA39E]">
            Consultez vos sessions Lienor et vos appareils Matrix. En cas de perte ou de vol,
            révoquez immédiatement l’accès.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadDevices()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-4 py-2 text-sm font-medium hover:bg-[#EFEFED] whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B]"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
          <button
            type="button"
            onClick={() => void handleRevokeAllOthers()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#E0B4B4] bg-white px-4 py-2 text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] whitespace-nowrap shrink-0 dark:border-[#5C2B2C] dark:bg-[#1A1D1B] dark:text-[#F29C9C]"
          >
            Révoquer les autres sessions
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mt-6 rounded-xl border p-3.5 text-sm ${
            feedback.type === 'error'
              ? 'border-[#E0B4B4] bg-[#FDF2F2] text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]'
              : 'border-[#C6DDD7] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Local Matrix Rust Crypto E2EE state */}
      {matrixClient && matrixSession && (
        <section className="mt-10 rounded-2xl border border-[#C6DDD7] bg-[#EFF6F4]/60 p-6 dark:border-[#2C4740] dark:bg-[#162320]/60">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                <ShieldCheck className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" />
                Chiffrement E2EE de ce navigateur
              </h2>
              <p className="mt-1 text-xs text-[#4F5954] dark:text-[#A8B0AB]">
                Appareil actuel : <span className="font-mono">{matrixSession.deviceId}</span> ·
                Cross-Signing : {keyBackup.crossSigningReady ? 'Actif' : 'Non initialisé'} ·
                Sauvegarde des clés : {keyBackupPhaseLabel(keyBackup)}
              </p>
              {backupErrorMessage && (
                <p className="mt-2 text-xs text-[#9E2A2B] dark:text-[#F29C9C]" role="alert">
                  {backupErrorMessage}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSelfVerify()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1F4E46] px-3.5 text-xs font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
              >
                <ShieldCheck className="h-4 w-4" />
                Vérifier avec un autre appareil
              </button>
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4D9D2] bg-white px-3.5 text-xs font-medium dark:border-[#303532] dark:bg-[#1A1D1B]"
              >
                <KeyRound className="h-4 w-4" />
                Clés & récupération
              </button>
              <button
                type="button"
                onClick={() => void handleSafeMatrixLogout(false)}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-[#E0B4B4] bg-white px-3.5 text-xs font-medium text-[#9E2A2B] dark:border-[#5C2B2C] dark:bg-[#1A1D1B] dark:text-[#F29C9C]"
              >
                Déconnecter Matrix
              </button>
            </div>
          </div>

          {confirmLogoutWithoutBackup && (
            <div className="mt-4 rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-xs text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
              <p>
                {backupPhase === 'pending'
                  ? 'La sauvegarde des clés est encore en cours ou sa confirmation est inconnue. Attendez la mention « Confirmée » avant de purger les clés locales.'
                  : backupPhase === 'failed'
                    ? 'La sauvegarde des clés a échoué. Effacer les clés locales peut rendre vos anciens messages définitivement illisibles.'
                    : backupPhase === 'unknown'
                      ? 'L’état de la sauvegarde ne peut pas être confirmé. Effacer les clés locales peut rendre vos anciens messages illisibles.'
                      : 'Aucune sauvegarde des clés E2EE n’est confirmée sur ce compte. Effacer les clés locales peut rendre vos anciens messages définitivement illisibles.'}
              </p>
              {backupErrorMessage && <p className="mt-2">{backupErrorMessage}</p>}
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLogoutWithoutBackup(false)}
                  className="min-h-[34px] rounded-lg border border-[#D4D9D2] bg-white px-3 font-medium text-[#1C2420] dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0]"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void handleSafeMatrixLogout(true)}
                  className="min-h-[34px] rounded-lg bg-[#9E2A2B] px-3 font-medium text-white"
                >
                  Déconnecter quand même
                </button>
              </div>
            </div>
          )}

          {localMatrixDevices.length > 0 && (
            <div className="mt-5 divide-y divide-[#C6DDD7] dark:divide-[#2C4740]">
              {localMatrixDevices.map((d) => (
                <div key={d.deviceId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <span className="font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                      {d.displayName} {d.isCurrent ? '(cet appareil)' : ''}
                    </span>
                    <span className="ml-2 font-mono opacity-75">{d.deviceId}</span>
                  </div>
                  <span
                    className={
                      d.verificationStatus === 'verified'
                        ? 'font-medium text-[#1F4E46] dark:text-[#6DB3A5]'
                        : 'text-[#5A645F] dark:text-[#9BA39E]'
                    }
                  >
                    {d.verificationStatus === 'verified'
                      ? 'Vérifié'
                      : d.verificationStatus === 'unverified'
                        ? 'Non vérifié'
                        : 'Statut inconnu'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Lienor Sessions */}
      <section className="mt-10 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
        <h2 className="font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
          Sessions Lienor
        </h2>
        {isLoading ? (
          <p className="mt-4 text-sm text-[#5A645F]">Chargement…</p>
        ) : !data || data.sessions.length === 0 ? (
          <p className="mt-4 text-sm text-[#5A645F]">Aucune session active trouvée.</p>
        ) : (
          <div className="mt-4 divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
            {data.sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div className="flex items-start gap-3">
                  <Smartphone className="mt-1 h-4 w-4 text-[#5A645F] shrink-0" />
                  <div className="text-sm">
                    <p className="font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                      {session.device_name}
                      {session.is_current && (
                        <span className="ml-2 text-xs font-normal text-[#1F4E46] dark:text-[#6DB3A5]">
                          · Session actuelle
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5A645F] tabular-nums dark:text-[#9BA39E]">
                      Dernière activité : {formatDate(session.last_seen_at)} · Expiration :{' '}
                      {formatDate(session.expires_at)}
                    </p>
                  </div>
                </div>
                {!session.is_current && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(session.id)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C] dark:hover:bg-[#2A1819]"
                  >
                    <Trash2 className="h-4 w-4" />
                    Révoquer
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Matrix Devices */}
      <section className="mt-10 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
        <h2 className="font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
          Appareils Matrix (serveur)
        </h2>
        {data?.matrix_note && (
          <p className="mt-2 text-sm text-[#5A645F] dark:text-[#9BA39E]">{data.matrix_note}</p>
        )}
        {!data || data.matrix_devices.length === 0 ? (
          <p className="mt-4 text-sm text-[#5A645F] dark:text-[#9BA39E]">
            Aucun appareil Matrix actif enregistré.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
            {data.matrix_devices.map((device) => (
              <div
                key={device.device_id}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div className="text-sm">
                  <p className="font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                    {device.display_name || 'Appareil Matrix'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#5A645F] tabular-nums dark:text-[#9BA39E]">
                    ID : <span className="font-mono">{device.device_id}</span> · Dernière activité :{' '}
                    {formatDate(device.last_seen_ts)} · Vérification E2EE gérée localement sur
                    l’appareil
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeMatrixDevice(device.device_id)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C] dark:hover:bg-[#2A1819]"
                >
                  <Trash2 className="h-4 w-4" />
                  Révoquer
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {onboardingOpen && <EncryptionOnboardingModal onClose={() => setOnboardingOpen(false)} />}
      <VerificationModal />
    </div>
  );
}
