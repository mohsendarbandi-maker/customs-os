export interface KnowledgeD1Statement {
  bind(...values: unknown[]): KnowledgeD1Statement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
}
export interface KnowledgeD1Database {
  prepare(sql: string): KnowledgeD1Statement;
}
export interface KnowledgeD1Hit {
  id: string;
  source_id: string;
  title: string;
  source_number: string | null;
  content: string;
  page_number: number | null;
  similarity: number;
}
interface Candidate {
  id: string;
  source_id: string;
  title: string;
  source_number: string | null;
  content: string;
  page_number: number | null;
  embedding_f32: ArrayBuffer | Uint8Array;
}

export function normalizeKnowledgeQuery(value: string): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function ftsExpression(query: string): string {
  const terms = normalizeKnowledgeQuery(query)
    .split(/\s+/)
    .map((term) => term.replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter((term) => term.length >= 2)
    .slice(0, 12);
  return [...new Set(terms)].map((term) => '"' + term.replace(/"/g, '""') + '"').join(' OR ');
}

function vectorBytes(value: ArrayBuffer | Uint8Array): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

function cosineSimilarity(query: number[], blob: ArrayBuffer | Uint8Array): number {
  const bytes = vectorBytes(blob);
  if (bytes.byteLength !== 6144 || query.length !== 1536) return -1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let dot = 0;
  let queryNorm = 0;
  let candidateNorm = 0;
  for (let i = 0; i < 1536; i += 1) {
    const q = query[i];
    const v = view.getFloat32(i * 4, true);
    if (!Number.isFinite(q) || !Number.isFinite(v)) return -1;
    dot += q * v;
    queryNorm += q * q;
    candidateNorm += v * v;
  }
  if (queryNorm === 0 || candidateNorm === 0) return -1;
  return dot / Math.sqrt(queryNorm * candidateNorm);
}

/**
 * Retrieval deliberately performs FTS5 candidate selection first. The vector
 * loop is bounded to at most 50 rows, never the full knowledge table.
 * Query embeddings must be generated with gemini-embedding-2 at 1536 dimensions.
 */
export async function searchKnowledgeD1(
  db: KnowledgeD1Database,
  organizationId: string,
  query: string,
  queryEmbedding: number[],
  limit = 8,
): Promise<KnowledgeD1Hit[]> {
  if (!organizationId) throw new Error('organizationId is required');
  if (queryEmbedding.length !== 1536 || queryEmbedding.some((value) => !Number.isFinite(value))) {
    throw new Error('Query embedding must contain 1536 finite values from gemini-embedding-2.');
  }
  const expression = ftsExpression(query);
  if (!expression) return [];

  // Stage 1: FTS5 pre-filter. The SQL LIMIT is intentionally fixed at 50.
  const result = await db.prepare(`
    SELECT c.id, c.source_id, c.title, c.source_number, c.content,
           c.page_number, c.embedding_f32
    FROM knowledge_retrieval_fts
    JOIN knowledge_retrieval_chunks AS c
      ON c.rowid = knowledge_retrieval_fts.rowid
    WHERE knowledge_retrieval_fts MATCH ?
      AND c.organization_id = ?
      AND c.source_status = 'active'
    ORDER BY bm25(knowledge_retrieval_fts)
    LIMIT 50
  `).bind(expression, organizationId).all<Candidate>();
  const candidates = (result.results ?? []).slice(0, 50);

  // Stage 2: Float32 cosine comparison only over the FTS5 shortlist.
  return candidates
    .map((candidate) => ({
      id: candidate.id,
      source_id: candidate.source_id,
      title: candidate.title,
      source_number: candidate.source_number,
      content: candidate.content,
      page_number: candidate.page_number,
      similarity: cosineSimilarity(queryEmbedding, candidate.embedding_f32),
    }))
    .filter((hit) => hit.similarity >= 0)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, Math.max(1, Math.min(20, Math.trunc(limit))));
}
