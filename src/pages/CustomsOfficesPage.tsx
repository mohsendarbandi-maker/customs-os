import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Landmark, Pencil, RefreshCw, Save, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

type Office = {
  id: string;
  organization_id: string | null;
  code: string;
  name: string;
  city: string;
  is_active: boolean;
  created_at: string;
};
type OfficeForm = { code: string; name: string; city: string; is_active: boolean };
type ApiPayload = { ok?: boolean; items?: Office[]; office?: Office; error?: string; references?: Record<string, number> };
const empty: OfficeForm = { code: '', name: '', city: '', is_active: true };
const digits = (value: string) => value.normalize('NFKC').replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
const faDigits = (value: string | number) => String(value).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
const apiError = (code?: string) => {
  switch (code) {
    case 'CUSTOMS_OFFICE_CODE_EXISTS': return 'این کد گمرک قبلاً ثبت شده است.';
    case 'CUSTOMS_OFFICE_IN_USE': return 'این گمرک در محموله، اطلاعات گمرکی، اظهارنامه، پرونده یا پوشه‌های فایل استفاده شده است؛ آن را غیرفعال کنید.';
    case 'FORBIDDEN': return 'مجوز انجام این عملیات را ندارید.';
    case 'UNAUTHENTICATED': return 'نشست شما معتبر نیست؛ دوباره وارد سامانه شوید.';
    default: return 'ارتباط با سرویس گمرک‌ها برقرار نشد؛ دوباره تلاش کنید.';
  }
};
const requestApi = async (path: string, init?: RequestInit): Promise<ApiPayload> => {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...(init?.headers || {}) },
  });
  const payload = await response.json().catch(() => ({})) as ApiPayload;
  if (!response.ok || payload.ok === false) {
    const error = new Error(apiError(payload.error));
    (error as Error & { code?: string }).code = payload.error;
    throw error;
  }
  return payload;
};

