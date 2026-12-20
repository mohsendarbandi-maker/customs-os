import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './responsive.css';
import './styles/mobile-polish.css';
import './styles/design-system.css';
import './styles/reminders-redesign.css';
import './styles/chat-reminders-cohesion.css';
import './styles/ai-workspace.css';
import './styles/mobile-workspace-cohesion.css';
import './styles/mobile-chat-calendar-fix.css';
import './styles/ocean-pro-ui.css';
import './styles/mobile-native-workspace.css';
import './styles/mobile-reference-redesign.css';
import './styles/mobile-app-premium.css';
import './styles/mobile-reference-final.css';
import './styles/native-app-shell.css';
import './styles/native-mobile-production.css';
import './styles/mobile-native-unified-2026.css';
import './styles/mobile-native-screens-2026.css';
import './styles/mobile-native-interactions-2026.css';
import './styles/mobile-native-chat-viewport-fix-2026.css';
import './styles/mobile-route-polish-2026.css';
import './styles/mobile-bottom-anchored-shell-2026.css';
import './styles/reminders-timeline.css';
import './styles/app-theme.css';
import './styles/app-shell-grid.css';
import './styles/final-viewport-theme-contract.css';
import { startOfflineQueue } from './lib/offlineQueue';
import { registerSW } from 'virtual:pwa-register';

type BoundaryState = { hasError: boolean; message: string };

const CHUNK_LOAD_PATTERN =
  /dynamically imported module|failed to fetch dynamically imported module|importing a module script failed|loading chunk|chunkloaderror/i;

const recoverFromStaleApp = () => {
  if (typeof window === 'undefined' || navigator.onLine === false) return;

  let shouldRecover = true;
  try {
    const key = 'customs-os-chunk-recovery-at';
    const previous = Number(sessionStorage.getItem(key) || 0);
    const now = Date.now();
    if (previous && now - previous < 120_000) {
      shouldRecover = false;
    } else {
      sessionStorage.setItem(key, String(now));
    }
  } catch {
    // Continue with one recovery attempt when session storage is unavailable.
  }

  if (!shouldRecover) return;

  void (async () => {
    try {
      // Ask the active registration to check for a fresh app shell without
      // deleting caches or unregistering the worker that supports offline mode.
      const registrations = await navigator.serviceWorker?.getRegistrations?.();
      await Promise.all((registrations || []).map((registration) => registration.update().catch(() => undefined)));
    } catch (error) {
      console.warn('[Customs OS] Service worker update check failed:', error);
    }

    // Never reload automatically here: an open form may contain unsaved data.
    // The error boundary keeps a deliberate, user-triggered refresh action.
  })();
};

class AppErrorBoundary extends React.Component<React.PropsWithChildren, BoundaryState> {
  state: BoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'خطای غیرمنتظره در اجرای برنامه',
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[Customs OS] Unhandled render error:', error, info);

    const message = error instanceof Error ? error.message : String(error);
    if (CHUNK_LOAD_PATTERN.test(message)) {
      recoverFromStaleApp();
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        dir="rtl"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: '#f8fafc',
          fontFamily: 'Vazirmatn, sans-serif',
        }}
      >
        <div
          style={{
            width: 'min(100%, 520px)',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 20,
            padding: 24,
            textAlign: 'center',
            boxShadow: '0 16px 50px rgba(15,23,42,.08)',
          }}
        >
          <div style={{ fontSize: 22, fontWeight: 900, marginBottom: 10 }}>
            سامانه با خطای غیرمنتظره متوقف شد
          </div>
          <div style={{ color: '#64748b', fontSize: 13, lineHeight: 1.9 }}>
            در حال بررسی و بازیابی نسخه جدید برنامه هستیم.
          </div>
          {this.state.message && (
            <div style={{ marginTop: 14, color: '#b91c1c', fontSize: 11, direction: 'ltr', wordBreak: 'break-word' }}>
              {this.state.message}
            </div>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 18,
              minHeight: 44,
              padding: '0 20px',
              border: 0,
              borderRadius: 12,
              background: '#0f4c81',
              color: '#fff',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            تازه‌سازی صفحه
          </button>
        </div>
      </div>
    );
  }
}

try {
  startOfflineQueue();
} catch (error) {
  console.error('[Customs OS] Offline queue initialization failed:', error);
}

// vite.config.ts intentionally disables injected registration so we can keep
// the update prompt under the application's control. Register the custom
// injectManifest worker explicitly; do not auto-activate a waiting update while
// a customs form or chat composer may contain unsaved work.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  let updateServiceWorker: ((reloadPage?: boolean) => Promise<void>) | null = null;

  const attachPwaUpdateFlow = () => {
    if (updateServiceWorker) return;
    updateServiceWorker = registerSW({
      immediate: true,
      onNeedRefresh() {
        window.dispatchEvent(new Event('customs-os:pwa-update-ready'));
      },
      onOfflineReady() {
        console.info('[Customs OS] Offline app shell is ready.');
      },
      onRegisteredSW(scriptUrl, registration) {
        console.info('[Customs OS] Workbox attached to service worker:', scriptUrl, registration?.scope || '/');
      },
      onRegisterError(error) {
        console.error('[Customs OS] Workbox service worker registration failed:', error);
        window.dispatchEvent(new Event('customs-os:pwa-update-failed'));
      },
    });
  };

  // Register the known root worker directly first. This avoids a silent no-op
  // when a virtual registration helper cannot resolve its script URL on a
  // custom domain; Workbox then attaches to this same registration and manages
  // prompt-based updates without automatically replacing an open form.
  void navigator.serviceWorker.register('/sw.js', {
    scope: '/',
    updateViaCache: 'none',
  }).then((registration) => {
    console.info('[Customs OS] Service worker registered:', registration.scope);
    attachPwaUpdateFlow();
  }).catch((error) => {
    console.error('[Customs OS] Direct service worker registration failed; retrying with Workbox:', error);
    attachPwaUpdateFlow();
  });

  window.addEventListener('customs-os:pwa-update-request', () => {
    window.dispatchEvent(new Event('customs-os:pwa-update-started'));
    if (!updateServiceWorker) {
      window.dispatchEvent(new Event('customs-os:pwa-update-failed'));
      return;
    }
    void updateServiceWorker().catch((error) => {
      console.error('[Customs OS] Service worker update failed:', error);
      window.dispatchEvent(new Event('customs-os:pwa-update-failed'));
    });
  });
}


const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root was not found');
}

// Root launches, including older installed-PWA links with ?source=pwa, stay on
// the canonical home route. Older builds redirected that query to /chat and made the
// single Customs OS install behave like a separate chat app.
rootElement.replaceChildren();

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
