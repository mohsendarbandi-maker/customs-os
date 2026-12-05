import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type UserRole =
  | 'owner'
  | 'admin'
  | 'broker'
  | 'accountant'
  | 'warehouse'
  | 'client';

export interface UserProfile {
  id: string;
  organization_id: string;
  role: UserRole;
  client_id?: string | null;
  full_name: string;
  phone?: string | null;
  is_active: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  app_metadata: { provider: 'cloudflare'; providers: string[] };
  user_metadata: { full_name: string };
  aud: 'authenticated';
  created_at: string;
  role: 'authenticated';
}

export interface AuthSession {
  // The actual session token is an HttpOnly cookie and is never exposed to JavaScript.
  access_token: 'cloudflare-http-only-session';
  token_type: 'bearer';
  expires_in: number;
  expires_at: number;
  refresh_token: 'cloudflare-http-only-session';
  user: AuthUser;
}

interface AuthApiResponse {
  authenticated?: boolean;
  user?: { id: string; email: string; full_name: string };
  profile?: UserProfile;
  session_id?: string;
}

interface AuthContextType {
  user: AuthUser | null;
  session: AuthSession | null;
  profile: UserProfile | null;
  loading: boolean;
  needsOnboarding: boolean;
  error: string | null;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const SESSION_LIFETIME_SECONDS = 12 * 60 * 60;
const SESSION_RETRY_MESSAGE = 'سرویس ورود موقتاً در دسترس نیست. اتصال را بررسی و دوباره تلاش کنید.';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function requestSession(): Promise<AuthApiResponse> {
  const response = await fetch('/api/auth/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(SESSION_RETRY_MESSAGE);
  }
  return await response.json() as AuthApiResponse;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const refreshInFlight = useRef<Promise<boolean> | null>(null);
  const lastLifecycleRefresh = useRef(0);

  const applySession = useCallback((data: AuthApiResponse): boolean => {
    if (
      data.authenticated !== true ||
      !data.user?.id ||
      !data.user.email ||
      !data.profile?.id ||
      !data.profile.organization_id ||
      !data.profile.is_active
    ) {
      setUser(null);
      setSession(null);
      setProfile(null);
      setNeedsOnboarding(false);
      setError(null);
      return false;
    }

    const authenticatedUser: AuthUser = {
      id: data.user.id,
      email: data.user.email,
      app_metadata: { provider: 'cloudflare', providers: ['cloudflare'] },
      user_metadata: { full_name: data.user.full_name || data.profile.full_name || '' },
      aud: 'authenticated',
      created_at: new Date().toISOString(),
      role: 'authenticated',
    };
    const authenticatedSession: AuthSession = {
      access_token: 'cloudflare-http-only-session',
      token_type: 'bearer',
      expires_in: SESSION_LIFETIME_SECONDS,
      expires_at: Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS,
      refresh_token: 'cloudflare-http-only-session',
      user: authenticatedUser,
    };

    setUser(authenticatedUser);
    setSession(authenticatedSession);
    setProfile(data.profile);
    setNeedsOnboarding(false);
    setError(null);
    return true;
  }, []);

  const loadSession = useCallback(async (showSpinner: boolean): Promise<boolean> => {
    if (refreshInFlight.current) return refreshInFlight.current;
    const pending = (async () => {
      if (showSpinner && mounted.current) setLoading(true);
      try {
        const data = await requestSession();
        if (!mounted.current) return false;
        return applySession(data);
      } catch (cause) {
        if (mounted.current) {
          // A temporary network error must not silently erase the last known identity.
          setError(cause instanceof Error ? cause.message : SESSION_RETRY_MESSAGE);
        }
        throw cause;
      } finally {
        if (mounted.current && showSpinner) setLoading(false);
      }
    })();
    refreshInFlight.current = pending;
    try {
      return await pending;
    } finally {
      if (refreshInFlight.current === pending) refreshInFlight.current = null;
    }
  }, [applySession]);

  useEffect(() => {
    mounted.current = true;
    const restore = async () => {
      try {
        await loadSession(false);
      } catch {
        // Keep the application in a retryable unauthenticated/loading-error state.
      } finally {
        if (mounted.current) setLoading(false);
      }
    };
    void restore();

    const recoverOnReturn = () => {
      if (
        !mounted.current ||
        document.visibilityState === 'hidden' ||
        Date.now() - lastLifecycleRefresh.current < 15_000
      ) return;
      lastLifecycleRefresh.current = Date.now();
      void loadSession(false).catch(() => undefined);
    };

    document.addEventListener('visibilitychange', recoverOnReturn);
    window.addEventListener('focus', recoverOnReturn);
    window.addEventListener('pageshow', recoverOnReturn);

    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', recoverOnReturn);
      window.removeEventListener('focus', recoverOnReturn);
      window.removeEventListener('pageshow', recoverOnReturn);
    };
  }, [loadSession]);

  const signOut = useCallback(async () => {
    if (mounted.current) setLoading(true);
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error('خروج از حساب انجام نشد. اتصال را بررسی و دوباره تلاش کنید.');
      }
      if (mounted.current) {
        setUser(null);
        setSession(null);
        setProfile(null);
        setNeedsOnboarding(false);
        setError(null);
      }
    } catch (cause) {
      // The session cookie is HttpOnly: keep local identity until the server confirms revocation.
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : 'خروج از حساب ناموفق بود.');
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const authenticated = await loadSession(true);
    if (!authenticated) {
      throw new Error('نشست احراز هویت معتبر نیست. دوباره وارد شوید.');
    }
  }, [loadSession]);

  const contextValue = useMemo<AuthContextType>(() => ({
    user,
    session,
    profile,
    loading,
    needsOnboarding,
    error,
    signOut,
    refreshProfile,
  }), [user, session, profile, loading, needsOnboarding, error, signOut, refreshProfile]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
