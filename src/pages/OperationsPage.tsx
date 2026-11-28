import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const OperationsPage: React.FC = () => (
  <CloudflareTransferNotice title="مدیریت عملیات گمرکی" description="ایجاد و ویرایش پرونده و گردش‌کار عملیاتی این صفحه هنوز API کامل Cloudflare D1 ندارد و برای جلوگیری از ثبت ناقص موقتاً غیرفعال است." />
);
export default OperationsPage;
