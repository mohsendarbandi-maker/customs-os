import React from 'react';
import { CloudflareTransferNotice } from '../../components/CloudflareTransferNotice';

type Props = {
  shipment: unknown;
  profile: unknown;
  onChanged: () => Promise<void> | void;
  fixedStage?: string;
  initialStage?: string;
  autoOpenOnMount?: boolean;
};

export const ShipmentCostsPanel: React.FC<Props> = () => (
  <CloudflareTransferNotice
    title="هزینه‌های محموله"
    description="ثبت، ویرایش، تأیید، بایگانی و پیوست رسید هزینه‌ها تا آماده‌شدن API مالی و ذخیره‌سازی امن Cloudflare D1 موقتاً غیرفعال است."
  />
);
