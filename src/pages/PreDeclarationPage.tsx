import React,{useCallback,useEffect,useMemo,useState}from'react';
import{Link,useSearchParams}from'react-router-dom';
import{ArrowLeft,CheckCircle2,ClipboardCopy,FileText,Loader2,RefreshCw,Save,ShieldCheck}from'lucide-react';
import{cloudflareShipmentCustomsDataApi,ShipmentCustomsDataApiError,type ShipmentCustomsInput,type ShipmentCustomsResponse}from'../lib/cloudflareShipmentCustomsData';

type FormState={
  customsOfficeId:string;customsRegime:string;registrationOrderId:string;registrationOrderNo:string;
  registrationOrderDateShamsi:string;proformaDate:string;invoiceDate:string;vesselType:string;packageCount:string;warehouseReceiptNo:string;
  warehouseReceiptDateShamsi:string;proformaNo:string;invoiceNo:string;cargoDescription:string;
  originCountry:string;transactionCountry:string;deliveryTerm:string;invoiceAmount:string;invoiceCurrency:string;
  bankName:string;bankBranch:string;bankBranchCode:string;lcNumber:string;dutyRate:string;tariffCode:string;
  netWeightKg:string;grossWeightKg:string;billOfLading:string;insuranceIrr:string;requiredDocuments:string;
  sataCode:string;sourceText:string;
};
const emptyForm=():FormState=>({
  customsOfficeId:'',customsRegime:'',registrationOrderId:'',registrationOrderNo:'',
  registrationOrderDateShamsi:'',proformaDate:'',invoiceDate:'',vesselType:'',packageCount:'',warehouseReceiptNo:'',
  warehouseReceiptDateShamsi:'',proformaNo:'',invoiceNo:'',cargoDescription:'',originCountry:'',
  transactionCountry:'',deliveryTerm:'',invoiceAmount:'',invoiceCurrency:'USD',bankName:'',
  bankBranch:'',bankBranchCode:'',lcNumber:'',dutyRate:'',tariffCode:'',netWeightKg:'',
  grossWeightKg:'',billOfLading:'',insuranceIrr:'',requiredDocuments:'',sataCode:'',sourceText:'',
});
const display=(value:unknown)=>value===null||value===undefined?'':String(value);
const toPersianDate=(value:string|null|undefined)=>{
  if(!value)return '';
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return value;
  const parts=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(item=>item.type===type)?.value||'';
  return part('year')+'/'+part('month')+'/'+part('day');
};
const numberValue=(value:string):number|null=>{
  const normalized=value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,]/g,'').trim();
  if(!normalized)return null;
  const parsed=Number(normalized);
  return Number.isFinite(parsed)?parsed:null;
};
const regimeOptions:Array<[string,string]>=[
  ['import_definitive','واردات قطعی'],['export_definitive','صادرات قطعی'],
  ['temporary_export','صادرات موقت'],['import_temporary','ورود موقت'],
  ['temporary_processing','ورود موقت برای پردازش'],['re_export','مرجوعی / اعاده به خارج'],
  ['external_transit','ترانزیت خارجی'],['internal_transit','ترانزیت داخلی'],
  ['re_import','ورود مجدد'],['cabotage','کابوتاژ'],['customs_warehouse','ورود به انبار گمرکی'],
  ['free_zone','رویه منطقه آزاد'],['other','سایر رویه‌ها'],
];
const fromResponse=(data:ShipmentCustomsResponse):FormState=>{
  const d=data.customsData;
  const order=data.registrationOrder;
  return{
    customsOfficeId:data.customsOfficeId||'',customsRegime:data.customsRegime||'',
    registrationOrderId:order?.id||data.shipment.registration_order_id||'',
    registrationOrderNo:d?.registration_order_no||order?.order_number||data.shipment.case_registration_order_no||'',
    registrationOrderDateShamsi:d?.registration_order_date_shamsi||toPersianDate(order?.order_date),
    proformaDate:d?.proforma_date||'',invoiceDate:d?.invoice_date||'',
    vesselType:d?.vessel_type||'',
    packageCount:display(d?.package_count??data.shipment.cargo_count),
    warehouseReceiptNo:d?.warehouse_receipt_no||'',
    warehouseReceiptDateShamsi:d?.warehouse_receipt_date_shamsi||'',
    proformaNo:d?.proforma_no||data.shipment.case_proforma_no||'',
    invoiceNo:d?.invoice_no||'',
    cargoDescription:d?.cargo_description||'',
    originCountry:d?.origin_country||'',transactionCountry:d?.transaction_country||'',
    deliveryTerm:d?.delivery_term||'',invoiceAmount:display(d?.invoice_amount),
    invoiceCurrency:d?.invoice_currency||order?.currency||'USD',
    bankName:d?.bank_name||order?.bank_name||'',bankBranch:d?.bank_branch||order?.bank_branch||'',
    bankBranchCode:d?.bank_branch_code||order?.bank_branch_code||'',
    lcNumber:d?.lc_number||order?.payment_instrument_code||'',
    dutyRate:display(d?.duty_rate),tariffCode:d?.tariff_code||'',
    netWeightKg:display(d?.net_weight_kg??data.shipment.net_weight_kg),
    grossWeightKg:display(d?.gross_weight_kg??data.shipment.gross_weight_kg),
    billOfLading:d?.bill_of_lading||data.shipment.bill_of_lading_no||'',
    insuranceIrr:display(d?.insurance_irr),requiredDocuments:d?.required_documents||'',
    sataCode:d?.sata_code||'',sourceText:d?.source_text||'',
  };
};
const regimeName=(value:string)=>regimeOptions.find(([key])=>key===value)?.[1]||value||'—';
const toInput=(form:FormState):ShipmentCustomsInput=>({
  customsOfficeId:form.customsOfficeId,customsRegime:form.customsRegime,
  registrationOrderId:form.registrationOrderId||null,registrationOrderNo:form.registrationOrderNo||null,
  registrationOrderDateShamsi:form.registrationOrderDateShamsi||null,
  proformaDate:form.proformaDate||null,invoiceDate:form.invoiceDate||null,
  vesselType:form.vesselType||null,packageCount:numberValue(form.packageCount),
  warehouseReceiptNo:form.warehouseReceiptNo||null,warehouseReceiptDateShamsi:form.warehouseReceiptDateShamsi||null,
  proformaNo:form.proformaNo||null,invoiceNo:form.invoiceNo||null,cargoDescription:form.cargoDescription||null,
  originCountry:form.originCountry||null,transactionCountry:form.transactionCountry||null,
  deliveryTerm:form.deliveryTerm||null,invoiceAmount:numberValue(form.invoiceAmount),
  invoiceCurrency:form.invoiceCurrency||null,bankName:form.bankName||null,bankBranch:form.bankBranch||null,
  bankBranchCode:form.bankBranchCode||null,lcNumber:form.lcNumber||null,dutyRate:numberValue(form.dutyRate),
  tariffCode:form.tariffCode||null,netWeightKg:numberValue(form.netWeightKg),
  grossWeightKg:numberValue(form.grossWeightKg),billOfLading:form.billOfLading||null,
  insuranceIrr:numberValue(form.insuranceIrr),requiredDocuments:form.requiredDocuments||null,
  sataCode:form.sataCode||null,sourceMethod:'manual',sourceText:form.sourceText||null,
});
const Field=({label,value,onChange,placeholder='',type='text',readOnly=false,dir}:{label:string;value:string;onChange?:(value:string)=>void;placeholder?:string;type?:string;readOnly?:boolean;dir?:'rtl'|'ltr'})=>(
  <label className="block min-w-0 text-xs font-bold app-muted">
    {label}
    <input type={type} dir={dir||'rtl'} value={value} readOnly={readOnly} placeholder={placeholder}
      onChange={event=>onChange?.(event.target.value)}
      className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2.5 text-sm font-medium text-[var(--text)] read-only:opacity-70"/>
  </label>
);
const SelectField=({label,value,onChange,options,placeholder='انتخاب کنید'}:{label:string;value:string;onChange:(value:string)=>void;options:Array<[string,string]>;placeholder?:string})=>(
  <label className="block min-w-0 text-xs font-bold app-muted">
    {label}
    <select value={value} onChange={event=>onChange(event.target.value)} className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2.5 text-sm text-[var(--text)]">
      <option value="">{placeholder}</option>
      {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select>
  </label>
);
const Section=({title,children}:{title:string;children:React.ReactNode})=>(
  <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5 space-y-4">
    <h2 className="text-sm font-black">{title}</h2>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
  </section>
);

export const PreDeclarationPage:React.FC=()=>{
  const[params]=useSearchParams();
  const shipmentId=params.get('shipmentId')||'';
  const[data,setData]=useState<ShipmentCustomsResponse|null>(null);
  const[form,setForm]=useState<FormState>(emptyForm);
  const[loading,setLoading]=useState(true);
  const[saving,setSaving]=useState(false);
  const[error,setError]=useState('');
  const[message,setMessage]=useState('');
  const[copyState,setCopyState]=useState('');

  const load=useCallback(async()=>{
    if(!shipmentId){setData(null);setLoading(false);return}
    setLoading(true);setError('');
    try{
      const result=await cloudflareShipmentCustomsDataApi.get(shipmentId);
      setData(result);setForm(fromResponse(result));
    }catch(reason){
      setError(reason instanceof ShipmentCustomsDataApiError?reason.message:
        reason instanceof Error?reason.message:'خواندن پیش‌اظهار از Cloudflare D1 انجام نشد.');
    }finally{setLoading(false)}
  },[shipmentId]);
  useEffect(()=>{void load()},[load]);

  const setField=<K extends keyof FormState>(key:K,value:FormState[K])=>{
    setForm(previous=>({...previous,[key]:value}));setError('');setMessage('');
  };
  const orderOptions=useMemo(()=>data?.registrationOrders.map(order=>[
    order.id,order.order_number+(order.bank_name?' · '+order.bank_name:'')+(order.is_closed?' · بسته':''),
  ] as [string,string])||[],[data]);

  const chooseOrder=(id:string)=>{
    const order=data?.registrationOrders.find(item=>item.id===id);
    setForm(previous=>({...previous,registrationOrderId:id,
      registrationOrderNo:order?.order_number||previous.registrationOrderNo,
      registrationOrderDateShamsi:toPersianDate(order?.order_date)||previous.registrationOrderDateShamsi,
      invoiceCurrency:order?.currency||previous.invoiceCurrency,
      bankName:order?.bank_name||'',bankBranch:order?.bank_branch||'',
      bankBranchCode:order?.bank_branch_code||'',lcNumber:order?.payment_instrument_code||''}));
    setError('');setMessage('');
  };

  const save=async()=>{
    if(!shipmentId||!data)return;
    const pkg=numberValue(form.packageCount);
    const net=numberValue(form.netWeightKg),gross=numberValue(form.grossWeightKg);
    if(!form.customsOfficeId){setError('انتخاب گمرک محل اظهار الزامی است.');return}
    if(!form.customsRegime){setError('رویه گمرکی را انتخاب کنید.');return}
    if(pkg!==null&&(!Number.isSafeInteger(pkg)||pkg<=0)){setError('تعداد بسته باید عدد صحیح بزرگ‌تر از صفر باشد.');return}
    if(net!==null&&gross!==null&&gross<net){setError('وزن ناخالص نمی‌تواند از وزن خالص کمتر باشد.');return}
    if(form.invoiceAmount.trim()&&numberValue(form.invoiceAmount)===null){setError('مبلغ فاکتور معتبر نیست.');return}
    if(form.dutyRate.trim()&&numberValue(form.dutyRate)===null){setError('ماخذ حقوق ورودی معتبر نیست.');return}
    setSaving(true);setError('');setMessage('در حال ذخیرهٔ پیش‌اظهار در Cloudflare D1…');
    try{
      const result=await cloudflareShipmentCustomsDataApi.save(shipmentId,toInput(form));
      setData(result);setForm(fromResponse(result));
      setMessage('اطلاعات پیش‌اظهار، دستور ثبت و ارتباط پرونده در D1 ذخیره شد.');
    }catch(reason){
      setError(reason instanceof ShipmentCustomsDataApiError?reason.message:
        reason instanceof Error?reason.message:'ذخیرهٔ پیش‌اظهار انجام نشد. فرم شما حفظ شده است.');
      setMessage('');
    }finally{setSaving(false)}
  };

  const copySummary=async()=>{
    const order=data?.registrationOrders.find(item=>item.id===form.registrationOrderId)||data?.registrationOrder;
    const text=[
      'اطلاعات پیش‌اظهار گمرکی',
      'شماره محموله: '+shipmentId,
      'گمرک: '+(data?.customsOffices.find(item=>item.id===form.customsOfficeId)?.name||''),
      'رویه: '+regimeName(form.customsRegime),
      'ثبت سفارش: '+form.registrationOrderNo,
      'تاریخ صدور ثبت سفارش (میلادی): '+(order?.order_date||''),
      'شماره پروفرما: '+form.proformaNo+' | تاریخ میلادی: '+form.proformaDate,
      'شماره اینویس: '+form.invoiceNo+' | تاریخ میلادی: '+form.invoiceDate,
      'شماره بارنامه: '+form.billOfLading,
      'قبض انبار: '+form.warehouseReceiptNo+' | '+form.warehouseReceiptDateShamsi,
      'شرح کالا: '+form.cargoDescription,
      'تعرفه: '+form.tariffCode+' | ماخذ: '+form.dutyRate,
      'تعداد: '+form.packageCount,
      'وزن خالص: '+form.netWeightKg+' | وزن ناخالص: '+form.grossWeightKg,
      'مبلغ فاکتور: '+form.invoiceAmount+' '+form.invoiceCurrency,
      'بانک: '+form.bankName+' | شعبه: '+form.bankBranch+' | کد شعبه: '+form.bankBranchCode,
      'شماره LC: '+form.lcNumber,
      'کد ساتا: '+(form.sataCode||'در مرحله پیش‌اظهار الزامی نیست'),
    ].join('\n');
    try{
      await navigator.clipboard.writeText(text);
      setCopyState('اطلاعات پیش‌اظهار کپی شد.');
    }catch{setCopyState('کپی خودکار ممکن نشد؛ از گزینه چاپ یا انتخاب متن استفاده کنید.')}
  };

  if(!shipmentId)return <main dir="rtl" className="min-h-screen p-5 app-shell"><div className="mx-auto max-w-3xl rounded-2xl border app-border bg-[var(--surface)] p-6"><h1 className="text-xl font-black">پیش‌اظهار</h1><p className="mt-3 text-sm app-muted">ابتدا از مرحله ثبت محموله، محموله موردنظر را انتخاب کنید.</p><Link to="/operations" className="mt-4 inline-block text-sm font-bold text-[var(--primary)]">بازگشت به عملیات</Link></div></main>;

  return (
    <main dir="rtl" className="min-h-screen p-4 md:p-6 app-shell">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs app-muted">مرحله ۲ · پیش‌اظهار</div>
            <h1 className="mt-1 text-2xl font-black">اطلاعات گمرکی و پیش‌اظهار محموله</h1>
            <p className="mt-1 text-xs app-muted">اطلاعات مستقیماً از D1 خوانده و در همان پایگاه ثبت می‌شود؛ دستور ثبت سفارش و مالکیت پرونده در سمت Worker کنترل می‌شوند.</p>
            <p className="mt-1 text-xs text-amber-600">استخراج خودکار متن اسناد هنوز به سرویس D1 منتقل نشده است؛ فعلاً اطلاعات را با کنترل سند در فیلدهای زیر وارد کنید.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={()=>void load()} disabled={loading||saving} className="rounded-xl border app-border px-3 py-2 text-sm"><RefreshCw size={15} className="ml-1 inline"/> تازه‌سازی</button>
            <Link to={'/file-manager?shipmentId='+encodeURIComponent(shipmentId)} className="rounded-xl border app-border px-3 py-2 text-sm"><FileText size={15} className="ml-1 inline"/> اسناد محموله</Link>
            <Link to={'/operations?tab=declaration&shipmentId='+encodeURIComponent(shipmentId)} className="rounded-xl bg-[var(--primary)] px-3 py-2 text-sm font-bold text-white">ثبت اظهارنامه</Link>
          </div>
        </header>

        {error&&<div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600">{error}</div>}
        {message&&<div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700">{message}</div>}
        {copyState&&<div role="status" className="rounded-xl border app-border p-3 text-sm app-muted">{copyState}</div>}

        {loading?<div className="rounded-2xl border app-border bg-[var(--surface)] p-8 text-center app-muted"><Loader2 className="mx-auto mb-2 animate-spin"/>در حال دریافت اطلاعات محموله از D1…</div>
        :!data?<div className="rounded-2xl border app-border bg-[var(--surface)] p-6 text-sm app-muted">اطلاعات محموله یا مجوز دسترسی پیدا نشد.</div>
        :<>
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">صاحب کالا</div><b className="mt-1 block">{String(data.shipment.client_id||'—')}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">شماره بارنامه</div><b className="mt-1 block">{form.billOfLading||'—'}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">شماره پرونده</div><b className="mt-1 block">{data.shipment.case_id||'—'}</b></div>
          </section>

          <Section title="گمرک و مشخصات دستور ثبت">
            <SelectField label="گمرک محل اظهار" value={form.customsOfficeId} onChange={value=>setField('customsOfficeId',value)}
              options={data.customsOffices.map(office=>[office.id,office.code+' · '+office.name+' — '+office.city])}/>
            <SelectField label="نوع رویه گمرکی" value={form.customsRegime} onChange={value=>setField('customsRegime',value)} options={regimeOptions}/>
            <SelectField label="دستور ثبت سفارش" value={form.registrationOrderId} onChange={chooseOrder} options={orderOptions} placeholder="انتخاب دستور ثبت سفارش"/>
            <Field label="شماره ثبت سفارش" value={form.registrationOrderNo} onChange={value=>setField('registrationOrderNo',value)} dir="ltr"/>
            <Field label="تاریخ صدور ثبت سفارش (شمسی)" value={form.registrationOrderDateShamsi} onChange={value=>setField('registrationOrderDateShamsi',value)} placeholder="۱۴۰۵/۰۱/۰۱"/>
            <Field label="نوع کشتی" value={form.vesselType} onChange={value=>setField('vesselType',value)} placeholder="ایرانی / خارجی"/>
            <Field label="شماره پروفرما" value={form.proformaNo} onChange={value=>setField('proformaNo',value)} dir="ltr"/>
            <Field label="تاریخ پروفرما (میلادی)" value={form.proformaDate} onChange={value=>setField('proformaDate',value)} placeholder="2026-01-15" dir="ltr"/>
            <Field label="شماره اینویس" value={form.invoiceNo} onChange={value=>setField('invoiceNo',value)} dir="ltr"/>
            <Field label="تاریخ اینویس (میلادی)" value={form.invoiceDate} onChange={value=>setField('invoiceDate',value)} placeholder="2026-01-15" dir="ltr"/>
            {data.registrationOrder&&<div className="rounded-xl border app-border bg-[var(--surface-2)] p-3 text-xs app-muted">
              <div className="font-bold text-[var(--text)]">مشخصات بانکی از دستور ثبت سفارش</div>
              <div className="mt-1">تاریخ صدور میلادی: {data.registrationOrder.order_date||'—'}</div>
              <div>بانک: {data.registrationOrder.bank_name||'—'} · شعبه: {data.registrationOrder.bank_branch||'—'}</div>
              <div>کد شعبه: {data.registrationOrder.bank_branch_code||'—'} · شماره LC: {data.registrationOrder.payment_instrument_code||'—'}</div>
            </div>}
          </Section>

          <Section title="قبض انبار و شرح کالا">
            <Field label="شماره قبض انبار" value={form.warehouseReceiptNo} onChange={value=>setField('warehouseReceiptNo',value)} dir="ltr"/>
            <Field label="تاریخ قبض انبار (شمسی)" value={form.warehouseReceiptDateShamsi} onChange={value=>setField('warehouseReceiptDateShamsi',value)} placeholder="۱۴۰۵/۰۱/۰۲"/>
            <Field label="تعداد بسته" value={form.packageCount} onChange={value=>setField('packageCount',value)} type="text"/>
            <Field label="کشور مبدأ" value={form.originCountry} onChange={value=>setField('originCountry',value)}/>
            <Field label="کشور طرف معامله" value={form.transactionCountry} onChange={value=>setField('transactionCountry',value)}/>
            <Field label="شرایط تحویل" value={form.deliveryTerm} onChange={value=>setField('deliveryTerm',value)} dir="ltr"/>
            <div className="sm:col-span-2 lg:col-span-3"><Field label="شرح کالا" value={form.cargoDescription} onChange={value=>setField('cargoDescription',value)}/></div>
          </Section>

          <Section title="تعرفه، مقدار، وزن و اطلاعات بارنامه">
            <Field label="کد تعرفه" value={form.tariffCode} onChange={value=>setField('tariffCode',value)} dir="ltr"/>
            <Field label="ماخذ حقوق ورودی" value={form.dutyRate} onChange={value=>setField('dutyRate',value)}/>
            <Field label="شماره بارنامه" value={form.billOfLading} onChange={value=>setField('billOfLading',value)} dir="ltr"/>
            <Field label="وزن خالص (کیلوگرم)" value={form.netWeightKg} onChange={value=>setField('netWeightKg',value)} type="text"/>
            <Field label="وزن ناخالص (کیلوگرم)" value={form.grossWeightKg} onChange={value=>setField('grossWeightKg',value)} type="text"/>
          </Section>

          <Section title="مبلغ فاکتور و مشخصات بانکی">
            <Field label="مبلغ کل فاکتور" value={form.invoiceAmount} onChange={value=>setField('invoiceAmount',value)} type="text"/>
            <Field label="ارز" value={form.invoiceCurrency} onChange={value=>setField('invoiceCurrency',value)} dir="ltr"/>
            <Field label="نام بانک" value={form.bankName} onChange={value=>setField('bankName',value)}/>
            <Field label="شعبه بانک" value={form.bankBranch} onChange={value=>setField('bankBranch',value)}/>
            <Field label="کد شعبه" value={form.bankBranchCode} onChange={value=>setField('bankBranchCode',value)} dir="ltr"/>
            <Field label="شماره LC / ابزار پرداخت" value={form.lcNumber} onChange={value=>setField('lcNumber',value)} dir="ltr"/>
            <Field label="هزینه بیمه (ریال)" value={form.insuranceIrr} onChange={value=>setField('insuranceIrr',value)} type="text"/>
            <Field label="اسناد موردنیاز" value={form.requiredDocuments} onChange={value=>setField('requiredDocuments',value)}/>
          </Section>

          <Section title="کد ساتا و یادداشت منبع اطلاعات">
            <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
              **کد ساتا در مرحله پیش‌اظهار اجباری نیست.** کنترل نهایی آن در مرحله قانونی درب خروج و بر اساس وضعیت همان محموله انجام می‌شود.
            </div>
            <Field label="کد ساتا (اختیاری در پیش‌اظهار)" value={form.sataCode} onChange={value=>setField('sataCode',value)} dir="ltr"/>
            <label className="block text-xs font-bold app-muted sm:col-span-2 lg:col-span-3">متن مرجع یا یادداشت استخراج
              <textarea rows={4} value={form.sourceText} onChange={event=>setField('sourceText',event.target.value)} placeholder="متن مرجع سند را برای نگهداری همراه اطلاعات وارد کنید." className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm font-medium text-[var(--text)]"/>
            </label>
          </Section>

          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border app-border bg-[var(--surface)] p-4">
            <div className="text-xs app-muted"><ShieldCheck size={16} className="ml-1 inline"/> اطلاعات با سازمان، پرونده، محموله و دستور ثبت سفارش کنترل و همراه ممیزی ذخیره می‌شود.</div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={()=>void copySummary()} className="rounded-xl border app-border px-4 py-2.5 text-sm font-bold"><ClipboardCopy size={15} className="ml-1 inline"/> کپی خلاصه</button>
              <button type="button" disabled={saving} onClick={()=>void save()} className="rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-black text-white disabled:opacity-50">
                {saving?<><Loader2 size={15} className="ml-1 inline animate-spin"/> در حال ذخیره…</>:<><Save size={15} className="ml-1 inline"/> ذخیره پیش‌اظهار در D1</>}
              </button>
            </div>
          </section>

          <div className="flex flex-wrap gap-3 text-sm">
            <Link to={'/file-manager?shipmentId='+encodeURIComponent(shipmentId)} className="font-bold text-[var(--primary)]">مشاهده و بارگذاری اسناد محموله</Link>
            <Link to={'/operations?tab=declaration&shipmentId='+encodeURIComponent(shipmentId)} className="font-bold text-[var(--primary)]">ادامه به ثبت اظهارنامه</Link>
            <Link to={'/operations?shipmentId='+encodeURIComponent(shipmentId)} className="font-bold app-muted">بازگشت به ثبت محموله</Link>
          </div>
        </>}
      </div>
    </main>
  );
};
export default PreDeclarationPage;
