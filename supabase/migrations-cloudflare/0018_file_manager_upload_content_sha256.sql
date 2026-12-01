-- Persist the SHA-256 digest of the exact bytes archived to Telegram.
-- Nullable for legacy upload jobs; new uploads populate it before Telegram sendDocument.
ALTER TABLE file_manager_upload_jobs ADD COLUMN content_sha256 TEXT;
