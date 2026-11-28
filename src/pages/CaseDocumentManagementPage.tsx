import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CaseDocumentManagementPage: React.FC = () => (
  <CloudflareTransferNotice
    title="مدیریت محموله‌های مرتبط با پرونده"
    description="فهرست و ویرایش محموله‌ها در بخش عملیات Cloudflare موجود است؛ اما API حذف امن محموله و مدیریت کامل ارتباطات پرونده هنوز آماده نیست. این صفحه تا تکمیل API یکپارچه غیرفعال است."
  />
);
