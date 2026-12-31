import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import { lienorApi } from '../services/apiClient.ts';
import { useAuth } from '../store/AuthContext.tsx';
import type { InvitationValidateResponse } from '../types/api.ts';

function readHashToken(): string {
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  return params.get('token')?.trim() ?? '';
}

const roleLabels: Record<string, string> = {
  admin: 'Administrateur',
  member: 'Membre',
  guest: 'Invité',
};

export function RegisterPage() {
  const navigate = useNavigate();
  const { setSession } = useAuth();

  const [token, setToken] = useState<string>(() => readHashToken());
  const [validated, setValidated] = useState<InvitationValidateResponse | null>(null);
  const [isValidating, setIsValidating] = useState(false);

  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const validateToken = async (rawToken: string) => {
    setErrorMessage(null);
    setValidated(null);
    if (!rawToken.trim()) {
      setErrorMessage('Un lien ou jeton d’invitation valide est obligatoire pour créer un compte.');
      return;
    }
    setIsValidating(true);
    try {
      const result = await lienorApi.validateInvitation(rawToken.trim());
      setValidated(result);
    } catch (error) {
      setErrorMessage(getUserFriendlyMessage(error));
    } finally {
      setIsValidating(false);
    }
  };

  useEffect(() => {
    const initial = readHashToken();
    if (initial) {
      void validateToken(initial);
    }
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!token.trim()) {
      setErrorMessage('Jeton d’invitation requis.');
      return;
    }
    if (password.length < 12) {
      setErrorMessage('Le mot de passe doit contenir au moins 12 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await lienorApi.registerByInvitation({
        invitation_token: token.trim(),
        username: username.trim().toLowerCase(),
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        password,
        device_name: 'Inscription web',
      });
      // Strip invitation token from URL hash after consumption
      window.history.replaceState(null, '', window.location.pathname);
      setSession(response);
      navigate('/profil', { replace: true });
    } catch (error) {
      setErrorMessage(getUserFriendlyMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div className="w-full max-w-lg rounded-2xl border border-[#E2E5E0] bg-white p-6 sm:p-8 dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <h1 className="font-display text-3xl font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Rejoindre Lienor
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5A645F] dark:text-[#9BA39E]">
          L’inscription publique est désactivée. Utilisez le lien personnel transmis par un
          administrateur familial.
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-3 rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{errorMessage}</p>
          </div>
        )}

        {!validated ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void validateToken(token);
            }}
            className="mt-6 space-y-4"
          >
            <div>
              <label
                htmlFor="invite-token"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Jeton d’invitation
              </label>
              <input
                id="invite-token"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Collez le jeton reçu"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 font-mono text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
              />
            </div>
            <button
              type="submit"
              disabled={isValidating}
              className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-[#1F4E46] px-4 py-2.5 text-sm font-medium text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              {isValidating ? 'Vérification…' : 'Vérifier mon invitation'}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#C6DDD7] bg-[#EFF6F4] p-3.5 text-sm text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Invitation valide pour <strong>{validated.recipient_label}</strong> · Rôle :{' '}
                {roleLabels[validated.intended_role] ?? validated.intended_role}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-first-name"
                  className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
                >
                  Prénom
                </label>
                <input
                  id="reg-first-name"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-last-name"
                  className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
                >
                  Nom
                </label>
                <input
                  id="reg-last-name"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-username"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Identifiant (également utilisé pour votre adresse Matrix)
              </label>
              <input
                id="reg-username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ex. alice.martin"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
              />
            </div>

            <div>
              <label
                htmlFor="reg-password"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Mot de passe (12 caractères minimum)
              </label>
              <div className="relative mt-1.5">
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white py-2.5 pl-3.5 pr-12 text-sm text-[#1C2420] focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Afficher ou masquer le mot de passe"
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#5A645F] dark:text-[#9BA39E]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-confirm-password"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Confirmer le mot de passe
              </label>
              <input
                id="reg-confirm-password"
                type="password"
                required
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
              {isSubmitting ? 'Création du compte…' : 'Créer mon compte familial'}
            </button>
          </form>
        )}

        <p className="mt-6 border-t border-[#E2E5E0] pt-5 text-center text-sm text-[#5A645F] dark:border-[#262A27] dark:text-[#9BA39E]">
          Déjà membre ?{' '}
          <Link
            to="/connexion"
            className="font-medium text-[#1F4E46] underline underline-offset-4 dark:text-[#6DB3A5]"
          >
            Se connecter
          </Link>
        </p>
      </div>
    </div>
  );
}
