import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';
export const DesktopHomePage: React.FC = () => (
  <CloudflareTransferNotice title="داشبورد دسکتاپ" description="آمار و شاخص‌های خانهٔ دسکتاپ تا انتقال APIهای داشبورد به Cloudflare D1 موقتاً غیرفعال است؛ هیچ آمار صفر یا قدیمی به‌جای دادهٔ جاری نمایش داده نمی‌شود." />
);
export default DesktopHomePage;
