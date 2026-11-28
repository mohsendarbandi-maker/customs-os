import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';

type Props = {
  declarationId: string;
  organizationId: string;
  userId?: string;
  customsRegime: string;
  editable: boolean;
};

export const CustomsTransitReimportWorkflow: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="گردش‌کار ترانزیت و ورود مجدد"
    description="ثبت مراحل ترانزیت، ورود مجدد و اعاده تا آماده‌شدن API امن Cloudflare D1 موقتاً غیرفعال است."
  />
);
export default CustomsTransitReimportWorkflow;
