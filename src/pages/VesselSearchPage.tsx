import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const VesselSearchPage: React.FC = () => (
  <CloudflareTransferNotice
    title="جست‌وجوی اطلاعات کشتی"
    description="جست‌وجوی چندمنبعی مشخصات کشتی تا انتقال سرویس جست‌وجوی IMO و تطبیق منابع به Cloudflare موقتاً غیرفعال است."
  />
);

export default VesselSearchPage;
