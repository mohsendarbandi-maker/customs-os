import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';
export const MainMenuPage: React.FC = () => (
  <CloudflareTransferNotice title="مرکز عملیات و گزارش‌ها" description="تجمیع اطلاعات پرونده، محموله، مجوز خروج و مالی تا ایجاد API گزارش‌گیری سازمانی در Cloudflare D1 موقتاً غیرفعال است." />
);
export default MainMenuPage;
