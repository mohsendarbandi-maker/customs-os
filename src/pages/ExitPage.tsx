import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cloudflareDeclarationExitApi, type DeclarationExitResponse } from '../lib/cloudflareDeclarationExit';

const editRoles = new Set(['owner','admin','broker','warehouse']);

export const ExitPage: React.FC = () => {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const declarationId = params.get('declarationId') || '';
  const [data,setData] = useState<DeclarationExitResponse|null>(null);
  const [sataCode,setSataCode] = useState('');
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const canEdit = editRoles.has(profile?.role || '');

  const load = useCallback(async () => {
    if(!declarationId){setData(null);setLoading(false);return}
    setLoading(true);setError('');
    try{
      const result=await cloudflareDeclarationExitApi.get(declarationId);
      setData(result);
      const workflow = result.workflow || {};
      const permit = (workflow.loading_permit_state && typeof workflow.loading_permit_state === 'object')
        ? workflow.loading_permit_state as Record<string,unknown> : {};
      setSataCode(String(permit.sata_code || result.declaration.sata_code || ''));
    }catch(reason){
      setError(reason instanceof Error ? reason.message : 'دریافت اطلاعات درب خروج از D1 انجام نشد.');
    }finally{setLoading(false)}
  },[declarationId]);

  useEffect(()=>{void load()},[load]);

  const completeItems = useMemo(()=>data?.exitItems.filter(item=>item.completed).length||0,[data]);

  const toggle = async (itemKey: 'warehouse_invoice_initial'|'warehouse_invoice_supplement'|'transport_power_of_attorney', completed: boolean) => {
    if(!declarationId||!canEdit)return;
    setBusy(itemKey);setError('');setMessage('');
    try{
      await cloudflareDeclarationExitApi.setExitItem(declarationId,itemKey,completed);
      await load();
      setMessage('وضعیت مورد درب خروج در D1 ذخیره شد.');
    }catch(reason){
      setError(reason instanceof Error ? reason.message : 'ثبت وضعیت چک‌لیست درب خروج انجام نشد.');
    }finally{setBusy('')}
  };

  const complete = async () => {
    if(!declarationId||!canEdit)return;
    setBusy('complete');setError('');setMessage('');
    try{
      const result=await cloudflareDeclarationExitApi.complete(declarationId,sataCode);
      if(!result.ready){
        setError((result.issues||['شرایط قانونی خروج هنوز تکمیل نشده است.']).join('\n'));
        return;
      }
      setMessage('تکمیل خروج توسط Worker تأیید شد و وضعیت مالی محموله به‌روزرسانی شد.');
      await load();
      if(result.shipment_id) navigate('/finance/shipments/'+encodeURIComponent(result.shipment_id));
    }catch(reason){
      setError(reason instanceof Error ? reason.message : 'تکمیل درب خروج انجام نشد؛ وضعیت قبلی حفظ شد.');
    }finally{setBusy('')}
  };

  if(!declarationId){
    return <main dir="rtl" className="min-h-screen p-5 app-shell"><div className="mx-auto max-w-3xl rounded-2xl border app-border bg-[var(--surface)] p-6"><h1 className="text-xl font-black">مرحله درب خروج</h1><p className="mt-3 text-sm app-muted">برای بررسی خروج، اظهارنامه موردنظر را از چک‌لیست عملیات انتخاب کنید.</p><Link className="mt-4 inline-block font-bold text-[var(--primary)]" to="/operations">بازگشت به عملیات</Link></div></main>;
  }

  return (
    <main dir="rtl" className="min-h-screen p-4 md:p-6 app-shell">
      <div className="mx-auto max-w-4xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs app-muted">مرحله ۶ · کنترل نهایی سرور</div>
            <h1 className="text-2xl font-black">درب خروج گمرکی</h1>
            <p className="mt-1 text-xs app-muted">هیچ خروجی بدون تأیید هم‌زمان قواعد، اسناد و وضعیت مالی در D1 ثبت نمی‌شود.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={loading} onClick={()=>void load()} className="rounded-xl border app-border px-3 py-2 text-sm"><RefreshCw size={15} className="ml-1 inline"/> تازه‌سازی</button>
            {data?.declaration?.shipment_id && <Link className="rounded-xl border app-border px-3 py-2 text-sm" to={'/file-manager?shipmentId='+encodeURIComponent(data.declaration.shipment_id)}>فایل‌های محموله</Link>}
            <Link className="rounded-xl border app-border px-3 py-2 text-sm" to={'/operations?tab=stage5&declarationId='+encodeURIComponent(declarationId)}>بازگشت به چک‌لیست</Link>
          </div>
        </header>

        {error && <div role="alert" className="whitespace-pre-line rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600">{error}</div>}
        {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700">{message}</div>}

        {loading ? <div className="rounded-2xl border app-border bg-[var(--surface)] p-8 text-center app-muted"><Loader2 className="mx-auto mb-2 animate-spin"/>در حال بررسی اظهارنامه از D1…</div>
        : !data ? <div className="rounded-2xl border app-border bg-[var(--surface)] p-6">اظهارنامه پیدا نشد یا دسترسی آن مجاز نیست.</div>
        : <>
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">کوتاژ</div><b className="mt-1 block text-lg">{data.declaration.kottaj_number||'—'}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">رویه گمرکی</div><b className="mt-1 block">{data.declaration.customs_regime||'—'}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">چک‌لیست اختصاصی خروج</div><b className="mt-1 block tabular-nums">{completeItems} از {data.exitItems.length} مورد</b></div>
          </section>

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5 space-y-3">
            <div className="flex items-center gap-2"><ShieldCheck size={18}/><h2 className="font-black">سه کنترل اختصاصی درب خروج</h2></div>
            {data.exitItems.map(item=>(
              <label key={item.key} className="flex items-center gap-3 rounded-xl border app-border p-3">
                <input type="checkbox" checked={item.completed} disabled={!canEdit||busy===item.key} onChange={event=>void toggle(item.key,event.target.checked)} className="h-4 w-4"/>
                <span className="flex-1 text-sm font-bold">{item.label}</span>
                {busy===item.key?<Loader2 size={16} className="animate-spin app-muted"/>:item.completed?<CheckCircle2 size={17} className="text-emerald-600"/>:null}
              </label>
            ))}
          </section>

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5 space-y-3">
            <h2 className="font-black">کد ساتا و اسناد</h2>
            <label className="block text-xs app-muted">کد ساتا (در صورت الزام قانونی)
              <input value={sataCode} onChange={event=>setSataCode(event.target.value)} disabled={!canEdit||busy==='complete'} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/>
            </label>
            <p className="text-xs app-muted">اسناد انبارداری اولیه و متمم و وکالت‌نامه حمل را در فایل‌منیجر محموله نگهداری کنید. این صفحه وضعیت چک‌لیست و قواعد سرور را بررسی می‌کند؛ صرف بارگذاری فایل به‌معنی تأیید قانونی آن نیست.</p>
            {data.declaration.shipment_id && <Link className="inline-block text-sm font-bold text-[var(--primary)]" to={'/file-manager?shipmentId='+encodeURIComponent(data.declaration.shipment_id)}>بازکردن اسناد و پوشه محموله</Link>}
          </section>

          {data.remainingChecklistItems.length>0 && <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
            <div className="font-bold"><AlertTriangle size={16} className="ml-1 inline"/>موارد باز چک‌لیست عمومی</div>
            <ul className="mt-2 list-disc space-y-1 pr-5">{data.remainingChecklistItems.map(item=><li key={item}>{item}</li>)}</ul>
          </section>}

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5">
            <button type="button" disabled={!canEdit||busy==='complete'} onClick={()=>void complete()} className="w-full rounded-xl bg-[var(--primary)] px-5 py-3 font-black text-white disabled:opacity-50">
              {busy==='complete'?<><Loader2 size={16} className="ml-2 inline animate-spin"/>در حال بررسی و ثبت نهایی…</>:'بررسی تمام شرایط و ثبت خروج'}
            </button>
            <p className="mt-2 text-center text-xs app-muted">تکمیل نهایی به‌صورت تراکنشی در Worker اجرا می‌شود؛ در صورت وجود حتی یک مانع، هیچ وضعیت مالی یا مرحله‌ای به‌طور ناقص تغییر نمی‌کند.</p>
          </section>
        </>}
      </div>
    </main>
  );
};
export default ExitPage;
