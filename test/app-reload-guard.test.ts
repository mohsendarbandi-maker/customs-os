import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const recoveryScript = html.match(/<!-- Customs OS one-shot recovery[\\s\\S]*?<script>([\\s\\S]*?)<\\/script>/)?.[1];

function boot(storage: Map<string, string>, storageUnavailable = false) {
  const listeners = new Map<string, (event?: any) => void>();
  const appended: any[] = [];
  const reload = vi.fn();
  const makeElement = () => ({
    style: { cssText: '' }, setAttribute: vi.fn(), addEventListener: vi.fn(),
    append: vi.fn(), textContent: '', id: '', type: '',
  });
  const document = {
    getElementById: (id: string) => appended.find((item) => item.id === id) ?? null,
    createElement: makeElement,
    body: { appendChild: (node: any) => appended.push(node) },
  };
  class HTMLScriptElement { src = ''; }
  const window = {
    location: { href: 'https://darbandicommercial.ir/', origin: 'https://darbandicommercial.ir', reload },
    addEventListener: (name: string, callback: (event?: any) => void) => listeners.set(name, callback),
  };
  vm.runInNewContext(recoveryScript ?? '', {
    window, document, HTMLScriptElement, URL,
    sessionStorage: {
      getItem: (key: string) => { if (storageUnavailable) throw new Error('storage blocked'); return storage.get(key) ?? null; },
      setItem: (key: string, value: string) => { if (storageUnavailable) throw new Error('storage blocked'); storage.set(key, value); },
    },
  });
  return { listeners, appended, reload };
}

describe('one-shot startup and chunk recovery', () => {
  it('reloads once per tab session, then shows a Persian manual refresh fallback', () => {
    expect(recoveryScript).toBeTruthy();
    const storage = new Map<string, string>();
    const firstPage = boot(storage);
    firstPage.listeners.get('unhandledrejection')?.();
    expect(firstPage.reload).toHaveBeenCalledTimes(1);
    expect(storage.get('customs-os-auto-reload-v1')).toBe('1');

    const reloadedPage = boot(storage);
    reloadedPage.listeners.get('unhandledrejection')?.();
    expect(reloadedPage.reload).not.toHaveBeenCalled();
    expect(reloadedPage.appended).toHaveLength(1);
    expect(reloadedPage.appended[0].id).toBe('customs-os-recovery-overlay');
  });

  it('does not reload if sessionStorage cannot persist the loop guard', () => {
    const page = boot(new Map(), true);
    page.listeners.get('unhandledrejection')?.();
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.appended[0].id).toBe('customs-os-recovery-overlay');
  });
});
