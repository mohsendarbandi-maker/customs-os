import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const AdvancedSettingsPage: React.FC = () => (
  <CloudflareTransferNotice
    title="تنظیمات پیشرفته و مدیریت دسترسی"
    description="مدیریت کاربران، نقش‌ها، منابع و لاگ‌های سازمانی تا انتقال امن APIهای مدیریتی و ثبت ممیزی به Cloudflare D1 موقتاً غیرفعال است."
  />
);

export default AdvancedSettingsPage;
