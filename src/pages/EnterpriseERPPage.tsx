import React, { useMemo, useState } from 'react';
import {
  BarChart3, Building2, Calculator, FileText, PackageSearch, Receipt, Search, Ship, WalletCards,
} from 'lucide-react';
import { Link } from 'react-router-dom';

type ModuleStatus = 'available' | 'migrating';
type Module = {
  title: string;
  subtitle: string;
  to: string;
  icon: React.ElementType;
  group: string;
  status: ModuleStatus;
};

const modules: Module[] = [
  { title: 'ثبت و فهرست محموله‌ها', subtitle: 'ثبت و ویرایش محموله و مشاهدهٔ اطلاعات منتقل‌شده به D1', to: '/shipment-first', icon: PackageSearch, group: 'عملیات', status: 'available' },
  { title: 'مشتریان و صاحبان کالا', subtitle: 'مشاهده و مدیریت اطلاعات پایهٔ مشتریان در Cloudflare D1', to: '/clients', icon: Building2, group: 'اشخاص', status: 'available' },
  { title: 'مدیریت فایل‌ها', subtitle: 'پوشه‌ها، فرادادهٔ فایل و آرشیو متصل به Cloudflare', to: '/file-manager', icon: FileText, group: 'اسناد', status: 'available' },
  { title: 'کشتیرانی', subtitle: 'اطلاعات و عملیات دریایی پس از انتقال APIهای مربوط', to: '/maritime', icon: Ship, group: 'عملیات', status: 'migrating' },
  { title: 'کنترل عملیات گمرکی', subtitle: 'پرونده، پیش‌اظهار، اظهارنامه و کنترل مراحل قانونی', to: '/operations', icon: PackageSearch, group: 'عملیات', status: 'migrating' },
  { title: 'مالی و خزانه', subtitle: 'فاکتور، دریافت، پرداخت، تنخواه و درخواست وجه', to: '/finance', icon: WalletCards, group: 'مالی', status: 'migrating' },
  { title: 'حسابداری', subtitle: 'دفتر کل، اسناد حسابداری و تراز بدهکار/بستانکار', to: '/finance', icon: Calculator, group: 'مالی', status: 'migrating' },
  { title: 'گزارش‌های مدیریتی', subtitle: 'KPI، درآمد، هزینه و سودآوری بر پایهٔ دادهٔ تأییدشده', to: '/finance', icon: BarChart3, group: 'گزارش', status: 'migrating' },
  { title: 'اسناد مالی', subtitle: 'اسناد حسابداری و کنترل پرداخت‌های متصل به عملیات', to: '/finance', icon: Receipt, group: 'اسناد', status: 'migrating' },
];

export const EnterpriseERPPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const filtered = useMemo(
    () => modules.filter((item) => !search.trim() || `${item.title} ${item.subtitle} ${item.group}`.toLowerCase().includes(search.trim().toLowerCase())),
    [search],
  );

  return (
    <main className="enterprise-erp-page space-y-6" dir="rtl">
      <section className="rounded-3xl border app-border bg-[var(--surface)]/80 p-5 md:p-7">
        <div className="text-xs app-muted mb-2">ENTERPRISE LOGISTICS ERP</div>
        <h1 className="text-2xl md:text-3xl font-black">مرکز مدیریت سازمان</h1>
        <p className="app-muted mt-2 max-w-3xl leading-7">
          دسترسی یکپارچه به عملیات، اسناد و مالی. فقط ماژول‌هایی که API واقعی Cloudflare D1 و کنترل دسترسی آن‌ها آماده است فعال نمایش داده می‌شوند.
        </p>
        <div className="mt-4 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm app-muted">
          آمار مالی فعلاً نمایش داده نمی‌شود؛ تا زمان انتقال APIهای مالی، عدد صفر یا دادهٔ قدیمی به‌عنوان وضعیت واقعی سازمان نشان داده نخواهد شد.
        </div>
      </section>

      <section className="rounded-3xl border app-border bg-[var(--surface)]/70 overflow-hidden">
        <div className="p-4 border-b app-border flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
          <div>
            <h2 className="font-black">ماژول‌های سازمان</h2>
            <p className="text-xs app-muted mt-1">وضعیت هر ماژول بر اساس API عملیاتی Cloudflare</p>
          </div>
          <div className="relative">
            <Search size={16} className="absolute right-3 top-3 app-muted" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="جستجوی ماژول..."
              aria-label="جستجوی ماژول"
              className="pr-9 pl-3 py-2 rounded-xl border app-border bg-transparent text-sm outline-none w-full sm:w-64"
            />
          </div>
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
          {filtered.map((item) => {
            const Icon = item.icon;
            const migrating = item.status === 'migrating';
            const card = (
              <div className="rounded-2xl border app-border p-4 h-full">
                <div className="flex items-start justify-between gap-3">
                  <span className="h-10 w-10 rounded-xl grid place-items-center bg-[var(--primary)]/10 text-[var(--primary)]">
                    <Icon size={20} />
                  </span>
                  <span className={`text-[10px] px-2 py-1 rounded-full ${migrating ? 'bg-amber-500/10 text-amber-600' : 'bg-emerald-500/10 text-emerald-600'}`}>
                    {migrating ? 'در حال انتقال' : 'فعال'}
                  </span>
                </div>
                <h3 className="font-black mt-4">{item.title}</h3>
                <p className="text-xs app-muted mt-1 leading-5">{item.subtitle}</p>
                <div className="text-xs text-[var(--primary)] mt-4">
                  {migrating ? 'دسترسی موقتاً غیرفعال است' : 'باز کردن ماژول'}
                </div>
              </div>
            );
            return migrating
              ? <div key={item.title} aria-disabled="true">{card}</div>
              : <Link key={item.title} to={item.to} className="block hover:border-[var(--primary)] transition-colors">{card}</Link>;
          })}
        </div>
        {filtered.length === 0 && <p className="p-8 text-center text-sm app-muted">ماژولی با این عبارت پیدا نشد.</p>}
      </section>
    </main>
  );
};

export default EnterpriseERPPage;
