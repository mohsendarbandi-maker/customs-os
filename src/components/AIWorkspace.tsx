import React from 'react';
export const AIWorkspace: React.FC<{ pageContext?: string }> = () => (
  <aside dir="rtl" className="ai-workspace-migration-notice text-xs app-muted" role="status" aria-live="polite">
    دستیار هوشمند، استخراج اسناد و ذخیرهٔ شواهد تا آماده‌شدن APIهای Cloudflare موقتاً غیرفعال است.
  </aside>
);
