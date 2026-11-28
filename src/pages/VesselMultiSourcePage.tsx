import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const VesselMultiSourcePage: React.FC = () => (
  <CloudflareTransferNotice
    title="تطبیق چندمنبعی کشتی"
    description="تطبیق شناسه و مشخصات کشتی میان منابع خارجی تا انتقال API اعتبارسنجی و ثبت منبع داده به Cloudflare موقتاً غیرفعال است."
  />
);

export default VesselMultiSourcePage;
