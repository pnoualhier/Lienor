import { PowerOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useModules } from '../store/ModulesContext.tsx';

export function ModuleGuard({
  moduleId,
  children,
}: {
  moduleId: string;
  children: ReactNode;
}) {
  const { modules, isModuleEnabled } = useModules();
  const descriptor = modules.find((m) => m.id === moduleId);

  if (!isModuleEnabled(moduleId)) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <PowerOff className="mx-auto h-9 w-9 text-[#5A645F] dark:text-[#9BA39E]" aria-hidden="true" />
        <h1 className="mt-4 font-display text-3xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
          Module désactivé
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5A645F] dark:text-[#9BA39E]">
          {descriptor
            ? `Le module « ${descriptor.name} » n’est pas activé sur cet espace familial.`
            : 'Ce module n’est pas disponible.'}
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-[42px] items-center justify-center rounded-lg bg-[#1F4E46] px-5 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
        >
          Retour à l’accueil
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}
