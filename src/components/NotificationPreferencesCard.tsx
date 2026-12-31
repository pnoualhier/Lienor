import { Bell, BellOff, ShieldCheck, Smartphone, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  DEFAULT_NOTIFICATION_PREFS,
  detectPushCapabilities,
  fetchServerNotificationPrefs,
  loadLocalNotificationPrefs,
  saveLocalNotificationPrefs,
  saveServerNotificationPrefs,
  showOpaqueNotificationFallback,
  subscribeDeviceWebPush,
  triggerServerTestPush,
  unsubscribeDeviceWebPush,
  type NotificationPreferences,
} from '../services/notificationsService.ts';
import { useAuth } from '../store/AuthContext.tsx';

export function NotificationPreferencesCard() {
  const { accessToken, isAuthenticated } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences>(() => loadLocalNotificationPrefs());
  const [caps, setCaps] = useState(() => detectPushCapabilities());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setCaps(detectPushCapabilities());
    if (!accessToken) return;
    let cancelled = false;
    fetchServerNotificationPrefs(accessToken)
      .then((serverPrefs) => {
        if (!cancelled) {
          setPrefs(serverPrefs);
          saveLocalNotificationPrefs(serverPrefs);
        }
      })
      .catch(() => {
        // Offline or backend unconfigured: keep local preferences
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const updatePref = async <K extends keyof NotificationPreferences>(
    key: K,
    value: NotificationPreferences[K],
  ) => {
    const next: NotificationPreferences = {
      ...prefs,
      [key]: value,
      include_preview: false,
    };
    setPrefs(next);
    saveLocalNotificationPrefs(next);
    setFeedback(null);

    if (key === 'enabled' && value === false) {
      try {
        await unsubscribeDeviceWebPush(accessToken ?? undefined);
      } catch {
        setFeedback('Abonnement local retiré, mais le serveur n’a pas pu être mis à jour.');
      }
    }

    if (accessToken) {
      try {
        const saved = await saveServerNotificationPrefs(accessToken, next);
        setPrefs(saved);
        saveLocalNotificationPrefs(saved);
      } catch {
        setFeedback('Préférence enregistrée localement (synchronisation serveur en attente).');
      }
    }
  };

  const handleEnablePush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (accessToken) {
        const res = await subscribeDeviceWebPush(accessToken, 'Navigateur PWA Lienor');
        setFeedback(res.detail);
      } else if (caps.notificationApiSupported) {
        const perm = await Notification.requestPermission();
        setFeedback(
          perm === 'granted'
            ? 'Autorisation locale accordée. Connectez-vous pour associer les alertes push serveur.'
            : 'Autorisation refusée dans le navigateur.',
        );
      } else {
        setFeedback('Notifications système indisponibles : le repli intégré à l’application reste actif.');
      }
      setCaps(detectPushCapabilities());
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Activation impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (accessToken) {
        const res = await triggerServerTestPush(accessToken);
        if (res.sent > 0) {
          setFeedback(res.detail);
          return;
        }
        const localOk = showOpaqueNotificationFallback('test', '/parametres');
        setFeedback(
          localOk
            ? `Test local affiché (${res.detail})`
            : res.detail,
        );
      } else {
        const localOk = showOpaqueNotificationFallback('test', '/parametres');
        setFeedback(
          localOk
            ? 'Notification opaque de test affichée localement.'
            : 'Activez d’abord l’autorisation de notification dans le navigateur.',
        );
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Échec du test.');
    } finally {
      setBusy(false);
    }
  };

  const toggleRows: Array<{
    key: keyof Pick<
      NotificationPreferences,
      | 'direct_messages'
      | 'group_messages'
      | 'mentions_only'
      | 'invitations'
      | 'calls_if_supported'
      | 'silent_mode'
    >;
    label: string;
    description: string;
  }> = [
    {
      key: 'direct_messages',
      label: 'Nouveaux messages privés',
      description: 'Alerte opaque lorsqu’un proche vous écrit en direct.',
    },
    {
      key: 'group_messages',
      label: 'Messages de groupe',
      description: 'Alerte pour l’activité dans les salons familiaux.',
    },
    {
      key: 'mentions_only',
      label: 'Mentions uniquement',
      description: 'Limite les alertes de groupe aux messages vous mentionnant.',
    },
    {
      key: 'invitations',
      label: 'Invitations de conversation',
      description: 'Prévenir dès qu’un membre vous invite dans un salon.',
    },
    {
      key: 'calls_if_supported',
      label: 'Appels (si supportés)',
      description: 'Préférence réservée aux appels MatrixRTC/WebRTC futurs.',
    },
    {
      key: 'silent_mode',
      label: 'Mode silencieux',
      description: 'Afficher les notifications sans son ni vibration.',
    },
  ];

  return (
    <section className="grid gap-6 py-8 md:grid-cols-12">
      <div className="md:col-span-5">
        <h2 className="text-base font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
          Notifications
        </h2>
        <p className="mt-1 text-sm text-[#5A645F] dark:text-[#9BA39E]">
          Alertes opaques : le contenu des messages privés n’est jamais inclus en clair dans une
          notification push.
        </p>

        <div className="mt-4 space-y-2 rounded-xl border border-[#E2E5E0] bg-[#F7F7F5] p-3.5 text-xs text-[#4F5954] dark:border-[#2A2F2C] dark:bg-[#141715] dark:text-[#A8B0AB]">
          <p className="flex items-center gap-2 font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            Confidentialité garantie par défaut
          </p>
          <p>
            Seul un intitulé générique (« Nouveau message privé ») transite par les relais push.
          </p>
          {caps.iosNeedsInstallForPush && (
            <p className="flex items-start gap-2 border-t border-[#E2E5E0] pt-2 text-[#5C3D0E] dark:border-[#2A2F2C] dark:text-[#F4D9A6]">
              <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Sur Safari iOS, installez d’abord Lienor sur l’écran d’accueil (iOS 16.4+) pour
                activer les notifications push.
              </span>
            </p>
          )}
          {!caps.pushManagerSupported && !caps.isIOS && (
            <p className="border-t border-[#E2E5E0] pt-2 text-[#5A645F] dark:border-[#2A2F2C] dark:text-[#9BA39E]">
              Web Push indisponible dans ce navigateur. Les indicateurs non lus et bannières dans
              l’application servent de repli automatique.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-5 md:col-span-7">
        {/* Master switch & push activation */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E5E0] bg-white p-4 dark:border-[#2A2F2C] dark:bg-[#1A1D1B]">
          <div className="flex items-center gap-3">
            {prefs.enabled ? (
              <Bell className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" aria-hidden="true" />
            ) : (
              <BellOff className="h-5 w-5 text-[#5A645F] dark:text-[#9BA39E]" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                {prefs.enabled ? 'Notifications activées' : 'Notifications désactivées'}
              </p>
              <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">
                Permission navigateur :{' '}
                {caps.permission === 'granted'
                  ? 'accordée'
                  : caps.permission === 'denied'
                    ? 'refusée'
                    : caps.permission === 'default'
                      ? 'non demandée'
                      : 'non supportée'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void updatePref('enabled', !prefs.enabled)}
              className="min-h-[38px] rounded-lg border border-[#D4D9D2] px-3.5 text-xs font-medium text-[#1C2420] hover:bg-[#EFEFED] dark:border-[#303532] dark:text-[#F1F3F0] dark:hover:bg-[#242825]"
            >
              {prefs.enabled ? 'Tout désactiver' : 'Réactiver'}
            </button>
            <button
              type="button"
              disabled={busy || !prefs.enabled}
              onClick={() => void handleEnablePush()}
              className="min-h-[38px] rounded-lg bg-[#1F4E46] px-3.5 text-xs font-medium text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-50 dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Autoriser sur cet appareil
            </button>
          </div>
        </div>

        {/* Individual toggles */}
        <div className="divide-y divide-[#E2E5E0] rounded-xl border border-[#E2E5E0] bg-white dark:divide-[#262A27] dark:border-[#2A2F2C] dark:bg-[#1A1D1B]">
          {toggleRows.map((row) => {
            const checked = Boolean(prefs[row.key]);
            const disabled = !prefs.enabled;
            return (
              <label
                key={row.key}
                className={`flex cursor-pointer items-center justify-between gap-4 px-4 py-3 ${
                  disabled ? 'opacity-50' : ''
                }`}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                    {row.key === 'silent_mode' && <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
                    {row.label}
                  </p>
                  <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">{row.description}</p>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={(e) => void updatePref(row.key, e.target.checked)}
                  className="h-5 w-5 shrink-0 accent-[#1F4E46] dark:accent-[#5CA495]"
                />
              </label>
            );
          })}
        </div>

        {/* Quiet hours */}
        <div className="grid gap-3 rounded-xl border border-[#E2E5E0] bg-white p-4 sm:grid-cols-2 dark:border-[#2A2F2C] dark:bg-[#1A1D1B]">
          <div>
            <label
              htmlFor="quiet-start"
              className="block text-xs font-medium text-[#4F5954] dark:text-[#A8B0AB]"
            >
              Heures calmes — début
            </label>
            <input
              id="quiet-start"
              type="time"
              disabled={!prefs.enabled}
              value={prefs.quiet_hours_start ?? ''}
              onChange={(e) => void updatePref('quiet_hours_start', e.target.value || null)}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label
              htmlFor="quiet-end"
              className="block text-xs font-medium text-[#4F5954] dark:text-[#A8B0AB]"
            >
              Heures calmes — fin
            </label>
            <input
              id="quiet-end"
              type="time"
              disabled={!prefs.enabled}
              value={prefs.quiet_hours_end ?? ''}
              onChange={(e) => void updatePref('quiet_hours_end', e.target.value || null)}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTest()}
            className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-4 text-sm font-medium text-[#1C2420] hover:bg-[#EFEFED] disabled:opacity-50 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]"
          >
            Tester une notification opaque
          </button>
          <button
            type="button"
            onClick={() => {
              setPrefs(DEFAULT_NOTIFICATION_PREFS);
              saveLocalNotificationPrefs(DEFAULT_NOTIFICATION_PREFS);
              if (isAuthenticated && accessToken) {
                void saveServerNotificationPrefs(accessToken, DEFAULT_NOTIFICATION_PREFS);
              }
              setFeedback('Préférences réinitialisées par défaut.');
            }}
            className="text-xs font-medium text-[#5A645F] underline-offset-4 hover:underline dark:text-[#9BA39E]"
          >
            Réinitialiser
          </button>
        </div>

        {feedback && (
          <p role="status" className="text-xs text-[#1F4E46] dark:text-[#6DB3A5]">
            {feedback}
          </p>
        )}
      </div>
    </section>
  );
}
