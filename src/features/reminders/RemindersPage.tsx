import React from 'react';
import { CloudflareTransferNotice } from '../../components/CloudflareTransferNotice';
export const RemindersPage: React.FC = () => (
  <CloudflareTransferNotice
    title="یادآورهای عملیاتی"
    description="یادآورها در حال انتقال به Cloudflare هستند؛ ثبت، ویرایش، تکرار، واگذاری، تقویم، اعلان Push و پیوند یادآورها تا انتقال API سازمانی و اعلان‌ها به Cloudflare D1 موقتاً غیرفعال است. یادآور جدید یا وضعیت تکمیل‌شده به‌صورت ظاهری ثبت نمی‌شود."
  />
);
export default RemindersPage;
