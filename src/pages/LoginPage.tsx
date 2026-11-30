import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { CustomsLogo } from '../components/CustomsLogo';
import { createCloudflareLoginProof } from '../lib/cloudflareLoginProof';
import { readReminderLanguage, type ReminderLanguage } from '../features/reminders/reminderI18n';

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

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const requestHeaders = {
        'content-type': 'application/json',
        Accept: 'application/json',
      };

      // First obtain a short-lived, IP-bound, one-time challenge. The password
      // remains in this component and is never included in an HTTP request.
      const challengeResponse = await fetch('/api/auth/challenge', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: requestHeaders,
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const challengeResult = await challengeResponse.json().catch(() => ({})) as {
        error?: string;
        challenge_id?: string;
        challenge?: string;
        salt?: string;
        iterations?: number;
        retry_after_seconds?: number;
      };
      if (
        !challengeResponse.ok ||
        typeof challengeResult.challenge_id !== 'string' ||
        typeof challengeResult.challenge !== 'string' ||
        typeof challengeResult.salt !== 'string' ||
        typeof challengeResult.iterations !== 'number'
      ) {
        const retryMinutes = Math.max(1, Math.ceil((challengeResult.retry_after_seconds || 900) / 60));
        const challengeMessages: Record<string, string> = {
          RATE_LIMITED: \`تلاش‌های ورود بیش از حد مجاز است. \${retryMinutes} دقیقه بعد دوباره امتحان کنید.\`,
          AUTH_NOT_CONFIGURED: 'ورود مدیر هنوز پیکربندی نشده است.',
          AUTH_DATABASE_UNAVAILABLE: 'اتصال پایگاه داده احراز هویت در دسترس نیست.',
          AUTH_CHALLENGE_UNAVAILABLE: 'آماده‌سازی امن ورود موقتاً ناموفق بود. دوباره تلاش کنید.',
          AUTH_RATE_LIMIT_UNAVAILABLE: 'کنترل امنیتی ورود موقتاً در دسترس نیست.',
          ORIGIN_FORBIDDEN: 'درخواست ورود از مبدأ نامعتبر ارسال شده است.',
        };
        throw new Error(
          challengeMessages[challengeResult.error || ''] ||
          'دریافت مجوز امن ورود ناموفق بود. صفحه را تازه‌سازی و دوباره تلاش کنید.',
        );
      }

      const proof = await createCloudflareLoginProof({
        password,
        challenge_id: challengeResult.challenge_id,
        challenge: challengeResult.challenge,
        salt: challengeResult.salt,
        iterations: challengeResult.iterations,
      });

      // Only the one-time HMAC proof is sent to the Worker; never send either
      // the raw password or the derived PBKDF2 verifier.
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: requestHeaders,
        body: JSON.stringify({
          email: normalizedEmail,
          challenge_id: challengeResult.challenge_id,
          proof,
        }),
      });
      const result = await response.json().catch(() => ({})) as {
        error?: string;
        retry_after_seconds?: number;
        authenticated?: boolean;
      };
      if (!response.ok || result.authenticated !== true) {
        const retryMinutes = Math.max(1, Math.ceil((result.retry_after_seconds || 900) / 60));
        const messages: Record<string, string> = {
          INVALID_CREDENTIALS: 'ایمیل یا رمز عبور صحیح نیست.',
          RATE_LIMITED: \`تلاش‌های ورود بیش از حد مجاز است. \${retryMinutes} دقیقه بعد دوباره امتحان کنید.\`,
          AUTH_NOT_CONFIGURED: 'ورود مدیر هنوز پیکربندی نشده است.',
          AUTH_DATABASE_UNAVAILABLE: 'اتصال پایگاه داده احراز هویت در دسترس نیست.',
          AUTH_SESSION_CREATE_FAILED: 'ساخت نشست ورود در پایگاه داده ناموفق بود. دوباره تلاش کنید.',
          AUTH_RATE_LIMIT_UNAVAILABLE: 'کنترل امنیتی ورود موقتاً در دسترس نیست.',
          AUTH_CHALLENGE_UNAVAILABLE: 'مجوز امن ورود منقضی یا نامعتبر شد. دوباره تلاش کنید.',
          ORIGIN_FORBIDDEN: 'درخواست ورود از مبدأ نامعتبر ارسال شده است.',
        };
        throw new Error(messages[result.error || ''] || 'ورود انجام نشد. دوباره تلاش کنید.');
      }

      await refreshProfile();
      setPassword('');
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
