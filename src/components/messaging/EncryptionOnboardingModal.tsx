import { AlertTriangle, Check, Copy, Download, KeyRound, ShieldCheck, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  deriveKeyBackupPhase,
  keyBackupErrorMessage,
  keyBackupPhaseLabel,
} from '../../matrix/keyBackupState.ts';
import {
  restoreKeysWithRecoveryKey,
  setupE2EEBackupAndCrossSigning,
} from '../../matrix/matrixManager.ts';
import { useMatrix } from '../../store/MatrixContext.tsx';

type Mode = 'menu' | 'setup' | 'restore' | 'reset';

export function EncryptionOnboardingModal({ onClose }: { onClose: () => void }) {
  const { client, keyBackup, refreshKeyBackup, refreshRooms } = useMatrix();
  const [mode, setMode] = useState<Mode>('menu');
  const [password, setPassword] = useState('');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resetCheck1, setResetCheck1] = useState(false);
  const [resetCheck2, setResetCheck2] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const backupPhase = deriveKeyBackupPhase(keyBackup);
  const backupErrorMessage = keyBackupErrorMessage(keyBackup);

  if (!client) return null;

  const handleSetup = async (event: FormEvent<HTMLFormElement>, resetAll = false) => {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await setupE2EEBackupAndCrossSigning(client, {
        password: password || undefined,
        resetAll,
      });
      setGeneratedKey(res.recoveryKey);
      setPassword('');
      await refreshKeyBackup();
      refreshRooms();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Échec de l’initialisation E2EE.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recoveryKeyInput.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await restoreKeysWithRecoveryKey(client, recoveryKeyInput);
      setRecoveryKeyInput('');
      await refreshKeyBackup();
      refreshRooms();
      setFeedback({
        type: 'ok',
        text: `Clés restaurées localement (${res.imported} / ${res.total} sessions déchiffrées).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Clé de récupération invalide ou sauvegarde inaccessible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const copyKey = async () => {
    if (!generatedKey) return;
    try {
      await navigator.clipboard.writeText(generatedKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const downloadKey = () => {
    if (!generatedKey) return;
    const content = [
      'LIENOR — CLÉ DE RÉCUPÉRATION E2EE',
      '==================================',
      'Conservez cette clé en lieu sûr (gestionnaire de mots de passe ou coffre papier).',
      'Elle n’est jamais envoyée au serveur Lienor.',
      '',
      generatedKey,
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lienor-cle-recuperation.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sécurité et récupération des clés E2EE"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E2E5E0] bg-white p-6 shadow-xl dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" aria-hidden="true" />
            <h2 className="font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Clés et sauvegarde chiffrée
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-lg p-1.5 text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-sm text-[#5A645F] dark:text-[#9BA39E]">
          Vos clés privées restent exclusivement dans ce navigateur. La clé de récupération permet
          de retrouver vos messages chiffrés sur un nouvel appareil sans intervention du serveur.
        </p>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mt-4 rounded-xl border p-3 text-sm ${
              feedback.type === 'error'
                ? 'border-[#E0B4B4] bg-[#FDF2F2] text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]'
                : 'border-[#C6DDD7] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {generatedKey ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Voici votre clé de récupération officielle Matrix. Enregistrez-la maintenant :
            </p>
            <p className="text-xs text-[#4F5954] dark:text-[#A8B0AB]">
              Sauvegarde des clés : {keyBackupPhaseLabel(keyBackup)}
              {backupPhase === 'pending'
                ? ' — l’envoi asynchrone doit encore être confirmé.'
                : backupPhase === 'failed' || backupPhase === 'unknown'
                  ? ' — ne fermez pas cette page avant d’avoir vérifié l’état.'
                  : ''}
            </p>
            {backupErrorMessage && (
              <p className="text-xs text-[#9E2A2B] dark:text-[#F29C9C]" role="alert">
                {backupErrorMessage}
              </p>
            )}
            <div className="rounded-xl border border-[#D4B483] bg-[#FFF8EB] p-4 font-mono text-sm break-all text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]">
              {generatedKey}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyKey()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D4D9D2] px-3.5 py-2 text-sm font-medium hover:bg-[#EFEFED] dark:border-[#303532] dark:hover:bg-[#242825]"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copiée' : 'Copier'}
              </button>
              <button
                type="button"
                onClick={downloadKey}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D4D9D2] px-3.5 py-2 text-sm font-medium hover:bg-[#EFEFED] dark:border-[#303532] dark:hover:bg-[#242825]"
              >
                <Download className="h-4 w-4" />
                Télécharger (.txt)
              </button>
            </div>
            <label className="flex items-start gap-2.5 text-sm text-[#1C2420] dark:text-[#F1F3F0]">
              <input
                type="checkbox"
                checked={savedConfirmed}
                onChange={(e) => setSavedConfirmed(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#1F4E46]"
              />
              J’ai conservé ma clé de récupération en lieu sûr.
            </label>
            <button
              type="button"
              disabled={!savedConfirmed}
              onClick={() => {
                setGeneratedKey(null);
                onClose();
              }}
              className="w-full min-h-[44px] rounded-lg bg-[#1F4E46] px-4 py-2.5 text-sm font-medium text-[#F7F7F5] disabled:opacity-50 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Terminer
            </button>
          </div>
        ) : mode === 'menu' ? (
          <div className="mt-5 space-y-3">
            <div className="rounded-xl border border-[#E2E5E0] bg-[#F7F7F5] p-3.5 text-xs text-[#4F5954] dark:border-[#262A27] dark:bg-[#141715] dark:text-[#A8B0AB]">
              <p>Cross-Signing : {keyBackup.crossSigningReady ? 'Actif' : 'Non initialisé'}</p>
              <p className="mt-1">
                Stockage secret (SSSS) : {keyBackup.secretStorageReady ? 'Actif' : 'Non initialisé'}
              </p>
              <p className="mt-1">Sauvegarde des clés : {keyBackupPhaseLabel(keyBackup)}</p>
              {backupErrorMessage && (
                <p className="mt-1 text-[#9E2A2B] dark:text-[#F29C9C]" role="alert">
                  {backupErrorMessage}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMode('setup')}
              className="flex w-full min-h-[46px] items-center justify-between rounded-xl border border-[#D4D9D2] px-4 py-3 text-left text-sm font-medium hover:bg-[#F7F7F5] dark:border-[#303532] dark:hover:bg-[#242825]"
            >
              <span>Activer la sauvegarde et créer une clé de récupération</span>
              <KeyRound className="h-4 w-4 text-[#1F4E46] dark:text-[#6DB3A5]" />
            </button>

            <button
              type="button"
              onClick={() => setMode('restore')}
              className="flex w-full min-h-[46px] items-center justify-between rounded-xl border border-[#D4D9D2] px-4 py-3 text-left text-sm font-medium hover:bg-[#F7F7F5] dark:border-[#303532] dark:hover:bg-[#242825]"
            >
              <span>Restaurer mes clés avec ma clé de récupération</span>
              <ShieldCheck className="h-4 w-4 text-[#1F4E46] dark:text-[#6DB3A5]" />
            </button>

            <button
              type="button"
              onClick={() => setMode('reset')}
              className="flex w-full min-h-[44px] items-center justify-between rounded-xl border border-[#E0B4B4] px-4 py-2.5 text-left text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:border-[#5C2B2C] dark:text-[#F29C9C] dark:hover:bg-[#2A1819]"
            >
              <span>Réinitialiser mon identité cryptographique (dernier recours)</span>
              <AlertTriangle className="h-4 w-4" />
            </button>
          </div>
        ) : mode === 'setup' ? (
          <form onSubmit={(e) => void handleSetup(e, false)} className="mt-5 space-y-4">
            <p className="text-sm text-[#4F5954] dark:text-[#A8B0AB]">
              Votre mot de passe Matrix peut être requis par Synapse pour autoriser le dépôt des
              clés publiques de Cross-Signing.
            </p>
            <input
              type="password"
              placeholder="Mot de passe Matrix (si demandé)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode('menu')}
                className="min-h-[44px] rounded-lg border border-[#D4D9D2] px-4 text-sm font-medium dark:border-[#303532]"
              >
                Retour
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[44px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-[#F7F7F5] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
              >
                {busy ? 'Génération…' : 'Activer et générer la clé'}
              </button>
            </div>
          </form>
        ) : mode === 'restore' ? (
          <form onSubmit={(e) => void handleRestore(e)} className="mt-5 space-y-4">
            <label className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Clé de récupération (traitée localement dans votre navigateur)
              <textarea
                rows={3}
                value={recoveryKeyInput}
                onChange={(e) => setRecoveryKeyInput(e.target.value)}
                placeholder="Ex. EsT9 ..."
                className="mt-1.5 block w-full rounded-lg border border-[#D4D9D2] bg-white p-3 font-mono text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode('menu')}
                className="min-h-[44px] rounded-lg border border-[#D4D9D2] px-4 text-sm font-medium dark:border-[#303532]"
              >
                Retour
              </button>
              <button
                type="submit"
                disabled={busy || !recoveryKeyInput.trim()}
                className="flex-1 min-h-[44px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-[#F7F7F5] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
              >
                {busy ? 'Restauration…' : 'Restaurer les clés'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSetup(e, true)} className="mt-5 space-y-4">
            <div className="rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
              La réinitialisation crée une nouvelle identité Cross-Signing et une nouvelle
              sauvegarde. Les anciens messages dont vous n’avez plus les clés resteront
              définitivement illisibles.
            </div>
            <input
              type="password"
              required
              placeholder="Mot de passe Matrix actuel"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={resetCheck1}
                onChange={(e) => setResetCheck1(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#9E2A2B]"
              />
              Je n’ai plus accès à mes autres appareils vérifiés ni à mon ancienne clé.
            </label>
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={resetCheck2}
                onChange={(e) => setResetCheck2(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#9E2A2B]"
              />
              J’accepte que mes proches voient une alerte de changement de clé.
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode('menu')}
                className="min-h-[44px] rounded-lg border border-[#D4D9D2] px-4 text-sm font-medium dark:border-[#303532]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={busy || !resetCheck1 || !resetCheck2 || !password}
                className="flex-1 min-h-[44px] rounded-lg bg-[#9E2A2B] px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                {busy ? 'Réinitialisation…' : 'Réinitialiser l’identité'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
