import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CustomsPendingReportPage: React.FC = () => (
  <CloudflareTransferNotice title="گزارش کارهای باقی‌مانده گمرکی" description="تجمیع کارهای باقی‌مانده از گردش‌کار، چک‌لیست، مجوزها و مالی تا انتقال منبع داده و گزارش‌گیری به Cloudflare D1 موقتاً غیرفعال است." />
);
export default CustomsPendingReportPage;
