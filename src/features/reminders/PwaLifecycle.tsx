import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent);

const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

export const PwaLifecycle: React.FC = () => {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosGuide, setIosGuide] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const location = useLocation();

  // The install identity is always Customs OS. Only the browser-tab title changes by route.
  const pwaArea = location.pathname.startsWith('/chat')
    ? 'chat'
    : location.pathname.startsWith('/reminders')
      ? 'reminders'
      : 'app';
  const reminderEnglish = (() => {
    try {
      return localStorage.getItem('customs-reminders-language-v1') === 'en';
    } catch {
      return false;
    }
  })();
  const areaLabel = 'Customs OS';

  useEffect(() => {
    // Intentionally do not mutate manifest href, Apple touch icon, app title, or theme per route.
    // All routes belong to the same installed app, with one manifest and one PNG Home Screen icon.
    if (pwaArea === 'reminders') {
      document.title = reminderEnglish ? 'Reminders | Customs OS' : 'یادآورها | Customs OS';
    } else if (pwaArea === 'chat') {
      document.title = 'چت سازمانی | Customs OS';
    } else if (location.pathname !== '/login' && location.pathname !== '/onboarding') {
      document.title = 'Customs OS | سیستم مدیریت گمرک';
    }
  }, [location.pathname, pwaArea, reminderEnglish]);

  useEffect(() => {
    const onInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);

    window.addEventListener('beforeinstallprompt', onInstall);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', onInstall);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  useEffect(() => {
    const visualViewport = window.visualViewport;
    if (!visualViewport) return;
    const setKeyboardHeight = () => {
      document.documentElement.style.setProperty(
        '--reminder-keyboard-height',
        Math.max(0, window.innerHeight - visualViewport.height) + 'px',
      );
    };
    setKeyboardHeight();
    visualViewport.addEventListener('resize', setKeyboardHeight);
    visualViewport.addEventListener('scroll', setKeyboardHeight);
    return () => {
      visualViewport.removeEventListener('resize', setKeyboardHeight);
      visualViewport.removeEventListener('scroll', setKeyboardHeight);
    };
  }, []);

  useEffect(() => {
    // The iOS install guide must never cover authentication or account-security
    // forms. Show it only on the signed-in home route, where it cannot block
    // the login or mandatory password-upgrade controls.
    if (location.pathname !== '/') {
      setIosGuide(false);
      return;
    }
    try {
      setIosGuide(
        isIos() &&
        !standalone() &&
        localStorage.getItem('customs-os-ios-install-dismissed') !== '1',
      );
    } catch (error) {
      console.warn('[PWA] localStorage unavailable:', error);
    }
  }, [location.pathname]);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const dismissIos = () => {
    try {
      localStorage.setItem('customs-os-ios-install-dismissed', '1');
    } catch (error) {
      console.warn('[PWA] unable to persist iOS guide state:', error);
    }
    setIosGuide(false);
  };


  return (
    <>
      {installEvent && !standalone() && location.pathname === '/' && (
        <div dir="rtl" className="pwa-install-prompt fixed bottom-4 right-4 left-4 md:left-auto md:w-[380px] z-[500] rounded-2xl border app-border bg-[var(--surface)] p-4 shadow-2xl">
          <b>نصب {areaLabel}</b>
          <p className="text-xs app-muted mt-1">برای دسترسی سریع به همهٔ بخش‌ها و دریافت اعلان‌ها، برنامهٔ Customs OS را به صفحهٔ اصلی اضافه کنید.</p>
          <div className="flex gap-2 mt-3">
            <button onClick={() => void install()} className="min-h-11 flex-1 rounded-xl bg-[var(--primary)] text-white font-bold">نصب برنامه</button>
            <button onClick={() => setInstallEvent(null)} className="min-h-11 px-4 rounded-xl border app-border">بعداً</button>
          </div>
        </div>
      )}

      {iosGuide && !standalone() && (
        <div dir="rtl" className="pwa-ios-install-guide fixed inset-x-3 bottom-3 z-[500] rounded-2xl border app-border bg-[var(--surface)] p-4 shadow-2xl">
          <b>نصب Customs OS در آیفون</b>
          <ol className="text-xs app-muted mt-2 space-y-1 pr-4 list-decimal">
            <li>دکمه «اشتراک‌گذاری» را در Safari بزنید.</li>
            <li>گزینه «افزودن به صفحه اصلی» را انتخاب کنید.</li>
            <li>برنامهٔ Customs OS را از صفحهٔ اصلی باز کنید؛ چت و یادآورها داخل همین برنامه هستند.</li>
          </ol>
          <div className="flex gap-2 mt-3">
            <button onClick={dismissIos} className="min-h-11 flex-1 rounded-xl bg-[var(--primary)] text-white font-bold">متوجه شدم</button>
            <button onClick={() => setIosGuide(false)} className="min-h-11 px-4 rounded-xl border app-border">بستن</button>
          </div>
        </div>
      )}



      {!online && (
        <div dir="rtl" className="fixed top-[calc(66px+env(safe-area-inset-top))] inset-x-3 z-[300] rounded-xl bg-[var(--surface)] border app-border px-3 py-2 text-xs shadow-lg">
          آفلاین · داده‌های ذخیره‌شده ممکن است قدیمی باشند؛ ثبت جدید صف می‌شود، ویرایش و تغییر وضعیت نیازمند اینترنت است.
        </div>
      )}
    </>
  );
};

export const isPwaInstalled = standalone;
