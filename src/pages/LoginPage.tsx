import { AlertCircle, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import { lienorApi } from '../services/apiClient.ts';
import { useAuth } from '../store/AuthContext.tsx';

function detectDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone (Safari/PWA)';
  if (/iPad/i.test(ua)) return 'iPad (Safari/PWA)';
  if (/Android/i.test(ua)) return 'Android (Navigateur/PWA)';
  if (/Macintosh/i.test(ua)) return 'Mac (Navigateur)';
  if (/Windows/i.test(ua)) return 'PC Windows (Navigateur)';
  if (/Linux/i.test(ua)) return 'Linux (Navigateur)';
  return 'Navigateur web';
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setSession } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const redirectTo =
    typeof (location.state as { from?: unknown } | null)?.from === 'string'
      ? (location.state as { from: string }).from
      : '/profil';

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmed = username.trim().toLowerCase();
    if (!trimmed || !password) {
      setErrorMessage('Veuillez renseigner votre identifiant et votre mot de passe.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await lienorApi.login({
        username: trimmed,
        password,
        device_name: detectDeviceName(),
      });
      setPassword('');
      if (response.mfa_required && response.challenge_token) {
        setChallengeToken(response.challenge_token);
        return;
      }
      setSession(response);
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setErrorMessage(getUserFriendlyMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMfaSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!challengeToken) return;
    setErrorMessage(null);

    if (!mfaCode.trim()) {
      setErrorMessage('Veuillez saisir votre code de vérification ou un code de secours.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await lienorApi.verifyMfa({
        challenge_token: challengeToken,
        code: mfaCode.trim(),
        device_name: detectDeviceName(),
      });
      setSession(response);
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setErrorMessage(getUserFriendlyMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-12 sm:px-6 sm:py-20 lg:px-8">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E5E0] bg-white p-6 sm:p-8 dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            {challengeToken ? 'Vérification' : 'Connexion'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5A645F] dark:text-[#9BA39E]">
            {challengeToken
              ? 'Saisissez le code à 6 chiffres de votre application d’authentification ou un code de secours à usage unique.'
              : 'Accès réservé aux membres du foyer disposant d’un compte créé sur invitation.'}
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-3 rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3.5 text-sm leading-relaxed text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{errorMessage}</p>
          </div>
        )}

        {!challengeToken ? (
          <form onSubmit={(e) => void handleLoginSubmit(e)} noValidate className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="login-username"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Identifiant
              </label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ex. alice"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm text-[#1C2420] placeholder:text-[#86908B] transition-colors focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0] dark:placeholder:text-[#6B7470] dark:focus:border-[#5CA495]"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Mot de passe
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white py-2.5 pl-3.5 pr-12 text-sm text-[#1C2420] transition-colors focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0] dark:focus:border-[#5CA495]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                  }
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#5A645F] hover:text-[#1C2420] dark:text-[#9BA39E] dark:hover:text-[#F1F3F0]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-[#1F4E46] px-4 py-2.5 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413] dark:hover:bg-[#72B7A8]"
            >
              {isSubmitting ? 'Connexion en cours…' : 'Se connecter'}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleMfaSubmit(e)} noValidate className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="mfa-code"
                className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
              >
                Code à usage unique ou code de secours
              </label>
              <div className="relative mt-1.5">
                <KeyRound
                  className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#5A645F] dark:text-[#9BA39E]"
                  aria-hidden="true"
                />
                <input
                  id="mfa-code"
                  type="text"
                  autoComplete="one-time-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456 ou ABCD-EFGH"
                  className="block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white py-2.5 pl-10 pr-3.5 font-mono text-sm tracking-wider text-[#1C2420] transition-colors focus:border-[#1F4E46] focus:outline-none dark:border-[#343A36] dark:bg-[#141715] dark:text-[#F1F3F0]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-[#1F4E46] px-4 py-2.5 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              {isSubmitting ? 'Vérification…' : 'Valider le code'}
            </button>

            <button
              type="button"
              onClick={() => {
                setChallengeToken(null);
                setMfaCode('');
                setErrorMessage(null);
              }}
              className="inline-flex min-h-[40px] w-full items-center justify-center text-sm text-[#5A645F] underline underline-offset-4 hover:text-[#1C2420] dark:text-[#9BA39E] dark:hover:text-[#F1F3F0]"
            >
              Revenir à la connexion
            </button>
          </form>
        )}

        <div className="mt-6 space-y-2 border-t border-[#E2E5E0] pt-5 text-center text-sm text-[#5A645F] dark:border-[#262A27] dark:text-[#9BA39E]">
          <p>
            Vous avez reçu un lien d’invitation ?{' '}
            <Link
              to="/inscription"
              className="font-medium text-[#1F4E46] underline underline-offset-4 dark:text-[#6DB3A5]"
            >
              Créer mon compte
            </Link>
          </p>
          <p>
            Mot de passe oublié ?{' '}
            <Link
              to="/reinitialisation"
              className="underline underline-offset-4 hover:text-[#1C2420] dark:hover:text-[#F1F3F0]"
            >
              Utiliser un lien de réinitialisation
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
