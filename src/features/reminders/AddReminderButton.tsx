import React from 'react';
type Props = {
  entityType: 'customs_documents' | 'shipment_documents' | 'documents' | 'shipments' | 'cases' | 'finance_invoices' | 'clients';
  entityId: string;
  defaultTitle: string;
};
export const AddReminderButton: React.FC<Props> = () => (
  <button type="button" disabled aria-disabled="true" title="یادآورها در حال انتقال به Cloudflare هستند." className="min-h-11 min-w-11 rounded-xl border app-border px-3 text-xs app-muted opacity-70">
    یادآور در حال انتقال
  </button>
);
