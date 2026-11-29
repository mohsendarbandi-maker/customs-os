import React from 'react';
import { Link } from 'react-router-dom';
import { FileStack, Folder, FileText, BookOpen, Ship, MessageCircle, ClipboardList, Settings, RefreshCw, ShieldCheck, Database } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { StagingShipmentsPanel } from '../components/StagingShipmentsPanel';

const tools = [
  { to: '/pdf-studio', title: 'PDF Studio', description: 'بازکردن و پردازش اسناد PDF در مرورگر', icon: FileStack },
  { to: '/file-manager', title: 'مدیریت فایل', description: 'ورود به محیط مدیریت اسناد', icon: Folder },
  { to: '/documents', title: 'اسناد گمرکی', description: 'محیط اسناد و مدارک عملیات', icon: FileText },
  { to: '/knowledge', title: 'دانشنامه', description: 'محیط دانش و منابع گمرکی', icon: BookOpen },
  { to: '/maritime', title: 'کشتیرانی', description: 'بخش کشتی‌ها و حمل دریایی', icon: Ship },
  { to: '/chat', title: 'چت سازمانی', description: 'محیط ارتباطات سازمانی', icon: MessageCircle },
  { to: '/operations', title: 'عملیات گمرکی', description: 'محیط ثبت و پیگیری عملیات', icon: ClipboardList },
  { to: '/settings', title: 'تنظیمات', description: 'تنظیمات محلی محیط کار', icon: Settings },
  { to: '/settings/security', title: 'امنیت و نشست‌ها', description: 'مدیریت دستگاه‌ها و خروج از نشست‌های دیگر', icon: ShieldCheck },
];

