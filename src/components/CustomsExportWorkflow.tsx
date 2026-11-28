import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';

type Props = {
  declarationId: string;
  organizationId: string;
  userId?: string;
  customsRegime: string;
  editable: boolean;
};

export const CustomsExportWorkflow: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="گردش‌کار صادرات"
    description="ثبت و تغییر مراحل صادرات تا انتقال کامل داده‌ها، کنترل دسترسی و سابقهٔ ممیزی به Cloudflare D1 موقتاً غیرفعال است."
  />
);
export default CustomsExportWorkflow;
