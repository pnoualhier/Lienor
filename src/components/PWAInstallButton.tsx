import { Download, Share, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'default' | 'subtle';
}

export function PWAInstallButton({ variant = 'default' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="text-sm text-[#5A645F] dark:text-[#9BA39E]">
        Application déjà installée sur cet appareil
      </span>
    );
  }

  const buttonClasses =
    variant === 'default'
      ? 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#1F4E46] px-5 py-2.5 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] whitespace-nowrap shrink-0 dark:bg-[#5CA495] dark:text-[#121413] dark:hover:bg-[#72B7A8]'
      : 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-4 py-2 text-sm font-medium text-[#1C2420] transition-colors hover:bg-[#EFEFED] whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]';

  if (isInstallable) {
    return (
      <button type="button" onClick={() => void install()} className={buttonClasses}>
        <Download className="h-4 w-4" aria-hidden="true" />
        Installer l’application
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowIOSGuide(true)} className={buttonClasses}>
          <Share className="h-4 w-4" aria-hidden="true" />
          Installer sur iPhone / iPad
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#121413]/50 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#E2E5E0] bg-white p-6 shadow-lg dark:border-[#2A2E2B] dark:bg-[#1A1D1B]">
              <div className="flex items-start justify-between gap-4">
                <h2
                  id="ios-install-title"
                  className="font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]"
                >
                  Installer sur iPhone ou iPad
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#5A645F] transition-colors hover:bg-[#EFEFED] dark:text-[#9BA39E] dark:hover:bg-[#242825]"
                  aria-label="Fermer le guide"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[#3E4742] dark:text-[#C5CBC7]">
                <li>1. Ouvrez Lienor dans Safari (pas dans un navigateur intégré).</li>
                <li>
                  2. Touchez le bouton <strong>Partager</strong> dans la barre de navigation.
                </li>
                <li>
                  3. Sélectionnez <strong>Sur l’écran d’accueil</strong> puis confirmez.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#1F4E46] px-4 py-2.5 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <span className="text-sm text-[#5A645F] dark:text-[#9BA39E]">
      Pour installer sur ordinateur ou Android : ouvrez le menu du navigateur puis choisissez «
      Installer Lienor » ou « Ajouter à l’écran d’accueil » (Safari macOS : Fichier → Ajouter au
      Dock).
    </span>
  );
}
