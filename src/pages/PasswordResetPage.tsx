import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import { lienorApi } from '../services/apiClient.ts';

function readHashToken(): string {
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  return params.get('token')?.trim() ?? '';
}

export function PasswordResetPage() {
  const [token, setToken] = useState(() => readHashToken());
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!token.trim()) {
      setErrorMessage('Le jeton de réinitialisation est obligatoire.');
      return;
    }
    if (newPassword.length < 12) {
      setErrorMessage('Le nouveau mot de passe doit contenir au moins 12 caractères.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await lienorApi.consumePasswordReset({
        reset_token: token.trim(),
        new_password: newPassword,
      });
      window.history.replaceState(null, '', window.location.pathname);
      setNewPassword('');
      setConfirmPassword('');
      setToken('');
      setSuccessMessage(res.message);
    } catch (error) {
      setErrorMessage(getUserFriendlyMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-12 sm:px-6 sm:py-20 lg:px-8">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E5E0] bg-white p-6 sm:p-8 dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <h1 className="font-display text-3xl font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Réinitialisation
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5A645F] dark:text-[#9BA39E]">
          Utilisez le lien à usage unique fourni par l’administrateur familial pour définir un
          nouveau mot de passe.
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-3 rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{errorMessage}</p>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mt-5 flex items-start gap-3 rounded-xl border border-[#C6DDD7] bg-[#EFF6F4] p-3.5 text-sm text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{successMessage}</p>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="reset-token"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Jeton de réinitialisation
            </label>
            <input
              id="reset-token"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 font-mono text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
            />
          </div>
          <div>
            <label
              htmlFor="reset-new-password"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Nouveau mot de passe (12 caractères min.)
            </label>
            <input
              id="reset-new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
            />
          </div>
          <div>
            <label
              htmlFor="reset-confirm-password"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Confirmer le nouveau mot de passe
            </label>
            <input
              id="reset-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-[#1F4E46] px-4 py-2.5 text-sm font-medium text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
          >
            {isSubmitting ? 'Mise à jour…' : 'Enregistrer le mot de passe'}
          </button>
        </form>

        <p className="mt-6 border-t border-[#E2E5E0] pt-5 text-center text-sm text-[#5A645F] dark:border-[#262A27] dark:text-[#9BA39E]">
          <Link to="/connexion" className="underline underline-offset-4">
            Retour à la connexion
          </Link>
        </p>
      </div>
    </div>
  );
}
