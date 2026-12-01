import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, Plus, RefreshCw, Save } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CustomsDeclarationWorkflow } from '../components/CustomsDeclarationWorkflow';
import {
  cloudflareDeclarationExitApi,
  type DeclarationChecklistItem,
  type DeclarationExitResponse,
} from '../lib/cloudflareDeclarationExit';

const editableRoles = new Set(['owner', 'admin', 'broker', 'warehouse']);

export const DeclarationOperationsChecklistPage: React.FC = () => {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  const declarationId = params.get('declarationId') || '';
  const [data, setData] = useState<DeclarationExitResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyItem, setBusyItem] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [newItem, setNewItem] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const editable = editableRoles.has(profile?.role || '');

  const load = useCallback(async () => {
    if (!declarationId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await cloudflareDeclarationExitApi.get(declarationId);
      setData(result);
      setNotes(Object.fromEntries((result.checklistItems || []).map(item => [item.id, item.note || ''])));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'دریافت چک‌لیست از Cloudflare D1 انجام نشد.');
    } finally {
      setLoading(false);
    }
  }, [declarationId]);

  useEffect(() => { void load(); }, [load]);

  const openCount = useMemo(
    () => (data?.checklistItems || []).filter(item => item.is_active && !item.completed).length,
    [data],
  );

  const updateItem = async (item: DeclarationChecklistItem, patch: { completed?: boolean; note?: string | null; is_active?: boolean }) => {
    if (!editable || !declarationId) return;
    setBusyItem(item.id);
    setError('');
    setMessage('');
    try {
      await cloudflareDeclarationExitApi.updateChecklistItem(declarationId, item.id, patch);
      await load();
      setMessage('تغییر چک‌لیست در D1 ذخیره شد.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ذخیره مورد چک‌لیست انجام نشد.');
    } finally {
      setBusyItem('');
    }
  };

  const addItem = async () => {
    const label = newItem.trim();
    if (!editable || !declarationId || label.length < 2) return;
    setBusyItem('new');
    setError('');
    setMessage('');
    try {
      await cloudflareDeclarationExitApi.addChecklistItem(declarationId, label, (data?.checklistItems.length || 0) + 100);
      setNewItem('');
      await load();
      setMessage('مورد جدید به چک‌لیست D1 اضافه شد.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'افزودن مورد چک‌لیست انجام نشد.');
    } finally {
      setBusyItem('');
    }
  };

  if (!declarationId) {
    return <main dir="rtl" className="min-h-screen p-5 app-shell"><div className="mx-auto max-w-3xl rounded-2xl border app-border bg-[var(--surface)] p-6"><h1 className="text-xl font-black">چک‌لیست عملیات گمرکی</h1><p className="mt-3 text-sm app-muted">برای نمایش گردش‌کار، ابتدا یک اظهارنامه را از مرحله ثبت اظهار انتخاب کنید.</p><Link className="mt-4 inline-block text-sm font-bold text-[var(--primary)]" to="/operations">بازگشت به عملیات</Link></div></main>;
  }

  return (
    <main dir="rtl" className="min-h-screen p-4 md:p-6 app-shell">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs app-muted">مرحله ۵ · گردش واقعی Cloudflare D1</div>
            <h1 className="text-2xl font-black">چک‌لیست عملیات گمرکی</h1>
            <p className="mt-1 text-xs app-muted">وضعیت فعالیت‌ها، تغییرات و یادداشت‌ها از Worker و D1 خوانده و در همان پایگاه ثبت می‌شود.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-xl border app-border px-3 py-2 text-sm"><RefreshCw size={15} className="ml-1 inline" /> تازه‌سازی</button>
            {data?.declaration?.shipment_id && <Link className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white" to={'/file-manager?shipmentId='+encodeURIComponent(data.declaration.shipment_id)}>اسناد محموله</Link>}
            <Link className="rounded-xl border app-border px-3 py-2 text-sm" to={'/operations?tab=exit&declarationId='+encodeURIComponent(declarationId)}>مرحله درب خروج</Link>
          </div>
        </header>

        {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600">{error}</div>}
        {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700">{message}</div>}

        {loading ? <div className="rounded-2xl border app-border bg-[var(--surface)] p-8 text-center app-muted"><Loader2 className="mx-auto mb-2 animate-spin" />در حال دریافت اطلاعات اظهارنامه و چک‌لیست از D1…</div>
        : !data ? <div className="rounded-2xl border app-border bg-[var(--surface)] p-6">اظهارنامه یا دسترسی آن پیدا نشد.</div>
        : <>
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">شماره کوتاژ</div><b className="mt-1 block text-lg">{data.declaration.kottaj_number || '—'}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">مسیر اظهار</div><b className="mt-1 block text-lg">{data.declaration.customs_path || 'ثبت‌نشده'}</b></div>
            <div className="rounded-xl border app-border bg-[var(--surface)] p-4"><div className="text-xs app-muted">موارد باز چک‌لیست</div><b className="mt-1 block text-lg tabular-nums">{openCount}</b></div>
          </section>

          {data.declaration.customs_regime === 'import_definitive' && profile?.organization_id && (
            <CustomsDeclarationWorkflow
              declarationId={declarationId}
              organizationId={profile.organization_id}
              userId={profile.id}
              customsRegime={data.declaration.customs_regime || ''}
              customsPath={data.declaration.customs_path || ''}
              editable={editable}
            />
          )}

          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-black">موارد اجرایی و اسناد</h2>
              <span className="text-xs app-muted">{data.checklistItems.filter(item => item.is_active).length} مورد فعال</span>
            </div>
            {data.checklistItems.filter(item => item.is_active).map(item => (
              <div key={item.id} className="rounded-xl border app-border p-3">
                <div className="flex items-start gap-3">
                  <input aria-label={item.item_label} type="checkbox" checked={item.completed} disabled={!editable || busyItem === item.id} onChange={event => void updateItem(item,{completed:event.target.checked})} className="mt-1 h-4 w-4" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm">{item.item_label}</div>
                    <div className="mt-1 text-xs app-muted">{item.source === 'manual' ? 'مورد ثبت‌شده توسط کاربر' : 'مورد سیستمی'}</div>
                    <textarea value={notes[item.id] ?? item.note ?? ''} disabled={!editable || busyItem === item.id} onChange={event => setNotes(current=>({...current,[item.id]:event.target.value}))} rows={2} placeholder="یادداشت یا توضیح این مورد" className="mt-2 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2 text-sm" />
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={!editable || busyItem === item.id} onClick={() => void updateItem(item,{note:(notes[item.id]||'').trim()||null})} className="rounded-lg border app-border px-3 py-1.5 text-xs font-bold"><Save size={13} className="ml-1 inline" /> ذخیره یادداشت</button>
                      {item.source === 'manual' && <button type="button" disabled={!editable || busyItem === item.id} onClick={() => void updateItem(item,{is_active:false})} className="rounded-lg border app-border px-3 py-1.5 text-xs">غیرفعال‌سازی</button>}
                    </div>
                  </div>
                  {busyItem === item.id && <Loader2 className="animate-spin app-muted" size={16} />}
                </div>
              </div>
            ))}
            {data.checklistItems.filter(item => item.is_active).length === 0 && <p className="text-sm app-muted">مورد فعالی برای این اظهارنامه ثبت نشده است.</p>}
            {editable && <div className="flex flex-col gap-2 border-t app-border pt-3 sm:flex-row">
              <input value={newItem} onChange={event=>setNewItem(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')void addItem()}} placeholder="عنوان مورد جدید چک‌لیست" className="min-w-0 flex-1 rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2 text-sm" />
              <button type="button" disabled={busyItem==='new'||newItem.trim().length<2} onClick={()=>void addItem()} className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Plus size={15} className="ml-1 inline" /> افزودن مورد</button>
            </div>}
          </section>

          <section className="rounded-xl border app-border bg-[var(--surface)] p-4 text-sm app-muted">
            <AlertTriangle size={16} className="ml-1 inline" /> تکمیل موارد این چک‌لیست به‌تنهایی مجوز خروج نیست؛ کنترل‌های قانونی و سه مورد اختصاصی درب خروج در مرحله بعد توسط Worker بررسی می‌شوند.
          </section>
        </>}
      </div>
    </main>
  );
};
export default DeclarationOperationsChecklistPage;
