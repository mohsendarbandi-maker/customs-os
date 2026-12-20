import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { readUserSettings, writeUserSettings } from '../lib/userSettingsStorage';

export type ThemeMode = 'light' | 'dark';
type ThemePreference = 'system' | ThemeMode;
type AppearanceState = {
  theme: ThemeMode;
  themePreference: ThemePreference;
  sidebarCollapsed: boolean;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
};
const AppearanceContext = createContext<AppearanceState | null>(null);
const THEME_KEY = 'customs-theme-preference';
const LEGACY_KEYS = ['theme', 'accentColor', 'comfort', 'density', 'layoutPreset', 'layoutPresetVersion', 'visualStyle'] as const;
const isTheme = (value: unknown): value is ThemeMode => value === 'light' || value === 'dark';
const systemTheme = (): ThemeMode =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

function cleanLegacySettings(userId?: string | null): Record<string, unknown> {
  const stored = readUserSettings<Record<string, unknown>>(userId, {});
  const cleaned = { ...stored };
  let changed = false;
  for (const key of LEGACY_KEYS) {
    if (key in cleaned) { delete cleaned[key]; changed = true; }
  }
  if (changed) writeUserSettings(userId, cleaned);
  try { for (const key of LEGACY_KEYS) localStorage.removeItem(key); } catch { /* Optional storage cleanup. */ }
  return cleaned;
}
function readPreference(userId?: string | null): ThemePreference {
  try {
    const global = localStorage.getItem(THEME_KEY);
    if (isTheme(global)) return global;
    const legacy = readUserSettings<Record<string, unknown>>(userId, {}).theme;
    if (isTheme(legacy)) {
      localStorage.setItem(THEME_KEY, legacy);
      return legacy;
    }
  } catch { /* System preference remains the fallback when storage is unavailable. */ }
  return 'system';
}
function readSidebar(userId?: string | null): boolean {
  return readUserSettings<Record<string, unknown>>(userId, {}).sidebarCollapsed === true;
}

export const AppearanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => readPreference(user?.id));
  const [system, setSystem] = useState<ThemeMode>(systemTheme);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(() => readSidebar(user?.id));
  const theme = themePreference === 'system' ? system : themePreference;

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystem(media.matches ? 'dark' : 'light');
    sync();
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }, []);
  useEffect(() => {
    setThemePreference(readPreference(user?.id));
    setSidebarCollapsedState(readSidebar(user?.id));
    cleanLegacySettings(user?.id);
  }, [user?.id]);
  useEffect(() => {
    const sync = () => {
      setThemePreference(readPreference(user?.id));
      setSidebarCollapsedState(readSidebar(user?.id));
      cleanLegacySettings(user?.id);
    };
    window.addEventListener('customs-settings-loaded', sync);
    return () => window.removeEventListener('customs-settings-loaded', sync);
  }, [user?.id]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const color = theme === 'dark' ? '#202832' : '#f1f4f8';
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', color);
    document.getElementById('app-manifest')?.setAttribute('href', theme === 'dark' ? '/manifest-dark.webmanifest' : '/manifest-light.webmanifest');
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemePreference(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* Current session remains themed. */ }
    cleanLegacySettings(user?.id);
  }, [user?.id]);
  const toggleTheme = useCallback(() => setTheme(theme === 'dark' ? 'light' : 'dark'), [setTheme, theme]);
  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    const existing = cleanLegacySettings(user?.id);
    writeUserSettings(user?.id, { ...existing, sidebarCollapsed: collapsed });
  }, [user?.id]);
  const value = useMemo(() => ({
    theme, themePreference, sidebarCollapsed, toggleTheme, setTheme, setSidebarCollapsed,
  }), [theme, themePreference, sidebarCollapsed, toggleTheme, setTheme, setSidebarCollapsed]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
};

export const useAppearance = (): AppearanceState => {
  const value = useContext(AppearanceContext);
  if (!value) throw new Error('useAppearance must be used within AppearanceProvider');
  return value;
};
