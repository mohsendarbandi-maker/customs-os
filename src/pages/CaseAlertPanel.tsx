import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CaseAlertPanel: React.FC = () => (
  <CloudflareTransferNotice
    compact
    title="هشدارهای پرونده"
    description="داده‌های اظهارنامه، اسناد و مجوزها برای تولید هشدار معتبر هنوز به D1 منتقل نشده‌اند."
  />
);
export default CaseAlertPanel;
