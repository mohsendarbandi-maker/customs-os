import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';

type Props = {
  declarationId: string;
  organizationId: string;
  userId?: string;
  customsRegime: string;
  editable: boolean;
};

export const CustomsTemporaryImportWorkflow: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="گردش‌کار ورود موقت"
    description="ثبت تضمین، دورهٔ استفاده، تمدید و خروج مجدد تا انتقال امن API و قواعد عملیاتی به Cloudflare D1 موقتاً غیرفعال است."
  />
);
export default CustomsTemporaryImportWorkflow;
