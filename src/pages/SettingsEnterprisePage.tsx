import React from 'react';
import { Link } from 'react-router-dom';

export const SettingsEnterprisePage: React.FC = () => (
  <main dir="rtl" className="settings-enterprise-page space-y-6 p-4 md:p-6">
    <section className="rounded-3xl border app-border bg-[var(--surface)] p-5 md:p-7">
      <div className="text-xs app-muted mb-2">CUSTOMS OS · SETTINGS</div>
      <h1 className="text-2xl font-black">تنظیمات سامانه</h1>
      <p className="text-sm app-muted mt-2 leading-7">
        ظاهر سامانه فقط شامل دو حالت روز و شب است؛ به‌صورت پیش‌فرض از تنظیم نمایشگر دستگاه پیروی می‌کند و از دکمهٔ ماه/خورشید در هدر قابل تغییر است.
      </p>
    </section>
    <section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
      <h2 className="font-bold">اتصال پیام‌رسان‌ها</h2>
      <p className="mt-2 text-sm app-muted leading-7">
        مدیریت ربات‌های تلگرام و بله، ثبت مقصد گفتگوها و مشاهده و ارسال پیام متنی.
      </p>
      <Link to="/settings/messengers" className="mt-4 inline-flex rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white">
        مدیریت اتصال تلگرام و بله
      </Link>
    </section>
    <section className="rounded-2xl border app-border bg-[var(--surface)] p-5" role="status">
      <h2 className="font-bold">تنظیمات سازمان و مدیریت کاربران</h2>
      <p className="text-sm app-muted mt-2 leading-7">
        ذخیرهٔ تنظیمات مشترک سازمان و مدیریت کاربران تا آماده‌شدن APIهای سازمانی Cloudflare D1 در حال انتقال است و موقتاً غیرفعال می‌ماند.
      </p>
    </section>
  </main>
);
export default SettingsEnterprisePage;
