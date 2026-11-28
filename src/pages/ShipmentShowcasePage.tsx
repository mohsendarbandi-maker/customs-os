import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, ClipboardCheck, FileText, RefreshCw, Search, Ship, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cloudflareShipmentsApi, type CloudflareShipmentRecord } from '../lib/cloudflareShipments';

const statusText = (value: string | null) => {
  const status = (value || '').toLowerCase();
  if (/complete|done|released|ترخیص|انجام|archived/.test(status)) return /archiv/.test(status) ? 'مختومه' : 'تکمیل شده';
  if (/block|hold|وقف|مانع|مشکل/.test(status)) return 'دارای مانع';
  if (/action|required|نیاز/.test(status)) return 'نیازمند اقدام';
  if (/received|دریافت/.test(status)) return 'دریافت شده';
  if (/review|بررسی/.test(status)) return 'در حال بررسی';
  if (/arriv|رسید|تخلیه/.test(status)) return 'رسیده / تخلیه';
  if (/load|depart|حمل|بارگیری/.test(status)) return 'در حال حمل';
  return value || 'در جریان';
};
const statusTone = (status: string) => status === 'تکمیل شده' || status === 'مختومه'
  ? 'done' : status === 'دارای مانع' || status === 'نیازمند اقدام' ? 'alert' : 'active';

