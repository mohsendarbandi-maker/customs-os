#!/usr/bin/env node
/**
 * D1 knowledge backfill. Default is dry-run; writes require --apply.
 * Refuses to write when the D1 source count differs from the verified 1039-row
 * inventory unless --allow-count-mismatch is explicitly supplied after review.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DB = process.env.CUSTOMS_D1_DATABASE;
if (!DB) throw new Error('Set CUSTOMS_D1_DATABASE explicitly to the intended D1 database name.');
const EXPECTED_CHUNKS = 1039;
const PAGE_SIZE = 40;
const APPLY = process.argv.includes('--apply');
const ALLOW_COUNT_MISMATCH = process.argv.includes('--allow-count-mismatch');
if (APPLY && !process.argv.includes('--confirm-write')) throw new Error('Refusing writes without the explicit --confirm-write acknowledgement.');

function wrangler(args) {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--json', ...args], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: process.env,
  });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'Wrangler failed').trim());
  const raw = r.stdout.trim();
  const firstArray = raw.indexOf('[');
  const firstObject = raw.indexOf('{');
  const start = firstArray >= 0 && (firstObject < 0 || firstArray < firstObject) ? firstArray : firstObject;
  if (start < 0) throw new Error('Wrangler returned no JSON.');
  return JSON.parse(raw.slice(start));
}
function rowsOf(payload) {
  for (const item of (Array.isArray(payload) ? payload : [payload])) {
    if (Array.isArray(item?.results)) return item.results;
    if (Array.isArray(item?.result?.results)) return item.result.results;
  }
  throw new Error('Unexpected Wrangler D1 JSON shape.');
}
function quote(v) {
  return v === null || v === undefined ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'";
}
function normalizeFa(v) {
  return String(v ?? '').normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ').trim();
}
function vectorBlob(v) {
  if (!Array.isArray(v) || v.length !== 1536) throw new Error('Expected exactly 1536 embedding values.');
  const bytes = new Uint8Array(6144);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < v.length; i++) {
    const n = Number(v[i]);
    if (!Number.isFinite(n)) throw new Error('Embedding contains a non-finite value.');
    view.setFloat32(i * 4, n, true);
  }
  return "X'" + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') + "'";
}
async function main() {
  const countRows = rowsOf(wrangler(['--command', 'SELECT COUNT(*) AS row_count FROM legacy_knowledge_chunks']));
  const sourceCount = Number(countRows[0]?.row_count ?? 0);
  let offset = 0, valid = 0, invalid = 0, active = 0, pending = 0;
  const statements = [];
  const temp = await mkdtemp(join(tmpdir(), 'customs-knowledge-backfill-'));
  try {
    while (offset < sourceCount) {
      const sql = `SELECT c.id,c.organization_id,c.source_id,c.chunk_index,c.content,c.page_number,c.embedding,c.created_at,s.status AS source_status,s.title,s.source_number,s.issued_at,s.subject,s.keywords FROM legacy_knowledge_chunks c JOIN legacy_knowledge_sources s ON s.id=c.source_id AND s.organization_id=c.organization_id ORDER BY c.id LIMIT ${PAGE_SIZE} OFFSET ${offset}`;
      const rows = rowsOf(wrangler(['--command', sql]));
      if (!rows.length) break;
      for (const row of rows) {
        let vector;
        try { vector = JSON.parse(row.embedding); } catch { invalid++; continue; }
        if (!row.id || !row.organization_id || !row.source_id || !Array.isArray(vector) || vector.length !== 1536) {
          invalid++; continue;
        }
        const content = String(row.content ?? '');
        const title = String(row.title ?? '');
        const subject = String(row.subject ?? '');
        const keywords = String(row.keywords ?? '');
        const searchText = normalizeFa([content, title, row.source_number, subject, keywords].filter(Boolean).join(' '));
        const page = row.page_number !== null && row.page_number !== undefined && Number.isInteger(Number(row.page_number)) ? Number(row.page_number) : 'NULL';
        statements.push(`INSERT INTO knowledge_retrieval_chunks (id,organization_id,source_id,chunk_index,content,search_text,page_number,embedding_f32,embedding_model,embedding_dimensions,source_status,title,source_number,issued_at,subject,keywords,created_at) VALUES (${quote(row.id)},${quote(row.organization_id)},${quote(row.source_id)},${Number(row.chunk_index) || 0},${quote(content)},${quote(searchText)},${page},${vectorBlob(vector)},'gemini-embedding-2',1536,${quote(row.source_status)},${quote(title)},${quote(row.source_number)},${quote(row.issued_at)},${quote(subject)},${quote(keywords)},${quote(row.created_at)}) ON CONFLICT(id) DO UPDATE SET organization_id=excluded.organization_id,source_id=excluded.source_id,chunk_index=excluded.chunk_index,content=excluded.content,search_text=excluded.search_text,page_number=excluded.page_number,embedding_f32=excluded.embedding_f32,embedding_model=excluded.embedding_model,embedding_dimensions=excluded.embedding_dimensions,source_status=excluded.source_status,title=excluded.title,source_number=excluded.source_number,issued_at=excluded.issued_at,subject=excluded.subject,keywords=excluded.keywords,created_at=excluded.created_at;`);
        valid++;
        if (row.source_status === 'active') active++;
        if (row.source_status === 'pending_review') pending++;
      }
      offset += rows.length;
    }
    const report = { mode: APPLY ? 'APPLY' : 'DRY_RUN', source_chunks: sourceCount, expected_chunks: EXPECTED_CHUNKS, valid_vectors: valid, invalid_vectors: invalid, active_chunks: active, pending_review_chunks: pending, embedding_model: 'gemini-embedding-2', dimensions: 1536, vector_storage: 'little-endian Float32 BLOB', bytes_per_vector: 6144 };
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (invalid || valid !== sourceCount) throw new Error('Backfill stopped: one or more source rows have missing, invalid, or mismatched embeddings.');
    if (APPLY && sourceCount !== EXPECTED_CHUNKS && !ALLOW_COUNT_MISMATCH) {
      throw new Error(`Backfill blocked before writes: expected ${EXPECTED_CHUNKS} chunks but D1 contains ${sourceCount}. Reconcile the inventory or explicitly pass --allow-count-mismatch after review.`);
    }
    if (APPLY) {
      for (let i = 0; i < statements.length; i += 20) {
        const file = join(temp, `batch-${i}.sql`);
        await writeFile(file, statements.slice(i, i + 20).join('\n') + '\n', 'utf8');
        wrangler(['--file', file]);
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
});
