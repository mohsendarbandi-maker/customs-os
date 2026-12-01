import React,{useCallback,useEffect,useMemo,useState}from'react';
import{Link,useSearchParams}from'react-router-dom';
import{CheckCircle2,FileText,Loader2,RefreshCw,Save,ShieldCheck}from'lucide-react';
import{useAuth}from'../context/AuthContext';
import{cloudflareShipmentsApi,type CloudflareShipmentRecord}from'../lib/cloudflareShipments';
import{cloudflareCustomsDeclarationsApi,CloudflareCustomsDeclarationsError,type CloudflareCustomsDeclaration,type CloudflareCustomsDeclarationInput}from'../lib/cloudflareCustomsDeclarations';
import{FileManagerFilePicker,type FileManagerFileReference}from'../features/file-manager/FileManagerFilePicker';

const paths:Array<['green'|'yellow'|'red',string]>=[['green','سبز'],['yellow','زرد'],['red','قرمز']];
const localDateTime=(value:string)=>{
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return '';
  const pad=(n:number)=>String(n).padStart(2,'0');
  return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'T'+pad(date.getHours())+':'+pad(date.getMinutes());
};
const digits=(value:string)=>value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const amount=(value:string):number|null=>{
  const normalized=digits(value).replace(/[٬,]/g,'').trim();
  if(!normalized)return null;
  const parsed=Number(normalized);
  return Number.isFinite(parsed)?parsed:null;
};
const dateForApi=(value:string)=>value?new Date(value).toISOString():'';
type FormState={kottajNumber:string;declarationDate:string;customsPath:'green'|'yellow'|'red';paymentReference:string;totalDutiesIrr:string};
const blankForm=():FormState=>({
  kottajNumber:'',declarationDate:localDateTime(new Date().toISOString()),
  customsPath:'yellow',paymentReference:'',totalDutiesIrr:'',
});
const formFrom=(row:CloudflareCustomsDeclaration):FormState=>({
  kottajNumber:row.kottaj_number||'',declarationDate:localDateTime(row.declaration_date),
  customsPath:row.customs_path,paymentReference:row.payment_reference||'',
  totalDutiesIrr:row.total_duties_irr==null?'':String(row.total_duties_irr),
});

