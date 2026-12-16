import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Profile } from '../types/api';

const TOKEN_KEY = 'tt_mobile_access_token';
const THEME_KEY = 'tt_mobile_theme';
const REFRESH_KEY = 'tt_mobile_refresh_token';
const PROFILE_KEY = 'tt_mobile_cached_profile';

export async function saveOfflineSession(profile: Profile, refreshToken?: string | null): Promise<void> {
  if (Platform.OS !== 'web') {
    if (refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  }
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export async function getRefreshToken(): Promise<string | null> {
  return Platform.OS === 'web' ? null : SecureStore.getItemAsync(REFRESH_KEY);
}

export async function getCachedProfile(token: string): Promise<Profile | null> {
  const payload = readJwt(token);
  const cached = await AsyncStorage.getItem(PROFILE_KEY);
  if (!cached || !payload?.sub) return null;
  const profile = JSON.parse(cached) as Profile;
  return profile.id === payload.sub ? profile : null;
}

export async function readThroughCache<T>(key: string, load: () => Promise<T>): Promise<{ data: T; cached: boolean }> {
  const cacheKey = `time-tracker:cache:${key}`;
  try {
    const data = await load();
    await AsyncStorage.setItem(cacheKey, JSON.stringify(data)).catch(() => undefined);
    return { data, cached: false };
  } catch (error) {
    const saved = await AsyncStorage.getItem(cacheKey);
    if (saved === null) throw error;
    return { data: JSON.parse(saved) as T, cached: true };
  }
}

export async function saveAccessToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function getAccessToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function clearAccessToken(): Promise<void> {
  await AsyncStorage.removeItem(PROFILE_KEY);
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_KEY);
}

export async function saveThemePreference(theme: 'light' | 'dark'): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_KEY, theme);
    return;
  }
  await SecureStore.setItemAsync(THEME_KEY, theme);
}

export async function getThemePreference(): Promise<'light' | 'dark' | null> {
  const val =
    Platform.OS === 'web'
      ? typeof localStorage !== 'undefined'
        ? localStorage.getItem(THEME_KEY)
        : null
      : await SecureStore.getItemAsync(THEME_KEY);
  return val === 'dark' || val === 'light' ? val : null;
}

function readJwt(token: string): { exp?: number; sub?: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    return JSON.parse(json) as { exp?: number; sub?: string };
  } catch {
    return null;
  }
}

export function isJwtExpired(token: string): boolean {
  const payload = readJwt(token);
  return !payload || typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now();
}
