import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const ControlCenterPage: React.FC = () => (
  <CloudflareTransferNotice
    title="مرکز کنترل عملیات"
    description="تجمیع پرونده، محموله، مجوز، خروج، مالی و یادآورها هنوز API گزارش‌گیری سازمانی یکپارچه در Cloudflare D1 ندارد؛ این صفحه برای جلوگیری از نمایش دادهٔ ناقص موقتاً غیرفعال است."
  />
);

export default ControlCenterPage;
