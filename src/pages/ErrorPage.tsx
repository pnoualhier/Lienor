import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

interface ErrorPageProps {
  code?: string;
  title?: string;
  description?: string;
  onRetry?: () => void;
}

export function ErrorPage({
  code = '404',
  title = 'Page introuvable',
  description = 'L’adresse demandée n’existe pas ou a été déplacée.',
  onRetry,
}: ErrorPageProps) {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
      <p className="font-mono text-sm tabular-nums text-[#5A645F] dark:text-[#9BA39E]">{code}</p>
      <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-[#1C2420] sm:text-4xl dark:text-[#F1F3F0]">
        {title}
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
        {description}
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#1F4E46] px-5 py-2.5 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] whitespace-nowrap shrink-0 dark:bg-[#5CA495] dark:text-[#121413]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Réessayer
          </button>
        )}
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-5 py-2.5 text-sm font-medium text-[#1C2420] transition-colors hover:bg-[#EFEFED] whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Retour à l’accueil
        </Link>
      </div>
    </div>
  );
}
