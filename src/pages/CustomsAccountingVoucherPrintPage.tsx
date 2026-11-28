import React from 'react';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';

export const CustomsAccountingVoucherPrintPage: React.FC = () => (
  <CloudflareTransferNotice title="چاپ سند حسابداری" description="چاپ سند حسابداری تا آماده‌شدن API امن خواندن سند و ردیف‌های آن از Cloudflare D1 موقتاً غیرفعال است." />
);
export default CustomsAccountingVoucherPrintPage;
