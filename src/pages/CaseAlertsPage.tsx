import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CaseAlertsPage: React.FC = () => (
  <CloudflareTransferNotice
    
    title="هشدارهای پرونده"
    description="محاسبهٔ هشدارها به اسناد گمرکی، اظهارنامه‌ها و مجوزها وابسته است و API یکپارچهٔ D1 برای این داده‌ها آماده نیست. هیچ هشدار ناقص یا ساختگی نمایش داده نمی‌شود."
  />
);
export default CaseAlertsPage;
