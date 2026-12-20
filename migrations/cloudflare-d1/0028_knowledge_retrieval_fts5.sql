-- Knowledge D1 retrieval foundation (additive only).
-- Embeddings are little-endian Float32 vectors: 1536 * 4 = 6144 bytes.
-- The legacy_* source tables are read-only inputs to scripts/backfill-knowledge-d1.mjs.

CREATE TABLE IF NOT EXISTS knowledge_retrieval_chunks (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  search_text TEXT NOT NULL,
  page_number INTEGER,
  embedding_f32 BLOB NOT NULL CHECK (length(embedding_f32) = 6144),
  embedding_model TEXT NOT NULL CHECK (embedding_model = 'gemini-embedding-2'),
  embedding_dimensions INTEGER NOT NULL CHECK (embedding_dimensions = 1536),
  source_status TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  source_number TEXT,
  issued_at TEXT,
  subject TEXT,
  keywords TEXT,
  created_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_knowledge_retrieval_org_source
  ON knowledge_retrieval_chunks (organization_id, source_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_knowledge_retrieval_org_status
  ON knowledge_retrieval_chunks (organization_id, source_status);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_retrieval_fts USING fts5(
  search_text, title, source_number, subject, keywords,
  content='knowledge_retrieval_chunks',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 0'
);

CREATE TRIGGER IF NOT EXISTS knowledge_retrieval_chunks_ai
AFTER INSERT ON knowledge_retrieval_chunks BEGIN
  INSERT INTO knowledge_retrieval_fts(rowid, search_text, title, source_number, subject, keywords)
  VALUES (new.rowid, new.search_text, new.title, new.source_number, new.subject, new.keywords);
END;

CREATE TRIGGER IF NOT EXISTS knowledge_retrieval_chunks_ad
AFTER DELETE ON knowledge_retrieval_chunks BEGIN
  INSERT INTO knowledge_retrieval_fts(knowledge_retrieval_fts, rowid, search_text, title, source_number, subject, keywords)
  VALUES ('delete', old.rowid, old.search_text, old.title, old.source_number, old.subject, old.keywords);
END;

CREATE TRIGGER IF NOT EXISTS knowledge_retrieval_chunks_au
AFTER UPDATE ON knowledge_retrieval_chunks BEGIN
  INSERT INTO knowledge_retrieval_fts(knowledge_retrieval_fts, rowid, search_text, title, source_number, subject, keywords)
  VALUES ('delete', old.rowid, old.search_text, old.title, old.source_number, old.subject, old.keywords);
  INSERT INTO knowledge_retrieval_fts(rowid, search_text, title, source_number, subject, keywords)
  VALUES (new.rowid, new.search_text, new.title, new.source_number, new.subject, new.keywords);
END;
