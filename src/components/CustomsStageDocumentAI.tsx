import React from 'react';
import { CloudflareTransferNotice } from './CloudflareTransferNotice';
import type { CustomsOperationSection } from '../lib/customsDocumentAI';

type Props = {
  declarationId: string;
  shipmentId: string;
  organizationId: string;
  section: CustomsOperationSection;
  editable: boolean;
};

export const CustomsStageDocumentAI: React.FC<Props> = ({ section }) => (
  <CloudflareTransferNotice
    title="استخراج هوشمند اسناد گمرکی"
    description={`استخراج، ثبت نتایج و اتصال خروجی هوش مصنوعی به مرحلهٔ «${section}» تا انتقال API استخراج و ذخیرهٔ نتایج به Cloudflare D1 موقتاً غیرفعال است.`}
  />
);
export default CustomsStageDocumentAI;
