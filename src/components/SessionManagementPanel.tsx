import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';
export function SessionManagementPanel(): React.ReactElement {
  return <CloudflareTransferNotice title="مدیریت نشست‌ها و دستگاه‌ها" description="فهرست دستگاه‌ها، لغو نشست‌های دیگر و اعلان ابطال نشست تا آماده‌شدن API احراز هویت و مدیریت دستگاه در Cloudflare موقتاً غیرفعال است." />;
}
