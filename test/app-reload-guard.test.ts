import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const diagnosticScript = html.match(/<!-- ES5 startup diagnostics[\s\S]*?<script>([\s\S]*?)<\/script>/)?.[1];

function boot(appRendered = false, storageAvailable = true, online = true) {
  const listeners = new Map<string, (event?: any) => void>();
  const appended: any[] = [];
  const values = new Map<string, string>();
  const rootElement = { childNodes: appRendered ? [{}] : [] };
  const makeElement = () => ({
    style: { cssText: '' }, setAttribute: vi.fn(), textContent: '',
    id: '', type: '', onclick: undefined as (() => void) | undefined,
    appendChild(node: any) { (this as any).children = ((this as any).children || []).concat(node); },
  });
  const document = {
    getElementById: (id: string) => id === 'root' ? rootElement : appended.find((item) => item.id === id) ?? null,
    createElement: makeElement,
    body: { appendChild: (node: any) => appended.push(node) },
    documentElement: { appendChild: (node: any) => appended.push(node) },
  };
  const reload = vi.fn();
  const sessionStorage = storageAvailable ? {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } : {
    getItem: () => { throw new Error('storage disabled'); },
    setItem: () => { throw new Error('storage disabled'); },
  };
  const window = {
    location: { reload }, sessionStorage,
    addEventListener: (name: string, callback: (event?: any) => void) => listeners.set(name, callback),
  };
  vm.runInNewContext(diagnosticScript ?? '', { window, document, navigator: { onLine: online } });
  return { listeners, appended, reload, values };
}

describe('pre-React startup diagnostics', () => {
  it('installs dependency-free ES5 error and rejection listeners', () => {
    expect(diagnosticScript).toBeTruthy();
    expect(diagnosticScript).not.toMatch(/=>|\b(const|let)\b|\?\./);
    const page = boot();
    expect(page.listeners.has('error')).toBe(true);
    expect(page.listeners.has('unhandledrejection')).toBe(true);
  });

  it('reloads once for startup failure and shows the diagnostic after a repeated failure', () => {
    const page = boot();
    const startupError = { message: 'Cannot initialize application', target: null };
    page.listeners.get('error')?.(startupError);
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(page.values.get('customs-os-startup-reload-attempted-v1')).toBe('1');
    page.listeners.get('error')?.(startupError);
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(page.appended[0].id).toBe('customs-os-startup-error');
  });

  it('reloads once for a lazy chunk failure even after React has rendered', () => {
    const page = boot(true);
    const chunkError = { reason: new Error('Failed to fetch dynamically imported module') };
    page.listeners.get('unhandledrejection')?.(chunkError);
    expect(page.reload).toHaveBeenCalledTimes(1);
    page.listeners.get('unhandledrejection')?.(chunkError);
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(page.appended[0].id).toBe('customs-os-startup-error');
  });

  it('does not reload when sessionStorage is unavailable or the browser is offline', () => {
    const noStorage = boot(false, false);
    noStorage.listeners.get('error')?.({ message: 'startup failed', target: null });
    expect(noStorage.reload).not.toHaveBeenCalled();
    expect(noStorage.appended[0].id).toBe('customs-os-startup-error');

    const offline = boot(false, true, false);
    offline.listeners.get('error')?.({ message: 'startup failed', target: null });
    expect(offline.reload).not.toHaveBeenCalled();
    expect(offline.appended[0].id).toBe('customs-os-startup-error');
  });

  it('does not reload for the optional Bale SDK failure and keeps its async loading', () => {
    const page = boot();
    page.listeners.get('error')?.({ target: { src: 'https://tapi.bale.ai/miniapp.js' } });
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.appended[0].children[1].textContent).toContain('https://tapi.bale.ai/miniapp.js');
    expect(html).toContain('<script async src="https://tapi.bale.ai/miniapp.js"></script>');
    expect(html).not.toContain('<script defer src="https://tapi.bale.ai/miniapp.js"></script>');
  });

  it('keeps the visible fallback for non-recoverable failures after the app rendered', () => {
    const page = boot(true);
    page.listeners.get('unhandledrejection')?.({ reason: new Error('ordinary background task failed') });
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.appended).toHaveLength(0);
  });
});
