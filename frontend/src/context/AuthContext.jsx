import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setAccessToken, setOnUnauthorized } from '../lib/api';
import { clearQueryCache } from '../lib/queryCache';

const AuthContext = createContext(null);
const SESSION_HINT_KEY = 'campuspass_has_session';

function hasSessionHint() {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function setSessionHint(active) {
  try {
    if (active) {
      window.localStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

// Module-level promise deduplicates /auth/refresh across React 18 StrictMode double-mounts
// so a single cookie rotation never triggers TOKEN_REUSE_DETECTED.
let initialRefreshPromise = null;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [initializing, setInitializing] = useState(() => hasSessionHint());

  const clearAuth = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setSessionId(null);
    setSessionHint(false);
    clearQueryCache();
  }, []);

  useEffect(() => {
    setOnUnauthorized(clearAuth);
    let mounted = true;
    const hadHint = hasSessionHint();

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
          setSessionHint(true);
        }
      } catch {
        if (mounted && hadHint) clearAuth();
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
    setSessionHint(true);
    return payload.user;
  }, []);

  const loginWithGoogle = useCallback(async ({ credential, portalRole }) => {
    const res = await api.post(
      '/auth/google',
      {
        credential,
        ...(portalRole ? { portalRole } : {}),
      },
      { _skipRefresh: true }
    );
    const payload = res.data?.data;
    clearQueryCache();
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    setSessionId(payload.sessionId || null);
    setSessionHint(true);
    return payload.user;
  }, []);

  const exchangeGoogleCode = useCallback(async ({ code, portalRole }) => {
    const res = await api.post(
      '/auth/google-exchange',
      {
        code,
        ...(portalRole ? { portalRole } : {}),
      },
      { _skipRefresh: true }
    );
    const payload = res.data?.data;
    clearQueryCache();
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    setSessionId(payload.sessionId || null);
    setSessionHint(true);
    return payload.user;
  }, []);

  const registerStudent = useCallback(async (values) => {
    const res = await api.post('/auth/register', values, { _skipRefresh: true });
    const payload = res.data?.data;
    clearQueryCache();
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    setSessionId(payload.sessionId || null);
    setSessionHint(true);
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
      loginWithGoogle,
      exchangeGoogleCode,
      registerStudent,
      logout,
      reloadProfile,
    }),
    [user, sessionId, initializing, login, loginWithGoogle, exchangeGoogleCode, registerStudent, logout, reloadProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
