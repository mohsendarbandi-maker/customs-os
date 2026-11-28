import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const ExitPage: React.FC = () => (
  <CloudflareTransferNotice title="مرحله خروج گمرکی" description="تأیید مجوز خروج، اسناد انبارداری و ثبت نهایی خروج تا انتقال کنترل‌های قانونی و API خروج به Cloudflare D1 موقتاً غیرفعال است." />
);
export default ExitPage;