export const CustomsOfficesPage: React.FC = () => {
  const { profile } = useAuth();
  const canManage = profile?.role === 'owner';
  const [rows, setRows] = useState<Office[]>([]);
  const [form, setForm] = useState<OfficeForm>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!profile?.organization_id) { setRows([]); setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      const payload = await requestApi('/api/customs-offices');
      setRows(Array.isArray(payload.items) ? payload.items : []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'دریافت فهرست گمرک‌ها انجام نشد.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id]);

  useEffect(() => { void load(); }, [load]);
  const visible = useMemo(() => rows.filter((row) =>
    [row.code, row.name, row.city].some((value) =>
      String(value || '').toLocaleLowerCase('fa').includes(query.trim().toLocaleLowerCase('fa')),
    ),
  ), [rows, query]);

  const set = (key: keyof OfficeForm, value: string | boolean) =>
    setForm((previous) => ({ ...previous, [key]: value }));
  const reset = () => { setEditing(null); setForm(empty); setError(''); setMessage(''); };
  const edit = (row: Office) => {
    setEditing(row.id);
    setForm({ code: row.code, name: row.name, city: row.city, is_active: row.is_active });
    setError('');
    setMessage('');
  };

  const save = async () => {
    if (!canManage) return;
    const payload = { code: digits(form.code).trim(), name: form.name.trim(), city: form.city.trim(), is_active: form.is_active };
    if (!payload.code || !payload.name || !payload.city) {
      setError('کد گمرک، نام گمرک و شهر را تکمیل کنید.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await requestApi(editing ? '/api/customs-offices/' + encodeURIComponent(editing) : '/api/customs-offices', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const successMessage = editing ? 'اطلاعات گمرک به‌روزرسانی شد.' : 'گمرک با موفقیت ثبت شد.';
      reset();
      setMessage(successMessage);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ذخیره اطلاعات گمرک انجام نشد.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: Office) => {
    if (!canManage) return;
    if (!window.confirm('گمرک «' + row.name + '» حذف شود؟ اگر در محموله، اظهارنامه، پرونده یا پوشهٔ فایل استفاده شده باشد حذف نمی‌شود؛ در آن حالت گمرک را غیرفعال کنید.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await requestApi('/api/customs-offices/' + encodeURIComponent(row.id), { method: 'DELETE' });
      setRows((previous) => previous.filter((item) => item.id !== row.id));
      if (editing === row.id) reset();
      setMessage('گمرک حذف شد.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'حذف گمرک انجام نشد.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main dir="rtl" className="min-h-screen p-4 sm:p-6 lg:p-8" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <div className="max-w-6xl mx-auto space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-[var(--primary)] mb-1">CUSTOMS DIRECTORY</div>
            <h1 className="text-2xl font-black flex items-center gap-2"><Landmark size={25} />گمرک‌ها</h1>
            <p className="text-sm app-muted mt-2">فهرست مرجع گمرک‌ها؛ کد و نام انتخاب‌شده در اطلاعات محموله و اظهارنامه نمایش داده می‌شود.</p>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border app-border bg-[var(--surface)] px-4 py-2.5 text-sm font-bold">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />بروزرسانی
          </button>
        </header>

        {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm">{error}</div>}
        {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">{message}</div>}

        {canManage && (
          <section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-black">{editing ? 'ویرایش گمرک' : 'ثبت گمرک جدید'}</h2>
                <p className="text-xs app-muted mt-1">کد گمرک را مطابق مرجع رسمی وارد کنید.</p>
              </div>
              {editing && <button type="button" onClick={reset} className="rounded-lg border app-border p-2" aria-label="لغو ویرایش"><X size={16} /></button>}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="text-xs app-muted"><span className="block mb-1.5">کد گمرک *</span><input value={faDigits(form.code)} onChange={(event) => set('code', digits(event.target.value))} autoComplete="off" inputMode="numeric" placeholder="مثلاً کد رسمی گمرک" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm" /></label>
              <label className="text-xs app-muted"><span className="block mb-1.5">نام گمرک *</span><input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="مثلاً گمرک شهید رجایی" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm" /></label>
              <label className="text-xs app-muted"><span className="block mb-1.5">شهر *</span><input value={form.city} onChange={(event) => set('city', event.target.value)} placeholder="مثلاً بندرعباس" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm" /></label>
              <label className="flex items-center gap-2 self-end rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><input type="checkbox" checked={form.is_active} onChange={(event) => set('is_active', event.target.checked)} className="h-4 w-4 accent-[var(--primary)]" /><span>فعال و قابل انتخاب باشد</span></label>
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              <button type="button" onClick={() => void save()} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-black text-white disabled:opacity-50"><Save size={16} />{busy ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'ثبت گمرک'}</button>
              <button type="button" onClick={reset} disabled={busy} className="rounded-xl border app-border px-5 py-3 text-sm font-bold">پاک‌کردن فرم</button>
            </div>
          </section>
        )}

        <section className="rounded-2xl border app-border bg-[var(--surface)] overflow-hidden">
          <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-b app-border">
            <div><h2 className="font-black">فهرست گمرک‌ها</h2><p className="text-xs app-muted mt-1">{faDigits(visible.length)} مورد · انتخاب گمرک هنگام تکمیل اطلاعات قبل اظهار</p></div>
            <label className="relative w-full sm:max-w-xs"><Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 app-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جست‌وجوی نام، کد یا شهر" className="w-full rounded-xl border app-border bg-[var(--surface-2)] py-2.5 pr-9 pl-3 text-sm" /></label>
          </div>
          {loading ? <div className="py-12 text-center app-muted">در حال دریافت فهرست…</div> : visible.length === 0 ? (
            <div className="p-10 text-center"><Landmark size={30} className="mx-auto app-muted" /><p className="font-bold mt-3">{query ? 'موردی مطابق جست‌وجو پیدا نشد.' : 'هنوز گمرکی ثبت نشده است.'}</p><p className="text-xs app-muted mt-1">پس از ثبت گمرک، کد و نام آن در مراحل مربوط به محموله و اظهارنامه قابل انتخاب خواهد بود.</p></div>
          ) : (
            <div className="divide-y app-border">
              {visible.map((row) => (
                <div key={row.id} className="p-4 sm:px-5 flex flex-wrap items-center gap-3">
                  <div className="h-11 w-11 rounded-xl bg-[var(--surface-2)] grid place-items-center shrink-0"><Landmark size={19} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><b>{row.name}</b><span className="rounded-md border app-border px-2 py-0.5 text-xs font-bold" dir="ltr">{faDigits(row.code)}</span><span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (row.is_active ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-slate-500/10 app-muted')}>{row.is_active ? 'فعال' : 'غیرفعال'}</span></div>
                    <div className="text-xs app-muted mt-1">{row.city}</div>
                  </div>
                  {canManage && (row.organization_id === null || row.organization_id === profile?.organization_id) && (
                    <div className="flex items-center gap-1">
                      <button type="button" disabled={busy} onClick={() => edit(row)} className="rounded-lg border app-border p-2" aria-label={'ویرایش ' + row.name} title="ویرایش"><Pencil size={15} /></button>
                      <button type="button" disabled={busy} onClick={() => void remove(row)} className="rounded-lg border app-border p-2 text-red-500" aria-label={'حذف ' + row.name} title="حذف"><Trash2 size={15} /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
        {!canManage && <p className="text-xs app-muted">فهرست برای مشاهده در دسترس است؛ ثبت و ویرایش فهرست مرجع گمرک فقط توسط مالک سامانه انجام می‌شود.</p>}
        <div className="flex items-start gap-2 text-xs app-muted"><AlertTriangle size={15} className="mt-0.5 shrink-0" /><p>این فهرست مرجع مشترک است تا یک کد گمرک در سازمان‌های مختلف به چند رکورد ناسازگار تبدیل نشود. نام و کد را با مرجع رسمی تطبیق دهید.</p></div>
      </div>
    </main>
  );
};
