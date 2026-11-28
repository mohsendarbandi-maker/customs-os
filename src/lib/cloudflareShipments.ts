export interface CloudflareShipmentRecord {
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
  transport_documents_status: 'not_ready' | 'ready' | null;
  release_invoice_payment_status: 'unpaid' | 'paid' | null;
  created_at: string;
  registration_order_no: string | null;
  customs_regime: string | null;
  sata_code: string | null;
  cargo_description: string | null;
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

export interface CloudflareShipmentRegistrationOrder {
  id: string;
  client_id: string | null;
  order_number: string;
  is_closed: boolean;
  case_id: string | null;
  bank_name?: string | null;
  bank_branch?: string | null;
  bank_branch_code?: string | null;
  payment_instrument_code?: string | null;
}

export interface CloudflareShipmentsListResponse {
  ok: true;
  items: CloudflareShipmentRecord[];
  total: number;
  limit: number;
  offset: number;
}

export class CloudflareShipmentsApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly shipmentId?: string;

  constructor(code: string, status: number, shipmentId?: string) {
    const messages: Record<string, string> = {
      UNAUTHORIZED: 'نشست ورود معتبر نیست؛ دوباره وارد شوید.',
      FORBIDDEN: 'دسترسی لازم برای ثبت یا مشاهده محموله‌ها وجود ندارد.',
      CLIENT_REQUIRED: 'انتخاب صاحب کالا الزامی است.',
      CLIENT_NOT_FOUND: 'صاحب کالای انتخاب‌شده پیدا نشد یا به این سازمان تعلق ندارد.',
      VESSEL_REQUIRED: 'نام کشتی الزامی است.',
      CASE_NOT_FOUND: 'پروندهٔ متصل به محموله پیدا نشد.',
      CASE_CLIENT_MISMATCH: 'صاحب کالای محموله با صاحب کالای پرونده یکسان نیست.',
      REGISTRATION_ORDER_NOT_FOUND: 'ثبت سفارش متصل به محموله پیدا نشد.',
      REGISTRATION_ORDER_CLOSED: 'ثبت سفارش نهایی شده است و محمولهٔ جدید نمی‌پذیرد.',
      REGISTRATION_ORDER_CLIENT_MISMATCH: 'صاحب کالای محموله با صاحب کالای ثبت سفارش یکسان نیست.',
      DUPLICATE_BILL_OF_LADING: 'این بارنامه با همین کشتیرانی و سال قبلاً ثبت شده است.',
      GROSS_WEIGHT_BELOW_NET_WEIGHT: 'وزن ناخالص نمی‌تواند از وزن خالص کمتر باشد.',
      INVALID_CARGO_COUNT: 'تعداد کالا معتبر نیست.',
      INVALID_NET_WEIGHT_KG: 'وزن خالص معتبر نیست.',
      INVALID_GROSS_WEIGHT_KG: 'وزن ناخالص معتبر نیست.',
      INVALID_IMO: 'شماره IMO باید دقیقاً ۷ رقم باشد.',
      SHIPMENTS_API_NOT_READY: 'سرویس محموله‌ها یا ساختار D1 هنوز آماده نیست.',
      SHIPMENT_WRITE_NOT_CONFIRMED: 'ذخیره محموله توسط پایگاه داده تأیید نشد.',
      ORIGIN_FORBIDDEN: 'درخواست از مبدأ غیرمجاز ارسال شده است.',
      INVALID_REQUEST: 'اطلاعات ارسالی محموله معتبر نیست.',
    };
    super(messages[code] || 'عملیات محموله انجام نشد. لطفاً اطلاعات را بررسی و دوباره تلاش کنید.');
    this.name = 'CloudflareShipmentsApiError';
    this.code = code;
    this.status = status;
    this.shipmentId = shipmentId;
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
    throw new CloudflareShipmentsApiError('NETWORK_ERROR', 0);
  }

  let payload: Record<string, unknown>;
  try {
    payload = await response.json() as Record<string, unknown>;
  } catch {
    throw new CloudflareShipmentsApiError('INVALID_API_RESPONSE', response.status);
  }
  if (!response.ok) {
    throw new CloudflareShipmentsApiError(
      typeof payload.error === 'string' ? payload.error : 'REQUEST_FAILED',
      response.status,
      typeof payload.shipmentId === 'string' ? payload.shipmentId : undefined,
    );
  }
  return payload as T;
}

export const cloudflareShipmentsApi = {
  list: (options: { search?: string; limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams();
    query.set('limit', String(Math.min(200, Math.max(1, options.limit ?? 100))));
    query.set('offset', String(Math.max(0, options.offset ?? 0)));
    if (options.search?.trim()) query.set('search', options.search.trim());
    return request<CloudflareShipmentsListResponse>('/api/shipments?' + query.toString());
  },
  registrationOrders: (options: { limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams();
    query.set('limit', String(Math.min(100, Math.max(1, options.limit ?? 100))));
    query.set('offset', String(Math.max(0, options.offset ?? 0)));
    return request<{ ok: true; items: CloudflareShipmentRegistrationOrder[]; total: number; limit: number; offset: number }>(
      '/api/shipments/registration-orders?' + query.toString(),
    );
  },
  get: (id: string) => request<{ ok: true; shipment: CloudflareShipmentRecord }>(
    '/api/shipments/' + encodeURIComponent(id),
  ),
  create: (input: CloudflareShipmentInput) => request<{ ok: true; shipment: CloudflareShipmentRecord }>(
    '/api/shipments',
    { method: 'POST', body: JSON.stringify(input) },
  ),
  update: (id: string, input: CloudflareShipmentInput) => request<{ ok: true; shipment: CloudflareShipmentRecord }>(
    '/api/shipments/' + encodeURIComponent(id),
    { method: 'PATCH', body: JSON.stringify(input) },
  ),
};
