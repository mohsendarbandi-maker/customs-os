import { useCallback, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { isCloudflareMode } from '../lib/recoveryHost';

const SESSION_CHECK_INTERVAL_MS = 60_000;

export function SessionLifecycle() {
  const { user, signOut } = useAuth();
  const checkSession = useCallback(async (signal?: AbortSignal) => {
    if (!isCloudflareMode() || !user || signal?.aborted) return;
    try {
      const response = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      });
      if (!response.ok) return;
      const payload = await response.json() as { authenticated?: boolean };
      if (!signal?.aborted && payload.authenticated === false) await signOut();
    } catch {
      // A network interruption is not proof that the server revoked the session.
    }
  }, [user, signOut]);
  useEffect(() => {
    if (!isCloudflareMode() || !user) return;
    const controller = new AbortController();
    const onForeground = () => {
      if (document.visibilityState === 'visible') void checkSession(controller.signal);
    };
    void checkSession(controller.signal);
    const interval = window.setInterval(() => void checkSession(controller.signal), SESSION_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('focus', onForeground);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('focus', onForeground);
    };
  }, [user, checkSession]);
  return null;
}
