import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { cloudflareCasesApi, type CaseRecord, type CaseDetailResponse } from '../lib/cloudflareCases';
import { buildShipmentDisplayName } from '../lib/displayNames';

export const CaseStagePage: React.FC = () => {
  const [params] = useSearchParams();
  const requestedId = params.get('caseId') || '';
  const [cases,setCases] = useState<CaseRecord[]>([]);
  const [selected,setSelected] = useState(requestedId);
  const [detail,setDetail] = useState<CaseDetailResponse|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');

  const load = useCallback(async (caseId:string) => {
    setLoading(true);setError('');
    try{
      const first=await cloudflareCasesApi.list({limit:100,offset:0});
      const all=[...first.items];
      for(let offset=first.items.length;offset<first.total;offset+=100){
        const page=await cloudflareCasesApi.list({limit:100,offset});
        if(!page.items.length)break;
        all.push(...page.items);
      }
      setCases(all);
      if(!caseId){setDetail(null);return}
      const result=await cloudflareCasesApi.get(caseId);
      setDetail(result);
    }catch(reason){
      setError(reason instanceof Error?reason.message:'خواندن پرونده از Cloudflare D1 انجام نشد.');
      setDetail(null);
    }finally{setLoading(false)}
  },[]);

  useEffect(()=>{void load(selected)},[selected,load]);

  const selectedCase=cases.find(item=>item.id===selected)||detail?.case||null;
  const shipment=detail?.shipments?.[0] as Record<string,unknown>|undefined;
  const declaration=detail?.declarations?.[0] as Record<string,unknown>|undefined;
  const title=String(selectedCase?.display_name||selectedCase?.shipment_display_name||buildShipmentDisplayName({
    cargo_count: shipment?.cargo_count as number|null|undefined,
    cargo_count_unit: shipment?.cargo_count_unit as string|null|undefined,
    client_name: selectedCase?.client_name,
    vessel_name: shipment?.vessel_name as string|null|undefined,
  })||'پرونده گمرکی');

  return (
    <main dir="rtl" className="min-h-screen p-4 md:p-6 app-shell">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs app-muted">سوابق و مرحله پرونده</div>
            <h1 className="mt-1 text-2xl font-black">مدیریت وضعیت پرونده</h1>
            <p className="mt-1 text-xs app-muted">اطلاعات از API فقط‌خواندنی Cloudflare و D1 دریافت می‌شود؛ تغییرات مرحله از مسیرهای تأییدشدهٔ عملیات انجام می‌شوند.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={()=>void load(selected)} disabled={loading} className="rounded-xl border app-border px-3 py-2 text-sm"><RefreshCw size={15} className="ml-1 inline"/> تازه‌سازی</button>
            <Link to="/" className="rounded-xl border app-border px-3 py-2 text-sm"><ArrowRight size={15} className="ml-1 inline"/> خانه</Link>
          </div>
        </header>

        {error&&<div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600">{error}</div>}

        <section className="rounded-2xl border app-border bg-[var(--surface)] p-4">
          <label className="block text-xs app-muted">انتخاب پرونده</label>
          <select value={selected} onChange={event=>setSelected(event.target.value)} className="mt-2 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm">
            <option value="">انتخاب پرونده</option>
            {cases.map(item=><option key={item.id} value={item.id}>{item.display_name||item.shipment_display_name||item.case_number||item.id}</option>)}
          </select>
        </section>

        {loading?<div className="rounded-2xl border app-border bg-[var(--surface)] p-8 text-center app-muted">در حال دریافت اطلاعات از D1…</div>
        :selected&&detail?<>
          <section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
            <h2 className="text-lg font-black">{title}</h2>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              <div><span className="text-xs app-muted">شماره پرونده</span><b className="mt-1 block">{detail.case.case_number||'—'}</b></div>
              <div><span className="text-xs app-muted">وضعیت فعلی</span><b className="mt-1 block">{detail.case.status||'—'}</b></div>
              <div><span className="text-xs app-muted">صاحب کالا</span><b className="mt-1 block">{detail.case.client_name||'—'}</b></div>
            </div>
          </section>

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-black">محموله مرتبط</h2>{shipment?.id&&<Link className="text-sm font-bold text-[var(--primary)]" to={'/operations?shipmentId='+encodeURIComponent(String(shipment.id))}>بازکردن عملیات محموله</Link>}</div>
            {shipment?<div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              <div><span className="text-xs app-muted">نام محموله</span><b className="mt-1 block">{String(shipment.display_name||'—')}</b></div>
              <div><span className="text-xs app-muted">شماره بارنامه</span><b className="mt-1 block">{String(shipment.bill_of_lading_no||'—')}</b></div>
              <div><span className="text-xs app-muted">کشتی</span><b className="mt-1 block">{String(shipment.vessel_name||'—')}</b></div>
              <div><span className="text-xs app-muted">وزن خالص</span><b className="mt-1 block">{String(shipment.net_weight_kg??'—')}</b></div>
              <div><span className="text-xs app-muted">وزن ناخالص</span><b className="mt-1 block">{String(shipment.gross_weight_kg??'—')}</b></div>
              <div><span className="text-xs app-muted">وضعیت محموله</span><b className="mt-1 block">{String(shipment.current_status||'—')}</b></div>
              <div className="sm:col-span-3 flex flex-wrap gap-3">
                <Link className="font-bold text-[var(--primary)]" to={'/operations?tab=pre-declaration&shipmentId='+encodeURIComponent(String(shipment.id))}>پیش‌اظهار و اطلاعات گمرکی</Link>
                <Link className="font-bold text-[var(--primary)]" to={'/file-manager?shipmentId='+encodeURIComponent(String(shipment.id))}>اسناد و فایل‌ها</Link>
              </div>
            </div>:<p className="mt-3 text-sm app-muted">محموله‌ای برای این پرونده ثبت نشده است.</p>}
          </section>

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
            <h2 className="font-black">اظهارنامه مرتبط</h2>
            {declaration?<div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              <div><span className="text-xs app-muted">کوتاژ</span><b className="mt-1 block">{String(declaration.kottaj_number||'—')}</b></div>
              <div><span className="text-xs app-muted">مسیر اظهار</span><b className="mt-1 block">{String(declaration.customs_path||'—')}</b></div>
              <div><span className="text-xs app-muted">مرحله</span><b className="mt-1 block">{String(declaration.workflow_stage??'—')}</b></div>
              <div className="sm:col-span-3 flex flex-wrap gap-3">
                <Link className="font-bold text-[var(--primary)]" to={'/operations?tab=stage5&declarationId='+encodeURIComponent(String(declaration.id))}>چک‌لیست و گردش عملیات</Link>
                <Link className="font-bold text-[var(--primary)]" to={'/operations?tab=exit&declarationId='+encodeURIComponent(String(declaration.id))}>درب خروج</Link>
              </div>
            </div>:<p className="mt-3 text-sm app-muted">برای این پرونده هنوز اظهارنامه‌ای ثبت نشده است.</p>}
          </section>
        </>:<div className="rounded-2xl border app-border bg-[var(--surface)] p-6 text-sm app-muted">{cases.length?'برای مشاهده جزئیات، پرونده را انتخاب کنید.':'پرونده‌ای در D1 پیدا نشد.'}</div>}
      </div>
    </main>
  );
};
