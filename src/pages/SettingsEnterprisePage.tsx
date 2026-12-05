import React from 'react';
import { Link } from 'react-router-dom';
import { useAppearance } from '../context/AppearanceContext';
const visualThemes = [
  {value:'ocean',title:'اقیانوس',color:'#168BD2'},
  {value:'aurora',title:'شفق',color:'#A78BFA'},
  {value:'glass',title:'شیشه‌ای',color:'#38BDF8'},
  {value:'emerald',title:'زمردی',color:'#10B981'},
  {value:'sunset',title:'غروب',color:'#FB923C'},
  {value:'minimal',title:'مینیمال',color:'#475569'},
] as const;
const layoutPresets = [
  {value:'adaptive',title:'تطبیقی',description:'چیدمان متناسب با صفحه'},
  {value:'standard',title:'استاندارد',description:'چیدمان متناسب با صفحه'},
  {value:'cards',title:'کارت‌محور',description:'چیدمان متناسب با صفحه'},
  {value:'compact',title:'فشرده',description:'چیدمان متناسب با صفحه'},
] as const;
export const SettingsEnterprisePage: React.FC = () => {
  const appearance = useAppearance();
  return (
    <main dir="rtl" className="settings-enterprise-page space-y-6 p-4 md:p-6">
      <section className="rounded-3xl border app-border bg-[var(--surface)] p-5 md:p-7">
        <div className="text-xs app-muted mb-2">CUSTOMS OS · APPEARANCE</div>
        <h1 className="text-2xl font-black">تنظیمات ظاهر و نمایش</h1>
        <p className="text-sm app-muted mt-2">تنظیمات محلی ظاهر در مرورگر ذخیره می‌شوند و به API سرور وابسته نیستند.</p>
        <div className="mt-6">
          <h2 className="font-bold mb-3">سبک بصری</h2>
          <div className="visual-theme-options grid grid-cols-2 sm:grid-cols-3 gap-3" role="group" aria-label="انتخاب سبک بصری">
            {visualThemes.map((theme) => <button type="button" key={theme.value} value={theme.value} data-visual-style={theme.value} title={theme.title} aria-pressed={appearance.visualStyle===theme.value} onClick={() => appearance.setVisualStyle(theme.value as Parameters<typeof appearance.setVisualStyle>[0])} className="rounded-2xl border app-border p-3 text-right"><span className="inline-block h-5 w-5 rounded-full ml-2 align-middle" style={{ backgroundColor: theme.color }} /><span className="text-sm font-bold">{theme.title}</span></button>)}
          </div>
        </div>
        <div className="mt-7">
          <h2 className="font-bold mb-3">چیدمان صفحه</h2>
          <div className="layout-preset-options grid grid-cols-2 sm:grid-cols-4 gap-3" role="group" aria-label="انتخاب چیدمان" data-appearance-key={'layoutPreset'}>
            {layoutPresets.map((preset) => <button type="button" key={preset.value} value={preset.value} title={preset.title} aria-pressed={appearance.layoutPreset===preset.value} onClick={() => appearance.setLayoutPreset(preset.value as Parameters<typeof appearance.setLayoutPreset>[0])} className="rounded-2xl border app-border p-3 text-right"><span className="block text-sm font-bold">{preset.title}</span><span className="block text-xs app-muted mt-1">{preset.description}</span></button>)}
          </div>
        </div>
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <button type="button" className="rounded-xl border app-border px-4 py-2 text-sm" aria-pressed={appearance.theme==='dark'} onClick={() => appearance.setTheme('dark')}>حالت تیره</button>
          <button type="button" className="rounded-xl border app-border px-4 py-2 text-sm" aria-pressed={appearance.theme==='light'} onClick={() => appearance.setTheme('light')}>حالت روشن</button>
          <button type="button" className="rounded-xl border app-border px-4 py-2 text-sm" aria-pressed={appearance.density==='compact'} onClick={() => appearance.setDensity((appearance.density==='compact'?'comfortable':'compact') as Parameters<typeof appearance.setDensity>[0])}>تغییر تراکم نمایش</button>
        </div>
      </section>
      <section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
        <h2 className="font-bold">اتصال پیام‌رسان‌ها</h2>
        <p className="mt-2 text-sm app-muted leading-7">مدیریت ربات‌های تلگرام و بله، ثبت مقصد گفتگوها و مشاهده و ارسال پیام متنی.</p>
        <Link to="/settings/messengers" className="mt-4 inline-flex rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white">مدیریت اتصال تلگرام و بله</Link>
      </section>
      <section className="rounded-2xl border app-border bg-[var(--surface)] p-5" role="status"><h2 className="font-bold">تنظیمات سازمان و مدیریت کاربران</h2><p className="text-sm app-muted mt-2 leading-7">ذخیرهٔ تنظیمات مشترک سازمان و مدیریت کاربران تا آماده‌شدن APIهای سازمانی Cloudflare D1 در حال انتقال است و موقتاً غیرفعال می‌ماند.</p></section>
    </main>
  );
};
export default SettingsEnterprisePage;
