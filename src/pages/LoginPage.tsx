import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { isCloudflareRecoveryHost } from '../lib/recoveryHost';
import { createCloudflareLoginProof } from '../lib/cloudflareLoginProof';
import { useAuth } from '../context/AuthContext';
import { CustomsLogo } from '../components/CustomsLogo';
import { readReminderLanguage, type ReminderLanguage } from '../features/reminders/reminderI18n';

const D1_ADMIN_EMAIL = 'admin@darbandicommercial.ir';
// Compatibility identity already present in the legacy Auth database. The D1
// admin credential is verified first; this second sign-in preserves existing
// RLS-protected modules until their Cloudflare replacements are complete.
const LEGACY_OWNER_EMAIL = 'mrcrypto181@gmail.com';

const isPrimaryCustomsHost = (): boolean => {
  if (typeof window === 'undefined') return false;
  return [
    'darbandicommercial.ir',
    'www.darbandicommercial.ir',
    'mobile.darbandicommercial.ir',
  ].includes(window.location.hostname.toLowerCase());
};

async function authenticateD1Admin(email: string, password: string): Promise<void> {
  const challengeResponse = await fetch('/api/auth/challenge', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email }),
  });
  const challenge = await challengeResponse.json().catch(() => ({})) as {
    challenge_id?: string;
    challenge?: string;
    salt?: string;
    iterations?: number;
    error?: string;
  };
  if (!challengeResponse.ok || !challenge.challenge_id || !challenge.challenge || !challenge.salt || !challenge.iterations) {
    const message = challenge.error === 'RATE_LIMITED'
      ? 'تعداد تلاش‌های ورود زیاد است. چند دقیقه بعد دوباره امتحان کنید.'
      : 'دریافت مرحلهٔ امن ورود مدیر ناموفق بود. اتصال را بررسی و دوباره تلاش کنید.';
    throw new Error(message);
  }

  const proof = await createCloudflareLoginProof({
    challenge_id: challenge.challenge_id,
    challenge: challenge.challenge,
    salt: challenge.salt,
    iterations: challenge.iterations,
    password,
  });
  const loginResponse = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      email,
      challenge_id: challenge.challenge_id,
      proof,
    }),
  });
  const result = await loginResponse.json().catch(() => ({})) as { error?: string };
  if (!loginResponse.ok) {
    const messages: Record<string, string> = {
      INVALID_CREDENTIALS: 'ایمیل یا رمز عبور مدیر در Cloudflare مطابقت ندارد.',
      RATE_LIMITED: 'تعداد تلاش‌های ورود زیاد است. چند دقیقه بعد دوباره امتحان کنید.',
      AUTH_NOT_CONFIGURED: 'ورود مدیر روی Worker پیکربندی نشده است.',
      AUTH_SESSION_CREATE_FAILED: 'رمز تایید شد، اما ساخت نشست امن ناموفق بود.',
    };
    throw new Error(messages[result.error || ''] || 'ورود مدیر انجام نشد. دوباره تلاش کنید.');
  }
}

async function clearD1AdminSession(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  }).catch(() => undefined);
}


