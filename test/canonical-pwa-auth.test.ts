import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const html = read('index.html');
const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
  id: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
};
const worker = read('worker/index.ts');
const vercel = JSON.parse(read('vercel.json')) as { redirects?: Array<{ source?: string; destination?: string; permanent?: boolean; has?: Array<{ type?: string; key?: string; value?: string }> }> };
const pwaLifecycle = read('src/features/reminders/PwaLifecycle.tsx');
const app = read('src/App.tsx');
const mainEntry = read('src/main.tsx');
const authContext = read('src/context/AuthContext.tsx');

describe('one canonical Customs OS PWA', () => {
  it('declares exactly one static manifest and one PNG Apple touch icon in the HTML shell', () => {
    const links = html.match(/<link\b[^>]*rel="manifest"[^>]*>/g) ?? [];
    const appleIcons = html.match(/<link\b[^>]*rel="apple-touch-icon"[^>]*>/g) ?? [];

    expect(links).toHaveLength(1);
    expect(links[0]).toContain('href="/manifest.webmanifest"');
    expect(appleIcons).toHaveLength(1);
    expect(appleIcons[0]).toContain('/pwa/mobile-icon-180.png');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style" content="black-translucent"');
    expect(html).not.toContain('apple-touch-icon-precomposed');
    // Only real phone/tablet user agents use the mobile alias. Narrow Windows
    // windows are never classified as phones, and no refresh token is bridged.
    expect(html).toContain("target.hostname = 'mobile.darbandicommercial.ir'");
    expect(html).toContain('const mobileDevice = /android|iphone|ipad|ipod|mobile/i.test(ua) || appleTablet;');
    expect(html).toContain('appleDesktopMode');
    expect(html).toContain('browserReportsMobile');
    expect(html).not.toContain('touchSmall');
    expect(html).not.toContain("type: 'customs-auth-sync'");
    expect(html).toContain("canonicalUrl.hostname = 'darbandicommercial.ir'");
    expect(html).not.toContain('manifest-reminders.webmanifest');
    expect(html).not.toContain('chat-app-v4.webmanifest');
    expect(html).not.toContain('link.setAttribute(\'href\', manifest)');
  });

  it('redirects the old Vercel workspace to the canonical Cloudflare origin before auth starts', () => {
    expect(html).toContain("host === 'customs-os-me-a4f6.vercel.app'");
    expect(html).toContain("canonicalUrl.hostname = 'darbandicommercial.ir'");
    expect(html).toContain('window.location.replace(canonicalUrl.toString())');
    expect(html.indexOf("host === 'customs-os-me-a4f6.vercel.app'"))
      .toBeLessThan(html.indexOf('<script type="module" src="/src/main.tsx">'));
  });

  it('redirects the retired Vercel hostname before the app initializes', () => {
    const redirect = vercel.redirects?.find((item) =>
      item.has?.some((condition) => condition.type === 'host' && condition.key === 'host' && condition.value === 'customs-os-me-a4f6.vercel.app'),
    );
    expect(redirect).toBeDefined();
    expect(redirect?.source).toBe('/:path*');
    expect(redirect?.destination).toBe('https://darbandicommercial.ir/:path*');
    expect(redirect?.permanent).toBe(true);
    expect(html).toContain("host === 'customs-os-me-a4f6.vercel.app'");
  });

  it('has one root-scoped standalone identity and every required PNG size', () => {
    expect(manifest.id).toBe('/');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#0A4D8C');
    expect(manifest.icons.some((icon) => icon.sizes === '180x180' && icon.type === 'image/png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png')).toBe(true);
    expect(manifest.icons.filter((icon) => icon.type !== 'image/png')).toHaveLength(0);
  });

  it('permanently redirects legacy app hosts and no longer varies the manifest by host or Referer', () => {
    expect(worker).toContain('status: 301');
    expect(worker).toContain("'chat.darbandicommercial.ir'");
    expect(worker).toContain("'reminders.darbandicommercial.ir'");
    // Only phone/tablet page visits from the primary host redirect to mobile.
    // The mobile hostname itself stays standalone for any device.
    expect(worker).toContain("const isPrimaryDomain = legacyHost === 'darbandicommercial.ir' || legacyHost === 'www.darbandicommercial.ir'");
    expect(worker).toContain("const isPhoneOrTablet = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(userAgent)");
    expect(worker).toContain("request.headers.get('sec-ch-ua-mobile') === '?1'");
    expect(worker).toContain("const isMobileRequest = isPhoneOrTablet");
    expect(worker).toContain("const isDocumentNavigation =");
    expect(worker).toContain("mobileUrl.hostname = 'mobile.darbandicommercial.ir'");
    expect(worker).toContain("status: 302");
    expect(worker).not.toContain('const isDesktopBrowser =');
    expect(worker).toContain("canonical.hostname = 'darbandicommercial.ir'");
    expect(worker).toContain("canonical.pathname = '/chat'");
    expect(worker).toContain("canonical.pathname = '/reminders'");
    expect(worker).toContain("if (/\\.webmanifest$/i.test(canonical.pathname)) canonical.pathname = '/manifest.webmanifest'");
    expect(worker).not.toContain("referer.includes('/chat')");
    expect(worker).not.toContain('chatManifestPath');
    expect(worker).not.toContain('reminders-subdomain.webmanifest?v=');
    expect(worker).not.toContain('mobile-subdomain.webmanifest?v=');
    expect(worker).toContain("legacyManifestPaths.has(url.pathname)");
    expect(worker).toContain("canonical.pathname = '/manifest.webmanifest'");
  });

  it('keeps PWA identity static while React Router decides which internal section to show', () => {
    expect(pwaLifecycle).not.toContain("document.querySelector<HTMLLinkElement>('link[rel=\"manifest\"]')");
    expect(pwaLifecycle).not.toContain("document.querySelectorAll<HTMLLinkElement>('link[rel*=\"apple-touch-icon\"]')");
    expect(pwaLifecycle).not.toContain("document.querySelector<HTMLMetaElement>('meta[name=\"theme-color\"]')");
    expect(app).not.toContain("host==='reminders.darbandicommercial.ir'");
    expect(app).not.toContain("host==='chat.darbandicommercial.ir'");
  });

  it('keeps the canonical PWA start URL on the home route', () => {
    expect(mainEntry).not.toContain('normalizeLegacyPwaLaunch');
    expect(mainEntry).not.toContain("searchParams.get('source') !== 'pwa'");
    expect(mainEntry).toContain('ReactDOM.createRoot(rootElement).render(');
  });

  it('restores the Cloudflare HttpOnly session with a single-flight bootstrap', () => {
    expect(authContext).toContain("fetch('/api/auth/session'");
    expect(authContext).toContain("credentials: 'same-origin'");
    expect(authContext).toContain("cache: 'no-store'");
    expect(authContext).toContain('if (refreshInFlight.current) return refreshInFlight.current');
    expect(authContext).toContain('const data = await requestSession()');
    expect(authContext).toContain('if (mounted.current) setLoading(false)');
    expect(authContext).not.toContain('supabase');
  });

  it('registers the root service worker directly without depending on the window load event', () => {
    expect(mainEntry).toContain("navigator.serviceWorker.register('/sw.js'");
    expect(mainEntry).toContain("scope: '/'");
    expect(mainEntry).toContain("updateViaCache: 'none'");
    expect(mainEntry).toContain('attachPwaUpdateFlow();');
    expect(mainEntry).toContain('registerSW({');
    expect(mainEntry).toContain('immediate: true');
    expect(pwaLifecycle).not.toContain('registerSW(');
    expect(mainEntry).not.toContain("window.addEventListener('load', start, { once: true })");
  });

  it('revalidates the HttpOnly Cloudflare session on visibility, focus and pageshow', () => {
    expect(authContext).toContain("document.addEventListener('visibilitychange', recoverOnReturn)");
    expect(authContext).toContain("window.addEventListener('focus', recoverOnReturn)");
    expect(authContext).toContain("window.addEventListener('pageshow', recoverOnReturn)");
    expect(authContext).toContain('Date.now() - lastLifecycleRefresh.current < 15_000');
    expect(authContext).toContain("fetch('/api/auth/session'");
    expect(authContext).toContain("credentials: 'same-origin'");
    expect(authContext).toContain("cache: 'no-store'");
    expect(authContext).not.toContain('supabase');
  });
});
