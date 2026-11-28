import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const ShareImportPage: React.FC = () => (
  <CloudflareTransferNotice
    title="دریافت فایل و اشتراک‌گذاری"
    description="ساخت و لغو توکن اشتراک‌گذاری و دریافت فایل از مسیر پیام‌رسان تا انتقال امن API توکن و وب‌هوک به Cloudflare موقتاً غیرفعال است."
  />
);

export default ShareImportPage;
