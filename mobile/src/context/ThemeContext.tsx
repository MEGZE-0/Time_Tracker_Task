import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { getThemePreference, saveThemePreference } from '../lib/storage';

export interface ThemePalette {
  mode: 'light' | 'dark';
  bg: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  success: string;
  warning: string;
  danger: string;
}

const LIGHT: ThemePalette = {
  mode: 'light',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  border: '#E2E8F0',
  text: '#0F172A',
  muted: '#64748B',
  primary: '#4F46E5',
  success: '#059669',
  warning: '#D97706',
  danger: '#E11D48',
};

const DARK: ThemePalette = {
  mode: 'dark',
  bg: '#020617',
  card: '#0F172A',
  border: '#1E293B',
  text: '#F8FAFC',
  muted: '#94A3B8',
  primary: '#6366F1',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#FB7185',
};

interface ThemeContextValue {
  palette: ThemePalette;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    void getThemePreference().then((saved) => {
      if (saved) setMode(saved);
    });
  }, []);

  const toggleTheme = () => {
    const next = mode === 'light' ? 'dark' : 'light';
    setMode(next);
    void saveThemePreference(next);
  };

  return (
    <ThemeContext.Provider value={{ palette: mode === 'light' ? LIGHT : DARK, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
