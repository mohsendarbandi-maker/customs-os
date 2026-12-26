import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, FileText } from 'lucide-react';
import {
  buildCustomsShipmentDocumentReview,
  type CustomsReviewDocument,
  type CustomsReviewEvidence,
} from '../lib/customsShipmentDocumentReview';

type Props = {
  documents: CustomsReviewDocument[];
  evidence: CustomsReviewEvidence[];
  fieldConflicts?: Record<string, string[]>;
  values?: Record<string, string>;
  paymentInstrumentCode?: string | null;
};

const EXTRACTION_STATUS_LABELS: Record<string, string> = {
  completed: 'استخراج انجام شده',
  processing: 'در حال استخراج',
  failed: 'استخراج ناموفق',
  not_started: 'هنوز استخراج نشده',
};
const statusLabel = (status: string) => EXTRACTION_STATUS_LABELS[status] || status;

export const CustomsShipmentDocumentReview: React.FC<Props> = ({
  documents, evidence, fieldConflicts, values, paymentInstrumentCode,
}) => {
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(() => buildCustomsShipmentDocumentReview({
    documents, evidence, fieldConflicts, values, paymentInstrumentCode,
  }), [documents, evidence, fieldConflicts, values, paymentInstrumentCode]);

  return (
    <section className="rounded-2xl border app-border bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-black">
            <FileText size={18} />
            بازبینی پرونده اسناد محموله
          </div>
          <p className="mt-1 text-xs app-muted">
            گزارش خواندنی از کامل بودن اسناد و مغایرت‌های استخراج‌شده؛ بدون تغییر اطلاعات یا توقف مراحل.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(current => !current)}
          className="inline-flex items-center gap-2 rounded-xl border app-border px-3 py-2 text-sm font-bold"
        >
          {expanded ? 'بستن گزارش' : 'نمایش گزارش'}
          <ChevronDown size={16} className={expanded ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      </div>

      {expanded && (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--surface-2)] p-3">
              <div className="text-[10px] app-muted">اسناد الزامی دریافت‌شده</div>
              <div className="mt-1 text-xl font-black">{report.receivedRequiredCount} / {report.totalRequiredCount}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3">
              <div className="text-[10px] app-muted">اسناد دارای نسخه آرشیوی</div>
              <div className="mt-1 text-xl font-black">{report.archivedRequiredCount} / {report.totalRequiredCount}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3">
              <div className="text-[10px] app-muted">مغایرت بین اسناد</div>
              <div className="mt-1 text-xl font-black">{report.crossDocumentConflicts.length}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3">
              <div className="text-[10px] app-muted">شواهد در انتظار بررسی</div>
              <div className="mt-1 text-xl font-black">{report.evidenceCounts.pending}</div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-black">مدارک لازم پیش از اظهار</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {report.requiredDocuments.map(item => (
                <div key={item.id} className="rounded-xl border app-border bg-[var(--surface-2)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b className="text-sm">{item.label}</b>
                    {item.present
                      ? <span className="text-xs text-emerald-600">دریافت شده</span>
                      : <span className="text-xs text-red-500">دریافت نشده</span>}
                  </div>
                  {item.present && (
                    <div className="mt-1 text-xs app-muted">
                      {item.documents.map(document => document.document_name || document.original_file_name || 'سند').join('، ')}
                    </div>
                  )}
                  {item.present && item.archivedCount < item.documents.length && (
                    <div className="mt-1 text-xs text-amber-600">برای {item.documents.length - item.archivedCount} سند نسخه قابل دریافت از آرشیو ثبت نشده است.</div>
                  )}
                  {item.needsManualVisualReview && item.present && (
                    <div className="mt-1 text-xs text-amber-600">وجود هر دو سمت قبض انبار باید با پیش‌نمایش فایل کنترل شود؛ صرف وجود فایل کافی نیست.</div>
                  )}
                  {item.present && <div className="mt-1 text-[10px] app-muted">{statusLabel(item.extractionStatus)}</div>}
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-black">مدارک و کدهای غیراجباری پیش از اظهار</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {report.optionalDocuments.map(item => (
                <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border app-border p-3">
                  <div>
                    <b className="text-sm">{item.label}</b>
                    <p className="mt-1 text-[10px] app-muted">{item.note}</p>
                  </div>
                  <span className={item.present ? 'text-xs text-emerald-600' : 'text-xs app-muted'}>
                    {item.present ? 'ثبت شده' : 'دریافت نشده'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {(report.crossDocumentConflicts.length > 0 || report.extractionConflicts.length > 0) ? (
            <div className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-amber-700">
                <AlertTriangle size={17} />
                موارد نیازمند تطبیق
              </h3>
              {report.crossDocumentConflicts.map(item => (
                <div key={'cross-' + item.fieldKey} className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
                  <b className="text-sm">{item.label}</b>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {item.values.map(value => (
                      <div key={value.value} className="rounded-lg bg-[var(--surface-2)] p-2 text-xs">
                        <b dir="auto">{value.value}</b>
                        <div className="mt-1 app-muted">{value.documents.join('، ')}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {report.extractionConflicts.map(item => (
                <div key={'extraction-' + item.fieldKey} className="rounded-xl border border-amber-500/30 p-3">
                  <b className="text-sm">{item.label}</b>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {item.values.map(value => <span key={value} className="rounded-md bg-[var(--surface-2)] px-2 py-1 text-xs" dir="auto">{value}</span>)}
                  </div>
                  <p className="mt-1 text-[10px] app-muted">مقادیر بالا در نتایج استخراج فعلی یکسان نیستند؛ هنوز مقدار قطعی انتخاب نشده است.</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border app-border p-3 text-xs app-muted">
              <CheckCircle2 className="ml-1 inline" size={15} />
              در شواهد استخراج‌شده فعلی مغایرتی ثبت نشده است؛ این گزارش جایگزین بررسی انسانی اسناد و کنترل اظهار نیست.
            </div>
          )}

          <div className="rounded-xl border app-border p-3 text-xs app-muted">
            این کنترل فقط گزارش می‌دهد. ذخیره، استخراج، رفت‌وآمد بین مراحل و ثبت اظهار فعلی را مسدود یا تغییر نمی‌دهد.
            کد ابزار پرداخت، IC و ساتا در این مرحله اجباری نیستند.
          </div>
        </div>
      )}
    </section>
  );
};