export const DeclarationRegistrationPage:React.FC=()=>{
  const{profile}=useAuth();
  const[params]=useSearchParams();
  const shipmentId=params.get('shipmentId')||'';
  const requestedDeclarationId=params.get('declarationId')||'';
  const[shipment,setShipment]=useState<CloudflareShipmentRecord|null>(null);
  const[declarations,setDeclarations]=useState<CloudflareCustomsDeclaration[]>([]);
  const[declaration,setDeclaration]=useState<CloudflareCustomsDeclaration|null>(null);
  const[form,setForm]=useState<FormState>(blankForm);
  const[selectedFile,setSelectedFile]=useState<FileManagerFileReference|null>(null);
  const[pickerOpen,setPickerOpen]=useState(false);
  const[loading,setLoading]=useState(true);
  const[saving,setSaving]=useState(false);
  const[error,setError]=useState('');
  const[message,setMessage]=useState('');

  const load=useCallback(async()=>{
    if(!shipmentId){setLoading(false);setShipment(null);return}
    setLoading(true);setError('');setMessage('');
    try{
      const [shipmentResult,listResult]=await Promise.all([
        cloudflareShipmentsApi.get(shipmentId),
        cloudflareCustomsDeclarationsApi.list(shipmentId),
      ]);
      setShipment(shipmentResult.shipment);
      setDeclarations(listResult.items);
      const selected=listResult.items.find(item=>item.id===requestedDeclarationId)||listResult.items[0]||null;
      if(selected){
        const detail=await cloudflareCustomsDeclarationsApi.get(selected.id);
        setDeclaration(detail.declaration);
        setForm(formFrom(detail.declaration));
        setSelectedFile(detail.declaration.declaration_file_manager_file_id
          ? {id:detail.declaration.declaration_file_manager_file_id,folder_id:'',original_name:detail.declaration.declaration_file_name||'سند متصل',mime_type:'application/pdf',size_bytes:0,file_asset_id:null,storage_path:detail.declaration.declaration_file_path,created_at:''}
          : null);
      }else{
        setDeclaration(null);setForm(blankForm());setSelectedFile(null);
      }
    }catch(reason){
      setError(reason instanceof CloudflareCustomsDeclarationsError?reason.message:
        reason instanceof Error?reason.message:'خواندن اظهارنامه از Cloudflare D1 انجام نشد.');
    }finally{setLoading(false)}
  },[shipmentId,requestedDeclarationId]);
  useEffect(()=>{void load()},[load]);

  const change=<K extends keyof FormState>(key:K,value:FormState[K])=>{
    setForm(previous=>({...previous,[key]:value}));setError('');setMessage('');
  };
  const pathLabel=useMemo(()=>paths.find(([key])=>key===form.customsPath)?.[1]||'—',[form.customsPath]);

  const save=async()=>{
    if(!shipmentId||!shipment)return;
    const kottaj=form.kottajNumber.trim();
    if(!kottaj){setError('شماره کوتاژ را وارد کنید.');return}
    if(!form.declarationDate||Number.isNaN(new Date(form.declarationDate).getTime())){setError('تاریخ اظهارنامه معتبر نیست.');return}
    const duties=amount(form.totalDutiesIrr);
    if(form.totalDutiesIrr.trim()&&duties===null){setError('مبلغ حقوق ورودی معتبر نیست.');return}
    if(duties!==null&&!Number.isSafeInteger(duties)){setError('مبلغ حقوق ورودی باید به ریال و عدد صحیح وارد شود.');return}
    const input:CloudflareCustomsDeclarationInput={
      shipmentId,kottajNumber:kottaj,declarationDate:dateForApi(form.declarationDate),
      customsPath:form.customsPath,paymentReference:form.paymentReference.trim()||null,
      totalDutiesIrr:duties,
      ...(selectedFile?.id?{declarationFileManagerFileId:selectedFile.id}:{}),
    };
    setSaving(true);setError('');setMessage('در حال ثبت و ایجاد گردش‌کار اظهارنامه در D1…');
    try{
      const result=declaration
        ? await cloudflareCustomsDeclarationsApi.update(declaration.id,{
            kottajNumber:input.kottajNumber,declarationDate:input.declarationDate,customsPath:input.customsPath,
            paymentReference:input.paymentReference,totalDutiesIrr:input.totalDutiesIrr,
            ...(selectedFile?.id?{declarationFileManagerFileId:selectedFile.id}:{}),
          })
        : await cloudflareCustomsDeclarationsApi.create({...input,declarationFileManagerFileId:selectedFile?.id||null});
      setDeclaration(result.declaration);
      setForm(formFrom(result.declaration));
      setSelectedFile(result.declaration.declaration_file_manager_file_id
        ? {id:result.declaration.declaration_file_manager_file_id,folder_id:'',original_name:result.declaration.declaration_file_name||'سند متصل',mime_type:'application/pdf',size_bytes:0,file_asset_id:null,storage_path:result.declaration.declaration_file_path,created_at:''}
        : null);
      setMessage('اظهارنامه در D1 ثبت شد؛ گردش‌کار و تاریخچه ممیزی نیز ایجاد شدند.');
      await load();
    }catch(reason){
      if(reason instanceof CloudflareCustomsDeclarationsError&&reason.code==='KOTTAJ_NUMBER_ALREADY_EXISTS'&&reason.existingDeclarationId){
        try{
          const detail=await cloudflareCustomsDeclarationsApi.get(reason.existingDeclarationId);
          setDeclaration(detail.declaration);setForm(formFrom(detail.declaration));
          setError('برای این شماره کوتاژ اظهارنامه موجود است؛ همان رکورد بارگذاری شد.');
        }catch{setError(reason.message);}
      }else setError(reason instanceof CloudflareCustomsDeclarationsError?reason.message:
        reason instanceof Error?reason.message:'ذخیره اظهارنامه انجام نشد؛ فرم حفظ شده است.');
      setMessage('');
    }finally{setSaving(false)}
  };

  if(!shipmentId)return <main dir="rtl" className="min-h-screen p-5 app-shell"><div className="mx-auto max-w-3xl rounded-2xl border app-border bg-[var(--surface)] p-6"><h1 className="text-xl font-black">ثبت اظهارنامه</h1><p className="mt-3 text-sm app-muted">ابتدا یک محموله را از مرحله ثبت عملیات انتخاب کنید.</p><Link to="/operations" className="mt-4 inline-block text-sm font-bold text-[var(--primary)]">بازگشت به عملیات</Link></div></main>;

  return(
    <main dir="rtl" className="min-h-screen p-4 md:p-6 app-shell">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs app-muted">مرحله ۳ · ثبت اظهارنامه</div>
            <h1 className="mt-1 text-2xl font-black">ثبت کوتاژ و اطلاعات اظهارنامه</h1>
            <p className="mt-1 text-xs app-muted">ثبت در D1 همراه با کنترل سازمان، اتصال محموله و ایجاد گردش‌کار ممیزی‌شده انجام می‌شود.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={loading||saving} onClick={()=>void load()} className="rounded-xl border app-border px-3 py-2 text-sm"><RefreshCw size={15} className="ml-1 inline"/> تازه‌سازی</button>
            <Link to={'/file-manager?shipmentId='+encodeURIComponent(shipmentId)} className="rounded-xl border app-border px-3 py-2 text-sm">فایل‌منیجر محموله</Link>
            {declaration&&<Link to={'/operations?tab=stage5&declarationId='+encodeURIComponent(declaration.id)} className="rounded-xl bg-[var(--primary)] px-3 py-2 text-sm font-bold text-white">ادامه به چک‌لیست</Link>}
          </div>
        </header>

        {error&&<div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600">{error}</div>}
        {message&&<div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700">{message}</div>}

        {loading?<div className="rounded-2xl border app-border bg-[var(--surface)] p-8 text-center app-muted"><Loader2 className="mx-auto mb-2 animate-spin"/>در حال دریافت اطلاعات محموله و اظهارنامه‌ها از D1…</div>
        :!shipment?<div className="rounded-2xl border app-border bg-[var(--surface)] p-6">محموله پیدا نشد یا دسترسی آن مجاز نیست.</div>
        :<>
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">محموله</div><b className="mt-1 block">{shipment.display_name||shipment.bill_of_lading_no||shipment.id}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">شماره بارنامه</div><b className="mt-1 block">{shipment.bill_of_lading_no||'—'}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">صاحب کالا</div><b className="mt-1 block">{shipment.client_name||shipment.client_id||'—'}</b></div>
          </section>

          {declarations.length>1&&<section className="rounded-xl border app-border bg-[var(--surface)] p-3">
            <label className="block text-xs font-bold app-muted">اظهارنامه‌های ثبت‌شده برای این محموله</label>
            <select value={declaration?.id||''} onChange={async event=>{
              const id=event.target.value;if(!id)return;
              setLoading(true);setError('');
              try{const detail=await cloudflareCustomsDeclarationsApi.get(id);setDeclaration(detail.declaration);setForm(formFrom(detail.declaration));}
              catch(reason){setError(reason instanceof Error?reason.message:'بارگذاری اظهارنامه انجام نشد.')}
              finally{setLoading(false);}
            }} className="mt-2 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm">
              {declarations.map(row=><option key={row.id} value={row.id}>{row.kottaj_number} · {paths.find(([key])=>key===row.customs_path)?.[1]||row.customs_path}</option>)}
            </select>
          </section>}

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5 space-y-4">
            <h2 className="font-black">اطلاعات اظهارنامه</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block text-xs font-bold app-muted">شماره کوتاژ / پروانه
                <input value={form.kottajNumber} onChange={event=>change('kottajNumber',event.target.value)} dir="ltr" className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]"/>
              </label>
              <label className="block text-xs font-bold app-muted">تاریخ اظهارنامه
                <input type="datetime-local" value={form.declarationDate} onChange={event=>change('declarationDate',event.target.value)} className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]"/>
              </label>
              <label className="block text-xs font-bold app-muted">مسیر اظهار گمرکی
                <select value={form.customsPath} onChange={event=>change('customsPath',event.target.value as FormState['customsPath'])} className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]">
                  {paths.map(([value,label])=><option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="block text-xs font-bold app-muted">مرجع پرداخت / فیش
                <input value={form.paymentReference} onChange={event=>change('paymentReference',event.target.value)} className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]"/>
              </label>
              <label className="block text-xs font-bold app-muted">جمع حقوق ورودی (ریال)
                <input value={form.totalDutiesIrr} onChange={event=>change('totalDutiesIrr',event.target.value)} inputMode="numeric" className="mt-1.5 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]"/>
              </label>
            </div>
          </section>

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="font-black">نسخه اظهارنامه</h2><p className="mt-1 text-xs app-muted">سند PDF/JPG/PNG را ابتدا در فایل‌منیجر و آرشیو تلگرام بارگذاری کنید، سپس همین نسخه را به اظهارنامه متصل کنید.</p></div>
              <button type="button" onClick={()=>setPickerOpen(true)} className="rounded-xl border app-border px-4 py-2 text-sm font-bold"><FileText size={15} className="ml-1 inline"/> انتخاب سند از فایل‌منیجر</button>
            </div>
            {selectedFile?<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><span className="font-bold">{selectedFile.original_name}</span><CheckCircle2 size={17} className="text-emerald-600"/></div>
              :declaration?.declaration_file_name?<div className="rounded-xl border app-border p-3 text-sm">سند متصل: {declaration.declaration_file_name}</div>
              :<div className="rounded-xl border border-dashed app-border p-4 text-sm app-muted">هنوز سندی انتخاب نشده است.</div>}
          </section>

          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border app-border bg-[var(--surface)] p-4">
            <div className="text-xs app-muted"><ShieldCheck size={16} className="ml-1 inline"/> پس از ثبت، گردش‌کار، رویداد ممیزی و چک‌لیست پیش‌فرض اظهارنامه ایجاد می‌شوند.</div>
            <button type="button" disabled={saving} onClick={()=>void save()} className="rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-black text-white disabled:opacity-50">
              {saving?<><Loader2 size={15} className="ml-1 inline animate-spin"/> در حال ذخیره…</>:<><Save size={15} className="ml-1 inline"/> {declaration?'ذخیره تغییرات اظهارنامه':'ثبت اظهارنامه در D1'}</>}
            </button>
          </section>

          {declaration&&<section className="flex flex-wrap gap-3 text-sm">
            <Link to={'/operations?tab=stage5&declarationId='+encodeURIComponent(declaration.id)} className="font-bold text-[var(--primary)]">بازکردن چک‌لیست و گردش عملیات</Link>
            <Link to={'/operations?tab=exit&declarationId='+encodeURIComponent(declaration.id)} className="font-bold text-[var(--primary)]">مرحله درب خروج</Link>
            <Link to={'/file-manager?shipmentId='+encodeURIComponent(shipmentId)} className="font-bold app-muted">اسناد محموله</Link>
          </section>}
          <FileManagerFilePicker open={pickerOpen} organizationId={profile?.organization_id||''} shipmentId={shipmentId} clientId={shipment.client_id}
            onClose={()=>setPickerOpen(false)} onSelect={file=>{setSelectedFile(file);setPickerOpen(false);setError('');setMessage('سند موجود از فایل‌منیجر انتخاب شد؛ فایل دوباره آپلود نمی‌شود.');}}/>
        </>}
      </div>
    </main>
  );
};
export default DeclarationRegistrationPage;
