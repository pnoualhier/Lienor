import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { env } from '../config/env.ts';
import { DEFAULT_MODULE_CATALOG, type ModuleDescriptor } from '../modules/registry.ts';
import { useAuth } from './AuthContext.tsx';

interface ModulesContextValue {
  modules: ModuleDescriptor[];
  loading: boolean;
  error: string | null;
  refreshModules: () => Promise<void>;
  isModuleEnabled: (moduleId: string) => boolean;
  toggleModule: (moduleId: string, enabled: boolean) => Promise<void>;
}

const ModulesContext = createContext<ModulesContextValue | null>(null);

function modulesApiUrl(path = ''): string {
  const base = env.apiBaseUrl ? env.apiBaseUrl.replace(/\/$/, '') : '';
  return `${base}/api/v1/modules${path}`;
}

function failClosedCatalog(): ModuleDescriptor[] {
  return DEFAULT_MODULE_CATALOG.map((module) => ({
    ...module,
    enabled: module.status === 'core' ? module.enabled : false,
  }));
}

export function ModulesProvider({ children }: { children: ReactNode }) {
  const { accessToken } = useAuth();
  const [modules, setModules] = useState<ModuleDescriptor[]>(failClosedCatalog);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshModules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(modulesApiUrl());
      if (!response.ok) {
        throw new Error(`Catalogue serveur indisponible (${response.status})`);
      }
      const data = (await response.json()) as ModuleDescriptor[];
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('Catalogue serveur vide ou invalide');
      }
      setModules(data);
    } catch {
      // Do not leave optional modules enabled when the backend cannot confirm their state.
      setModules(failClosedCatalog());
      setError('État des modules non confirmé par le serveur.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshModules();
  }, [refreshModules]);

  const isModuleEnabled = useCallback(
    (moduleId: string) => {
      const mod = modules.find((m) => m.id === moduleId);
      if (!mod) return false;
      if (mod.status === 'planned') return false;
      if (mod.status === 'core') return true;
      return mod.enabled;
    },
    [modules],
  );

  const toggleModule = useCallback(
    async (moduleId: string, enabled: boolean) => {
      if (!accessToken) {
        throw new Error('Connexion requise pour modifier les modules.');
      }
      const response = await fetch(modulesApiUrl(`/${encodeURIComponent(moduleId)}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ enabled }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
          detail?: string;
        } | null;
        throw new Error(body?.error?.message ?? body?.detail ?? `Erreur serveur (${response.status})`);
      }
      await refreshModules();
    },
    [accessToken, refreshModules],
  );

  const value = useMemo(
    () => ({
      modules,
      loading,
      error,
      refreshModules,
      isModuleEnabled,
      toggleModule,
    }),
    [modules, loading, error, refreshModules, isModuleEnabled, toggleModule],
  );

  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
}

export function useModules(): ModulesContextValue {
  const ctx = useContext(ModulesContext);
  if (!ctx) {
    throw new Error('useModules doit être utilisé à l’intérieur de ModulesProvider.');
  }
  return ctx;
}
