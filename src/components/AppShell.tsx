import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, MessageCircle, Landmark, ChevronLeft, ChevronRight,
  FileText, FileSearch, History, LayoutDashboard, Palette,
  Settings2, Ship, Waves, Users, X, LogOut, Sun, Moon, Wallet,
  ClipboardList, LibraryBig, ShieldCheck, Layers3, Search,
  Contact, Folder, ClipboardCheck, GitBranch, Receipt, Network, FileStack, FileSignature,
  Home, CalendarDays, RefreshCw
} from 'lucide-react';
import { useAuth, UserRole } from '../context/AuthContext';
import { isCloudflareRecoveryHost } from '../lib/recoveryHost';
import { useAppearance } from '../context/AppearanceContext';
import { CustomsLogo } from './CustomsLogo';
import { AIWorkspace } from './AIWorkspace';
import { OperationalAlertsDropdown } from './OperationalAlertsDropdown';
import { Avatar } from './ui';
import { CloudSyncStatus } from './CloudSyncStatus';

type NavItem = {
  label: string;
  en: string;
  to: string;
  icon: React.ElementType;
  group: string;
  roles?: UserRole[];
};

type BrowserHistoryState = { idx?: number } | null;

const routeScrollPositions = new Map<string, number>();
const routeScrollStorageKey = (routeKey: string) => 'customs-os:route-scroll:v1:' + routeKey;

const isStandalonePwa = () => {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || Boolean(nav.standalone);
};

const allStaff: UserRole[] = ['owner', 'admin', 'broker', 'accountant', 'warehouse'];
const management: UserRole[] = ['owner', 'admin', 'broker'];
const finance: UserRole[] = ['owner', 'admin', 'accountant'];

