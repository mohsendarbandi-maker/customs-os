import React from 'react';
import { LatestShipmentStatuses } from '../components/LatestShipmentStatuses';
export const DesktopHomePage: React.FC = () => (
  <main dir="rtl" className="desktop-home-page space-y-5 p-3 md:p-5">
    <section className="rounded-3xl border app-border bg-[var(--surface)] p-5" role="status">
      <div className="text-xs app-muted mb-2">CUSTOMS OS · HOME</div>
      <h1 className="text-2xl font-black">خانه</h1>
      <p className="text-sm app-muted mt-2 leading-7">آمار تجمیعی سازمانی و شاخص‌های مالی تا انتقال API گزارش‌گیری به Cloudflare D1 نمایش داده نمی‌شوند. وضعیت محموله‌های منتقل‌شده در پایین قابل مشاهده است.</p>
      <p className="text-xs app-muted mt-2">گزارش‌ها و شاخص‌های سازمانی در حال انتقال به Cloudflare هستند.</p>
    </section>
    <LatestShipmentStatuses/>
  </main>
);
export default DesktopHomePage;
