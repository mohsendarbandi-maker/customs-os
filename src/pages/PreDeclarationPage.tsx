import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const PreDeclarationPage: React.FC = () => (
  <CloudflareTransferNotice title="مرحله قبل از اظهار" description="ثبت اطلاعات پیش‌اظهار، مجوزها، قبض انبار و اتصال دستور ثبت تا انتقال کامل API و اعتبارسنجی‌ها به Cloudflare D1 موقتاً غیرفعال است." />
);
export default PreDeclarationPage;
