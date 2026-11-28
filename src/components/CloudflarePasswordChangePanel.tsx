import { useState, type FormEvent } from 'react';
import { changeCloudflarePassword, CloudflareAuthError } from '../lib/cloudflareAuthClient';
import { isCloudflareNativeAuthEnabled } from '../lib/cloudflareAuthBackend';
import { useAuth } from '../context/AuthContext';

const fieldClass = 'mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-[var(--primary)]';

export function CloudflarePasswordChangePanel() {
  const { refreshProfile, passwordResetRequired } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isCloudflareNativeAuthEnabled()) return null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 12) {
      setError('رمز جدید باید حداقل ۱۲ نویسه داشته باشد.');
      return;
    }
    if (newPassword !== confirmation) {
      setError('تکرار رمز جدید با رمز واردشده یکسان نیست.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('رمز جدید باید با رمز فعلی متفاوت باشد.');
      return;
    }

    setBusy(true);
    try {
      await changeCloudflarePassword(currentPassword, newPassword);
      await refreshProfile();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      setNotice('رمز عبور با موفقیت تغییر کرد. نشست‌های دیگر حساب نیز باطل شدند.');
    } catch (cause) {
      const code = cause instanceof CloudflareAuthError ? cause.code : '';
      const messages: Record<string, string> = {
        INVALID_CREDENTIALS: 'رمز عبور فعلی صحیح نیست.',
        CURRENT_PASSWORD_INVALID: 'رمز عبور فعلی صحیح نیست یا درخواست تأیید منقضی شده است.',
        PASSWORD_POLICY: 'رمز جدید باید حداقل ۱۲ نویسه داشته باشد.',
        RATE_LIMITED: 'تعداد تلاش‌ها زیاد است؛ چند دقیقه بعد دوباره امتحان کنید.',
        UNAUTHORIZED: 'نشست ورود معتبر نیست؛ دوباره وارد شوید.',
        AUTH_STORAGE_UNAVAILABLE: 'ذخیره‌سازی امن موقتاً در دسترس نیست.',
      };
      setError(messages[code] || 'تغییر رمز عبور انجام نشد. دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 sm:p-5 space-y-4">
      {passwordResetRequired && (
        <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-xs text-amber-800">
          رمز فعلی قدیمی است. برای دسترسی به بخش‌های عملیاتی سامانه، باید آن را به رمز جدید حداقل ۱۲ نویسه‌ای تغییر دهید.
        </p>
      )}
      <div>
        <h3 className="text-sm font-bold">تغییر رمز عبور</h3>
        <p className="mt-1 text-xs app-muted">رمز جدید حداقل ۱۲ نویسه داشته باشد. رمز در مرورگر ذخیره نمی‌شود.</p>
      </div>
      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <label className="block text-xs font-semibold">
          رمز فعلی
          <input
            className={fieldClass}
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </label>
        <label className="block text-xs font-semibold">
          رمز جدید
          <input
            className={fieldClass}
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            minLength={12}
            required
            maxLength={256}
          />
        </label>
        <label className="block text-xs font-semibold">
          تکرار رمز جدید
          <input
            className={fieldClass}
            type="password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="new-password"
            minLength={12}
            required
            maxLength={256}
          />
        </label>
        {error && <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-600">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700">{notice}</p>}
        <button
          type="submit"
          disabled={busy || !currentPassword || !newPassword || !confirmation}
          className="w-full rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? 'در حال تغییر رمز…' : 'تغییر رمز عبور'}
        </button>
      </form>
    </section>
  );
}
