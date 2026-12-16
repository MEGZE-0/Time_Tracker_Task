import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { mobileApi, setMobileUnauthorizedHandler } from '../lib/api';
import { clearAccessToken, getAccessToken, isJwtExpired, saveAccessToken } from '../lib/storage';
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
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    token: null,
    user: null,
    restoring: true,
  });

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
        if (!stored || isJwtExpired(stored)) {
          await clearAccessToken();
          if (active) setState({ token: null, user: null, restoring: false });
          return;
        }
        const { user } = await mobileApi.me(stored);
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
    await saveAccessToken(res.accessToken);
    setState({ token: res.accessToken, user: res.user, restoring: false });
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await mobileApi.register(name, email, password);
    if (res.accessToken) {
      await saveAccessToken(res.accessToken);
      setState({ token: res.accessToken, user: res.user, restoring: false });
      return { needsConfirmation: false };
    }
    return { needsConfirmation: true };
  }, []);

  const refreshUser = useCallback(async () => {
    if (!state.token) return;
    const { user } = await mobileApi.me(state.token);
    setState((prev) => ({ ...prev, user }));
  }, [state.token]);

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
