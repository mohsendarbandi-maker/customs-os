import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';

type Props = {
  declarationId: string;
  organizationId: string;
  userId?: string;
  customsRegime: string;
  customsPath: string;
  editable: boolean;
};

export const CustomsDeclarationWorkflow: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="گردش‌کار اظهارنامه"
    description="ثبت مراحل ارزیابی، کارشناسی، صندوق، مجوز بارگیری و خروج تا آماده‌شدن API ممیزی‌شدهٔ Cloudflare D1 موقتاً غیرفعال است."
  />
);
export default CustomsDeclarationWorkflow;
