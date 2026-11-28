import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const ShippingManagementPage: React.FC = () => (
  <CloudflareTransferNotice
    title="مدیریت کشتیرانی و کشتی‌ها"
    description="ایجاد، انتقال و حذف کشتی‌ها و کشتیرانی‌ها تا آماده‌شدن APIهای مرجع دریایی با کنترل وابستگی محموله‌ها در Cloudflare D1 موقتاً غیرفعال است."
  />
);

export default ShippingManagementPage;
