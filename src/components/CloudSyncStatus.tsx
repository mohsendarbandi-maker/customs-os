import React from 'react';
import { CloudOff } from 'lucide-react';
type CloudSyncStatusProps = { online: boolean; enabled: boolean };
export const CloudSyncStatus: React.FC<CloudSyncStatusProps> = ({ online, enabled }) => (
  <div className="inline-flex items-center gap-2 rounded-xl border app-border px-3 py-2 text-xs app-muted" role="status" aria-live="polite" title="همگام‌سازی ابری در حال انتقال به Cloudflare است.">
    <CloudOff size={15} />
    <span>{enabled && online ? 'همگام‌سازی ابری در حال انتقال' : 'همگام‌سازی ابری غیرفعال'}</span>
  </div>
);