export const ShipmentShowcasePage: React.FC = () => {
  const [shipments, setShipments] = useState<CloudflareShipmentRecord[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(6);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await cloudflareShipmentsApi.list({ limit: 200 });
      setShipments(result.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بارگذاری ویترین محموله ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const updateSize = () => {
      const deviceWidth = Math.min(window.innerWidth, window.screen?.width || window.innerWidth);
      setPageSize(deviceWidth < 650 ? 8 : deviceWidth < 1100 ? 4 : 6);
    };
    updateSize();
    window.addEventListener('resize', updateSize, { passive: true });
    window.addEventListener('orientationchange', updateSize, { passive: true });
    return () => {
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', updateSize);
    };
  }, []);

  const visible = useMemo(() => shipments.filter(shipment => {
    const term = query.trim().toLocaleLowerCase();
    const searchable = [
      shipment.display_name, shipment.bill_of_lading_no, shipment.shipping_line,
      shipment.current_status, shipment.current_location, shipment.client_name, shipment.vessel_name,
    ].filter(Boolean).join(' ').toLocaleLowerCase();
    if (term && !searchable.includes(term)) return false;
    const label = statusText(shipment.current_status);
    if (filter === 'attention') return label === 'دارای مانع' || label === 'نیازمند اقدام';
    if (filter === 'done') return label === 'تکمیل شده' || label === 'مختومه';
    if (filter === 'active') return label !== 'تکمیل شده' && label !== 'مختومه' && label !== 'دارای مانع';
    return true;
  }), [shipments, query, filter]);
  const active = shipments.filter(item => !/complete|done|released|ترخیص|انجام|archived/i.test(item.current_status || ''));
  const attention = shipments.filter(item => /block|hold|وقف|مانع|مشکل|action|required|نیاز/i.test(item.current_status || ''));
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = visible.slice(safePage * pageSize, (safePage + 1) * pageSize);
  useEffect(() => { setPage(0); }, [query, filter, pageSize]);

  return <main className="shipment-showcase-page fm-showcase-screen" dir="rtl">
    <header className="showcase-hero">
      <div><span className="showcase-kicker">DAR BANDI · LIVE OPERATIONS</span><h1>ویترین محموله‌ها</h1><p>تابلوی محموله‌ها بر پایهٔ اطلاعات ثبت‌شده در Cloudflare D1.</p></div>
      <div className="showcase-hero-actions">
        <Link to="/shipment-reports"><Truck size={16}/> گزارش‌ها <span className="text-xs">در حال انتقال</span></Link>
        <button onClick={() => void load()} disabled={loading}><RefreshCw size={16}/> تازه‌سازی</button>
      </div>
    </header>
    <section className="showcase-kpis" aria-label="خلاصه وضعیت محموله‌ها">
      <article><span>کل محموله‌ها</span><strong>{shipments.length.toLocaleString('fa-IR')}</strong><small>ثبت‌شده در D1</small></article>
      <article><span>محموله‌های فعال</span><strong>{active.length.toLocaleString('fa-IR')}</strong><small>بر اساس وضعیت فعلی</small></article>
      <article><span>موارد نیازمند پیگیری</span><strong>{attention.length.toLocaleString('fa-IR')}</strong><small>بر اساس وضعیت فعلی</small></article>
    </section>
    <section className="showcase-toolbar">
      <div><span className="showcase-kicker">SHIPMENT BOARD</span><h2>تابلوی وضعیت</h2><p>{visible.length.toLocaleString('fa-IR')} محموله در این فهرست</p></div>
      <div className="showcase-controls">
        <label><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="جست‌وجوی محموله، بارنامه، کشتی…"/></label>
        <select value={filter} onChange={event => setFilter(event.target.value)} aria-label="فیلتر وضعیت">
          <option value="all">همه وضعیت‌ها</option><option value="active">در جریان</option><option value="attention">نیازمند پیگیری</option><option value="done">تکمیل‌شده</option>
        </select>
      </div>
    </section>
    {error && <div className="showcase-error"><AlertCircle size={17}/>{error}</div>}
    {loading ? <div className="showcase-empty">در حال بارگذاری محموله‌ها…</div> : <>
      <section className="showcase-grid fm-showcase-grid" aria-live="polite">
        {pageItems.map(shipment => {
          const status = statusText(shipment.current_status);
          const tone = statusTone(status);
          return <article className={'showcase-card fm-showcase-card ' + tone} key={shipment.id}>
            <div className="showcase-card-head"><span className="showcase-ship-icon"><img src="/mobile-ocean-hero.svg" alt="" loading="lazy"/><Ship size={16}/></span><span className={'showcase-status ' + tone}>{status}</span></div>
            <h3>{shipment.display_name || 'محموله بدون عنوان'}</h3>
            <div className="showcase-identifiers"><span>بارنامه: {shipment.bill_of_lading_no || '—'}</span><span>{shipment.shipping_line || 'خط کشتیرانی نامشخص'}</span></div>
            <div className="showcase-facts">
              <div><small>صاحب کالا</small><b>{shipment.client_name || '—'}</b></div>
              <div><small>کشتی</small><b>{shipment.vessel_name || '—'}</b></div>
              <div><small>تعداد / مقدار</small><b>{shipment.cargo_count != null ? Number(shipment.cargo_count).toLocaleString('fa-IR') + ' ' + (shipment.cargo_count_unit || '') : '—'}</b></div>
              <div><small>وزن ناخالص</small><b>{shipment.gross_weight_kg != null ? Number(shipment.gross_weight_kg).toLocaleString('fa-IR') + ' kg' : '—'}</b></div>
            </div>
            <div className="showcase-reminders"><p className="showcase-no-task">نمایش مراحل اظهار، چک‌لیست، یادآورها و کنترل خروج در حال انتقال به Cloudflare است.</p></div>
            <footer>
              <Link to={'/operations?shipmentId=' + encodeURIComponent(shipment.id)}><ClipboardCheck size={14}/> عملیات محموله</Link>
              <Link to={'/file-manager?shipmentId=' + encodeURIComponent(shipment.id)}><FileText size={14}/> پرونده</Link>
            </footer>
          </article>;
        })}
        {!pageItems.length && <div className="showcase-empty">محموله‌ای با این فیلتر پیدا نشد.</div>}
      </section>
      <footer className="fm-showcase-pagination">
        <button type="button" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={safePage === 0}><ChevronRight size={17}/> قبلی</button>
        <span>صفحهٔ {(safePage + 1).toLocaleString('fa-IR')} از {pageCount.toLocaleString('fa-IR')} · {visible.length.toLocaleString('fa-IR')} محموله</span>
        <button type="button" onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} disabled={safePage >= pageCount - 1}>بعدی <ChevronLeft size={17}/></button>
      </footer>
    </>}
    <div className="showcase-footer-note"><Truck size={15}/> اطلاعات پایه از D1 خوانده می‌شود؛ سایر امکانات پس از انتقال APIهای مربوط فعال خواهند شد.</div>
  </main>;
};
export default ShipmentShowcasePage;
