import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const SettingsEnterprisePage: React.FC = () => (
  <CloudflareTransferNotice
    title="تنظیمات سازمان"
    description="خواندن و ذخیرهٔ تنظیمات کاربر و سازمان، مدیریت کاربران و تغییر مشخصات شرکت تا آماده‌شدن APIهای احراز هویت و تنظیمات سازمانی Cloudflare D1 موقتاً غیرفعال است."
  />
);

export default SettingsEnterprisePage;
