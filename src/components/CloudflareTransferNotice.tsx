import React from 'react';
import { Clock3 } from 'lucide-react';

export const CloudflareTransferNotice: React.FC<{
  title: string;
  description: string;
  compact?: boolean;
}> = ({ title, description, compact = false }) => (
  <section dir="rtl" className={compact ? 'rounded-xl border app-border bg-[var(--surface)] p-4' : 'min-h-[55vh] grid place-items-center p-5'}>
    <div className={compact ? 'text-right' : 'w-full max-w-xl rounded-2xl border app-border bg-[var(--surface)] p-6 md:p-8 text-center'}>
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--bg)] text-[var(--primary)]">
        <Clock3 size={21}/>
      </span>
      <h1 className="mt-3 text-lg font-black" style={{ color: 'var(--text)' }}>{title}</h1>
      <p className="mt-2 text-sm leading-7 app-muted">{description}</p>
      <p className="mt-2 text-sm font-bold" style={{ color: 'var(--primary)' }}>در حال انتقال به Cloudflare</p>
    </div>
  </section>
);
