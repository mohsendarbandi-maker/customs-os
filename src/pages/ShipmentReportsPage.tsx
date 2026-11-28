import React from 'react';
import { Clock3 } from 'lucide-react';

export const ShipmentReportsPage: React.FC = () => (
  <main className="min-h-[60vh] grid place-items-center p-6" dir="rtl">
    <section className="w-full max-w-xl rounded-2xl border p-6 text-center"
      style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}>
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl"
        style={{ background: 'var(--bg)', color: 'var(--primary)' }}>
        <Clock3 size={23}/>
      </span>
      <h1 className="mt-4 text-xl font-black">گزارش‌های محموله</h1>
      <p className="mt-3 text-sm leading-7 app-muted">
        ثبت و تاریخچهٔ گزارش‌های تیمی هنوز API کامل Cloudflare و D1 ندارد.
        این بخش تا آماده‌شدن API واقعی غیرفعال است؛ هیچ گزارشی به‌صورت آزمایشی ذخیره نمی‌شود.
      </p>
      <p className="mt-2 text-sm font-bold" style={{ color: 'var(--primary)' }}>در حال انتقال به Cloudflare</p>
    </section>
  </main>
);
export default ShipmentReportsPage;
