import React from 'react';

type CloudflareTransferNoticeProps = { title: string; description?: string };

export const CloudflareTransferNotice: React.FC<CloudflareTransferNoticeProps> = ({ title, description }) => (
  <main dir="rtl" className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-5">
    <section className="w-full max-w-xl rounded-2xl border app-border bg-[var(--surface)] p-6 md:p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary)]/10 text-[var(--primary)]">
        <span className="text-2xl" aria-hidden="true">↻</span>
      </div>
      <div className="text-[10px] font-black tracking-widest app-muted">CUSTOMS OS · CLOUDFLARE D1</div>
      <h1 className="mt-3 text-xl md:text-2xl font-black">{title} در حال انتقال به Cloudflare</h1>
      <p className="mt-3 text-sm leading-7 app-muted">
        {description || 'API کامل و کنترل‌های لازم این بخش هنوز در Cloudflare D1 آماده نشده است. برای جلوگیری از نمایش اطلاعات ناقص یا ثبت تغییرات نادرست، این بخش موقتاً غیرفعال است.'}
      </p>
    </section>
  </main>
);
