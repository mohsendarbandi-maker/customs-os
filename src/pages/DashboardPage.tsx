import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const DashboardPage: React.FC = () => (
  <CloudflareTransferNotice
    title="داشبورد عملیاتی"
    description="کارت‌های عملیاتی و میانبرهای متکی به RPCهای قدیمی تا انتقال APIهای داشبورد و کنترل سازمانی به Cloudflare D1 موقتاً غیرفعال هستند."
  />
);

export default DashboardPage;
