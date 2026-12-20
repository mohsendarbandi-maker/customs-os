import assert from "node:assert/strict";
import test from "node:test";

import { buildInsert, parseJsonLossless } from "./import-legacy-from-supabase.mjs";

test("pgvector embedding text stays byte-for-byte identical while metadata is JSON encoded", () => {
  const sourceEmbedding = "[0.1,0.2,-0.30000000000000004]";
  const sourceRow = parseJsonLossless(JSON.stringify({
    id: "knowledge-chunk-001",
    embedding: sourceEmbedding,
    metadata: {
      source: "telegram",
      tags: ["customs", "circular"],
      confidence: 0.95,
      nested: { page: 12 },
    },
  }));

  const statement = buildInsert("knowledge_chunks", sourceRow);
  const columns = ["embedding", "id", "metadata"];

  assert.match(statement.sql, /^INSERT OR IGNORE INTO "legacy_knowledge_chunks"/);
  assert.deepEqual(statement.params[0], sourceEmbedding);
  assert.equal(statement.params[0], sourceEmbedding);
  assert.equal(statement.params[1], "knowledge-chunk-001");
  assert.equal(
    statement.params[2],
    JSON.stringify({
      source: "telegram",
      tags: ["customs", "circular"],
      confidence: 0.95,
      nested: { page: 12 },
    }),
  );
  assert.deepEqual(columns.map((_, index) => statement.params[index]), [
    sourceEmbedding,
    "knowledge-chunk-001",
    JSON.stringify({
      source: "telegram",
      tags: ["customs", "circular"],
      confidence: 0.95,
      nested: { page: 12 },
    }),
  ]);
});

test("array-valued source columns are JSON encoded but string-valued columns are not", () => {
  const sourceArray = [0.1, 0.2, 0.3];
  const vectorText = "[0.1,0.2,0.3]";
  const statement = buildInsert("knowledge_chunks", {
    id: "array-case",
    embedding: vectorText,
    tags: sourceArray,
  });

  assert.equal(statement.params[0], vectorText);
  assert.equal(statement.params[1], "array-case");
  assert.equal(statement.params[2], JSON.stringify(sourceArray));
});


import { buildInsert as buildKnowledgeInsert } from "./sync-knowledge-tables.mjs";

test("knowledge_sources and page_extractions use idempotent UPSERT for every mutable column", () => {
  for (const table of ["knowledge_sources", "knowledge_page_extractions"]) {
    const statement = buildKnowledgeInsert(table, { id: "row-1", status: "active", extracted_text: "updated", reviewed_by: null, updated_at: "2026-12-20T00:00:00Z" });
    assert.match(statement.sql, /^INSERT INTO/);
    assert.match(statement.sql, /ON CONFLICT\("id"\) DO UPDATE SET/);
    assert.match(statement.sql, /"status"=excluded\."status"/);
    assert.match(statement.sql, /"extracted_text"=excluded\."extracted_text"/);
    assert.match(statement.sql, /"updated_at"=excluded\."updated_at"/);
    assert.doesNotMatch(statement.sql, /INSERT OR IGNORE/);
  }
});

test("knowledge_chunks remain immutable and use INSERT OR IGNORE", () => {
  const statement = buildKnowledgeInsert("knowledge_chunks", { id: "chunk-1", content: "unchanged", embedding: "[0.1]" });
  assert.match(statement.sql, /^INSERT OR IGNORE INTO/);
  assert.doesNotMatch(statement.sql, /ON CONFLICT/);
});
