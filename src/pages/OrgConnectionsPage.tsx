import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const OrgConnectionsPage: React.FC = () => (
  <CloudflareTransferNotice
    title="اتصال سازمان‌ها"
    description="مدیریت درخواست اتصال بین شرکت‌ها هنوز API امن و مستقل Cloudflare D1 ندارد. ایجاد، پذیرش و لغو اتصال تا تکمیل احراز هویت دوطرفه و ثبت رویدادهای حسابرسی غیرفعال است؛ هیچ اتصال ساختگی ثبت نمی‌شود."
  />
);

export default OrgConnectionsPage;
