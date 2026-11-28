import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const PdfStudioPage: React.FC = () => (
  <CloudflareTransferNotice
    title="استودیوی PDF"
    description="انتخاب اسناد از بایگانی، ذخیره نمونه‌های تشخیص و پیوند خروجی به پرونده تا تکمیل یکپارچگی امن PDF Studio با Cloudflare File Manager موقتاً غیرفعال است."
  />
);

export default PdfStudioPage;
