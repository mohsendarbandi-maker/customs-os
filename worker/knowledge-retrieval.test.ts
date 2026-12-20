import { describe, expect, it, vi } from 'vitest';
import { normalizeKnowledgeQuery, searchKnowledgeD1 } from './knowledge-retrieval';

function vectorBlob(values: number[]): Uint8Array {
  const bytes = new Uint8Array(1536 * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setFloat32(index * 4, value, true));
  return bytes;
}

describe('D1 knowledge retrieval', () => {
  it('normalizes Persian and Arabic letter/digit variants', () => {
    expect(normalizeKnowledgeQuery('كالا يى ۱۲۳ ١٢٣')).toBe('کالا یی 123 123');
  });

  it('executes FTS5 shortlist before vector ranking and caps it at 50', async () => {
    const rows = Array.from({ length: 60 }, (_, index) => ({
      id: String(index), source_id: 'source', title: 'قانون', source_number: null,
      content: 'متن قانون گمرکی', page_number: 1, embedding_f32: vectorBlob([1]),
    }));
    const all = vi.fn(async () => ({ results: rows }));
    const bind = vi.fn(() => ({ all }));
    const prepare = vi.fn(() => ({ bind }));
    const hits = await searchKnowledgeD1({ prepare } as any, 'org', 'قانون گمرکی', [1, ...Array(1535).fill(0)], 8);
    expect(prepare.mock.calls[0][0]).toContain('FROM knowledge_retrieval_fts');
    expect(prepare.mock.calls[0][0]).toContain('LIMIT 50');
    expect(bind.mock.calls[0][1]).toBe('org');
    expect(hits).toHaveLength(50);
    expect(hits[0].similarity).toBeCloseTo(1);
  });

  it('does not query vectors for empty FTS expressions', async () => {
    const prepare = vi.fn();
    const result = await searchKnowledgeD1({ prepare } as any, 'org', '!!!', Array(1536).fill(0));
    expect(result).toEqual([]);
    expect(prepare).not.toHaveBeenCalled();
  });
});
