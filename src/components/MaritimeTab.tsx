import React from 'react';
type Props = { caseId: string; onMessage?: (type: 'success' | 'error' | 'info', text: string) => void };
export const MaritimeTab: React.FC<Props> = () => (
  <section dir="rtl" className="rounded-2xl border app-border bg-[var(--surface)] p-4 text-sm app-muted" role="status">
    اطلاعات حمل دریایی و رهگیری در حال انتقال به Cloudflare است؛ تا آماده‌شدن API مربوط، ثبت رویداد و تغییر وضعیت غیرفعال است.
  </section>
);
