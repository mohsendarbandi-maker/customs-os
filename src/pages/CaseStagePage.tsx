import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CaseStagePage: React.FC = () => (
  <CloudflareTransferNotice
    
    title="مراحل و جزئیات پرونده"
    description="API فعلی فقط اطلاعات پایه و تاریخچهٔ پرونده را می‌خواند؛ داده‌های shipment_customs_data، اظهارنامه و چک‌لیست‌های مرحله‌ای هنوز منتقل نشده‌اند. این نما تا آماده‌شدن API واقعی غیرفعال است."
  />
);
export default CaseStagePage;
