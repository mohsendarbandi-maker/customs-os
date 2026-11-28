import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CustomsDocumentManagerPage: React.FC = () => (
  <CloudflareTransferNotice title="مدیریت اسناد گمرکی" description="اتصال اسناد به اظهارنامه، دسته‌بندی عملیاتی و مدیریت اسناد مرحله‌ای هنوز API کامل Cloudflare D1 ندارد و موقتاً غیرفعال است. برای مدیریت عمومی فایل‌ها از بخش فایل‌منیجر استفاده کنید." />
);
export default CustomsDocumentManagerPage;
