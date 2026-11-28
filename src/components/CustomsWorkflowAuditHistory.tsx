import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';

type Props = { declarationId: string; organizationId: string; userId?: string };

export const CustomsWorkflowAuditHistory: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="سابقهٔ ممیزی گردش‌کار گمرکی"
    description="نمایش تاریخچهٔ تغییرات تا انتقال کامل ثبت رویدادها و دسترسی سازمانی به Cloudflare D1 موقتاً غیرفعال است."
  />
);
export default CustomsWorkflowAuditHistory;
