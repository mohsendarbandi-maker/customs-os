import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { isCloudflareRecoveryHost } from '../lib/recoveryHost';
import { isCloudflareNativeAuthEnabled } from '../lib/cloudflareAuthBackend';
import { CloudflareAuthError, signInWithCloudflarePassword } from '../lib/cloudflareAuthClient';
import { useAuth } from '../context/AuthContext';
import { CustomsLogo } from '../components/CustomsLogo';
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

  const handleSubmit = async () => {
    if (loading) return;
    setError(null);
    setLoading(true);

    try {
      if (isCloudflareNativeAuthEnabled()) {
        await signInWithCloudflarePassword(email, password);
        await refreshProfile();
      } else if (isCloudflareRecoveryHost()) {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'content-type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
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
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (err: unknown) {
      if (err instanceof CloudflareAuthError) {
        const messages: Record<string, string> = {
          INVALID_CREDENTIALS: 'ایمیل یا رمز عبور صحیح نیست.',
          RATE_LIMITED: 'تعداد تلاش‌ها زیاد است. چند دقیقه بعد دوباره امتحان کنید.',
          AUTH_NOT_CONFIGURED: 'ورود ابری هنوز برای این سامانه فعال نشده است.',
          AUTH_BOOTSTRAP_NOT_CONFIGURED: 'راه‌اندازی امن حساب مدیر روی سرور هنوز پیکربندی نشده است.',
          ADMIN_PROFILE_NOT_ELIGIBLE: 'پروفایل فعال مدیر در سازمان ثبت‌شده پیدا نشد؛ برای جلوگیری از ساخت حساب تکراری، ورود متوقف شد.',
          ADMIN_ALREADY_ENROLLED: 'حساب مدیر قبلاً راه‌اندازی شده است؛ صفحه را تازه‌سازی و دوباره وارد شوید.',
          ACCOUNT_NOT_READY_OR_DISABLED: 'این حساب هنوز فعال‌سازی یا تأیید نشده است.',
          AUTH_STORAGE_UNAVAILABLE: 'سرویس ورود موقتاً در دسترس نیست.',
          AUTH_REQUEST_TIMEOUT: 'پاسخ سرور ورود در زمان مقرر دریافت نشد؛ اتصال را بررسی کنید و دوباره تلاش کنید.',
          AUTH_NETWORK_UNAVAILABLE: 'ارتباط با سرویس ورود برقرار نشد؛ اتصال اینترنت را بررسی کنید.',
          PASSWORD_POLICY: 'رمز عبور باید حداقل ۱۲ نویسه داشته باشد.',
        };
        setError(messages[err.code] || 'ورود انجام نشد. دوباره تلاش کنید.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'ورود ناموفق بود. اطلاعات ورود را بررسی کنید.',
        );
      }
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

        <form onSubmit={(event) => event.preventDefault()} className="space-y-5">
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
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.form?.querySelector<HTMLInputElement>('input[type="password"]')?.focus();
                }
              }}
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
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </div>

          <button
            type="button"
            onClick={() => { void handleSubmit(); }}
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