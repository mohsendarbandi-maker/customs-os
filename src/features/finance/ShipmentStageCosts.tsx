import React from 'react';
import type { ShipmentCostStage } from './shipmentCosts';

type Props = {
  stage: ShipmentCostStage;
  shipmentId?: string;
  shipment?: { id?: string | null } | null;
  allowStageSelection?: boolean;
};

export const ShipmentStageCosts: React.FC<Props> = ({ stage }) => (
  <span
    role="status"
    aria-label={`ثبت هزینهٔ مرحلهٔ ${stage} در حال انتقال`}
    className="inline-flex items-center rounded-lg border app-border px-3 py-2 text-[10px] app-muted"
  >
    ثبت هزینه در حال انتقال به Cloudflare
  </span>
);
