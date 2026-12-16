import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { MobileApiError, mobileApi, setMobileUnauthorizedHandler } from '../lib/api';
import { clearAccessToken, getAccessToken, getCachedProfile, getRefreshToken, isJwtExpired, saveAccessToken, saveOfflineSession } from '../lib/storage';
import type { Profile } from '../types/api';

interface AuthState {
  token: string | null;
  user: Profile | null;
  restoring: boolean;
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  getSyncToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    token: null,
    user: null,
    restoring: true,
  });
  const pendingRefresh = useRef<Promise<string | null> | null>(null);

  const logout = useCallback(async () => {
    await clearAccessToken();
    setState({ token: null, user: null, restoring: false });
  }, []);

  useEffect(() => {
    setMobileUnauthorizedHandler(() => {
      void logout();
    });
  }, [logout]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await getAccessToken();
        const cached = stored ? await getCachedProfile(stored) : null;
        if (!stored || (isJwtExpired(stored) && !cached)) {
          await clearAccessToken();
          if (active) setState({ token: null, user: null, restoring: false });
          return;
        }
        if (cached && isJwtExpired(stored)) {
          if (active) setState({ token: stored, user: cached, restoring: false });
          return;
        }
        const { user } = await mobileApi.me(stored).catch((error: unknown) => {
          if (cached && (!(error instanceof MobileApiError) || error.statusCode >= 500)) return { user: cached };
          throw error;
        });
        await saveOfflineSession(user, await getRefreshToken());
        if (active) setState({ token: stored, user, restoring: false });
      } catch {
        await clearAccessToken();
        if (active) setState({ token: null, user: null, restoring: false });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await mobileApi.login(email, password);
    await saveOfflineSession(res.user, res.refreshToken);
    await saveAccessToken(res.accessToken);
    setState({ token: res.accessToken, user: res.user, restoring: false });
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await mobileApi.register(name, email, password);
    if (res.accessToken) {
      await saveOfflineSession(res.user, res.refreshToken);
      await saveAccessToken(res.accessToken);
      setState({ token: res.accessToken, user: res.user, restoring: false });
      return { needsConfirmation: false };
    }
    return { needsConfirmation: true };
  }, []);

  const refreshUser = useCallback(async () => {
    if (!state.token) return;
    const { user } = await mobileApi.me(state.token);
    await saveOfflineSession(user, await getRefreshToken());
    setState((prev) => ({ ...prev, user }));
  }, [state.token]);

  const getSyncToken = useCallback(async () => {
    if (pendingRefresh.current) return pendingRefresh.current;
    const token = await getAccessToken();
    if (!token || !isJwtExpired(token)) return token;
    if (pendingRefresh.current) return pendingRefresh.current;
    const refresh = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) throw new MobileApiError(401, 'Sign in again to sync saved attendance.');
      const session = await mobileApi.refreshSession(refreshToken);
      if (await getAccessToken() !== token) return null;
      await saveOfflineSession(session.user, session.refreshToken);
      await saveAccessToken(session.accessToken);
      setState({ token: session.accessToken, user: session.user, restoring: false });
      return session.accessToken;
    })();
    pendingRefresh.current = refresh;
    try {
      return await refresh;
    } catch (error) {
      if (error instanceof MobileApiError && error.statusCode === 401 && await getAccessToken() === token) {
        await logout();
      }
      throw error;
    } finally {
      pendingRefresh.current = null;
    }
  }, [logout]);

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout, refreshUser, getSyncToken }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
