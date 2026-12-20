import React, { useCallback, useEffect, useState } from 'react';
import { AIWorkspace } from '../components/AIWorkspace';
import { Plus, RefreshCw, Save, Ship } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { FormDraftIndicator } from '../components/FormDraftIndicator';
import { useAutosavedDraft, formDraftKey } from '../hooks/useAutosavedDraft';
import { cloudflareCaseSelectorApi } from '../lib/cloudflareCaseSelector';
import type { CaseSelectorClient, CaseSelectorVessel } from '../lib/cloudflareCaseSelector';
import {
  cloudflareShipmentsApi,
  CloudflareShipmentsApiError,
  type CloudflareShipmentInput,
  type CloudflareShipmentRecord,
} from '../lib/cloudflareShipments';

type Form = {
  ownerId: string;
  shippingLine: string;
  billOfLading: string;
  year: string;
  voyage: string;
  vessel: string;
  imo: string;
  flag: string;
  originPort: string;
  destinationPort: string;
  count: string;
  unit: string;
  net: string;
  gross: string;
  status: string;
  location: string;
  transportDocumentsStatus: 'not_ready' | 'ready';
  releaseInvoicePaymentStatus: 'unpaid' | 'paid';
};

const emptyForm = (): Form => ({
  ownerId: '',
  shippingLine: '',
  billOfLading: '',
  year: String(new Date().getFullYear()),
  voyage: '',
  vessel: '',
  imo: '',
  flag: '',
  originPort: '',
  destinationPort: '',
  count: '',
  unit: 'رول',
  net: '',
  gross: '',
  status: 'draft',
  location: '',
  transportDocumentsStatus: 'not_ready',
  releaseInvoicePaymentStatus: 'unpaid',
});

const statuses: Array<[string, string]> = [
  ['draft', 'پیش‌نویس'],
  ['booking_confirmed', 'تأیید رزرو'],
  ['loading', 'در حال بارگیری'],
  ['loaded', 'بارگیری کامل'],
  ['departed', 'حرکت'],
  ['in_transit', 'در مسیر'],
  ['approaching_destination', 'نزدیک مقصد'],
  ['anchorage', 'لنگرگاه'],
  ['berthing', 'پهلوگیری'],
  ['discharging', 'در حال تخلیه'],
  ['discharged', 'تخلیه کامل'],
  ['completed', 'تکمیل'],
  ['delayed', 'تأخیر'],
  ['cancelled', 'لغو'],
];

const normalizeDigits = (value: string) => value
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

