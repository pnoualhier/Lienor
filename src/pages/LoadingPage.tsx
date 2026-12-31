interface LoadingPageProps {
  message?: string;
}

export function LoadingPage({ message = 'Chargement de Lienor…' }: LoadingPageProps) {
  return (
    <div
      className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-16 text-center"
      role="status"
      aria-live="polite"
    >
      <div
        className="h-9 w-9 animate-spin rounded-full border-2 border-[#D4D9D2] border-t-[#1F4E46] dark:border-[#303532] dark:border-t-[#5CA495]"
        aria-hidden="true"
      />
      <p className="mt-5 font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
        {message}
      </p>
      <p className="mt-2 max-w-sm text-sm text-[#5A645F] dark:text-[#9BA39E]">
        Préparation de l’interface locale.
      </p>
    </div>
  );
}