export const StagingWorkspacePage: React.FC = () => {
  const { profile, signOut } = useAuth();
  const [telegramAuditLoading, setTelegramAuditLoading] = React.useState(false);
  const [telegramAuditProgress, setTelegramAuditProgress] = React.useState(0);
  const [telegramAuditMessage, setTelegramAuditMessage] = React.useState<string | null>(null);
  const [telegramAuditRows, setTelegramAuditRows] = React.useState<Array<{
    fileId: string; pathType: string; status: string; downloadedBytes: number | null;
    retrievable: boolean; sizeMatches: boolean | null;
  }>>([]);

  const runTelegramArchiveAudit = async () => {
    if (telegramAuditLoading) return;
    setTelegramAuditLoading(true);
    setTelegramAuditProgress(0);
    setTelegramAuditRows([]);
    setTelegramAuditMessage('در حال خواندن فهرست ۸۹ رکورد و آماده‌سازی ممیزی…');
    try {
      const inventoryResponse = await fetch('/migration/files', {
        credentials: 'same-origin', cache: 'no-store',
      });
      const inventory = await inventoryResponse.json() as {
        ok?: boolean; fileManagerFiles?: { total?: number };
      };
      const total = Number(inventory.fileManagerFiles?.total);
      if (!inventoryResponse.ok || inventory.ok !== true || !Number.isSafeInteger(total) || total < 0 || total > 500) {
        throw new Error('FILE_INVENTORY_UNAVAILABLE');
      }
      const runId = crypto.randomUUID();
      const results: Array<{
        fileId: string; pathType: string; status: string; downloadedBytes: number | null;
        retrievable: boolean; sizeMatches: boolean | null;
      }> = [];
      const batchSize = 4;
      for (let offset = 0; offset < total; offset += batchSize) {
        const offsets = Array.from({ length: Math.min(batchSize, total - offset) }, (_, index) => offset + index);
        const batch = await Promise.all(offsets.map(async (currentOffset) => {
          try {
            const response = await fetch('/api/admin/migration/telegram-audit', {
              method: 'POST',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ runId, offset: currentOffset }),
            });
            const result = await response.json() as {
              ok?: boolean; error?: string; fileId?: string; pathType?: string; status?: string;
              downloadedBytes?: number | null; retrievable?: boolean; sizeMatches?: boolean | null;
              done?: boolean;
            };
            if (!response.ok || result.ok !== true) {
              return {
                fileId: 'offset-' + currentOffset, pathType: 'unknown',
                status: result.error || 'AUDIT_REQUEST_FAILED',
                downloadedBytes: null, retrievable: false, sizeMatches: null,
              };
            }
            return {
              fileId: result.fileId || 'offset-' + currentOffset,
              pathType: result.pathType || 'unknown',
              status: result.status || (result.done ? 'no_record' : 'unknown'),
              downloadedBytes: typeof result.downloadedBytes === 'number' ? result.downloadedBytes : null,
              retrievable: result.retrievable === true,
              sizeMatches: typeof result.sizeMatches === 'boolean' ? result.sizeMatches : null,
            };
          } catch {
            return {
              fileId: 'offset-' + currentOffset, pathType: 'unknown',
              status: 'NETWORK_ERROR', downloadedBytes: null, retrievable: false, sizeMatches: null,
            };
          }
        }));
        results.push(...batch);
        setTelegramAuditRows([...results]);
        setTelegramAuditProgress(results.length);
        setTelegramAuditMessage('بررسی ' + results.length + ' از ' + total + ' رکورد انجام شد؛ محتوای فایل‌ها ذخیره یا نمایش داده نمی‌شود.');
      }
      const summaryResponse = await fetch('/migration/file-audit-summary?runId=' + encodeURIComponent(runId), {
        credentials: 'same-origin', cache: 'no-store',
      });
      const summary = await summaryResponse.json() as {
        ok?: boolean; groups?: Array<{ status?: string; total?: number; verified?: number; retrievable?: number }>;
        run?: { reserved_bytes?: number; max_bytes?: number };
      };
      const verified = results.filter((item) => item.status === 'verified').length;
      const downloadedMismatch = results.filter((item) => item.status === 'downloaded_metadata_mismatch').length;
      const retrievable = results.filter((item) => item.retrievable).length;
      setTelegramAuditMessage(
        'پایان ممیزی: ' + verified + ' فایل با اندازهٔ منطبق و SHA-256 تأیید شد؛ ' +
        downloadedMismatch + ' فایل خوانده شد اما اندازهٔ Metadata متفاوت بود؛ ' +
        (retrievable - verified - downloadedMismatch) + ' فایل دیگر خوانده شد. ' +
        (summary.ok ? 'حجم رزروشده: ' + Number(summary.run?.reserved_bytes || 0).toLocaleString('fa-IR') +
          ' از ' + Number(summary.run?.max_bytes || 0).toLocaleString('fa-IR') + ' بایت.' : 'خلاصهٔ D1 در دسترس نبود.') +
        ' رکوردهای فاقد locator، ارجاع Supabase و فایل‌های بزرگ‌تر از سقف جداگانه در فهرست مشخص‌اند؛ آن‌ها بازیابی‌شده محسوب نمی‌شوند.',
      );
    } catch (error) {
      setTelegramAuditMessage('ممیزی کامل نشد: ' + (error instanceof Error ? error.message : 'AUDIT_FAILED'));
    } finally {
      setTelegramAuditLoading(false);
    }
  };
  return (
    <main dir="rtl" className="min-h-screen p-4 md:p-8" style={{background:'var(--bg)',color:'var(--text)'}}>
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-black tracking-widest app-muted">CUSTOMS OS · RECOVERY WORKSPACE</div>
            <h1 className="mt-2 text-2xl md:text-3xl font-black">فضای کاری Customs OS</h1>
            <p className="mt-2 text-sm app-muted">ورود مستقل Cloudflare فعال است؛ ثبت و مدیریت محموله‌ها اکنون مستقیماً با D1 انجام می‌شود.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl border app-border px-3 py-2 text-sm">{profile?.full_name || 'مدیر سامانه'}</div>
            <button onClick={() => void signOut()} className="rounded-xl border app-border px-3 py-2 text-sm font-bold">خروج</button>
          </div>
        </header>

        <StagingShipmentsPanel />

        <section className="rounded-2xl border p-4 md:p-5" style={{borderColor:'var(--border)',background:'var(--surface)'}}>
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-1 shrink-0" />
            <div>
              <h2 className="font-black">ورود مستقل فعال است</h2>
              <p className="mt-1 text-sm app-muted leading-7">این محیط به حساب موقت مدیر روی Cloudflare متصل است. دیتابیس قدیمی، کاربران قبلی و فایل‌های آرشیوی هنوز وارد نشده‌اند؛ بنابراین بخش‌هایی که به داده‌های سرور نیاز دارند ممکن است فعلاً اطلاعاتی نمایش ندهند یا امکان ثبت نداشته باشند.</p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl p-3" style={{background:'var(--bg)'}}>
              <div className="flex items-center gap-2 text-sm font-bold"><Database size={16}/> پایگاه داده جدید</div>
              <div className="mt-1 text-xs app-muted">D1 متصل؛ اطلاعات مشتریان، پرونده‌ها و ۲۲ محموله موجود</div>
            </div>
            <div className="rounded-xl p-3" style={{background:'var(--bg)'}}>
              <div className="flex items-center gap-2 text-sm font-bold"><RefreshCw size={16}/> انتقال اطلاعات</div>
              <div className="mt-1 text-xs app-muted">فهرست، ثبت و ویرایش محموله‌ها از مسیر Worker API</div>
            </div>
          </div>
          {profile?.role === 'owner' && (
            <div className="mt-4 rounded-xl border p-3" style={{borderColor:'var(--border)',background:'var(--bg)'}}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold">ممیزی واقعی باینری ۸۹ فایل</div>
                  <div className="mt-1 text-xs app-muted leading-6">
                    باینری‌های Telegram واقعاً خوانده می‌شوند؛ سقف هر فایل ۸ MiB و سقف کل اجرا ۶۴ MiB است. فقط SHA-256 و نتیجه ثبت می‌شود؛ فایل‌ها در D1 یا R2 ذخیره نمی‌شوند.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void runTelegramArchiveAudit()}
                  disabled={telegramAuditLoading}
                  className="rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50"
                  style={{background:'var(--primary)',color:'white'}}
                >
                  {telegramAuditLoading ? 'در حال ممیزی ' + telegramAuditProgress.toLocaleString('fa-IR') + ' رکورد…' : 'شروع ممیزی باینری‌ها'}
                </button>
              </div>
              {telegramAuditMessage && (
                <p role="status" aria-live="polite" className="mt-3 text-xs app-muted leading-6">
                  {telegramAuditMessage}
                </p>
              )}
              {telegramAuditRows.length > 0 && (
                <div className="mt-3 max-h-72 overflow-auto rounded-lg border app-border">
                  <table className="w-full text-xs">
                    <thead><tr className="text-right app-muted"><th className="p-2">شناسهٔ D1</th><th className="p-2">مسیر</th><th className="p-2">نتیجه</th><th className="p-2">بایت</th></tr></thead>
                    <tbody>
                      {telegramAuditRows.map((item) => (
                        <tr key={item.fileId} className="border-t app-border">
                          <td className="p-2 font-mono" dir="ltr">{item.fileId}</td>
                          <td className="p-2">{item.pathType}</td>
                          <td className="p-2">{item.status}</td>
                          <td className="p-2 tabular-nums">{item.downloadedBytes === null ? '—' : item.downloadedBytes.toLocaleString('fa-IR')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-lg font-black">بخش‌های سامانه</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tools.map(({to,title,description,icon:Icon})=>(
              <Link key={to} to={to} className="rounded-2xl border p-4 transition hover:-translate-y-0.5" style={{borderColor:'var(--border)',background:'var(--surface)'}}>
                <div className="mb-3 inline-flex rounded-xl p-2" style={{background:'var(--bg)'}}><Icon size={21}/></div>
                <div className="font-black">{title}</div>
                <div className="mt-1 text-xs app-muted leading-6">{description}</div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
};