const numeric = (value: string) => {
  const parsed = Number(normalizeDigits(value).replace(/[٬,]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};

const same = (left: string | null | undefined, right: string) =>
  String(left || '').trim().toLocaleLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک') ===
  right.trim().toLocaleLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک');

const safeErrorMessage = (error: unknown) =>
  error instanceof CloudflareShipmentsApiError
    ? error.message
    : 'ارتباط با سرویس محموله‌های Cloudflare برقرار نشد. اطلاعات فرم و پیش‌نویس حفظ شده‌اند.';

export const ShipmentFirstPage: React.FC = () => {
  const { profile, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedShipmentId = searchParams.get('shipmentId') || '';
  const [clients, setClients] = useState<CaseSelectorClient[]>([]);
  const [vessels, setVessels] = useState<CaseSelectorVessel[]>([]);
  const [rows, setRows] = useState<CloudflareShipmentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState<Form>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [duplicateShipmentId, setDuplicateShipmentId] = useState('');

  const formDraft = useAutosavedDraft(
    formDraftKey(profile?.id, 'shipment-first:' + (profile?.organization_id || ''), profile?.organization_id),
    { selected, form },
    (draft: { selected?: string; form?: Form }) => {
      setSelected(draft.selected || '');
      setForm({ ...emptyForm(), ...(draft.form || {}) });
    },
  );

  const load = useCallback(async () => {
    if (!profile?.organization_id) {
      if (!authLoading) setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [options, shipments] = await Promise.all([
        cloudflareCaseSelectorApi.load(),
        cloudflareShipmentsApi.list({ limit: 200 }),
      ]);
      setClients(options.clients);
      setVessels(options.vessels);
      setRows(shipments.items);
      setTotal(shipments.total);
    } catch (loadError) {
      setError(safeErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [authLoading, profile?.organization_id]);

  useEffect(() => { void load(); }, [load]);

  const selectedRow = rows.find(row => row.id === selected) || null;

  const edit = useCallback((row: CloudflareShipmentRecord) => {
    const vessel = vessels.find(item => item.id === row.vessel_id);
    setSelected(row.id);
    setForm({
      ownerId: row.client_id || '',
      shippingLine: row.shipping_line || '',
      billOfLading: row.bill_of_lading_no || '',
      year: String(row.bill_of_lading_year || new Date().getFullYear()),
      voyage: row.voyage_no || '',
      vessel: row.vessel_name || vessel?.name || '',
      imo: vessel?.imo_number || '',
      flag: vessel?.flag_code || '',
      originPort: row.origin_port || '',
      destinationPort: row.destination_port || '',
      count: row.cargo_count == null ? '' : String(row.cargo_count),
      unit: row.cargo_count_unit || 'رول',
      net: row.net_weight_kg == null ? '' : String(row.net_weight_kg),
      gross: row.gross_weight_kg == null ? '' : String(row.gross_weight_kg),
      status: row.current_status || 'draft',
      location: row.current_location || '',
      transportDocumentsStatus: row.transport_documents_status || 'not_ready',
      releaseInvoicePaymentStatus: row.release_invoice_payment_status || 'unpaid',
    });
    setMessage('محموله از D1 بارگذاری شد و آماده ویرایش است.');
    setError('');
  }, [vessels]);

  useEffect(() => {
    if (!requestedShipmentId || !rows.length) return;
    const requested = rows.find(row => row.id === requestedShipmentId);
    if (requested && requested.id !== selected) edit(requested);
  }, [requestedShipmentId, rows, selected, edit]);

  const setField = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(previous => ({ ...previous, [key]: value }));
    setError('');
  };

  const reset = () => {
    const next = { selected: '', form: emptyForm() };
    formDraft.clearDraft(true, next);
    setSelected('');
    setForm(next.form);
    setMessage('فرم محموله جدید آماده ثبت است.');
    setError('');
    setDuplicateShipmentId('');
  };

  const save = async () => {
    if (!profile?.organization_id) {
      setError('سازمان کاربر مشخص نیست؛ نشست را بررسی و دوباره وارد شوید.');
      return;
    }
    if (!form.ownerId || !clients.some(client => client.id === form.ownerId)) {
      setError('صاحب کالا را از فهرست معتبر سازمان انتخاب کنید.');
      return;
    }
    if (!form.vessel.trim()) {
      setError('نام کشتی الزامی است.');
      return;
    }
    const cargoCount = numeric(form.count);
    const netWeightKg = numeric(form.net);
    const grossWeightKg = numeric(form.gross);
    if (cargoCount === null || cargoCount <= 0 || !Number.isSafeInteger(cargoCount)) {
      setError('تعداد کالا باید عدد صحیح بزرگ‌تر از صفر باشد.');
      return;
    }
    if (netWeightKg === null || netWeightKg <= 0 || grossWeightKg === null || grossWeightKg <= 0) {
      setError('وزن خالص و وزن ناخالص باید بزرگ‌تر از صفر باشند.');
      return;
    }
    if (grossWeightKg < netWeightKg) {
      setError('وزن ناخالص نمی‌تواند از وزن خالص کمتر باشد.');
      return;
    }
    const imo = normalizeDigits(form.imo).replace(/\D/g, '');
    if (imo && !/^\d{7}$/.test(imo)) {
      setError('شماره IMO باید دقیقاً ۷ رقم باشد.');
      return;
    }
    const year = form.billOfLading.trim() ? numeric(form.year) : null;
    if (form.billOfLading.trim() && (year === null || !Number.isInteger(year) || year < 1900 || year > 2200)) {
      setError('سال بارنامه معتبر نیست.');
      return;
    }

    const input: CloudflareShipmentInput = {
      clientId: form.ownerId,
      caseId: selectedRow?.case_id || null,
      // Preserve an existing order link while registration-order editing is migrated in module 4.
      registrationOrderId: selectedRow?.registration_order_id || null,
      shippingLine: form.shippingLine.trim() || null,
      billOfLading: form.billOfLading.trim() || null,
      billOfLadingYear: year,
      voyageNo: form.voyage.trim() || null,
      vesselName: form.vessel.trim(),
      vesselImo: imo || null,
      vesselFlag: form.flag.trim().toUpperCase() || null,
      originPort: form.originPort.trim() || null,
      destinationPort: form.destinationPort.trim() || null,
      cargoCount,
      cargoCountUnit: form.unit.trim() || 'رول',
      netWeightKg,
      grossWeightKg,
      currentStatus: form.status,
      currentLocation: form.location.trim() || null,
      transportDocumentsStatus: form.transportDocumentsStatus,
      releaseInvoicePaymentStatus: form.releaseInvoicePaymentStatus,
      registrationOrderNo: selectedRow?.registration_order_no || null,
      customsRegime: selectedRow?.customs_regime || null,
      sataCode: selectedRow?.sata_code || null,
      cargoDescription: selectedRow?.cargo_description || null,
    };

    setDuplicateShipmentId('');
    setBusy(true);
    setMessage(selected ? 'در حال ذخیره تغییرات محموله در D1…' : 'در حال ثبت محموله و ایجاد پرونده در D1…');
    setError('');
    try {
      const result = selected
        ? await cloudflareShipmentsApi.update(selected, input)
        : await cloudflareShipmentsApi.create(input);
      setSelected(result.shipment.id);
      setMessage(selected ? 'تغییرات محموله در D1 ذخیره شد.' : 'محموله و پروندهٔ مرتبط در D1 ثبت شدند.');
      await load();
    } catch (saveError) {
      if (saveError instanceof CloudflareShipmentsApiError && saveError.code === 'DUPLICATE_BILL_OF_LADING' && saveError.shipmentId) {
        setDuplicateShipmentId(saveError.shipmentId);
        setMessage('بارنامهٔ مشابه در D1 پیدا شد؛ محمولهٔ موجود را باز کنید.');
        await load();
      }
      setError(safeErrorMessage(saveError));
    } finally {
      setBusy(false);
    }
  };

  const vesselForSelection = selectedRow
    ? vessels.find(vessel => vessel.id === selectedRow.vessel_id)
    : vessels.find(vessel => same(vessel.name, form.vessel));

  return (
    <main dir="rtl" className="shipment-first-page native-workflow-screen min-h-screen p-4 md:p-6" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <div className="mx-auto max-w-[1500px] space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs app-muted">مرحله ۱</div>
            <h1 className="text-2xl font-black">ثبت محموله</h1>
            <p className="mt-1 text-xs app-muted">ثبت، ویرایش و فهرست محموله‌ها مستقیماً از طریق Cloudflare Worker و D1 انجام می‌شود.</p>
            <div className="mt-2"><FormDraftIndicator status={formDraft.status} onSave={formDraft.saveDraftNow} /></div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void load()} disabled={loading || busy} className="icon-btn" title="بروزرسانی">
              <RefreshCw size={16} />
            </button>
            <button type="button" onClick={reset} className="rounded-xl border app-border px-4 py-2">
              <Plus size={16} className="ml-1 inline" /> محموله جدید
            </button>
          </div>
        </header>

        <div className="shipment-mobile-stepper" aria-label="مراحل ثبت محموله">
          <span>اطلاعات پایه</span>
          <span>تأیید نهایی</span>
        </div>

        <section className="grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-sm">
            <b>اسناد و فایل‌های محموله</b>
            <p className="mt-1 text-xs app-muted">بارگذاری، دانلود و آرشیو اسناد تا تکمیل اتصال فایل‌منیجر به Cloudflare غیرفعال است.</p>
            <span className="mt-2 inline-block text-xs font-bold text-amber-700 dark:text-amber-300">در حال انتقال به Cloudflare · مرحله ۵</span>
          </div>
          <div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-sm">
            <b>اتصال ثبت سفارش</b>
            <p className="mt-1 text-xs app-muted">پیوند یا تغییر ثبت سفارش از این فرم فعلاً انجام نمی‌شود. پیوندهای قبلی هنگام ویرایش حفظ می‌شوند.</p>
            <span className="mt-2 inline-block text-xs font-bold text-amber-700 dark:text-amber-300">در حال انتقال به Cloudflare · مرحله ۴</span>
          </div>
          <div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-sm">
            <b>پاس کشتی و هزینه‌های مرحله اول</b>
            <p className="mt-1 text-xs app-muted">این دو عملیات تا انتقال گردش کار و مالی فعال نیستند؛ هیچ ذخیره‌سازی نمایشی انجام نمی‌شود.</p>
            <span className="mt-2 inline-block text-xs font-bold text-amber-700 dark:text-amber-300">در حال انتقال به Cloudflare · مراحل ۶ و ۷</span>
          </div>
        </section>

        {(error || message) && (
          <div role={error ? 'alert' : 'status'} className={'rounded-xl border p-3 text-sm ' + (error ? 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300' : 'app-border bg-[var(--surface)]')}>
            {error || message}
          </div>
        )}

        <section className="rounded-2xl border border-sky-500/25 bg-[var(--surface)] p-4">
          <div className="mb-2 font-black">استخراج اطلاعات محموله با هوش مصنوعی</div>
          <p className="mb-3 text-xs app-muted">سند بارنامه یا اسناد حمل را انتخاب کنید؛ اطلاعات پیشنهادی پس از بررسی شما در فرم اعمال می‌شوند و خودکار ذخیره نخواهند شد.</p>
          <AIWorkspace pageContext="operations/shipment مرحله ۱ ثبت محموله، صاحب کالا، کشتی، سفر، وضعیت کشتی و اسناد حمل" />
        </section>

        <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5">
          <div className="mb-4 flex items-center gap-2"><Ship size={19} /><h2 className="font-black">{selected ? 'ویرایش محموله' : 'اطلاعات محموله جدید'}</h2></div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs app-muted lg:col-span-2">صاحب کالا
              <select value={form.ownerId} onChange={event => setField('ownerId', event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3">
                <option value="">انتخاب صاحب کالا</option>
                {clients.map(client => <option key={client.id} value={client.id}>{client.name} {client.national_id ? '· ' + client.national_id : ''}</option>)}
              </select>
            </label>
            <label className="text-xs app-muted">کشتیرانی
              <input value={form.shippingLine} onChange={event => setField('shippingLine', event.target.value)} placeholder="نام کشتیرانی" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">شماره B/L
              <input value={form.billOfLading} onChange={event => setField('billOfLading', event.target.value)} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">سال B/L
              <input value={form.year} onChange={event => setField('year', event.target.value)} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">شماره Voyage
              <input value={form.voyage} onChange={event => setField('voyage', event.target.value)} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted lg:col-span-2">نام کشتی
              <input list="cloudflare-operations-vessels" value={form.vessel} onChange={event => {
                const name = event.target.value;
                const vessel = vessels.find(item => same(item.name, name));
                setForm(previous => ({ ...previous, vessel: name, imo: vessel?.imo_number || previous.imo, flag: vessel?.flag_code || previous.flag }));
              }} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
              <datalist id="cloudflare-operations-vessels">{vessels.map(vessel => <option key={vessel.id} value={vessel.name} />)}</datalist>
            </label>
            <label className="text-xs app-muted">IMO
              <input value={form.imo} onChange={event => setField('imo', event.target.value)} dir="ltr" maxLength={7} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">پرچم ISO-2
              <input value={form.flag} onChange={event => setField('flag', event.target.value.toUpperCase())} dir="ltr" maxLength={2} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">بندر مبدأ
              <input value={form.originPort} onChange={event => setField('originPort', event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">بندر مقصد
              <input value={form.destinationPort} onChange={event => setField('destinationPort', event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">تعداد
              <input value={form.count} onChange={event => setField('count', event.target.value)} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">واحد
              <input value={form.unit} onChange={event => setField('unit', event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">وزن خالص (kg)
              <input value={form.net} onChange={event => setField('net', event.target.value)} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">وزن ناخالص (kg)
              <input value={form.gross} onChange={event => setField('gross', event.target.value)} dir="ltr" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">وضعیت محموله
              <select value={form.status} onChange={event => setField('status', event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3">
                {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="text-xs app-muted">موقعیت فعلی
              <input value={form.location} onChange={event => setField('location', event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" />
            </label>
            <label className="text-xs app-muted">وضعیت اسناد حمل
              <select value={form.transportDocumentsStatus} onChange={event => setField('transportDocumentsStatus', event.target.value as Form['transportDocumentsStatus'])} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3">
                <option value="not_ready">آماده نیست</option>
                <option value="ready">آماده است</option>
              </select>
            </label>
            <label className="text-xs app-muted">وضعیت پرداخت ترخیصیه
              <select value={form.releaseInvoicePaymentStatus} onChange={event => setField('releaseInvoicePaymentStatus', event.target.value as Form['releaseInvoicePaymentStatus'])} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3">
                <option value="unpaid">پرداخت نشده</option>
                <option value="paid">پرداخت شده</option>
              </select>
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy || loading} onClick={() => void save()} className="rounded-xl bg-[var(--primary)] px-6 py-3 font-black text-white disabled:opacity-50">
              <Save size={16} className="ml-2 inline" />{busy ? 'در حال ذخیره…' : 'ذخیره محموله'}
            </button>
            {selected && <span className="self-center text-xs app-muted">شناسه محموله: <b dir="ltr">{selected}</b></span>}
          </div>
        </section>

        {duplicateShipmentId && (
          <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
            <b className="text-sm">بارنامهٔ تکراری</b>
            <p className="mt-1 text-xs app-muted">برای جلوگیری از ایجاد پروندهٔ تکراری، محمولهٔ موجود را باز کنید.</p>
            <button type="button" className="mt-3 rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white" onClick={() => {
              void cloudflareShipmentsApi.get(duplicateShipmentId).then(result => {
                setRows(previous => [result.shipment, ...previous.filter(row => row.id !== result.shipment.id)]);
                edit(result.shipment);
                setDuplicateShipmentId('');
              }).catch(() => setError('باز کردن محمولهٔ موجود از D1 انجام نشد.'));
            }}>باز کردن محموله موجود</button>
          </section>
        )}

        <section className="rounded-2xl border app-border bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <b>محموله‌های ثبت‌شده</b>
            <span className="text-xs app-muted">{rows.length} از {total} محموله</span>
          </div>
          {loading ? <div className="py-8 text-center app-muted">در حال دریافت محموله‌ها از D1…</div>
            : rows.length === 0 ? <div className="py-8 text-center app-muted">هنوز محموله‌ای ثبت نشده است.</div>
              : <div className="space-y-2">
                {rows.map(row => (
                  <button type="button" key={row.id} onClick={() => edit(row)} className={'w-full rounded-xl border p-3 text-right ' + (selected === row.id ? 'border-[var(--primary)] bg-[var(--surface-2)]' : 'app-border bg-[var(--surface)]')}>
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <b className="block truncate">{row.display_name || 'محموله'}</b>
                        <div className="mt-1 text-xs app-muted">{row.shipping_line || '—'} · B/L {row.bill_of_lading_no || '—'} · {row.vessel_name || 'کشتی نامشخص'}</div>
                      </div>
                      <span className="shrink-0 text-xs app-muted">{statuses.find(([value]) => value === row.current_status)?.[1] || row.current_status || '—'}</span>
                    </div>
                  </button>
                ))}
              </div>}
          {total > rows.length && <p className="mt-3 text-xs app-muted">در این نما ۲۰۰ محمولهٔ اخیر نمایش داده می‌شود. جست‌وجو و صفحه‌بندی در ادامهٔ تکمیل ماژول اضافه خواهد شد.</p>}
        </section>

        {selectedRow && vesselForSelection && (
          <section className="rounded-2xl border app-border bg-[var(--surface)] p-4">
            <div className="flex items-center gap-2"><Ship size={18} /><b>اطلاعات کشتی</b></div>
            <div className="mt-3 grid gap-3 text-sm md:grid-cols-4">
              <div><span className="app-muted text-xs">نام</span><b className="mt-1 block">{vesselForSelection.name}</b></div>
              <div><span className="app-muted text-xs">IMO</span><b className="mt-1 block" dir="ltr">{vesselForSelection.imo_number || '—'}</b></div>
              <div><span className="app-muted text-xs">پرچم</span><b className="mt-1 block">{vesselForSelection.flag_code || '—'}</b></div>
              <div><span className="app-muted text-xs">شناسه پرونده</span><b className="mt-1 block break-all" dir="ltr">{selectedRow.case_id || '—'}</b></div>
            </div>
            <p className="mt-3 text-xs app-muted"><Link to="/operations?tab=pre-declaration" className="font-bold text-[var(--primary)]">مرحله قبض انبار و پیش‌اظهارنامه</Link> در مرحله ۶ به Cloudflare منتقل می‌شود.</p>
          </section>
        )}
      </div>
    </main>
  );
};
