export interface ShipmentCustomsOffice {
  id:string;code:string;name:string;city:string;is_active:boolean|number;
}
export interface ShipmentCustomsRegistrationOrder {
  id:string;order_number:string;order_date:string|null;currency:string|null;
  bank_name:string|null;bank_branch:string|null;bank_branch_code:string|null;
  payment_instrument_code:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;
  value_amount:number|null;client_id:string|null;case_id:string|null;is_closed:boolean|number|null;
}
export interface ShipmentCustomsData {
  shipment_id:string;organization_id:string;customs_office_id:string|null;customs_regime:string|null;
  vessel_type:string|null;registration_order_no:string|null;registration_order_date_shamsi:string|null;
  proforma_no:string|null;invoice_no:string|null;proforma_date:string|null;invoice_date:string|null;
  package_count:number|null;warehouse_receipt_no:string|null;warehouse_receipt_date_shamsi:string|null;
  cargo_description:string|null;origin_country:string|null;transaction_country:string|null;
  delivery_term:string|null;invoice_amount:number|null;invoice_currency:string|null;
  bank_name:string|null;bank_branch:string|null;bank_branch_code:string|null;lc_number:string|null;
  duty_rate:number|null;tariff_code:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;
  bill_of_lading:string|null;insurance_irr:number|null;required_documents:string|null;sata_code:string|null;
  source_method:string|null;source_text:string|null;created_at:string|null;updated_at:string|null;
}
export interface ShipmentCustomsRecord {
  id:string;organization_id:string;case_id:string|null;client_id:string|null;registration_order_id:string|null;
  customs_office_id:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;cargo_count:number|null;
  cargo_count_unit:string|null;bill_of_lading_no:string|null;case_registration_order_no:string|null;case_proforma_no:string|null;
}
export interface ShipmentCustomsResponse {
  ok:true;shipment:ShipmentCustomsRecord;customsData:ShipmentCustomsData|null;
  customsOfficeId:string|null;customsRegime:string|null;registrationOrder:ShipmentCustomsRegistrationOrder|null;
  registrationOrders:ShipmentCustomsRegistrationOrder[];customsOffices:ShipmentCustomsOffice[];
}
export interface ShipmentCustomsInput {
  customsOfficeId:string;customsRegime:string;registrationOrderId?:string|null;
  vesselType?:string|null;registrationOrderNo?:string|null;registrationOrderDateShamsi?:string|null;
  proformaNo?:string|null;invoiceNo?:string|null;proformaDate?:string|null;invoiceDate?:string|null;
  packageCount:number|null;warehouseReceiptNo?:string|null;warehouseReceiptDateShamsi?:string|null;
  cargoDescription?:string|null;originCountry?:string|null;transactionCountry?:string|null;deliveryTerm?:string|null;
  invoiceAmount:number|null;invoiceCurrency?:string|null;bankName?:string|null;bankBranch?:string|null;
  bankBranchCode?:string|null;lcNumber?:string|null;dutyRate:number|null;tariffCode?:string|null;
  netWeightKg:number|null;grossWeightKg:number|null;billOfLading?:string|null;insuranceIrr:number|null;
  requiredDocuments?:string|null;sataCode?:string|null;sourceMethod:'manual'|'smart-paste';sourceText?:string|null;
}
export class ShipmentCustomsDataApiError extends Error {
  code:string;status:number;
  constructor(code:string,status:number){
    const labels:Record<string,string>={
      UNAUTHORIZED:'نشست معتبر نیست؛ دوباره وارد شوید.',
      FORBIDDEN:'مجوز مشاهده یا ویرایش پیش‌اظهار را ندارید.',
      SHIPMENT_NOT_FOUND:'محموله در سازمان شما پیدا نشد.',
      CUSTOMS_OFFICE_REQUIRED:'انتخاب گمرک محل اظهار الزامی است.',
      CUSTOMS_OFFICE_NOT_FOUND:'گمرک انتخاب‌شده معتبر یا فعال نیست.',
      CUSTOMS_REGIME_REQUIRED:'انتخاب رویهٔ گمرکی الزامی است.',
      REGISTRATION_ORDER_NOT_FOUND:'دستور ثبت سفارش در این سازمان پیدا نشد.',
      REGISTRATION_ORDER_AMBIGUOUS:'چند دستور ثبت با این شماره وجود دارد؛ از فهرست، مورد دقیق را انتخاب کنید.',
      REGISTRATION_ORDER_CLOSED:'دستور ثبت سفارش بسته شده و ظرفیت جدید نمی‌پذیرد.',
      REGISTRATION_ORDER_CLIENT_MISMATCH:'صاحب کالای محموله با صاحب کالای دستور ثبت سفارش یکسان نیست.',
      REGISTRATION_ORDER_CASE_MISMATCH:'دستور ثبت سفارش به پرونده دیگری متصل است.',
      REGISTRATION_ORDER_NET_WEIGHT_EXCEEDED:'مجموع وزن خالص محموله‌های متصل از ظرفیت دستور ثبت سفارش بیشتر می‌شود.',
      REGISTRATION_ORDER_GROSS_WEIGHT_EXCEEDED:'مجموع وزن ناخالص محموله‌های متصل از ظرفیت دستور ثبت سفارش بیشتر می‌شود.',
      REGISTRATION_ORDER_VALUE_EXCEEDED:'مجموع ارزش فاکتور محموله‌های متصل از ارزش دستور ثبت سفارش بیشتر می‌شود.',
      GROSS_WEIGHT_BELOW_NET_WEIGHT:'وزن ناخالص نمی‌تواند از وزن خالص کمتر باشد.',
      ORIGIN_FORBIDDEN:'درخواست از مبدأ غیرمجاز ارسال شده است.',
      CUSTOMS_DATA_WRITE_NOT_CONFIRMED:'ذخیره اطلاعات پیش‌اظهار در D1 تأیید نشد.',
      CUSTOMS_DATA_API_NOT_READY:'سرویس پیش‌اظهار Cloudflare آماده نیست. اطلاعات فرم حفظ شده است.',
    };
    super(labels[code]||'عملیات پیش‌اظهار انجام نشد. اطلاعات فرم را بررسی کنید.');
    this.name='ShipmentCustomsDataApiError';this.code=code;this.status=status;
  }
}
async function request(path:string,init:RequestInit={}):Promise<ShipmentCustomsResponse>{
  let response:Response;
  try{
    response=await fetch(path,{...init,credentials:'same-origin',cache:'no-store',
      headers:{Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...init.headers}});
  }catch{throw new ShipmentCustomsDataApiError('NETWORK_ERROR',0);}
  let payload:Record<string,unknown>;
  try{payload=await response.json() as Record<string,unknown>;}
  catch{throw new ShipmentCustomsDataApiError('INVALID_API_RESPONSE',response.status);}
  if(!response.ok)throw new ShipmentCustomsDataApiError(typeof payload.error==='string'?payload.error:'REQUEST_FAILED',response.status);
  return payload as unknown as ShipmentCustomsResponse;
}
export const cloudflareShipmentCustomsDataApi={
  get:(shipmentId:string)=>request('/api/shipments/'+encodeURIComponent(shipmentId)+'/customs-data'),
  save:(shipmentId:string,input:ShipmentCustomsInput)=>request(
    '/api/shipments/'+encodeURIComponent(shipmentId)+'/customs-data',
    {method:'PUT',body:JSON.stringify(input)},
  ),
};
