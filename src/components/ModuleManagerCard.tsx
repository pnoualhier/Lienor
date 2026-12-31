import { Boxes, Lock } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../store/AuthContext.tsx';
import { useModules } from '../store/ModulesContext.tsx';

export function ModuleManagerCard() {
  const { hasPermission } = useAuth();
  const { modules, toggleModule } = useModules();
  const canToggle = hasPermission('permissions:update');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleToggle = async (id: string, next: boolean) => {
    setBusyId(id);
    setMessage(null);
    try {
      await toggleModule(id, next);
      setMessage(`État du module mis à jour (${next ? 'activé' : 'désactivé'}).`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Impossible de modifier ce module.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <Boxes className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" aria-hidden="true" />
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
            Registre des modules
          </h2>
          <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">
            Un module désactivé est immédiatement masqué de la navigation et bloqué côté API.
          </p>
        </div>
      </div>

      {message && (
        <p role="status" className="text-xs font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
          {message}
        </p>
      )}

      <div className="divide-y divide-[#E2E5E0] overflow-hidden rounded-xl border border-[#E2E5E0] bg-white dark:divide-[#262A27] dark:border-[#2A2F2C] dark:bg-[#1A1D1B]">
        {modules.map((mod) => (
          <div
            key={mod.id}
            className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
                  {mod.name}
                </p>
                <span className="font-mono text-[11px] text-[#5A645F] dark:text-[#9BA39E]">
                  v{mod.version}
                </span>
                {mod.status === 'core' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Socle
                  </span>
                )}
                {mod.status === 'planned' && (
                  <span className="text-[11px] font-medium text-[#5A645F] dark:text-[#9BA39E]">
                    En conception
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">{mod.description}</p>
              <p className="text-[11px] text-[#4F5954] dark:text-[#A8B0AB]">
                Confidentialité : {mod.e2ee_note}
                {mod.dependencies.length > 0 && ` · Dépendances : ${mod.dependencies.join(', ')}`}
              </p>
            </div>

            <div className="shrink-0">
              {mod.status === 'active' && canToggle ? (
                <button
                  type="button"
                  disabled={busyId === mod.id}
                  onClick={() => void handleToggle(mod.id, !mod.enabled)}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    mod.enabled
                      ? 'border border-[#D4D9D2] bg-white text-[#1C2420] hover:bg-[#EFEFED] dark:border-[#303532] dark:bg-[#141715] dark:text-[#F1F3F0]'
                      : 'bg-[#1F4E46] text-[#F7F7F5] hover:bg-[#183D37] dark:bg-[#5CA495] dark:text-[#121413]'
                  }`}
                >
                  {mod.enabled ? 'Désactiver' : 'Activer'}
                </button>
              ) : (
                <span className="text-xs font-medium text-[#5A645F] dark:text-[#9BA39E]">
                  {mod.enabled ? 'Actif' : 'Inactif'}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
