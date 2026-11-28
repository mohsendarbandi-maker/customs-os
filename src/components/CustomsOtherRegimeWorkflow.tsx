import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';

type Props = {
  declarationId: string;
  organizationId: string;
  userId?: string;
  customsRegime: string;
  editable: boolean;
};

export const CustomsOtherRegimeWorkflow: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="گردش‌کار سایر رویه‌های گمرکی"
    description="فرم‌های اختصاصی رویه‌های گمرکی تا آماده‌شدن API معادل و آزمون‌های یکپارچگی Cloudflare D1 موقتاً غیرفعال هستند."
  />
);
export default CustomsOtherRegimeWorkflow;
