import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const ClientDocumentManagerPage: React.FC = () => (
  <CloudflareTransferNotice
    title="مدارک صاحبان کالا"
    description="این بخش هنوز از API یکپارچهٔ Cloudflare File Manager برای فهرست، آپلود، دانلود، بایگانی و حذف امن استفاده نمی‌کند. تا انتقال کامل اسناد شرکت به همان مخزن فایل، این صفحه غیرفعال است."
  />
);
