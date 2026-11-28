import React from 'react';
import { Clock3 } from 'lucide-react';

export const LatestShipmentStatuses: React.FC = () => (
  <section dir="rtl" className="rounded-2xl border p-5"
    style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}>
    <div className="flex items-center gap-2 font-black"><Clock3 size={18}/>جزئیات گردش کار محموله</div>
    <p className="mt-3 text-sm leading-7 app-muted">
      فهرست و اطلاعات پایهٔ محموله‌ها از API محموله‌ها در دسترس است؛ اما نمایش اظهارنامه،
      چک‌لیست‌های گمرکی، وضعیت مالی و کنترل خروج هنوز API یکپارچهٔ D1 ندارد.
      این جزئیات تا انتقال کامل گردش کار نمایش داده نمی‌شوند.
    </p>
    <p className="mt-2 text-sm font-bold" style={{ color: 'var(--primary)' }}>در حال انتقال به Cloudflare</p>
  </section>
);
