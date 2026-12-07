#!/usr/bin/env node
/**
 * Manual, one-off legacy row importer: Supabase read-only export -> Cloudflare D1.
 *
 * Intentionally NOT referenced by package.json, Wrangler, GitHub Actions, or any
 * deployment workflow. Requires an explicit --confirm-write flag before writing.
 *
 * Node.js 20+, no external dependencies.
 */

const SOURCE_URL = "https://bjngfgiecvihofemptub.supabase.co/functions/v1/tmp-readonly-export";
const EXPECTED_DATABASE_ID = "253f07bd-69b7-4bbe-a555-973b84fa7e83";
const TABLES = Object.freeze([
  "customs_declaration_workflow_events",
  "message_logs",
  "messenger_report_runs",
  "chat_messages",
  "knowledge_sources",
  "knowledge_page_extractions",
  "knowledge_chunks",
]);

const PAGE_SIZE = 50;
const INSERT_BATCH_SIZE = 20;
const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 60_000;
const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

class JsonNumber {
  constructor(raw) {
    this.raw = raw;
  }
}

class HttpError extends Error {
  constructor(message, { status = 0, retryAfterMs = 0, retryable = false } = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.retryable = retryable;
  }
}

function usage() {
  console.log(`Manual legacy import (Node.js 20+, no dependencies)

Required environment variables:
  EXPORT_KEY       Read-only export key for the Supabase endpoint
  CF_ACCOUNT_ID    Cloudflare account ID
  CF_API_TOKEN     Cloudflare API token with D1 Read + D1 Write
  D1_DATABASE_ID   Must equal ${EXPECTED_DATABASE_ID}

Run only after reviewing the target and setting the four variables:
  node scripts/import-legacy-from-supabase.mjs --confirm-write

The script writes only to the seven allowlisted legacy_* tables. It uses
INSERT OR IGNORE, 50-row source pages, 20-statement D1 REST batches, retries,
and a final source-total vs D1-count comparison. It does not run migrations.`);
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function getConfig() {
  const exportKey = requiredEnv("EXPORT_KEY");
  const accountId = requiredEnv("CF_ACCOUNT_ID");
  const apiToken = requiredEnv("CF_API_TOKEN");
  const databaseId = requiredEnv("D1_DATABASE_ID");

  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new Error("CF_ACCOUNT_ID must be a 32-character hexadecimal Cloudflare account ID.");
  }
  if (databaseId !==