import React, { useEffect, useState } from 'react';
import {
  AlertTriangle, Anchor, ArrowRight, CalendarDays, Check, ChevronDown,
  Circle, ClipboardList, FileText, Loader2, Package, Search, Ship, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { cloudflareShipmentsApi } from '../lib/cloudflareShipments';
import { buildCargoName } from '../lib/cargoNaming';

const EXIT_CHECKLIST = [
  'warehouse_invoice_initial',
  'warehouse_invoice_supplement',
  'transport_power_of_attorney',
];

const STAGES = [
  { key: 'start', label: 'ثبت محموله', shortLabel: 'ثبت' },
  { key: 'warehouse', label: 'اسناد حمل و قبض انبار', shortLabel: 'اسناد' },
  { key: 'declaration', label: 'اظهار و دریافت کوتاژ', shortLabel: 'اظهار' },
  { key: 'customs', label: 'کنترل و عملیات گمرکی', shortLabel: 'کنترل' },
  { key: 'exit', label: 'امور مالی و خروج کالا', shortLabel: 'خروج' },
];

const stageIndex = (shipment: any) => {
  if (shipment.decl?.workflow_stage >= 6 || shipment.customsCompleted) return 5;
  if (shipment.customsChecklistStarted || shipment.decl?.workflow_stage >= 5) return 4;
  if (shipment.decl) return 3;
  if (shipment.transport_documents_status === 'ready') return 2;
  return 1;
};

const normalizeShipmentSearch = (value: unknown) => String(value ?? '')
  .toLocaleLowerCase()
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  .replace(/[\u200c\s\-_]/g, '');

const stageTarget = (shipment: any, stage: number) => {
  if (stage === 5) return '/finance/shipments/' + encodeURIComponent(shipment.id);
  if (stage === 1) return '/operations';
  if (stage === 2) return '/operations?tab=pre-declaration&shipmentId=' + encodeURIComponent(shipment.id);
  if (stage === 3) return '/operations?tab=declaration&shipmentId=' + encodeURIComponent(shipment.id);
  if (stage === 4) {
    return shipment.decl
      ? '/operations?tab=stage5&declarationId=' + encodeURIComponent(shipment.decl.id) + '&shipmentId=' + encodeURIComponent(shipment.id)
      : '/operations';
  }
  return shipment.decl
    ? '/operations?tab=exit&declarationId=' + encodeURIComponent(shipment.decl.id) + '&shipmentId=' + encodeURIComponent(shipment.id)
    : '/operations';
};

const statusTone = (shipment: any) => {
  if (shipment.exitCompleted || shipment.finance_status === 'closed') return 'done';
  if (shipment.current_status === 'completed' && (
    shipment.transport_documents_status !== 'ready' ||
    shipment.release_invoice_payment_status !== 'paid'
  )) return 'attention';
  if (shipment.transport_documents_status === 'ready' && shipment.ship_passed === false) return 'attention';
  // Reaching the final stage is not the same as a confirmed customs exit.
  // Only an explicit exit checklist / closed finance status may mark completion.
  return 'active';
};

const statusLabel = (shipment: any, stage: number) => {
  if (shipment.exitCompleted || shipment.finance_status === 'closed') return 'تکمیل شده';
  if (shipment.current_status === 'completed' && shipment.transport_documents_status !== 'ready') return 'نیازمند سند حمل';
  if (shipment.current_status === 'completed' && shipment.release_invoice_payment_status !== 'paid') return 'در انتظار پرداخت';
  if (shipment.transport_documents_status === 'ready' && shipment.ship_passed === false) return 'در انتظار پاس کشتی';
  return STAGES[stage - 1]?.label || 'در جریان';
};

export const LatestShipmentStatuses: React.FC = () => {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Record<string, number | null>>({});
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await cloudflareShipmentsApi.list({ limit: 12 });
        const nextData = result.items.map(shipment => ({
          ...shipment,
          owner: shipment.client_name || 'صاحب کالا نامشخص',
          vessel: shipment.vessel_name || 'کشتی نامشخص',
          // Declaration, customs checklist and exit-checklist APIs are not migrated yet.
          // Keep those stages pending rather than inferring completion from shipment status.
          decl: null,
          checkCompleted: 0,
          pendingChecklist: [],
          customsCompleted: false,
          customsChecklistStarted: false,
          exitChecks: [],
          exitCompleted: false,
          ship_passed: null,
          finance_status: null,
        }));
        if (!cancelled) setData(nextData);
      } catch {
        if (!cancelled) setData([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const query = normalizeShipmentSearch(searchText);
  const filteredData = query
    ? data.filter((shipment: any) => [
      shipment.id,
      shipment.owner,
      shipment.vessel,
      shipment.bill_of_lading_no,
      shipment.decl?.kottaj_number,
      shipment.decl?.declaration_date,
      shipment.decl?.customs_path,
      buildCargoName(shipment.cargo_count, shipment.cargo_count_unit, shipment.owner, shipment.vessel),
    ].some(value => normalizeShipmentSearch(value).includes(query)))
    : data;

  return (
    <section dir="rtl" className="shipment-board">
      <header className="shipment-board-header">
        <div className="shipment-board-title">
          <span className="shipment-board-eyebrow">SHIPMENT TRACKING</span>
          <h2><Ship size={19} aria-hidden="true" /> وضعیت محموله‌ها</h2>
          <small>{filteredData.length.toLocaleString('fa-IR')} محموله فعال</small>
        </div>
        <Link to="/shipment-showcase" className="shipment-board-all">
          همه محموله‌ها <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </header>

      <label className="shipment-board-search">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          aria-label="جست‌وجو در محموله‌ها"
          placeholder="جست‌وجوی نام، بارنامه یا کوتاژ…"
          value={searchText}
          onChange={event => setSearchText(event.target.value)}
          autoComplete="off"
        />
        <button type="button" onClick={() => setSearchText('')} aria-label="پاک کردن جست‌وجو" hidden={!searchText}>
          <X size={15} />
        </button>
      </label>

      {loading ? (
        <div className="shipment-board-loading"><Loader2 size={23} className="animate-spin" /></div>
      ) : !filteredData.length ? (
        <div className="shipment-board-empty">
          {data.length ? 'نتیجه‌ای برای جست‌وجو پیدا نشد.' : 'هنوز محموله‌ای ثبت نشده است.'}
        </div>
      ) : (
        <div className="shipment-board-grid">
          {filteredData.map((shipment: any) => {
            const current = stageIndex(shipment);
            const open = selected[shipment.id] ?? null;
            const tone = statusTone(shipment);
            const warnings = [
              ...(shipment.current_status === 'completed' && shipment.transport_documents_status !== 'ready'
                ? ['اسناد حمل و قبض انبار آماده نیست']
                : []),
              ...(shipment.current_status === 'completed' && shipment.release_invoice_payment_status !== 'paid'
                ? ['صورتحساب ترخیصیه پرداخت نشده']
                : []),
              ...(shipment.transport_documents_status === 'ready' && shipment.ship_passed === false
                ? ['پاس کشتی ثبت نشده']
                : []),
            ];

            return (
              <article className={'shipment-premium-card ' + tone} key={shipment.id} data-shipment-id={shipment.id} data-progress-current={current} data-progress-total={STAGES.length}>
                <div className="shipment-premium-card-head">
                  <div className="shipment-premium-identity">
                    <span className="shipment-premium-thumb"><img src="/mobile-ocean-hero.svg" alt="" loading="lazy" /><span aria-hidden="true"><Ship size={15} /></span></span>
                    <div>
                      <span className="shipment-premium-bl">BL · {shipment.bill_of_lading_no || 'بدون بارنامه'}</span>
                      <h3>{buildCargoName(shipment.cargo_count, shipment.cargo_count_unit, shipment.owner, shipment.vessel)}</h3>
                    </div>
                  </div>
                  <span className={'shipment-premium-status ' + tone}>
                    <i aria-hidden="true" />
                    {statusLabel(shipment, current)}
                  </span>
                </div>

                <div className="shipment-premium-meta">
                  <span><Ship size={14} /> {shipment.vessel}</span>
                  <span><Anchor size={14} /> {shipment.owner}</span>
                </div>

                <div className="shipment-premium-progress-head">
                  <span>مسیر عملیات · مرحله {current.toLocaleString('fa-IR')} از {STAGES.length.toLocaleString('fa-IR')}</span>
                  <b>{STAGES[current - 1]?.label || 'ثبت محموله'}</b>
                </div>

                <div className="shipment-premium-steps" role="list" aria-label="مراحل عملیات محموله" style={{ '--shipment-progress': `${Math.round(((current - 1) / (STAGES.length - 1)) * 100)}%` } as React.CSSProperties}>
                  {STAGES.map((stage, index) => {
                    const number = index + 1;
                    const done = number < current;
                    const active = number === current;
                    return (
                      <button
                        type="button"
                        role="listitem"
                        key={stage.key}
                        className={'shipment-premium-step ' + (done ? 'done' : active ? 'current' : 'pending')}
                        aria-label={stage.label}
                        aria-current={active ? 'step' : undefined}
                        aria-expanded={open === number}
                        onClick={() => setSelected(previous => ({
                          ...previous,
                          [shipment.id]: previous[shipment.id] === number ? null : number,
                        }))}
                      >
                        <span className="shipment-premium-step-dot">
                          {done || (active && current === 5) ? <Check size={13} /> : <Circle size={10} />}
                        </span>
                        <span className="shipment-premium-step-label">{stage.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="shipment-premium-facts">
                  <div><Package size={14} /><span>مقدار</span><b>{shipment.cargo_count != null ? Number(shipment.cargo_count).toLocaleString('fa-IR') + ' ' + (shipment.cargo_count_unit || '') : '—'}</b></div>
                  <div><FileText size={14} /><span>کوتاژ</span><b>{shipment.decl?.kottaj_number || 'ثبت نشده'}</b></div>
                  <div><CalendarDays size={14} /><span>تاریخ اظهار</span><b>{shipment.decl?.declaration_date || '—'}</b></div>
                </div>

                {warnings.length > 0 && (
                  <div className="shipment-premium-warnings">
                    {warnings.map(warning => <span key={warning}><AlertTriangle size={13} />{warning}</span>)}
                  </div>
                )}

                <footer className="shipment-premium-actions">
                  <button
                    type="button"
                    className="shipment-premium-details"
                    aria-expanded={open !== null}
                    onClick={() => setSelected(previous => ({
                      ...previous,
                      [shipment.id]: previous[shipment.id] === current ? null : current,
                    }))}
                  >
                    جزئیات محموله <ChevronDown size={15} />
                  </button>
                  <Link to={stageTarget(shipment, current)} className="shipment-premium-enter">
                    ورود به عملیات <ArrowRight size={15} />
                  </Link>
                </footer>

                {open !== null && (
                  <section className="shipment-premium-expanded" aria-label="جزئیات مرحله انتخاب شده">
                    <div className="shipment-premium-expanded-title">
                      <b>{STAGES[open - 1]?.label}</b>
                      <Link to={stageTarget(shipment, open)}>باز کردن مرحله <ArrowRight size={14} /></Link>
                    </div>
                    {open === 5 ? (
                      shipment.decl ? <div className="shipment-premium-checklist">
                        {shipment.exitChecks.map((item: any) => (
                          <div key={item.key} className={item.completed ? 'is-complete' : 'is-pending'}>
                            <span>{item.completed ? <Check size={13} /> : <Circle size={12} />}</span>
                            <b>{item.label}</b>
                            <small>{item.completed ? 'تکمیل شده' : 'در انتظار'}</small>
                          </div>
                        ))}
                      </div> : <p className="text-sm app-muted">چک‌لیست مالی و خروج در حال انتقال به Cloudflare است.</p>
                    ) : (
                      <div className="shipment-premium-detail-grid">
                        <span>شماره کوتاژ <b>{shipment.decl?.kottaj_number || '—'}</b></span>
                        <span>تاریخ اظهار <b>{shipment.decl?.declaration_date || '—'}</b></span>
                        <span>مسیر گمرکی <b>{shipment.decl?.customs_path || '—'}</b></span>
                        <span>پاس کشتی <b>{shipment.ship_passed === true ? 'ثبت شده' : shipment.ship_passed === false ? 'ثبت نشده' : 'در حال انتقال'}</b></span>
                        <span>چک‌لیست تکمیل شده <b>{shipment.checkCompleted}</b></span>
                        <span>موارد باقی‌مانده <b>{shipment.pendingChecklist.length}</b></span>
                      </div>
                    )}
                    {!shipment.decl && open !== 5 && <p className="mt-3 text-xs app-muted">اطلاعات اظهارنامه و چک‌لیست در حال انتقال به Cloudflare است.</p>}
                  </section>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
