import { describe, expect, it } from 'vitest';
import { findRegressions, isRuntimeSource } from '../../scripts/check-no-new-supabase-runtime-deps.mjs';

describe('Supabase runtime regression guard', () => {
  it('scans frontend and Worker runtime source but not tests or documentation', () => {
    expect(isRuntimeSource('src/features/orders/api.ts')).toBe(true);
    expect(isRuntimeSource('worker/index.ts')).toBe(true);
    expect(isRuntimeSource('src/features/orders/api.test.ts')).toBe(false);
    expect(isRuntimeSource('docs/migration.md')).toBe(false);
  });

  it('allows existing baseline callsites when their count does not increase', () => {
    const files = ['src/lib/data.ts'];
    const base = "const rows = await supabase.from('orders').select('*');";
    const head = base + '\n// unrelated formatting change';
    expect(findRegressions(files, () => base, () => head)).toEqual([]);
  });

  it('blocks a newly added Supabase query call', () => {
    const files = ['src/features/orders/api.ts'];
    const base = 'export const ready = true;';
    const head = base + "\nconst rows = await supabase.from('orders').select('*');";
    expect(findRegressions(files, () => base, () => head)).toEqual([
      expect.objectContaining({
        file: 'src/features/orders/api.ts',
        pattern: 'Supabase table queries',
        baseline: 0,
        current: 1,
        added: 1,
      }),
    ]);
  });

  it('blocks a new RPC even when a table query was removed in the same file', () => {
    const base = "const rows = await supabase.from('orders').select('*');";
    const head = "const result = await supabase.rpc('get_orders');";
    const result = findRegressions(['src/features/orders/api.ts'], () => base, () => head);
    expect(result).toEqual([
      expect.objectContaining({ pattern: 'Supabase RPC calls', baseline: 0, current: 1, added: 1 }),
    ]);
  });

  it('blocks new SDK imports, environment names, and project URLs', () => {
    const base = '';
    const head = [
      "import { createClient } from '@supabase/supabase-js';",
      'const key = import.meta.env.VITE_SUPABASE_ANON_KEY;',
      'const url = "https://example.supabase.co";',
    ].join('\n');
    const result = findRegressions(['worker/new-route.ts'], () => base, () => head);
    expect(result.map(item => item.pattern)).toEqual([
      'Supabase SDK import',
      'Supabase environment variables',
      'Supabase project URLs',
    ]);
  });
});
