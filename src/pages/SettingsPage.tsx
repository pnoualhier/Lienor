import { Monitor, Moon, RefreshCw, Sun } from 'lucide-react';
import { NotificationPreferencesCard } from '../components/NotificationPreferencesCard.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { env } from '../config/env.ts';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { useTheme } from '../hooks/useTheme.ts';
import { useAppState } from '../store/AppStateContext.tsx';
import type { ThemePreference } from '../types/api.ts';

const themeOptions: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Système', icon: Monitor },
  { value: 'light', label: 'Clair', icon: Sun },
  { value: 'dark', label: 'Sombre', icon: Moon },
];

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const { backendCheck, runBackendCheck } = useAppState();

  const statusLabel = () => {
    switch (backendCheck.status) {
      case 'ok':
        return 'Opérationnel';
      case 'degraded':
        return 'Dégradé (dépendance indisponible)';
      case 'unreachable':
        return 'Injoignable';
      default:
        return 'Non vérifié';
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div>
        <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Préférences</p>
        <h1 className="mt-2 font-display text-[clamp(2rem,3.5vw,2.75rem)] leading-tight font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Paramètres
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
          Gérez l’apparence locale, l’installation de l’application sur cet appareil et la
          vérification de connexion avec votre serveur Lienor.
        </p>
      </div>

      <div className="mt-12 divide-y divide-[#E2E5E0] border-y border-[#E2E5E0] dark:divide-[#262A27] dark:border-[#262A27]">
        {/* Appearance */}
        <section className="grid gap-6 py-8 md:grid-cols-12 md:items-center">
          <div className="md:col-span-5">
            <h2 className="text-base font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
              Apparence
            </h2>
            <p className="mt-1 text-sm text-[#5A645F] dark:text-[#9BA39E]">
              Choisissez un thème clair, sombre ou aligné sur votre appareil.
            </p>
          </div>
          <div className="md:col-span-7 md:flex md:justify-end">
            <div
              role="group"
              aria-label="Sélection du thème"
              className="inline-flex w-full items-center gap-1 rounded-xl bg-[#EFEFED] p-1 sm:w-auto dark:bg-[#1E2220]"
            >
              {themeOptions.map((option) => {
                const Icon = option.icon;
                const active = theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setTheme(option.value)}
                    aria-pressed={active}
                    className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 sm:flex-initial ${
                      active
                        ? 'bg-white text-[#1C2420] shadow-xs dark:bg-[#2C322F] dark:text-[#F1F3F0]'
                        : 'text-[#5A645F] hover:text-[#1C2420] dark:text-[#9BA39E] dark:hover:text-[#F1F3F0]'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* PWA install */}
        <section className="grid gap-6 py-8 md:grid-cols-12 md:items-center">
          <div className="md:col-span-5">
            <h2 className="text-base font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
              Application installable
            </h2>
            <p className="mt-1 text-sm text-[#5A645F] dark:text-[#9BA39E]">
              Ajoutez Lienor à votre écran d’accueil pour un accès rapide en plein écran.
            </p>
          </div>
          <div className="md:col-span-7 md:flex md:justify-end">
            <PWAInstallButton variant="subtle" />
          </div>
        </section>

        {/* Notifications & Web Push */}
        <NotificationPreferencesCard />

        {/* Environment info (non-sensitive only) */}
        <section className="grid gap-6 py-8 md:grid-cols-12">
          <div className="md:col-span-5">
            <h2 className="text-base font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
              Environnement client
            </h2>
            <p className="mt-1 text-sm text-[#5A645F] dark:text-[#9BA39E]">
              Paramètres publics actifs sur cet appareil.
            </p>
          </div>
          <dl className="grid gap-4 text-sm md:col-span-7 sm:grid-cols-2">
            <div>
              <dt className="text-[#5A645F] dark:text-[#9BA39E]">Version interface</dt>
              <dd className="mt-1 font-mono tabular-nums text-[#1C2420] dark:text-[#F1F3F0]">
                {env.appVersion}
              </dd>
            </div>
            <div>
              <dt className="text-[#5A645F] dark:text-[#9BA39E]">Connectivité réseau</dt>
              <dd className="mt-1 text-[#1C2420] dark:text-[#F1F3F0]">
                {isOnline ? 'En ligne' : 'Hors ligne'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[#5A645F] dark:text-[#9BA39E]">Origine API</dt>
              <dd className="mt-1 font-mono text-xs break-all text-[#1C2420] dark:text-[#F1F3F0]">
                {env.apiBaseUrl || 'Même origine (/api/v1)'}
              </dd>
            </div>
          </dl>
        </section>

        {/* Real backend connectivity check */}
        <section className="grid gap-6 py-8 md:grid-cols-12">
          <div className="md:col-span-5">
            <h2 className="text-base font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
              Connexion au serveur
            </h2>
            <p className="mt-1 text-sm text-[#5A645F] dark:text-[#9BA39E]">
              Interroge réellement l’endpoint <span className="font-mono text-xs">/api/v1/health</span>.
            </p>
          </div>
          <div className="space-y-4 md:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-sm">
                <span className="text-[#5A645F] dark:text-[#9BA39E]">Résultat : </span>
                <span className="font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                  {statusLabel()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void runBackendCheck()}
                disabled={backendCheck.isChecking}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-4 py-2 text-sm font-medium text-[#1C2420] transition-colors hover:bg-[#EFEFED] disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]"
              >
                <RefreshCw
                  className={`h-4 w-4 ${backendCheck.isChecking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {backendCheck.isChecking ? 'Vérification…' : 'Tester la connexion'}
              </button>
            </div>

            {backendCheck.errorMessage && (
              <p className="text-sm text-[#9E2A2B] dark:text-[#F29C9C]">
                {backendCheck.errorMessage}
              </p>
            )}

            {backendCheck.data && (
              <dl className="grid gap-3 border-t border-[#E2E5E0] pt-4 text-sm sm:grid-cols-2 dark:border-[#262A27]">
                <div>
                  <dt className="text-[#5A645F] dark:text-[#9BA39E]">Base applicative</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[#1C2420] dark:text-[#F1F3F0]">
                    {backendCheck.data.checks.database.status === 'ok' ? 'Connectée' : 'Erreur'}
                    {backendCheck.data.checks.database.latency_ms !== null
                      ? ` · ${backendCheck.data.checks.database.latency_ms} ms`
                      : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5A645F] dark:text-[#9BA39E]">Serveur Matrix</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[#1C2420] dark:text-[#F1F3F0]">
                    {backendCheck.data.checks.matrix.status === 'ok'
                      ? 'Joignable'
                      : backendCheck.data.checks.matrix.status === 'unconfigured'
                        ? 'Non configuré'
                        : 'Erreur'}
                    {backendCheck.data.checks.matrix.latency_ms !== null
                      ? ` · ${backendCheck.data.checks.matrix.latency_ms} ms`
                      : ''}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