const nav: NavItem[] = [
  { label: 'چت سازمانی', en: 'Chat', to: '/chat', icon: MessageCircle, group: 'ارتباطات' },
  { label: 'داشبورد', en: 'Dashboard', to: '/', icon: LayoutDashboard, group: 'عملیات' },
  { label: 'مرکز کنترل', en: 'Control Center', to: '/control', icon: Activity, group: 'عملیات', roles: management },
  { label: 'عملیات پرونده', en: 'Cases & Operations', to: '/operations', icon: ClipboardCheck, group: 'عملیات', roles: ['owner', 'admin', 'broker', 'warehouse', 'client'] },
  { label: 'کارهای باز گمرکی', en: 'Customs Pending Work', to: '/customs-pending', icon: ClipboardList, group: 'عملیات', roles: allStaff },
  { label: 'پرونده', en: 'Cases', to: '/cases', icon: Folder, group: 'عملیات', roles: ['owner', 'admin', 'broker', 'warehouse', 'client'] },
  { label: 'ثبت سفارش‌ها', en: 'Registration Orders', to: '/registration-orders', icon: FileText, group: 'عملیات', roles: management },
  { label: 'یادآورها', en: 'Reminders', to: '/reminders', icon: ClipboardList, group: 'عملیات' },
  { label: 'ویترین محموله', en: 'Shipment Showcase', to: '/shipment-showcase', icon: Activity, group: 'عملیات', roles: ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'] },
  { label: 'گزارش محموله‌ها', en: 'Shipment Reports', to: '/shipment-reports', icon: ClipboardList, group: 'عملیات', roles: allStaff },
  { label: 'کشتیرانی', en: 'Shipping & Vessel Search', to: '/maritime', icon: Ship, group: 'حمل و اسناد', roles: management },
  { label: 'وضعیت دریا و لنگرگاه', en: 'Marine & Anchorage', to: '/marine-conditions', icon: Waves, group: 'حمل و اسناد', roles: allStaff },
  { label: 'گمرک', en: 'Customs Offices', to: '/customs-offices', icon: Landmark, group: 'حمل و اسناد', roles: management },
{ label: 'صاحب کالا', en: 'Clients', to: '/clients', icon: Contact, group: 'حمل و اسناد', roles: management },
  { label: 'مدیریت فایل', en: 'File Management', to: '/file-manager', icon: Folder, group: 'حمل و اسناد', roles: ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'] },
  { label: 'PDF Studio', en: 'PDF Studio', to: '/pdf-studio', icon: FileStack, group: 'حمل و اسناد', roles: ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'] },
  { label: 'دبیرخانه و مکاتبات', en: 'Office Automation', to: '/office', icon: FileSignature, group: 'سیستم', roles: ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'] },
  { label: 'اسناد و مجوزها', en: 'Documents & Permits', to: '/documents', icon: FileText, group: 'ترخیص', roles: ['owner', 'admin', 'broker', 'warehouse', 'client'] },
  { label: 'استخراج هوشمند اسناد', en: 'Document Intelligence', to: '/documents/extract', icon: FileSearch, group: 'ترخیص', roles: ['owner', 'admin', 'broker', 'warehouse', 'client'] },
  { label: 'قواعد مجوز', en: 'Permit Rules', to: '/permit-rules', icon: ShieldCheck, group: 'ترخیص', roles: management },
  { label: 'ERP سازمانی', en: 'Enterprise ERP', to: '/erp', icon: Layers3, group: 'مالی و خروج', roles: ['owner', 'admin', 'accountant', 'broker'] },
  { label: 'مالی', en: 'Finance', to: '/finance', icon: Wallet, group: 'مالی و خروج', roles: finance },
  { label: 'اسناد حسابداری', en: 'Accounting Vouchers', to: '/finance/accounting-vouchers', icon: Receipt, group: 'مالی و خروج', roles: ['owner', 'admin', 'accountant', 'client'] },
  { label: 'مراحل پرونده', en: 'Case Stages', to: '/stage', icon: GitBranch, group: 'کنترل', roles: management },
  { label: 'تاریخچه و Audit', en: 'History & Audit', to: '/history', icon: History, group: 'کنترل', roles: allStaff },
  { label: 'دانشنامه گمرکی', en: 'Customs Knowledge Center', to: '/knowledge', icon: LibraryBig, group: 'دانش و منابع', roles: management },
  { label: 'اتصال سازمان‌ها', en: 'Organization Connections', to: '/settings/connections', icon: Network, group: 'سیستم', roles: ['owner', 'admin'] },
  { label: 'تنظیمات', en: 'Settings', to: '/settings', icon: Settings2, group: 'سیستم' },
];

const groups = ['ارتباطات', 'عملیات', 'حمل و اسناد', 'ترخیص', 'مالی و خروج', 'کنترل', 'دانش و منابع', 'سیستم'];

const roles: Record<string, string> = {
  owner: 'مالک',
  admin: 'مدیر',
  broker: 'کارگزار',
  accountant: 'حسابدار',
  warehouse: 'انبار',
  client: 'صاحب کالا',
};

const canSee = (item: NavItem, role?: UserRole | null) =>
  !item.roles || (!!role && item.roles.includes(role));
 
type MobileMoreContentProps = {
  profile: any;
  items: NavItem[];
  query: string;
  onQueryChange: (value: string) => void;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
};
const MobileMoreContent: React.FC<MobileMoreContentProps> = ({
  profile, items, query, onQueryChange, onNavigate, onSignOut,
}) => {
  const sections = groups.filter(group => items.some(item => item.group === group));
  return (
    <div className="native-more-page" dir="rtl">
      <section className="native-more-profile">
        <Avatar name={profile?.full_name || 'کاربر'} size="lg" aria-hidden="true" />
        <div className="native-more-profile-copy">
          <strong>{profile?.full_name || 'کاربر'}</strong>
          <span>{roles[profile?.role || ''] || 'کاربر سامانه'}</span>
          <small>{profile?.phone || 'حساب سازمانی Customs OS'}</small>
        </div>
        <button type="button" aria-label="ویرایش پروفایل" onClick={() => onNavigate('/settings/profile')}>
          <Users size={18} />
        </button>
      </section>
      <label className="native-more-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          placeholder="جست‌وجوی ماژول‌ها و ابزارها"
          aria-label="جست‌وجوی ماژول‌ها و ابزارها"
          value={query}
          onChange={event => onQueryChange(event.target.value)}
          autoComplete="off"
        />
        {query && <button type="button" onClick={() => onQueryChange('')} aria-label="پاک کردن جست‌وجو"><X size={16} /></button>}
      </label>
      {sections.length ? sections.map(group => (
        <section className="native-more-section" key={group}>
          <h2>{group}</h2>
          <div className="native-more-grid">
            {items.filter(item => item.group === group).map(item => {
              const Icon = item.icon;
              return (
                <button type="button" className="native-more-module" key={item.to} onClick={() => onNavigate(item.to)}>
                  <span><Icon size={21} strokeWidth={1.9} /></span>
                  <b>{item.label}</b>
                  <small>{item.en}</small>
                </button>
              );
            })}
          </div>
        </section>
      )) : (
        <div className="native-more-empty">
          <Search size={25} />
          <strong>بخشی پیدا نشد</strong>
          <span>عبارت دیگری را جست‌وجو کنید.</span>
        </div>
      )}
      <section className="native-more-section">
        <h2>حساب و تنظیمات</h2>
        <div className="native-more-utilities">
          <button type="button" onClick={() => onNavigate('/settings/appearance')}><Palette size={19} /><span>ظاهر و شخصی‌سازی</span><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => onNavigate('/settings/profile')}><Users size={19} /><span>پروفایل من</span><ChevronLeft size={16} /></button>
          <button type="button" onClick={onSignOut}><LogOut size={19} /><span>خروج از حساب</span><ChevronLeft size={16} /></button>
        </div>
      </section>
    </div>
  );
};


export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const isChatRoute = location.pathname.startsWith('/chat');
  const navigate = useNavigate();
  const { profile, signOut } = useAuth();
  const isRecoveryStaging = isCloudflareRecoveryHost();
  const { theme, toggleTheme, sidebarCollapsed, setSidebarCollapsed } = useAppearance();
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);
  const [pwaUpdating, setPwaUpdating] = useState(false);
  const [chatUnreadCount, setChatUnreadCount] = useState(() => {
    try {
      const stored = Number(window.localStorage.getItem('customs-os:chat-unread-count') || 0);
      return Number.isFinite(stored) ? Math.max(0, stored) : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const onChatUnreadCount = (event: Event) => {
      const count = Number((event as CustomEvent<{ count?: number }>).detail?.count ?? 0);
      const safeCount = Number.isFinite(count) ? Math.max(0, count) : 0;
      setChatUnreadCount(safeCount);
      try {
        window.localStorage.setItem('customs-os:chat-unread-count', String(safeCount));
      } catch {
        // The badge still works for this mounted session when storage is unavailable.
      }
    };
    window.addEventListener('customs-os:chat-unread-count', onChatUnreadCount);
    return () => window.removeEventListener('customs-os:chat-unread-count', onChatUnreadCount);
  }, []);

  useEffect(() => {
    const onUpdateReady = () => {
      setPwaUpdateAvailable(true);
      setPwaUpdating(false);
    };
    const onUpdateStarted = () => setPwaUpdating(true);
    const onUpdateFailed = () => setPwaUpdating(false);
    window.addEventListener('customs-os:pwa-update-ready', onUpdateReady);
    window.addEventListener('customs-os:pwa-update-started', onUpdateStarted);
    window.addEventListener('customs-os:pwa-update-failed', onUpdateFailed);
    return () => {
      window.removeEventListener('customs-os:pwa-update-ready', onUpdateReady);
      window.removeEventListener('customs-os:pwa-update-started', onUpdateStarted);
      window.removeEventListener('customs-os:pwa-update-failed', onUpdateFailed);
    };
  }, []);

  const requestPwaUpdate = () => {
    if (!pwaUpdateAvailable || pwaUpdating) return;
    window.dispatchEvent(new Event('customs-os:pwa-update-request'));
  };

  // iOS "Request Desktop Website" can report a 980px CSS viewport on a phone.
  // Use the real device screen width as a second signal so the primary domain cannot
  // accidentally render a dense desktop workspace inside a phone-sized screen.
  const getNarrowDevice = () => {
    if (typeof window === 'undefined') return false;
    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const deviceWidth = window.screen?.width || viewportWidth;
    return Math.min(viewportWidth, deviceWidth) < 768;
  };

  // Touch-capable devices keep the touch shell, while phone-sized screens always
  // use phone layout even when Safari requests a desktop viewport.
  const getDesktopLayout = () => {
    if (typeof window === 'undefined') return true;
    const host = window.location.hostname.toLowerCase();
    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const userAgent = navigator.userAgent || '';
    const screenWidth = window.screen?.width || viewportWidth;
    const screenHeight = window.screen?.height || window.innerHeight;
    const screenShortSide = Math.min(screenWidth, screenHeight);
    const isAppleTablet =
      /iPad/i.test(userAgent) ||
      (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
    const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
    const androidReportsTablet =
      !/Mobile/i.test(userAgent) || nav.userAgentData?.mobile === false;
    const isAndroidTablet =
      /Android/i.test(userAgent) && androidReportsTablet && screenShortSide >= 600;
    const mobileStandalone = isStandalonePwa() &&
      ((navigator.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad|iPod/i.test(userAgent));

    if (
      host === 'mobile.darbandicommercial.ir' ||
      getNarrowDevice() ||
      isAppleTablet ||
      isAndroidTablet ||
      mobileStandalone ||
      viewportWidth < 1024
    ) return false;

    return true;
  };
  const [isDesktop, setIsDesktop] = useState(getDesktopLayout);

  useEffect(() => {
    const updateLayout = () => setIsDesktop(getDesktopLayout());
    const widthMedia = window.matchMedia('(min-width: 1024px)');
    const standaloneMedia = window.matchMedia('(display-mode: standalone)');
    window.addEventListener('resize', updateLayout, { passive: true });
    window.addEventListener('orientationchange', updateLayout, { passive: true });
    window.visualViewport?.addEventListener('resize', updateLayout, { passive: true });
    widthMedia.addEventListener?.('change', updateLayout);
    standaloneMedia.addEventListener?.('change', updateLayout);
    return () => {
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('orientationchange', updateLayout);
      window.visualViewport?.removeEventListener('resize', updateLayout);
      widthMedia.removeEventListener?.('change', updateLayout);
      standaloneMedia.removeEventListener?.('change', updateLayout);
    };
  }, []);

  const appShellRef = useRef<HTMLDivElement | null>(null);
  const routeExitSnapshotRef = useRef<HTMLElement | null>(null);
  const routeExitTimerRef = useRef<number | null>(null);

  const clearRouteExitSnapshot = () => {
    if (routeExitTimerRef.current !== null) {
      window.clearTimeout(routeExitTimerRef.current);
      routeExitTimerRef.current = null;
    }
    routeExitSnapshotRef.current?.remove();
    routeExitSnapshotRef.current = null;
  };

  const captureNativeRouteExit = () => {
    if (isDesktop || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const source = appShellRef.current;
    if (!source) return;

    clearRouteExitSnapshot();
    const snapshot = document.createElement('div');
    snapshot.className = 'native-route-exit-snapshot';
    snapshot.setAttribute('aria-hidden', 'true');
    snapshot.inert = true;

    const clone = source.cloneNode(true) as HTMLDivElement;
    clone.removeAttribute('id');
    clone.setAttribute('aria-hidden', 'true');
    clone.inert = true;
    clone.querySelectorAll<HTMLElement>('[id]').forEach(element => element.removeAttribute('id'));
    clone.querySelectorAll<HTMLElement>('[autofocus]').forEach(element => element.removeAttribute('autofocus'));

    const originalControls = source.querySelectorAll('input, textarea, select');
    const clonedControls = clone.querySelectorAll('input, textarea, select');
    originalControls.forEach((control, index) => {
      const copy = clonedControls[index];
      if (control instanceof HTMLInputElement && copy instanceof HTMLInputElement && !['file', 'password', 'hidden'].includes(control.type)) {
        copy.value = control.value;
        copy.checked = control.checked;
      } else if (control instanceof HTMLTextAreaElement && copy instanceof HTMLTextAreaElement) {
        copy.value = control.value;
      } else if (control instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) {
        copy.selectedIndex = control.selectedIndex;
      }
    });

    const originalScrollers = source.querySelectorAll<HTMLElement>('.app-content, .chat-message-area, [data-native-scroll]');
    const clonedScrollers = clone.querySelectorAll<HTMLElement>('.app-content, .chat-message-area, [data-native-scroll]');
    originalScrollers.forEach((scroller, index) => {
      const copy = clonedScrollers[index];
      if (copy) {
        copy.scrollTop = scroller.scrollTop;
        copy.scrollLeft = scroller.scrollLeft;
      }
    });

    snapshot.appendChild(clone);
    document.body.appendChild(snapshot);
    routeExitSnapshotRef.current = snapshot;

    const cleanup = () => {
      snapshot.remove();
      if (routeExitSnapshotRef.current === snapshot) {
        routeExitSnapshotRef.current = null;
        if (routeExitTimerRef.current !== null) {
          window.clearTimeout(routeExitTimerRef.current);
          routeExitTimerRef.current = null;
        }
      }
    };
    snapshot.addEventListener('animationend', cleanup, { once: true });
    routeExitTimerRef.current = window.setTimeout(cleanup, 320);
  };

  // Track the visible mobile viewport for every route, not only chat. iOS Safari
  // keeps the layout viewport behind its software keyboard; without this shared
  // contract, forms lose their final controls and the body-portal dock stays hidden
  // underneath the keyboard. Chat keeps its legacy variables for its composer.
  useEffect(() => {
    if (isDesktop) return;
    const shell = appShellRef.current;
    if (!shell) return;

    const viewport = window.visualViewport;
    const root = document.documentElement;
    const editableSelector = 'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]), textarea, select, [contenteditable="true"]';
    let syncFrame = 0;

    const hasEditableFocus = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement &&
        (active.matches(editableSelector) || Boolean(active.closest('[contenteditable="true"]')));
    };

    const syncVisibleViewport = () => {
      const visibleHeight = Math.max(1, Math.round(viewport?.height ?? window.innerHeight));
      const visibleTop = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const visibleBottomInset = Math.max(0, Math.round(window.innerHeight - (visibleTop + visibleHeight)));
      // Require both an editable focus and a substantial viewport reduction.
      // Browser chrome / rotation alone must not be mistaken for the keyboard.
      const keyboardOpen = hasEditableFocus() &&
        visibleBottomInset >= 120 &&
        visibleHeight <= window.innerHeight - 120;
      const keyboardBottomInset = keyboardOpen ? visibleBottomInset : 0;

      root.style.setProperty('--mobile-visible-viewport-height', `${visibleHeight}px`);
      root.style.setProperty('--mobile-visible-viewport-top', `${visibleTop}px`);
      root.style.setProperty('--mobile-keyboard-bottom-inset', `${keyboardBottomInset}px`);
      shell.classList.toggle('is-mobile-keyboard-open', keyboardOpen);

      if (isChatRoute) {
        // The chat shell and its body-portal dock use the same measured geometry.
        shell.style.setProperty('--chat-visible-height', `${visibleHeight}px`);
        shell.style.setProperty('--chat-visible-top', `${visibleTop}px`);
        shell.style.setProperty('--chat-visual-bottom-inset', `${visibleBottomInset}px`);
        root.style.setProperty('--chat-visual-bottom-inset', `${visibleBottomInset}px`);
      } else {
        shell.style.removeProperty('--chat-visible-height');
        shell.style.removeProperty('--chat-visible-top');
        shell.style.removeProperty('--chat-visual-bottom-inset');
        root.style.removeProperty('--chat-visual-bottom-inset');
      }
    };

    const scheduleSync = () => {
      if (syncFrame) window.cancelAnimationFrame(syncFrame);
      syncFrame = window.requestAnimationFrame(syncVisibleViewport);
    };

    syncVisibleViewport();
    viewport?.addEventListener('resize', scheduleSync, { passive: true });
    viewport?.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    document.addEventListener('focusin', scheduleSync, true);
    document.addEventListener('focusout', scheduleSync, true);

    return () => {
      viewport?.removeEventListener('resize', scheduleSync);
      viewport?.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      document.removeEventListener('focusin', scheduleSync, true);
      document.removeEventListener('focusout', scheduleSync, true);
      if (syncFrame) window.cancelAnimationFrame(syncFrame);
      shell.classList.remove('is-mobile-keyboard-open');
      shell.style.removeProperty('--mobile-visible-viewport-height');
      shell.style.removeProperty('--mobile-visible-viewport-top');
      shell.style.removeProperty('--chat-visible-height');
      shell.style.removeProperty('--chat-visible-top');
      shell.style.removeProperty('--chat-visual-bottom-inset');
      root.style.removeProperty('--mobile-visible-viewport-height');
      root.style.removeProperty('--mobile-visible-viewport-top');
      root.style.removeProperty('--mobile-keyboard-bottom-inset');
      root.style.removeProperty('--chat-visual-bottom-inset');
    };
  }, [isChatRoute, isDesktop]);
  const [isNarrowDevice, setIsNarrowDevice] = useState(getNarrowDevice);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState('');
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const widthMedia = window.matchMedia('(min-width: 1024px)');
    const pointerMedia = window.matchMedia('(pointer: fine)');
    const updateLayout = () => {
      const nextIsDesktop = getDesktopLayout();
      setIsDesktop(nextIsDesktop);
      setIsNarrowDevice(getNarrowDevice());
    };
    updateLayout();
    widthMedia.addEventListener('change', updateLayout);
    pointerMedia.addEventListener('change', updateLayout);
    window.addEventListener('resize', updateLayout, { passive: true });
    window.addEventListener('orientationchange', updateLayout, { passive: true });
    window.visualViewport?.addEventListener('resize', updateLayout, { passive: true });
    return () => {
      widthMedia.removeEventListener('change', updateLayout);
      pointerMedia.removeEventListener('change', updateLayout);
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('orientationchange', updateLayout);
      window.visualViewport?.removeEventListener('resize', updateLayout);
    };
  }, []);



  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Preserve the document scroll position per internal route. The previous version
  // remounted every route with a keyed wrapper but never restored the prior route's
  // position, so returning from a detail page could land halfway down a different page.
  useEffect(() => {
    if (location.pathname === '/login' || location.pathname === '/onboarding') return undefined;
    const routeKey = location.pathname + location.search;
    const storageKey = routeScrollStorageKey(routeKey);
    const mobileScroller = !isDesktop
      ? document.querySelector<HTMLElement>('.app-shell .app-content')
      : null;
    let savedPosition = routeScrollPositions.get(routeKey);
    if (savedPosition === undefined) {
      try {
        const stored = Number(sessionStorage.getItem(storageKey));
        savedPosition = Number.isFinite(stored) && stored >= 0 ? stored : 0;
      } catch {
        savedPosition = 0;
      }
    }

    let firstFrame = 0;
    let secondFrame = 0;
    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (isDesktop) {
          window.scrollTo({ top: savedPosition ?? 0, left: 0, behavior: 'auto' });
        } else {
          mobileScroller?.scrollTo({ top: savedPosition ?? 0, left: 0, behavior: 'auto' });
        }
      });
    });
    const currentTop = () => isDesktop ? window.scrollY : (mobileScroller?.scrollTop ?? 0);
    const remember = () => routeScrollPositions.set(routeKey, currentTop());
    const persist = () => {
      const top = currentTop();
      routeScrollPositions.set(routeKey, top);
      try { sessionStorage.setItem(storageKey, String(top)); } catch { /* private browsing */ }
    };
    if (isDesktop) window.addEventListener('scroll', remember, { passive: true });
    else mobileScroller?.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('pagehide', persist);
    return () => {
      persist();
      if (isDesktop) window.removeEventListener('scroll', remember);
      else mobileScroller?.removeEventListener('scroll', remember);
      window.removeEventListener('pagehide', persist);
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [isDesktop, location.pathname, location.search]);

  // Safari supplies its own browser-chrome back swipe. For an installed Home Screen
  // app (which has no browser chrome), add an RTL right-edge swipe, and only when it
  // does not start in a text field, horizontal scroller, chat, reminders, or overlay.
  useEffect(() => {
    if (isDesktop || !isStandalonePwa() ||
        location.pathname === '/' || location.pathname === '/login' || location.pathname === '/onboarding') {
      return undefined;
    }
    let start: { x: number; y: number; target: EventTarget | null } | null = null;
    const ignoreSelector = [
      'input', 'textarea', 'select', '[contenteditable="true"]',
      '.overflow-x-auto', '[data-swipe-ignore="true"]', '.app-mobile-dock',
      '.ds-overlay', '.chat-standalone', '.reminders-app-standalone',
    ].join(',');
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) { start = null; return; }
      const touch = event.touches[0];
      if (touch.clientX < window.innerWidth - 26) { start = null; return; }
      if (event.target instanceof Element && event.target.closest(ignoreSelector)) { start = null; return; }
      start = { x: touch.clientX, y: touch.clientY, target: event.target };
    };
    const onTouchEnd = (event: TouchEvent) => {
      const origin = start;
      start = null;
      if (!origin || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - origin.x;
      const deltaY = touch.clientY - origin.y;
      if (deltaX > -84 || Math.abs(deltaY) > 56 || Math.abs(deltaX) < Math.abs(deltaY) * 1.35) return;
      const historyState = window.history.state as BrowserHistoryState;
      if (typeof historyState?.idx === 'number' && historyState.idx > 0) {
        navigate(-1);
      } else {
        const fallback = location.pathname.startsWith('/operations') && location.search ? '/operations' : '/';
        navigate(fallback, { replace: true });
      }
    };
    const onTouchCancel = () => { start = null; };
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [isDesktop, location.pathname, location.search, navigate]);



  // Only auth/onboarding pages intentionally bypass the shared application shell.
  // Chat and Reminders stay inside the same route tree so mobile gets one global tab bar.
  const bare = location.pathname === '/login' || location.pathname === '/onboarding';
  const isPdfStudioRoute = location.pathname === '/pdf-studio';

  const visibleNav = nav.filter((x) => canSee(x, profile?.role));
  const query = mobileSearch.trim().toLowerCase();
  const filteredNav = query
    ? visibleNav.filter(
        (item) =>
          item.label.toLowerCase().includes(query) ||
          item.en.toLowerCase().includes(query) ||
          item.group.includes(query)
      )
    : visibleNav;
  const moreNavItems = filteredNav.filter(item => !['/', '/reminders', '/operations', '/chat'].includes(item.to));

  if (bare) return <>{children}</>;
  // PDF Studio is a standalone workspace: do not wrap it in the global shell, sidebar or mobile dock.
  if (isPdfStudioRoute) return <div className="pdf-studio-route-shell" data-route="/pdf-studio" dir="rtl">{children}</div>;

  const isActive = (to: string) => {
    const [target, qs] = to.split('?');
    if (location.pathname !== target) return false;
    const tab = qs ? new URLSearchParams(qs).get('tab') : null;
    return tab
      ? new URLSearchParams(location.search).get('tab') === tab
      : !new URLSearchParams(location.search).get('tab');
  };

  const cycleTheme = () => toggleTheme();

  const appearanceLabel = theme === 'light' ? 'روز' : 'شب';

  const closeMobile = () => {
    setMobileSearch('');
  };

  const go = (to: string) => {
    const destination = new URL(to, window.location.origin);
    const sameRoute =
      destination.pathname === location.pathname &&
      destination.search === location.search &&
      destination.hash === location.hash;
    closeMobile();
    if (sameRoute) {
      // Re-selecting the current root tab is a native "scroll to top" gesture,
      // not a navigation. In an open chat, preserve the selected conversation.
      if (!isChatRoute) {
        const scroller = appShellRef.current?.querySelector<HTMLElement>('.app-content');
        scroller?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
      }
      return;
    }
    captureNativeRouteExit();
    navigate(destination.pathname + destination.search + destination.hash);
  };

  const handleNativeRouteLink = (event: React.MouseEvent<HTMLDivElement>) => {
    if (isDesktop || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || anchor.hasAttribute('download') ||
        (anchor.target && anchor.target !== '_self') ||
        anchor.hasAttribute('data-native-no-transition')) return;

    let destination: URL;
    try {
      destination = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (destination.origin !== window.location.origin ||
        !['http:', 'https:'].includes(destination.protocol) ||
        (destination.pathname === location.pathname &&
         destination.search === location.search)) return;

    event.preventDefault();
    captureNativeRouteExit();
    navigate(destination.pathname + destination.search + destination.hash);
    closeMobile();
  };

  const isMoreRoute = location.pathname === '/more';
  const isPrimaryMobileRoute =
    location.pathname === '/' ||
    location.pathname === '/chat' ||
    location.pathname === '/reminders' ||
    location.pathname === '/more' ||
    (location.pathname === '/operations' && !location.search);
  const showMobileBack = !isPrimaryMobileRoute;
  const isMoreTab = isMoreRoute || !(
    location.pathname === '/' ||
    location.pathname.startsWith('/reminders') ||
    location.pathname.startsWith('/operations') ||
    location.pathname.startsWith('/finance/shipments/') ||
    location.pathname.startsWith('/chat')
  );

  const goMobileTab = (to: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
    go(to);
  };

  const goBack = () => {
    closeMobile();
    const historyState = window.history.state as BrowserHistoryState;
    captureNativeRouteExit();
    if (typeof historyState?.idx === 'number' && historyState.idx > 0) {
      navigate(-1);
      return;
    }
    const fallback = location.pathname.startsWith('/operations') && location.search ? '/operations' : '/';
    navigate(fallback, { replace: true });
  };

  const currentPageLabel =
    location.pathname === '/' ? 'خانه'
      : location.pathname.startsWith('/reminders') ? 'یادآورها'
      : location.pathname.startsWith('/operations') ? 'عملیات پرونده'
      : location.pathname.startsWith('/finance/shipments/') ? 'جزئیات محموله'
      : location.pathname.startsWith('/chat') ? 'چت سازمانی'
      : isMoreRoute ? 'بیشتر'
      : location.pathname.startsWith('/settings') ? 'تنظیمات'
      : [...visibleNav]
          .filter((item) => item.to !== '/')
          .sort((a, b) => b.to.length - a.to.length)
          .find((item) => location.pathname === item.to || location.pathname.startsWith(item.to + '/'))
          ?.label || 'بیشتر';

  return (
    <div ref={appShellRef} onClickCapture={handleNativeRouteLink} data-route={location.pathname} className={`app-shell min-h-screen future-shell ${isDesktop ? 'is-desktop-layout' : 'is-touch-layout'} ${isNarrowDevice ? 'is-narrow-device' : ''} ${isChatRoute ? 'is-chat-route' : ''}`} dir="rtl">
      {/* Desktop navigation is mounted only at >=1024px. It is not merely hidden on phones. */}
      {isDesktop && (
        <aside className={`app-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
          <div className="app-brand">
            <CustomsLogo size={38} showWordmark={!sidebarCollapsed} />
          </div>
          <nav className="flex-1 overflow-y-auto px-2 pb-4" aria-label="ناوبری اصلی">
            {groups.map((g) => {
              const items = visibleNav.filter((item) => item.group === g);
              if (!items.length) return null;
              return (
                <div key={g} className="mb-4">
                  <div className="app-nav-group">{!sidebarCollapsed && g}</div>
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        className={`app-nav-item ${isActive(item.to) ? 'active' : ''}`}
                        title={sidebarCollapsed ? item.label : undefined}
                      >
                        <Icon size={19} />
                        {!sidebarCollapsed && (
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold truncate">{item.label}</span>
                            <span className="block text-[10px] app-muted truncate">{item.en}</span>
                          </span>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          <div className="p-2">
            <button type="button" className="app-nav-item w-full" onClick={() => navigate('/settings/appearance')}>
              <Palette size={18} />
              {!sidebarCollapsed && <span>ظاهر و شخصی‌سازی</span>}
            </button>
            <button
              type="button"
              className="app-nav-item w-full"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              aria-label={sidebarCollapsed ? 'گسترش منو' : 'جمع کردن منو'}
            >
              {sidebarCollapsed ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
              {!sidebarCollapsed && <span>جمع‌کردن منو</span>}
            </button>
          </div>
        </aside>
      )}

      {/* Compact touch header: deliberately no hamburger and no theme toggle.
          Theme settings live in More > ظاهر و شخصی‌سازی. */}
      {!isDesktop && (
        <>
          <header className="app-mobilebar native-app-header" aria-label="هدر اصلی برنامه">
            {showMobileBack ? (
              <button type="button" className="native-header-back" aria-label="بازگشت" title="بازگشت" onClick={goBack}>
                <ChevronRight size={21} aria-hidden="true" />
              </button>
            ) : (
              <span className="native-header-mark" aria-hidden="true"><CustomsLogo size={29} showWordmark={false} /></span>
            )}
            <div className="app-mobile-title native-header-title">
              <span className="mobile-current-page">
                <span className="mobile-current-page__eyebrow">CUSTOMS OS · عملیات گمرکی و لجستیک</span>
                <span className="mobile-current-page__title">{currentPageLabel}</span>
              </span>
            </div>
            <button
              type="button"
              className="native-header-theme-toggle"
              aria-label={theme === 'dark' ? 'فعال‌کردن حالت روز' : 'فعال‌کردن حالت شب'}
              title={theme === 'dark' ? 'حالت روز' : 'حالت شب'}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              type="button"
              className="native-header-action"
              aria-label={location.pathname.startsWith('/operations') ? 'ثبت محموله جدید' : location.pathname.startsWith('/reminders') ? 'یادآور جدید' : location.pathname.startsWith('/chat') ? 'گفت‌وگوی جدید' : 'تنظیمات'}
              title={location.pathname.startsWith('/operations') ? 'ثبت محموله جدید' : location.pathname.startsWith('/reminders') ? 'یادآور جدید' : location.pathname.startsWith('/chat') ? 'گفت‌وگوی جدید' : 'تنظیمات'}
              onClick={() => {
                if (location.pathname.startsWith('/operations')) {
                  go('/operations?tab=pre-declaration');
                } else if (location.pathname.startsWith('/reminders')) {
                  window.dispatchEvent(new Event('customs-os:reminder-compose'));
                } else if (location.pathname.startsWith('/chat')) {
                  window.dispatchEvent(new Event('customs-os:chat-new-message'));
                } else {
                  go('/settings/appearance');
                }
              }}
            >
              {location.pathname.startsWith('/operations') ? <FileSignature size={19} />
                : location.pathname.startsWith('/reminders') ? <CalendarDays size={19} />
                : location.pathname.startsWith('/chat') ? <Users size={19} />
                : <Settings2 size={19} />}
            </button>
          </header>
        </>
      )}

      {/* ── Main content ── */}
      <main className={`app-main ${sidebarCollapsed ? 'sidebar-compact' : ''} ${isChatRoute ? 'is-chat-main' : ''}`}>
        {isDesktop && <header className="app-topbar">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden lg:block">
              <div className="text-[11px] app-muted">سامانه مدیریت عملیات گمرکی و لجستیک</div>
              <div className="font-bold truncate">
                {currentPageLabel}
              </div>
            </div>
            <div className="flex-1" />
            <div className="flex items-center gap-2">
              {!isRecoveryStaging && profile && <OperationalAlertsDropdown refreshKey={location.pathname} />}
              {pwaUpdateAvailable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="به‌روزرسانی برنامه"
                  title={pwaUpdating ? 'در حال فعال‌سازی نسخه جدید…' : 'نسخه جدید آماده است؛ برای به‌روزرسانی بزنید'}
                  onClick={requestPwaUpdate}
                  disabled={pwaUpdating}
                >
                  <RefreshCw size={17} className={pwaUpdating ? 'animate-spin' : ''} />
                </button>
              )}
              {!isRecoveryStaging && <CloudSyncStatus online={online} enabled={Boolean(profile)} />}
              <button className="theme-cycle-btn" title="تغییر حالت نمایش" onClick={cycleTheme}>
                {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
                <span className="hidden sm:inline">{appearanceLabel}</span>
              </button>
              <div className="relative">
                <button
                  type="button"
                  className="app-user-identity"
                  title="منوی کاربر"
                  aria-label="منوی کاربر"
                  aria-expanded={userMenuOpen}
                  onClick={() => setUserMenuOpen((v) => !v)}
                >
                  <Avatar name={profile?.full_name || 'کاربر'} size="md" aria-hidden="true" />
                  <span className="text-xs hidden lg:block text-right">
                    <b>{profile?.full_name || 'کاربر'}</b>
                    <span className="block app-muted">{roles[profile?.role || ''] || ''}</span>
                  </span>
                </button>
                {userMenuOpen && (
                  <div
                    className="absolute left-0 top-[calc(100%+8px)] z-[500] w-64 rounded-2xl border app-border bg-[var(--surface)] shadow-2xl p-2"
                    dir="rtl"
                  >
                    <div className="px-3 py-3 border-b app-border">
                      <b className="block truncate">{profile?.full_name || 'کاربر'}</b>
                      <span className="block text-[10px] app-muted mt-1 truncate">
                        {roles[profile?.role || ''] || 'کاربر'}
                        {profile?.phone ? ' • ' + profile.phone : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="app-nav-item w-full text-right"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate('/settings/profile');
                      }}
                    >
                      <Users size={17} />
                      <span>پروفایل من</span>
                    </button>
                    <button
                      type="button"
                      className="app-nav-item w-full text-right"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate('/settings');
                      }}
                    >
                      <Settings2 size={17} />
                      <span>تنظیمات من</span>
                    </button>
                    <button
                      type="button"
                      className="app-nav-item w-full text-right"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate('/chat');
                      }}
                    >
                      <MessageCircle size={17} />
                      <span>چت من</span>
                    </button>
                    <button
                      type="button"
                      className="app-nav-item w-full text-right"
                      onClick={() => {
                        setUserMenuOpen(false);
                        void signOut();
                      }}
                    >
                      <LogOut size={17} />
                      <span>خروج</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>}
        <div className={`app-content ${isChatRoute ? 'is-chat-content' : ''}`}>
          <div key={location.pathname + location.search} className={`future-route-stage ${isChatRoute ? 'is-chat-stage' : ''} ${isMoreRoute ? 'is-more-stage' : ''}`}>
            {isMoreRoute ? (
              <MobileMoreContent
                profile={profile}
                items={moreNavItems}
                query={mobileSearch}
                onQueryChange={setMobileSearch}
                onNavigate={go}
                onSignOut={() => { closeMobile(); void signOut(); }}
              />
            ) : children}
          </div>
        </div>
      </main>
      {pwaUpdateAvailable && !isDesktop && (
        <div className="app-pwa-update-prompt" role="status" aria-live="polite">
          <div className="app-pwa-update-copy">
            <RefreshCw size={17} className={pwaUpdating ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{pwaUpdating ? 'در حال آماده‌سازی نسخه جدید…' : 'نسخه جدید برنامه آماده است'}</span>
          </div>
          <button type="button" onClick={requestPwaUpdate} disabled={pwaUpdating}>
            {pwaUpdating ? 'در حال به‌روزرسانی' : 'به‌روزرسانی'}
          </button>
        </div>
      )}
      {!isDesktop && <nav className="app-mobile-dock app-mobile-viewport-dock native-bottom-tabs" aria-label="پیمایش اصلی برنامه" dir="rtl">
        <button type="button" className={location.pathname === '/' ? 'is-active' : ''} aria-current={location.pathname === '/' ? 'page' : undefined} onClick={() => goMobileTab('/')}>
          <Home size={22} strokeWidth={1.75} /><span>خانه</span>
        </button>
        <button type="button" className={location.pathname.startsWith('/reminders') ? 'is-active' : ''} aria-current={location.pathname.startsWith('/reminders') ? 'page' : undefined} onClick={() => goMobileTab('/reminders')}>
          <CalendarDays size={22} strokeWidth={1.75} /><span>یادآورها</span>
        </button>
        <button type="button" className={location.pathname.startsWith('/operations') || location.pathname.startsWith('/finance/shipments/') ? 'is-active' : ''} aria-current={location.pathname.startsWith('/operations') || location.pathname.startsWith('/finance/shipments/') ? 'page' : undefined} onClick={() => goMobileTab('/operations')}>
          <ClipboardList size={22} strokeWidth={1.75} /><span>عملیات</span>
        </button>
        <button type="button" className={location.pathname.startsWith('/chat') ? 'is-active' : ''} aria-current={location.pathname.startsWith('/chat') ? 'page' : undefined} onClick={() => goMobileTab('/chat')}>
          <MessageCircle size={22} strokeWidth={1.75} /><span>چت</span>
          {chatUnreadCount > 0 && <span className="native-tab-badge" aria-label={`${chatUnreadCount} پیام خوانده‌نشده`}>{chatUnreadCount > 99 ? '99+' : chatUnreadCount}</span>}
        </button>
        <button type="button" className={isMoreTab ? 'is-active' : ''} aria-current={isMoreTab ? 'page' : undefined} onClick={() => { if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(10); go('/more'); }}>
          <Layers3 size={22} strokeWidth={1.75} /><span>بیشتر</span>
        </button>
      </nav>}
      {!isRecoveryStaging && !location.pathname.startsWith('/chat') && <AIWorkspace pageContext={location.pathname + location.search} />}
    </div>
  );
};
