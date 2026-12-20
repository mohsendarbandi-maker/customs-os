import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { readUserSettings, writeUserSettings } from '../lib/userSettingsStorage';

export type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'system' | ThemeMode;

type AppearanceState = {
  theme: ThemeMode;
  themePreference: ThemePreference;
  sidebarCollapsed: boolean;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
};

const AppearanceContext = createContext<AppearanceState | null>(null);
const THEME_PREFERENCE_KEY = 'customs-theme-preference';
const LEGACY_APPEARANCE_KEYS = [
  'theme',
  'accentColor',
  'comfort',
  'density',
  'layoutPreset',
  'layoutPresetVersion',
  'visualStyle',
] as const;

const isThemeMode = (value: unknown): value is ThemeMode =>
  value === 'light' || value === 'dark';

const readSystemTheme = (): ThemeMode =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';

function readLegacyTheme(userId?: string | null): ThemeMode | null {
  try {
    const settings = readUserSettings<Record<string, unknown>>(userId, {});
    return isThemeMode(settings.theme) ? settings.theme : null;
  } catch {
    return null;
  }
}

function readThemePreference(userId?: string | null): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_PREFERENCE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;

    // Migrate a former standalone theme key before removing obsolete appearance keys.
    const legacyStored = localStorage.getItem('theme');
    const legacy = isThemeMode(legacyStored) ? legacyStored : readLegacyTheme(userId);
    if (legacy) {
      localStorage.setItem(THEME_PREFERENCE_KEY, legacy);
      localStorage.removeItem('theme');
      return legacy;
    }
  } catch {
    // System preference remains available when local storage is disabled.
  }
  return 'system';
}

function removeLegacyAppearanceSettings(userId?: string | null): void {
  try {
    for (const key of ['theme', 'accentColor', 'comfort', 'density', 'layoutPreset', 'layoutPresetVersion', 'visualStyle']) {
      localStorage.removeItem(key);
    }
    const existing = readUserSettings<Record<string, unknown>>(userId, {});
    const cleaned = { ...existing };
    let changed = false;
    for (const key of LEGACY_APPEARANCE_KEYS) {
      if (key in cleaned) {
        delete cleaned[key];
        changed = true;
      }
    }
    if (changed) writeUserSettings(userId, cleaned);
  } catch {
    // The global theme preference still works when user settings are unavailable.
  }
}

function readSidebarCollapsed(userId?: string | null): boolean {
  return readUserSettings<Record<string, unknown>>(userId, {}).sidebarCollapsed === true;
}

export const AppearanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => readThemePreference(user?.id));
  const [systemTheme, setSystemTheme] = useState<ThemeMode>(readSystemTheme);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() => readSidebarCollapsed(user?.id));
  const theme = themePreference === 'system' ? systemTheme : themePreference;

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = () => setSystemTheme(media.matches ? 'dark' : 'light');
    updateSystemTheme();
    media.addEventListener?.('change', updateSystemTheme);
    return () => media.removeEventListener?.('change', updateSystemTheme);
  }, []);

  useEffect(() => {
    setThemePreference(readThemePreference(user?.id));
    setSidebarCollapsedState(readSidebarCollapsed(user?.id));
    removeLegacyAppearanceSettings(user?.id);
  }, [user?.id]);

  useEffect(() => {
    const onSettingsLoaded = () => {
      setThemePreference(readThemePreference(user?.id));
      setSidebarCollapsedState(readSidebarCollapsed(user?.id));
      removeLegacyAppearanceSettings(user?.id);
    };
    window.addEventListener('customs-settings-loaded', onSettingsLoaded);
    return () => window.removeEventListener('customs-settings-loaded', onSettingsLoaded);
  }, [user?.id]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#1A232D' : '#F5F7FA';
    const manifestLink = document.querySelector<HTMLLinkElement>('link#app-manifest[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = theme === 'dark' ? '/manifest-dark.webmanifest' : '/manifest.webmanifest';
    }
  }, [theme]);

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    setThemePreference(nextTheme);
    try {
      localStorage.setItem(THEME_PREFERENCE_KEY, nextTheme);
    } catch {
      // The selected theme remains active for the current session.
    }
    removeLegacyAppearanceSettings(user?.id);
  }, [user?.id]);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [setTheme, theme]);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    try {
      const existing = readUserSettings<Record<string, unknown>>(user?.id, {});
      const cleaned = { ...existing };
      for (const key of LEGACY_APPEARANCE_KEYS) delete cleaned[key];
      writeUserSettings(user?.id, { ...cleaned, sidebarCollapsed: collapsed });
    } catch {
      // Sidebar preference is non-critical and does not block navigation.
    }
  }, [user?.id]);

  const value = useMemo(() => ({
    theme,
    themePreference,
    sidebarCollapsed,
    toggleTheme,
    setTheme,
    setSidebarCollapsed,
  }), [theme, themePreference, sidebarCollapsed, toggleTheme, setTheme, setSidebarCollapsed]);

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
};

export const useAppearance = (): AppearanceState => {
  const value = useContext(AppearanceContext);
  if (!value) throw new Error('useAppearance must be used within AppearanceProvider');
  return value;
};