export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRemindersHost = typeof window !== 'undefined' && window.location.hostname.toLowerCase() === 'reminders.darbandicommercial.ir';
  const [remindersLanguage] = useState<ReminderLanguage>(() => readReminderLanguage());
  const { user, needsOnboarding, signOut, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!user) return;

    if (needsOnboarding) {
      void signOut();
      return;
    }

    const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';
    navigate(from, { replace: true });
  }, [user, needsOnboarding, navigate, location, signOut]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const normalizedEmail = email.trim().toLowerCase();
    const isD1AdminEmail = normalizedEmail === D1_ADMIN_EMAIL;
    const hostname = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';

    try {
      // Preview deployments do not own the production D1 auth cookie or database.
      // Send the production admin alias to the real application origin.
      if (isD1AdminEmail && hostname.endsWith('.vercel.app')) {
        window.location.assign('https://darbandicommercial.ir/login');
        return;
      }

      if (isCloudflareRecoveryHost()) {
        // The isolated staging Worker intentionally retains its existing raw-password
        // endpoint; production uses the stronger challenge/proof flow below.
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'content-type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email: normalizedEmail, password }),
        });
        const result = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) {
          const messages: Record<string, string> = {
            INVALID_CREDENTIALS: 'ایمیل یا رمز عبور صحیح نیست.',
            RATE_LIMITED: 'تعداد تلاش‌ها زیاد است. چند دقیقه بعد دوباره امتحان کنید.',
            AUTH_NOT_CONFIGURED: 'ورود مدیر هنوز پیکربندی نشده است.',
          };
          throw new Error(messages[result.error || ''] || 'ورود انجام نشد. دوباره تلاش کنید.');
        }
        await refreshProfile();
      } else if (isD1AdminEmail && isPrimaryCustomsHost()) {
        // Authenticate the admin alias against the production D1 verifier first.
        // Then establish the existing Supabase owner session with the same password
        // so old RLS-protected modules keep working during the staged migration.
        await authenticateD1Admin(normalizedEmail, password);
        const { error: legacySignInError } = await supabase.auth.signInWithPassword({
          email: LEGACY_OWNER_EMAIL,
          password,
        });
        if (legacySignInError) {
          await clearD1AdminSession();
          throw new Error(
            'رمز مدیر در D1 تایید شد، اما حساب قدیمی سامانه با همین رمز وارد نشد. برای جلوگیری از ورود ناقص، نشست پاک شد.',
          );
        }
        await refreshProfile();
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'ورود ناموفق بود. اطلاعات ورود را بررسی کنید.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="future-auth min-h-screen flex items-center justify-center font-sans p-4" dir={isRemindersHost && remindersLanguage === 'en' ? 'ltr' : 'rtl'}>
      <div className="future-auth-card w-full max-w-md">
        <div className="text-center mb-8 future-auth-head">
          <div className="flex justify-center mb-5">
            {isRemindersHost ? (
              <img src="/pwa/reminders-icon-180.png?v=20261012-reminders-v1" width="72" height="72" className="rounded-2xl shadow-lg" alt={remindersLanguage === 'en' ? 'Reminders' : 'یادآورها'} />
            ) : (
              <CustomsLogo size={64} showWordmark />
            )}
          </div>
          <div className="text-[10px] font-black tracking-widest app-muted mb-2">
            {isRemindersHost ? (remindersLanguage === 'en' ? 'CUSTOMS OS · REMINDERS' : 'یادآورهای عملیاتی · CUSTOMS OS') : ''}
          </div>
          <h1 className="text-2xl font-black mb-2">{isRemindersHost ? (remindersLanguage === 'en' ? 'Sign in to Reminders' : 'ورود به یادآورها') : 'ورود به سیستم'}</h1>
          <p className="text-sm app-muted">
            {isRemindersHost ? (remindersLanguage === 'en' ? 'Your operational reminders, connected to your Customs OS account.' : 'یادآورهای عملیاتی شما، متصل به حساب اصلی Customs OS.') : 'نرم‌افزار جامع مدیریت ترخیص و لجستیک گمرکی'}
          </p>
        </div>

        {error && (
          <div className="future-error text-sm mb-4" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              ایمیل
            </label>
            <input
              type="email"
              required
              disabled={loading}
              className="future-input w-full px-4 py-3 text-left dir-ltr disabled:opacity-60"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoCapitalize="none"
              autoComplete="email"
              placeholder="name@company.com"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              رمز عبور
            </label>
            <input
              type="password"
              required
              disabled={loading}
              className="future-input w-full px-4 py-3 text-left dir-ltr disabled:opacity-60"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="future-submit w-full font-black py-3.5 disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center"
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              'ورود'
            )}
          </button>
        </form>

      </div>
    </div>
  );
};
