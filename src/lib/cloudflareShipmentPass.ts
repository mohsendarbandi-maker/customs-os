export type CloudflareShipmentShipPassState = {
  ship_passed: boolean;
  transport_documents_status: string | null;
  ship_passed_at?: string | null;
  ship_passed_by?: string | null;
};

const request = async (shipmentId: string, method: 'GET' | 'POST', passed?: boolean) => {
  const response = await fetch('/api/shipments/' + encodeURIComponent(shipmentId) + (method === 'POST' ? '/ship-pass' : ''), {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify({ passed }) : undefined,
  });
  const result = await response.json().catch(() => ({})) as {
    ok?: boolean; error?: string;
    shipment?: { ship_passed?: boolean | number; transport_documents_status?: string | null; ship_passed_at?: string | null; ship_passed_by?: string | null };
  };
  if (!response.ok || !result.ok || !result.shipment) {
    const messages: Record<string, string> = {
      TRANSPORT_DOCUMENTS_NOT_READY: 'ابتدا در مرحله ۱ وضعیت اسناد حمل را «آماده» کنید.',
      SHIPMENT_NOT_FOUND: 'محموله پیدا نشد یا به این سازمان تعلق ندارد.',
      FORBIDDEN: 'دسترسی تأیید پاس کشتی برای این نقش مجاز نیست.',
    };
    throw new Error(messages[result.error || ''] || result.error || 'ثبت وضعیت پاس کشتی ناموفق بود.');
  }
  return {
    ship_passed: Boolean(result.shipment.ship_passed),
    transport_documents_status: result.shipment.transport_documents_status || null,
    ship_passed_at: result.shipment.ship_passed_at || null,
    ship_passed_by: result.shipment.ship_passed_by || null,
  } satisfies CloudflareShipmentShipPassState;
};

export const getCloudflareShipmentShipPass = (shipmentId: string) => request(shipmentId, 'GET');
export const setCloudflareShipmentShipPass = (shipmentId: string, passed: boolean) => request(shipmentId, 'POST', passed);
