import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CaspianMaritimePage: React.FC = () => (
  <CloudflareTransferNotice
    title="شرایط دریای خزر و AIS"
    description="اطلاعات زندهٔ AIS، ثبت موقعیت، همگام‌سازی کشتی‌ها و سوابق بندری به API دریایی کامل و قابل اتکای Cloudflare نیاز دارد؛ این بخش موقتاً غیرفعال است."
  />
);

export default CaspianMaritimePage;
