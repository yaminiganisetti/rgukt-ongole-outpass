import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setAccessToken, setOnUnauthorized } from '../lib/api';
import { clearQueryCache } from '../lib/queryCache';

const AuthContext = createContext(null);

// Module-level promise deduplicates /auth/refresh across React 18 StrictMode double-mounts
// so a single cookie rotation never triggers TOKEN_REUSE_DETECTED.
let initialRefreshPromise = null;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [initializing, setInitializing] = useState(true);

  const clearAuth = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setSessionId(null);
    clearQueryCache();
  }, []);

  useEffect(() => {
    setOnUnauthorized(clearAuth);
    let mounted = true;
    async function bootstrap() {
      try {
        if (!initialRefreshPromise) {
          initialRefreshPromise = api
            .post('/auth/refresh', {}, { _skipRefresh: true })
            .finally(() => {
              setTimeout(() => {
                initialRefreshPromise = null;
              }, 1000);
            });
        }
        const res = await initialRefreshPromise;
        const payload = res.data?.data;
        if (mounted && payload?.accessToken && payload?.user) {
          setAccessToken(payload.accessToken);
          setUser(payload.user);
          setSessionId(payload.sessionId || null);
        }
      } catch {
        if (mounted) clearAuth();
      } finally {
        if (mounted) setInitializing(false);
      }
    }
    bootstrap();
    return () => {
      mounted = false;
      setOnUnauthorized(null);
    };
  }, [clearAuth]);

  const login = useCallback(async ({ identifier, email, password, portalRole }) => {
    const loginId = (identifier ?? email ?? '').trim();
    const res = await api.post(
      '/auth/login',
      {
        identifier: loginId,
        password,
        ...(portalRole ? { portalRole } : {}),
      },
      { _skipRefresh: true }
    );
    const payload = res.data?.data;
    clearQueryCache();
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    setSessionId(payload.sessionId || null);
    return payload.user;
  }, []);

  const registerStudent = useCallback(async (values) => {
    const res = await api.post('/auth/register', values, { _skipRefresh: true });
    const payload = res.data?.data;
    clearQueryCache();
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    setSessionId(payload.sessionId || null);
    return payload.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', {}, { _skipRefresh: true });
    } catch {
      // Clear local session regardless of network outcome
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const reloadProfile = useCallback(async () => {
    const res = await api.get('/auth/me');
    const payload = res.data?.data;
    if (payload?.user) {
      setUser(payload.user);
      setSessionId(payload.sessionId || null);
    }
    return payload?.user || null;
  }, []);

  const value = useMemo(
    () => ({
      user,
      sessionId,
      initializing,
      isAuthenticated: Boolean(user),
      login,
      registerStudent,
      logout,
      reloadProfile,
    }),
    [user, sessionId, initializing, login, registerStudent, logout, reloadProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
