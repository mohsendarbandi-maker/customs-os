import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const VesselTrackingPage: React.FC = () => (
  <CloudflareTransferNotice
    title="رهگیری موقعیت کشتی"
    description="نمایش و به‌روزرسانی موقعیت کشتی تا آماده‌شدن API دریایی Cloudflare و کنترل تازگی و منشأ موقعیت‌ها موقتاً غیرفعال است."
  />
);

export default VesselTrackingPage;
