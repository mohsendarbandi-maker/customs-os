import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const diagnosticScript = html.match(/<!-- ES5 startup diagnostics[\s\S]*?<script>([\s\S]*?)<\/script>/)?.[1];

function boot(appRendered = false) {
  const listeners = new Map<string, (event?: any) => void>();
  const appended: any[] = [];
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
  const window = {
    location: { reload },
    addEventListener: (name: string, callback: (event?: any) => void) => listeners.set(name, callback),
  };
  vm.runInNewContext(diagnosticScript ?? '', { window, document });
  return { listeners, appended, reload };
}

describe('pre-React startup diagnostics', () => {
  it('installs dependency-free ES5 error and rejection listeners', () => {
    expect(diagnosticScript).toBeTruthy();
    expect(diagnosticScript).not.toMatch(/=>|\b(const|let)\b|\?\./);
    const page = boot();
    expect(page.listeners.has('error')).toBe(true);
    expect(page.listeners.has('unhandledrejection')).toBe(true);
  });

  it('shows the JavaScript message, source file, line, and Persian refresh action', () => {
    const page = boot();
    page.listeners.get('error')?.({
      message: 'Cannot read property',
      filename: 'https://darbandicommercial.ir/assets/app.js',
      lineno: 42,
      target: null,
    });
    expect(page.appended).toHaveLength(1);
    expect(page.appended[0].id).toBe('customs-os-startup-error');
    const details = page.appended[0].children[1];
    expect(details.textContent).toContain('Cannot read property');
    expect(details.textContent).toContain('/assets/app.js');
    expect(details.textContent).toContain('42');
    expect(page.appended[0].children[2].textContent).toBe('تازه‌سازی');
    page.appended[0].children[2].onclick?.();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('loads the third-party Bale SDK asynchronously so it cannot block app startup', () => {
    expect(html).toContain('<script async src="https://tapi.bale.ai/miniapp.js"></script>');
    expect(html).not.toContain('<script defer src="https://tapi.bale.ai/miniapp.js"></script>');
  });

  it('identifies a failed external resource and ignores errors after React renders', () => {
    const failedResource = boot();
    failedResource.listeners.get('error')?.({
      target: { src: 'https://tapi.bale.ai/miniapp.js' },
    });
    expect(failedResource.appended[0].children[1].textContent).toContain('https://tapi.bale.ai/miniapp.js');

    const rendered = boot(true);
    rendered.listeners.get('unhandledrejection')?.({ reason: new Error('late failure') });
    expect(rendered.appended).toHaveLength(0);
  });
});
