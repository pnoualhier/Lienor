import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { clearOfflineCache, saveCachedProfile } from '../matrix/offlineStore.ts';
import { logoutMatrixSession } from '../matrix/matrixManager.ts';
import { clearMatrixSession } from '../matrix/sessionStore.ts';
import { AppError } from '../lib/errors.ts';
import { clearLocalAlbumKeys } from '../services/albumCrypto.ts';
import { lienorApi, setUnauthorizedHandler } from '../services/apiClient.ts';
import { unsubscribeDeviceWebPush } from '../services/notificationsService.ts';
import type { LoginResponse, MemberSummary } from '../types/api.ts';

function persistDisplayProfile(m: MemberSummary): void {
  void saveCachedProfile({
    id: m.id,
    username: m.username,
    displayName: m.display_name,
    firstName: m.first_name,
    lastName: m.last_name,
    role: m.role,
    matrixUserId: m.matrix_user_id,
    bio: m.bio,
    cachedAt: Date.now(),
  });
}

interface AuthContextValue {
  /** Session bearer token held strictly in memory (never written to localStorage/sessionStorage). */
  accessToken: string | null;
  member: MemberSummary | null;
  permissions: string[];
  sessionExpiresAt: string | null;
  isAuthenticated: boolean;
  setSession: (response: LoginResponse) => void;
  setMember: (member: MemberSummary) => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [member, setMemberState] = useState<MemberSummary | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);

  const setSession = useCallback((response: LoginResponse) => {
    if (!response.access_token || !response.member) {
      return;
    }
    setAccessToken(response.access_token);
    setMemberState(response.member);
    setPermissions(response.permissions);
    setSessionExpiresAt(response.expires_at);
    persistDisplayProfile(response.member);
  }, []);

  const setMember = useCallback((nextMember: MemberSummary) => {
    setMemberState(nextMember);
    persistDisplayProfile(nextMember);
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setMemberState(null);
    setPermissions([]);
    setSessionExpiresAt(null);
  }, []);

  const handleUnauthorized = useCallback(async () => {
    clearSession();
    // Do not call lienorApi.logout here: a 401 must not recursively invoke
    // this handler. Matrix cleanup is local and also covers a stored session
    // that has not finished restoring in React.
    const results = await Promise.allSettled([
      logoutMatrixSession({ clearLocalKeys: false }),
      clearLocalAlbumKeys(),
    ]);
    if (results.some((result) => result.status === 'rejected')) {
      console.warn('Certaines données locales n’ont pas pu être purgées après une expiration de session.');
    }
  }, [clearSession]);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  const refreshMe = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    try {
      const me = await lienorApi.me(accessToken);
      setMemberState(me.member);
      setPermissions(me.permissions);
      setSessionExpiresAt(me.session_expires_at);
      persistDisplayProfile(me.member);
    } catch (error) {
      // A network failure must not log the user out; only an expired/revoked session does.
      if (error instanceof AppError && error.status === 401) {
        clearSession();
      }
    }
  }, [accessToken, clearSession]);

  const logout = useCallback(async () => {
    if (accessToken) {
      try {
        await unsubscribeDeviceWebPush(accessToken);
      } catch {
        // Local logout must still proceed if the notification server is unavailable.
      }
      try {
        await lienorApi.logout(accessToken);
      } catch {
        // Always clear local in-memory session even if backend already expired/revoked it.
      }
    }
    const cleanupResults = await Promise.allSettled([
      clearMatrixSession(),
      clearOfflineCache(),
      clearLocalAlbumKeys(),
    ]);
    if (cleanupResults.some((result) => result.status === 'rejected')) {
      // Do not report a successful purge when IndexedDB is still blocked; local session logout continues.
      console.warn('Certaines données locales n’ont pas pu être purgées.');
    }
    clearSession();
  }, [accessToken, clearSession]);

  const hasPermission = useCallback(
    (permission: string) => permissions.includes(permission),
    [permissions],
  );

  const value = useMemo(
    () => ({
      accessToken,
      member,
      permissions,
      sessionExpiresAt,
      isAuthenticated: Boolean(accessToken && member),
      setSession,
      setMember,
      refreshMe,
      logout,
      hasPermission,
    }),
    [
      accessToken,
      member,
      permissions,
      sessionExpiresAt,
      setSession,
      setMember,
      refreshMe,
      logout,
      hasPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit être utilisé à l’intérieur de AuthProvider.');
  }
  return ctx;
}
