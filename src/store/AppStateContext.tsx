import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import { lienorApi } from '../services/apiClient.ts';
import type { BackendCheckState } from '../types/api.ts';

interface AppStateContextValue {
  backendCheck: BackendCheckState;
  runBackendCheck: () => Promise<void>;
}

const initialBackendCheck: BackendCheckState = {
  status: 'unknown',
  lastCheckedAt: null,
  data: null,
  errorMessage: null,
  isChecking: false,
};

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [backendCheck, setBackendCheck] = useState<BackendCheckState>(initialBackendCheck);

  const runBackendCheck = useCallback(async () => {
    setBackendCheck((prev) => ({ ...prev, isChecking: true, errorMessage: null }));
    try {
      const data = await lienorApi.getReadiness();
      setBackendCheck({
        status: data.status === 'ok' ? 'ok' : 'degraded',
        lastCheckedAt: new Date().toISOString(),
        data,
        errorMessage: null,
        isChecking: false,
      });
    } catch (error) {
      setBackendCheck({
        status: 'unreachable',
        lastCheckedAt: new Date().toISOString(),
        data: null,
        errorMessage: getUserFriendlyMessage(error),
        isChecking: false,
      });
    }
  }, []);

  const value = useMemo(
    () => ({
      backendCheck,
      runBackendCheck,
    }),
    [backendCheck, runBackendCheck],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const context = useContext(AppStateContext);
  if (!context) {
    throw new Error('useAppState doit être utilisé à l’intérieur de AppStateProvider.');
  }
  return context;
}
