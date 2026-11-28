import { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { isCloudflareRecoveryHost, isCloudflareStagingHost } from '../lib/recoveryHost';
import { isCloudflareNativeAuthEnabled } from '../lib/cloudflareAuthBackend';
import { getCloudflareAuthSession } from '../lib/cloudflareAuthClient';
import { supabase } from '../lib/supabase';
import { describeDevice, getSessionIdFromAccessToken } from '../lib/deviceSessions';

export function SessionLifecycle() {
  const { session, signOut } = useAuth();
  const userId = session?.user.id ?? null;
  const sessionId = getSessionIdFromAccessToken(session?.access_token);

  useEffect(() => {
    if (isCloudflareNativeAuthEnabled()) {
      if (!userId) return;
      let active = true;
      let checking = false;

      const verifyNativeSession = async () => {
        if (!active || checking || document.visibilityState === 'hidden') return;
        checking = true;
        try {
          const payload = await getCloudflareAuthSession();
          if (active && payload.authenticated === false) await signOut();
        } catch {
          // A temporary network error is not proof that the D1 session was revoked.
        } finally {
          checking = false;
        }
      };

      const handleNativeVisibility = () => {
        if (document.visibilityState === 'visible') void verifyNativeSession();
      };
      void verifyNativeSession();
      const sessionCheck = window.setInterval(() => void verifyNativeSession(), 60_000);
      document.addEventListener('visibilitychange', handleNativeVisibility);
      window.addEventListener('focus', handleNativeVisibility);
      window.addEventListener('pageshow', handleNativeVisibility);

      return () => {
        active = false;
        window.clearInterval(sessionCheck);
        document.removeEventListener('visibilitychange', handleNativeVisibility);
        window.removeEventListener('focus', handleNativeVisibility);
        window.removeEventListener('pageshow', handleNativeVisibility);
      };
    }

    if (isCloudflareStagingHost()) {
      if (!userId) return;
      let active = true;
      let checking = false;

      const verifyCloudflareSession = async () => {
        if (!active || checking || document.visibilityState === 'hidden') return;
        checking = true;
        try {
          const response = await fetch('/api/auth/session', {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          });
          if (!active || !response.ok) return;
          const payload = await response.json().catch(() => ({})) as { authenticated?: boolean };
          if (active && payload.authenticated === false) await signOut();
        } catch {
          // A network interruption is not proof that the server revoked this session.
        } finally {
          checking = false;
        }
      };

      const handleCloudflareVisibility = () => {
        if (document.visibilityState === 'visible') void verifyCloudflareSession();
      };
      void verifyCloudflareSession();
      const sessionCheck = window.setInterval(() => void verifyCloudflareSession(), 60_000);
      document.addEventListener('visibilitychange', handleCloudflareVisibility);
      window.addEventListener('focus', handleCloudflareVisibility);

      return () => {
        active = false;
        window.clearInterval(sessionCheck);
        document.removeEventListener('visibilitychange', handleCloudflareVisibility);
        window.removeEventListener('focus', handleCloudflareVisibility);
      };
    }

    if (isCloudflareRecoveryHost()) return;
    if (!userId || !sessionId) return;

    let active = true;
    let signingOut = false;

    const signOutRevokedSession = async () => {
      if (signingOut) return;
      signingOut = true;
      try {
        // Use the central AuthContext logout so local storage and UI state are
        // cleared even if the server has already invalidated the refresh token.
        await signOut();
      } catch (error) {
        console.warn('[Auth] local sign-out for a revoked device session failed:', error);
      }
    };

    const checkAndHeartbeat = async () => {
      if (!active || signingOut) return;

      const { data, error } = await supabase
        .from('user_device_sessions')
        .select('revoked_at')
        .eq('session_id', sessionId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!active) return;
      if (error) {
        console.warn('[Auth] device-session check failed:', error);
        return;
      }

      if (data?.revoked_at) {
        await signOutRevokedSession();
        return;
      }

      const now = new Date().toISOString();
      if (!data) {
        const { error: insertError } = await supabase.from('user_device_sessions').insert({
          session_id: sessionId,
          user_id: userId,
          device_label: describeDevice(navigator.userAgent),
          user_agent: navigator.userAgent,
          app_origin: window.location.hostname,
          last_seen_at: now,
        });

        if (insertError && insertError.code !== '23505') {
          console.warn('[Auth] device-session registration failed:', insertError);
        }
        if (insertError?.code === '23505') {
          // Another tab may have registered this same session concurrently.
          await checkAndHeartbeat();
        }
        return;
      }

      const { error: updateError } = await supabase
        .from('user_device_sessions')
        .update({
          device_label: describeDevice(navigator.userAgent),
          user_agent: navigator.userAgent,
          app_origin: window.location.hostname,
          last_seen_at: now,
        })
        .eq('session_id', sessionId)
        .eq('user_id', userId)
        .is('revoked_at', null);

      if (updateError) {
        console.warn('[Auth] device-session heartbeat failed:', updateError);
      }
    };

    const channel = supabase
      .channel(`device-session-control-${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'user_device_sessions',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const updated = payload.new as { revoked_at?: string | null };
          if (updated.revoked_at) void signOutRevokedSession();
        },
      )
      .subscribe();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void checkAndHeartbeat();
    };

    void checkAndHeartbeat();
    const heartbeat = window.setInterval(() => void checkAndHeartbeat(), 60_000);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    return () => {
      active = false;
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      void supabase.removeChannel(channel);
    };
  }, [sessionId, userId, signOut]);

  return null;
}
