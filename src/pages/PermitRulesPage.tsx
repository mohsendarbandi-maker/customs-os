import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const PermitRulesPage: React.FC = () => (
  <CloudflareTransferNotice
    title="قواعد مجوز و یادگیری عملیات"
    description="ایجاد، ویرایش و حذف قواعد مجوز و تغییر قواعد یادگرفته‌شده تا انتقال کامل API، محدودسازی سازمانی و ثبت تاریخچه به Cloudflare D1 موقتاً غیرفعال است."
  />
);

export default PermitRulesPage;
