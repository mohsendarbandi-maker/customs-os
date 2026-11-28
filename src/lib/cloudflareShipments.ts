export interface CloudflareShipment {
  id: string;
  organization_id: string;
  case_id: string | null;
  registration_order_id: string | null;
  client_id: string | null;
  client_name: string | null;
  vessel_id: string | null;
  vessel_name: string | null;
  shipping_line: string | null;
  bill_of_lading_no: string | null;
  bill_of_lading_year: number | null;
  voyage_no: string | null;
  origin_port: string | null;
  destination_port: string | null;
  cargo_count: number | null;
  cargo_count_unit: string | null;
  net_weight_kg: number | null;
  gross_weight_kg: number | null;
  current_status: string | null;
  current_location: string | null;
  display_name: string | null;
  registration_order_no: string | null;
  customs_regime: string | null;
  sata_code: string | null;
  cargo_description: string | null;
  transport_documents_status: string | null;
  release_invoice_payment_status: string | null;
  created_at: string;
}

export interface CloudflareShipmentInput {
  clientId: string;
  caseId?: string | null;
  registrationOrderId?: string | null;
  shippingLine?: string | null;
  billOfLading?: string | null;
  billOfLadingYear?: number | null;
  voyageNo?: string | null;
  vesselName: string;
  vesselImo?: string | null;
  vesselFlag?: string | null;
  originPort?: string | null;
  destinationPort?: string | null;
  cargoCount: number;
  cargoCountUnit?: string | null;
  netWeightKg: number;
  grossWeightKg: number;
  currentStatus?: string | null;
  currentLocation?: string | null;
  transportDocumentsStatus?: 'not_ready' | 'ready';
  releaseInvoicePaymentStatus?: 'unpaid' | 'paid';
  registrationOrderNo?: string | null;
  customsRegime?: string | null;
  sataCode?: string | null;
  cargoDescription?: string | null;
}

export interface CloudflareShipmentListResponse {
  ok: true;
  items: CloudflareShipment[];
  total: number;
  limit: number;
  offset: number;
}

export interface CloudflareShipmentReferenceData {
  ok: true;
  clients: Array<{ id: string; name: string; national_id: string | null }>;
  vessels: Array<{ id: string; name: string; imo_number: string | null; flag_code: string | null; shipping_line_id: string | null }>;
  shippingLines: Array<{ id: string; name: string; name_fa: string | null }>;
  customsOffices: Array<{ id: string; code: string; name: string; city: string; is_active: boolean }>;
  cases: Array<{ id: string; registration_order_no: string | null }>;
  dataScope: 'authenticated_organization_only';
}

export interface CloudflareShipmentRegistrationOrder {
  id: string;
  client_id: string | null;
  order_number: string;
  order_date: string | null;
  status: string | null;
  case_id: string | null;
  is_closed: boolean;
  value_amount: number | null;
  currency: string | null;
  net_weight_kg: number | null;
  gross_weight_kg: number | null;
  bank_name: string | null;
  bank_branch: string | null;
  bank_branch_code: string | null;
  payment_instrument_code: string | null;
}

export interface CloudflareShipmentRegistrationOrderResponse {
  ok: true;
  items: CloudflareShipmentRegistrationOrder[];
  total: number;
  limit: number;
  offset: number;
}

export class CloudflareShipmentsError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(CloudflareShipmentsError.messageFor(code));
    this.name = 'CloudflareShipmentsError';
  }

  private static messageFor(code: string): string {
    const messages: Record<string, string> = {
      UNAUTHORIZED: 'نشست ورود D1 معتبر نیست؛ دوباره وارد سامانه شوید.',
      FORBIDDEN: 'برای مشاهده یا تغییر محموله مجوز لازم را ندارید.',
      CLIENT_NOT_FOUND: 'صاحب کالا پیدا نشد یا به این سازمان تعلق ندارد.',
      REGISTRATION_ORDER_NOT_FOUND: 'ثبت سفارش انتخاب‌شده پیدا نشد.',
      REGISTRATION_ORDER_CLOSED: 'ثبت سفارش نهایی شده و محموله جدید به آن متصل نمی‌شود.',
      REGISTRATION_ORDER_CLIENT_MISMATCH: 'صاحب کالای محموله باید با صاحب کالای ثبت سفارش یکسان باشد.',
      CASE_NOT_FOUND: 'پرونده انتخاب‌شده پیدا نشد.',
      CASE_CLIENT_MISMATCH: 'صاحب کالای محموله با صاحب کالای پرونده یکسان نیست.',
      DUPLICATE_BILL_OF_LADING: 'این شماره بارنامه با همین خط کشتیرانی و سال قبلاً ثبت شده است.',
      GROSS_WEIGHT_BELOW_NET_WEIGHT: 'وزن ناخالص نمی‌تواند از وزن خالص کمتر باشد.',
      SHIPMENT_REFERENCE_DATA_NOT_READY: 'اطلاعات مرجع محموله در D1 آماده نیست.',
      SHIPMENT_OPTIONS_NOT_READY: 'فهرست ثبت سفارش‌ها در D1 آماده نیست.',
      SHIPMENTS_API_NOT_READY: 'سرویس محموله‌ها یا ساختار D1 آماده نیست.',
      SHIPMENT_WRITE_NOT_CONFIRMED: 'ذخیره محموله از سوی D1 تأیید نشد.',
      ORIGIN_FORBIDDEN: 'درخواست از مبدأ غیرمجاز ارسال شده است.',
    };
    return messages[code] || 'عملیات محموله در Cloudflare D1 انجام نشد: ' + code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new CloudflareShipmentsError('NETWORK_ERROR', 0);
  }

  let body: Record<string, unknown> | null;
  try {
    body = await response.json() as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!body) throw new CloudflareShipmentsError('INVALID_API_RESPONSE', response.status);
  if (!response.ok || body.ok === false) {
    const code = typeof body.error === 'string' ? body.error : 'REQUEST_FAILED';
    throw new CloudflareShipmentsError(code, response.status);
  }
  return body as T;
}

export const cloudflareShipmentsApi = {
  list: (options: { search?: string; limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams({
      limit: String(options.limit ?? 100),
      offset: String(options.offset ?? 0),
    });
    if (options.search?.trim()) query.set('search', options.search.trim());
    return request<CloudflareShipmentListResponse>('/api/shipments?' + query.toString());
  },
  get: (id: string) => request<{ ok: true; shipment: CloudflareShipment }>(
    '/api/shipments/' + encodeURIComponent(id),
  ),
  referenceData: () => request<CloudflareShipmentReferenceData>('/api/shipments/reference-data'),
  registrationOrders: (options: { limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams({
      limit: String(options.limit ?? 100),
      offset: String(options.offset ?? 0),
    });
    return request<CloudflareShipmentRegistrationOrderResponse>('/api/shipments/registration-orders?' + query.toString());
  },
  create: (input: CloudflareShipmentInput) => request<{ ok: true; shipment: CloudflareShipment }>(
    '/api/shipments',
    { method: 'POST', body: JSON.stringify(input) },
  ),
  update: (id: string, input: CloudflareShipmentInput) => request<{ ok: true; shipment: CloudflareShipment }>(
    '/api/shipments/' + encodeURIComponent(id),
    { method: 'PATCH', body: JSON.stringify(input) },
  ),
};
