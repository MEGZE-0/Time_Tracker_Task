import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setUnauthorizedHandler } from '../lib/api';
import type { Profile } from '../types/api';

interface AuthState {
  token: string | null;
  user: Profile | null;
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const TOKEN_KEY = 'tt_admin_token';
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => ({
    token: localStorage.getItem(TOKEN_KEY),
    user: null,
    loading: Boolean(localStorage.getItem(TOKEN_KEY)),
  }));

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setState({ token: null, user: null, loading: false });
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
  }, [logout]);

  useEffect(() => {
    const storedToken = state.token;
    if (!storedToken || state.user) {
      return;
    }

    let cancelled = false;
    api
      .me(storedToken)
      .then(({ user }) => {
        if (cancelled) return;
        if (user.role !== 'admin' && user.role !== 'manager') {
          logout();
          return;
        }
        setState({ token: storedToken, user, loading: false });
      })
      .catch(() => {
        if (!cancelled) logout();
      });

    return () => {
      cancelled = true;
    };
  }, [state.token, state.user, logout]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    if (res.user.role !== 'admin' && res.user.role !== 'manager') {
      localStorage.removeItem(TOKEN_KEY);
      throw new Error('Access denied. Administrator or manager role is required.');
    }
    localStorage.setItem(TOKEN_KEY, res.accessToken);
    setState({ token: res.accessToken, user: res.user, loading: false });
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
