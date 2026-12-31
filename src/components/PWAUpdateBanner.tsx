import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export function PWAUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Periodically check for PWA updates without forcing reloads.
      window.setInterval(() => {
        if (navigator.onLine) {
          void registration.update();
        }
      }, 60 * 60 * 1000);
    },
  });

  if (!needRefresh) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-[#1F4E46]/25 bg-white px-4 py-3 text-sm text-[#1C2420] shadow-lg md:bottom-6 dark:border-[#5CA495]/30 dark:bg-[#1A1D1B] dark:text-[#F1F3F0]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <RefreshCw className="h-4 w-4 shrink-0 text-[#1F4E46] dark:text-[#6DB3A5]" aria-hidden="true" />
        <span className="truncate font-medium">Nouvelle version disponible</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => void updateServiceWorker(true)}
          className="min-h-[34px] rounded-lg bg-[#1F4E46] px-3 text-xs font-medium text-[#F7F7F5] hover:bg-[#183D37] dark:bg-[#5CA495] dark:text-[#121413]"
        >
          Actualiser
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Plus tard"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A645F] hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
