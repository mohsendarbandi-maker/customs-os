import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const PaymentRequestPrintPage: React.FC = () => (
  <CloudflareTransferNotice title="چاپ درخواست وجه" description="نمایش و چاپ درخواست وجه تا آماده‌شدن API امن دریافت اطلاعات درخواست، مشتری، محموله و ردیف‌ها از Cloudflare D1 موقتاً غیرفعال است." />
);
export default PaymentRequestPrintPage;
