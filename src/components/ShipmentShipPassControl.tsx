import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  getCloudflareShipmentShipPass,
  setCloudflareShipmentShipPass,
  type CloudflareShipmentShipPassState,
} from '../lib/cloudflareShipmentPass';

type Props = { shipmentId: string };

export const ShipmentShipPassControl: React.FC<Props> = ({ shipmentId }) => {
  const [state, setState] = useState<CloudflareShipmentShipPassState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    if (!shipmentId) return;
    setLoading(true);
    setError('');
    try {
      setState(await getCloudflareShipmentShipPass(shipmentId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'خواندن وضعیت پاس کشتی انجام نشد.');
    } finally {
      setLoading(false);
    }
  }, [shipmentId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const update = async () => {
    if (!state || busy || (!state.ship_passed && state.transport_documents_status !== 'ready')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await setCloudflareShipmentShipPass(shipmentId, !state.ship_passed);
      setState(next);
      setMessage(next.ship_passed ? 'پاس کشتی برای این محموله تأیید و ثبت شد.' : 'تأیید پاس کشتی لغو شد.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ثبت پاس کشتی انجام نشد.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border app-border bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-black"><ShieldCheck size={18} />پاس کشتی</div>
        <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (state?.ship_passed ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300')}>
          {loading ? 'در حال بررسی…' : state?.ship_passed ? 'تأیید شده' : 'در انتظار تأیید'}
        </span>
      </div>
      <p className="text-xs app-muted">وضعیت این کنترل در همه مراحل عملیات یکسان است و پس از تأیید، در اطلاعات محموله ذخیره می‌شود.</p>
      {!loading && !state?.ship_passed && state?.transport_documents_status !== 'ready' && (
        <p className="text-xs text-amber-700 dark:text-amber-300">برای تأیید پاس کشتی، ابتدا در مرحله ۱ وضعیت اسناد حمل را «آماده» کنید.</p>
      )}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {message && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void update()} disabled={loading || busy || !state || (!state.ship_passed && state.transport_documents_status !== 'ready')} className="rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">
          {busy ? <><Loader2 className="inline ml-2 animate-spin" size={15} />در حال ثبت…</> : state?.ship_passed ? 'لغو تأیید پاس کشتی' : 'تأیید پاس کشتی'}
        </button>
        <button type="button" onClick={() => void refresh()} disabled={loading || busy} className="rounded-xl border app-border px-3 py-2.5 text-sm font-bold disabled:opacity-40">
          <RefreshCw size={14} className="inline ml-1" />بروزرسانی
        </button>
      </div>
    </section>
  );
};
