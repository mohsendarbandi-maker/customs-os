import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ClipboardList, FileText, FolderOpen, Ship } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LatestShipmentStatuses } from '../components/LatestShipmentStatuses';

const MOBILE_SHORTCUTS = [
  { to: '/operations?tab=pre-declaration', label: 'عملیات گمرکی', icon: ClipboardList },
  { to: '/registration-orders', label: 'دستور ثبت', icon: FileText },
  { to: '/pdf-studio', label: 'استودیوی PDF', icon: FileText },
  { to: '/file-manager', label: 'فایل‌منیجر', icon: FolderOpen },
] as const;

export const DesktopHomePage: React.FC = () => {
  const { profile } = useAuth();
  const today = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'full',
    timeZone: 'Asia/Tehran',
  }).format(new Date());

  return (
    <main dir="rtl" className="customs-home desktop-home-page">
      <div className="mx-auto w-full max-w-7xl space-y-5 px-3 py-3 md:px-5 md:py-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="customs-home-mark grid shrink-0 place-items-center">
              <Ship size={22} />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-black">سلام، {profile?.full_name || 'همکار گرامی'}</h1>
              <p className="customs-home-tagline mt-1 text-xs">سامانه یکپارچه عملیات بازرگانی و گمرکی</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs">
            <CalendarDays size={15} />
            <span>{today}</span>
          </div>
        </header>

        <section className="mobile-ocean-highlight flex items-center justify-between gap-4" aria-label="مرکز پایش عملیات">
          <div className="min-w-0">
            <span className="block text-xs">مرکز پایش عملیات</span>
            <strong className="block">محموله‌ها</strong>
            <small className="block">وضعیت‌های ثبت‌شده در فهرست پایین نمایش داده می‌شوند.</small>
          </div>
          <span className="mobile-ocean-highlight-icon grid shrink-0 place-items-center">
            <Ship size={27} />
          </span>
        </section>

        <nav className="mobile-dashboard-actions" aria-label="میان‌برهای اصلی">
          {MOBILE_SHORTCUTS.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to}>
              <span><Icon size={17} /></span>
              <b>{label}</b>
            </Link>
          ))}
        </nav>

        <div className="customs-widget-grid">
          <section className="customs-widget-frame customs-shipments-section">
            <div className="flex items-center justify-between gap-3 border-b app-border px-4 py-3">
              <div>
                <h2 className="font-black">آخرین وضعیت محموله‌ها</h2>
                <p className="mt-1 text-xs app-muted">سوابقی که به API کلادفلر منتقل شده‌اند</p>
              </div>
              <span className="mobile-ocean-highlight-icon grid h-10 w-10 place-items-center rounded-xl">
                <Ship size={18} />
              </span>
            </div>
            <div className="customs-widget-body p-2">
              <LatestShipmentStatuses />
            </div>
          </section>
        </div>

        <p className="text-center text-[11px] app-muted">
          <span>تاریخ شمسی منطقه تهران: {today}</span>
          <span className="opacity-40">،</span>
          <span>آمار تجمیعی سازمانی پس از انتقال API گزارش‌گیری فعال می‌شود.</span>
        </p>
      </div>
    </main>
  );
};
export default DesktopHomePage;
