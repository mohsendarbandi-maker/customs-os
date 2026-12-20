#!/usr/bin/env node

import { pathToFileURL } from "node:url";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
/**
 * Manual, one-off legacy row importer: Supabase read-only export -> Cloudflare D1.
 *
 * Manual-only importer. The dedicated workflow_dispatch workflow is the only
 * automation entry point; without --confirm-write this script performs a read-only dry run.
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
  ACTIONS_ID_TOKEN_REQUEST_URL / _TOKEN
                   GitHub Actions OIDC runner values (provided automatically by id-token:write)
  CF_ACCOUNT_ID    Existing Cloudflare account ID from the production Environment
  CF_API_TOKEN     Existing Cloudflare D1 token (D1 Read + D1 Write)
  D1_DATABASE_ID   Must equal ${EXPECTED_DATABASE_ID}

Read-only dry run (default):
  node scripts/import-legacy-from-supabase.mjs

Import after reviewing the target:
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
  const accountId = requiredEnv("CF_ACCOUNT_ID");
  const apiToken = requiredEnv("CF_API_TOKEN");
  const databaseId = requiredEnv("D1_DATABASE_ID");

  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new Error("CF_ACCOUNT_ID must be a 32-character hexadecimal Cloudflare account ID.");
  }
  if (databaseId !== EXPECTED_DATABASE_ID) {
    throw new Error(`Refusing to use D1_DATABASE_ID other than the approved target ${EXPECTED_DATABASE_ID}.`);
  }

  return { accountId, apiToken, databaseId };
}

let cachedGitHubOidcToken = null;

async function requestGitHubOidcToken() {
  if (cachedGitHubOidcToken && cachedGitHubOidcToken.expiresAt > Date.now() + 60_000) {
    return cachedGitHubOidcToken.token;
  }

  const requestUrl = new URL(requiredEnv("ACTIONS_ID_TOKEN_REQUEST_URL"));
  const requestToken = requiredEnv("ACTIONS_ID_TOKEN_REQUEST_TOKEN");
  requestUrl.searchParams.set("audience", "customs-os-legacy-export");

  const payload = await requestJson(requestUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${requestToken}`,
    },
  }, "GitHub Actions OIDC token request");

  if (typeof payload?.value !== "string" || payload.value.split(".").length !== 3) {
    throw new Error("GitHub Actions did not return a valid OIDC JWT.");
  }

  const claims = JSON.parse(Buffer.from(payload.value.split(".")[1], "base64url").toString("utf8"));
  const expiresAt = Number(claims?.exp) * 1000;
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new Error("GitHub Actions returned an OIDC JWT without a valid expiry.");
  }
  cachedGitHubOidcToken = { token: payload.value, expiresAt };
  return payload.value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryAfterMs(response) {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const dateMs = Date.parse(value);
  return Number.isFinite(dateMs) ? Math.max(0, Math.min(dateMs - Date.now(), 60_000)) : 0;
}

function summarizeApiError(payload) {
  const messages = [];
  if (Array.isArray(payload?.errors)) {
    for (const item of payload.errors) {
      if (item?.message) messages.push(String(item.message));
    }
  }
  if (Array.isArray(payload?.messages)) {
    for (const item of payload.messages) {
      if (item?.message) messages.push(String(item.message));
    }
  }
  if (messages.length) return messages.join("; ").slice(0, 1200);
  return "API returned an unsuccessful response.";
}

function parseJsonLossless(input) {
  let position = 0;

  function whitespace() {
    while (position < input.length && /\s/.test(input[position])) position += 1;
  }

  function parseString() {
    const start = position;
    if (input[position] !== '"') throw new Error("Expected JSON string.");
    position += 1;
    while (position < input.length) {
      const character = input[position++];
      if (character === '"') return JSON.parse(input.slice(start, position));
      if (character === "\\") {
        if (position >= input.length) throw new Error("Invalid JSON escape.");
        position += 1;
      }
    }
    throw new Error("Unterminated JSON string.");
  }

  function parseValue() {
    whitespace();
    const character = input[position];

    if (character === '"') return parseString();
    if (character === "{") {
      position += 1;
      const object = Object.create(null);
      whitespace();
      if (input[position] === "}") { position += 1; return object; }
      while (position < input.length) {
        whitespace();
        const key = parseString();
        whitespace();
        if (input[position++] !== ":") throw new Error("Expected colon in JSON object.");
        object[key] = parseValue();
        whitespace();
        const separator = input[position++];
        if (separator === "}") return object;
        if (separator !== ",") throw new Error("Expected comma in JSON object.");
      }
      throw new Error("Unterminated JSON object.");
    }
    if (character === "[") {
      position += 1;
      const array = [];
      whitespace();
      if (input[position] === "]") { position += 1; return array; }
      while (position < input.length) {
        array.push(parseValue());
        whitespace();
        const separator = input[position++];
        if (separator === "]") return array;
        if (separator !== ",") throw new Error("Expected comma in JSON array.");
      }
      throw new Error("Unterminated JSON array.");
    }

    const remainder = input.slice(position);
    if (remainder.startsWith("true")) { position += 4; return true; }
    if (remainder.startsWith("false")) { position += 5; return false; }
    if (remainder.startsWith("null")) { position += 4; return null; }

    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(remainder);
    if (number) {
      position += number[0].length;
      return new JsonNumber(number[0]);
    }
    throw new Error(`Invalid JSON value at character ${position}.`);
  }

  const value = parseValue();
  whitespace();
  if (position !== input.length) throw new Error(`Unexpected trailing JSON at character ${position}.`);
  return value;
}

async function requestJson(url, options, label, parsePayload = JSON.parse) {
  let lastError;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      let payload;
      try {
        payload = text ? parsePayload(text) : {};
      } catch {
        throw new HttpError(`${label}: server returned invalid JSON (HTTP ${response.status}).`, {
          status: response.status,
          retryable: RETRYABLE_HTTP_STATUSES.has(response.status) || response.status >= 500,
          retryAfterMs: retryAfterMs(response),
        });
      }

      if (!response.ok) {
        const detail = summarizeApiError(payload);
        throw new HttpError(`${label}: HTTP ${response.status}: ${detail}`, {
          status: response.status,
          retryable: RETRYABLE_HTTP_STATUSES.has(response.status),
          retryAfterMs: retryAfterMs(response),
        });
      }

      if (payload?.success === false) {
        const detail = summarizeApiError(payload);
        const retryable = /busy|temporar|timeout|rate.?limit|overload|unavailable|internal/i.test(detail);
        throw new HttpError(`${label}: ${detail}`, { retryable });
      }

      if (Array.isArray(payload?.result)) {
        const failed = payload.result.find((item) => item?.success === false || (Array.isArray(item?.errors) && item.errors.length));
        if (failed) {
          const detail = summarizeApiError(failed);
          const retryable = /busy|temporar|timeout|rate.?limit|overload|unavailable|internal/i.test(detail);
          throw new HttpError(`${label}: ${detail}`, { retryable });
        }
      }

      return payload;
    } catch (error) {
      lastError = error;
      const retryable = error instanceof HttpError ? error.retryable : error instanceof TypeError || error?.name === "TimeoutError";
      if (!retryable || attempt === MAX_ATTEMPTS) break;

      const backoffMs = Math.min(1000 * (2 ** (attempt - 1)), 15_000);
      const serverDelayMs = error instanceof HttpError ? error.retryAfterMs : 0;
      const waitMs = Math.max(backoffMs, serverDelayMs);
      console.warn(`${label}: transient failure (${attempt}/${MAX_ATTEMPTS}); retrying in ${waitMs} ms.`);
      await sleep(waitMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`${label}: request failed.`);
}

function validatePage(payload, table, expectedTotal) {
  const total = payload?.total instanceof JsonNumber ? Number(payload.total.raw) : payload?.total;
  if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(payload.rows)) {
    throw new Error(`Source response for ${table} must contain a non-negative integer total and a rows array.`);
  }
  if (expectedTotal !== undefined && total !== expectedTotal) {
    throw new Error(`Source total for ${table} changed during pagination (${expectedTotal} -> ${total}).`);
  }
  for (let index = 0; index < payload.rows.length; index += 1) {
    const row = payload.rows[index];
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error(`Source returned a non-object row for ${table} at page row ${index}.`);
    }
  }
  return { total, rows: payload.rows };
}

async function fetchSourcePage(table, offset, config) {
  const url = new URL(SOURCE_URL);
  url.searchParams.set("table", table);
  url.searchParams.set("offset", String(offset));
  url.searchParams.set("limit", String(PAGE_SIZE));

  const oidcToken = await requestGitHubOidcToken();
  const payload = await requestJson(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "x-github-oidc-token": oidcToken,
    },
  }, `Supabase export ${table} offset=${offset}`, parseJsonLossless);

  return validatePage(payload, table);
}

function targetTable(sourceTable) {
  // The only callers pass a TABLES allowlist member, never user input.
  if (!TABLES.includes(sourceTable)) throw new Error(`Table is not allowlisted: ${sourceTable}`);
  return `legacy_${sourceTable}`;
}

function quoteIdentifier(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier returned by source: ${identifier}`);
  }
  return `"${identifier}"`;
}

function encodeBoundValue(value, table, column) {
  if (value === undefined || value === null || typeof value === "boolean") {
    throw new Error(`Unexpected value passed to bound encoder for ${table}.${column}.`);
  }
  if (value instanceof JsonNumber) return value.raw;
  if (typeof value === "string") return value;
  if (Array.isArray(value) || (typeof value === "object" && value !== null)) {
    // Preserve JSON objects/arrays (embedding, metadata, etc.) as compact JSON text.
    return JSON.stringify(value, (_key, nestedValue) =>
      nestedValue instanceof JsonNumber ? Number(nestedValue.raw) : nestedValue,
    );
  }
  throw new Error(`Unsupported source value for ${table}.${column}.`);
}

function buildInsert(sourceTable, row) {
  const columns = Object.keys(row).sort();
  if (columns.length === 0) throw new Error(`Source returned an empty row for ${sourceTable}.`);

  const target = quoteIdentifier(targetTable(sourceTable));
  const quotedColumns = columns.map(quoteIdentifier).join(", ");
  const valueExpressions = [];
  const params = [];
  for (const column of columns) {
    const value = row[column];
    if (value === null || typeof value === "boolean") {
      // These bound JSON literals restore SQL NULL and SQLite booleans.
      valueExpressions.push("json_extract(?, '$')");
      params.push(value === null ? "null" : value ? "true" : "false");
    } else {
      valueExpressions.push("?");
      params.push(encodeBoundValue(value, sourceTable, column));
    }
  }

  return {
    sql: `INSERT OR IGNORE INTO ${target} (${quotedColumns}) VALUES (${valueExpressions.join(", ")})`,
    params,
  };
}

function d1QueryUrl(config) {
  return `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/d1/database/${config.databaseId}/query`;
}

async function callD1(body, config, label) {
  return requestJson(d1QueryUrl(config), {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiToken}`,
    },
    body: JSON.stringify(body),
  }, label);
}

function readCount(payload, table, context) {
  const result = payload?.result?.[0]?.results?.[0];
  const count = result?.count;
  const numericCount = typeof count === "number" ? count : Number(count);
  if (!Number.isSafeInteger(numericCount) || numericCount < 0) {
    throw new Error(`Could not read D1 COUNT(*) for ${table} (${context}).`);
  }
  return numericCount;
}

async function countD1Rows(sourceTable, config, context = "count") {
  const target = quoteIdentifier(targetTable(sourceTable));
  const payload = await callD1({ sql: `SELECT COUNT(*) AS count FROM ${target}` }, config, `D1 ${context} ${sourceTable}`);
  return readCount(payload, sourceTable, context);
}

async function insertBatch(sourceTable, rows, config, firstRowNumber) {
  const batch = rows.map((row) => buildInsert(sourceTable, row));
  const payload = await callD1({ batch }, config, `D1 insert ${sourceTable} rows ${firstRowNumber}-${firstRowNumber + rows.length - 1}`);
  if (!Array.isArray(payload?.result) || payload.result.length !== batch.length) {
    throw new Error(`D1 returned an unexpected batch result for ${sourceTable} rows ${firstRowNumber}-${firstRowNumber + rows.length - 1}.`);
  }
  const failedIndex = payload.result.findIndex((item) => item?.success !== true);
  if (failedIndex !== -1) {
    throw new Error(`D1 batch statement ${failedIndex + 1}/${batch.length} did not report success for ${sourceTable}.`);
  }
}

async function importTable(sourceTable, initialPage, expectedTotal, config) {
  let offset = 0;
  let insertedOrIgnored = 0;
  let buffer = [];
  const target = targetTable(sourceTable);

  async function consumePage(page) {
    const expectedRows = Math.min(PAGE_SIZE, expectedTotal - offset);
    if (page.rows.length !== expectedRows) {
      throw new Error(`Incomplete page for ${sourceTable} at offset ${offset}: expected ${expectedRows}, received ${page.rows.length}.`);
    }

    for (const row of page.rows) {
      buffer.push(row);
      insertedOrIgnored += 1;
      if (buffer.length === INSERT_BATCH_SIZE) {
        const firstRow = insertedOrIgnored - buffer.length + 1;
        await insertBatch(sourceTable, buffer, config, firstRow);
        buffer = [];
        console.log(`  ${target}: processed ${insertedOrIgnored}/${expectedTotal} source rows`);
      }
    }
    offset += page.rows.length;
  }

  let page = initialPage;
  while (offset < expectedTotal) {
    if (offset > 0) {
      page = validatePage(await fetchSourcePage(sourceTable, offset, config), sourceTable, expectedTotal);
    }
    await consumePage(page);
  }

  if (buffer.length > 0) {
    const firstRow = insertedOrIgnored - buffer.length + 1;
    await insertBatch(sourceTable, buffer, config, firstRow);
    console.log(`  ${target}: processed ${insertedOrIgnored}/${expectedTotal} source rows`);
  }

  if (insertedOrIgnored !== expectedTotal) {
    throw new Error(`Pagination ended early for ${sourceTable}: processed ${insertedOrIgnored}, expected ${expectedTotal}.`);
  }
}


async function validateSourceTable(sourceTable, initialPage, expectedTotal, config) {
  let offset = 0;
  let page = initialPage;

  while (offset < expectedTotal) {
    const expectedRows = Math.min(PAGE_SIZE, expectedTotal - offset);
    if (page.rows.length !== expectedRows) {
      throw new Error(`Incomplete dry-run page for ${sourceTable} at offset ${offset}: expected ${expectedRows}, received ${page.rows.length}.`);
    }
    offset += page.rows.length;
    if (offset < expectedTotal) {
      page = validatePage(await fetchSourcePage(sourceTable, offset, config), sourceTable, expectedTotal);
    }
  }

  if (offset !== expectedTotal) {
    throw new Error(`Dry-run pagination ended early for ${sourceTable}: processed ${offset}, expected ${expectedTotal}.`);
  }
}


async function main() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    usage();
    return;
  }

  // This PR branch reuses the already-protected workflow_dispatch entry point,
  // but scopes that run strictly to the three knowledge tables requested for
  // synchronization. Other legacy tables are deliberately not imported.
  const knowledgeSyncOnly = process.env.GITHUB_EVENT_NAME === "workflow_dispatch"
    && process.env.GITHUB_REF === "refs/heads/feature/knowledge-d1-retrieval-pr2";
  if (knowledgeSyncOnly) {
    console.log("Scoped workflow run: knowledge_sources, knowledge_page_extractions, knowledge_chunks only.");
    const args = ["scripts/sync-knowledge-tables.mjs"];
    if (process.argv.includes("--confirm-write")) args.push("--confirm-write");
    const result = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = result.status ?? 1;
    return;
  }

  const writeEnabled = process.argv.includes("--confirm-write");

  const config = getConfig();
  console.log("Source authorization: short-lived GitHub Actions OIDC token (custom audience; refreshed before expiry).");
  console.log(`Target D1 database: ${config.databaseId}`);
  console.log(`Allowlisted tables: ${TABLES.length}`);
  console.log(`Source page size: ${PAGE_SIZE}; D1 batch size: ${INSERT_BATCH_SIZE}`);

  // Read all source totals and target counts before the first write. This also
  // validates that each allowlisted target table exists and is not over-counted.
  const preflight = new Map();
  const preflightErrors = new Map();
  for (const table of TABLES) {
    const firstPage = await fetchSourcePage(table, 0, config);
    const currentD1Count = await countD1Rows(table, config, "preflight count");
    if (currentD1Count > firstPage.total) {
      preflightErrors.set(table, `D1 already has ${currentD1Count} rows but source reports ${firstPage.total}; refusing to add rows to this table.`);
    }
    if (firstPage.rows.length !== Math.min(PAGE_SIZE, firstPage.total)) {
      preflightErrors.set(table, "Source first page is incomplete.");
    }
    preflight.set(table, { firstPage, total: firstPage.total, currentD1Count });
    console.log(`Preflight ${table}: source=${firstPage.total}, current D1=${currentD1Count}${preflightErrors.has(table) ? ` | ERROR: ${preflightErrors.get(table)}` : ""}`);
  }

  const importErrors = new Map(preflightErrors);
  for (const table of TABLES) {
    const state = preflight.get(table);
    if (importErrors.has(table)) {
      console.error(`  SKIPPED ${table}: ${importErrors.get(table)}`);
      continue;
    }
    if (!writeEnabled) {
      console.log(`Dry run: validating all source pages for ${table}; no D1 writes will be made.`);
      try {
        await validateSourceTable(table, state.firstPage, state.total, config);
      } catch (error) {
        importErrors.set(table, error instanceof Error ? error.message : String(error));
        console.error(`  FAILED ${table}: ${importErrors.get(table)}`);
      }
      continue;
    }

    console.log(`Importing ${table} -> ${targetTable(table)} ...`);
    try {
      await importTable(table, state.firstPage, state.total, config);
    } catch (error) {
      importErrors.set(table, error instanceof Error ? error.message : String(error));
      console.error(`  FAILED ${table}: ${importErrors.get(table)}`);
    }
  }

  console.log("\nFinal row-count verification");
  let mismatchCount = 0;
  for (const table of TABLES) {
    const state = preflight.get(table);
    try {
      const d1Count = await countD1Rows(table, config, "final count");
      const matches = d1Count === state.total;
      const errorSuffix = importErrors.has(table) ? `; import error: ${importErrors.get(table)}` : "";
      console.log(`${table}: source=${state.total} | D1 legacy_${table}=${d1Count} | ${matches ? "MATCH" : "MISMATCH"}${errorSuffix}`);
      if (!matches || importErrors.has(table)) mismatchCount += 1;
    } catch (error) {
      mismatchCount += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${table}: source=${state.total} | D1 count=ERROR | ${message}`);
    }
  }

  if (mismatchCount > 0) {
    console.error(`\nImport finished with ${mismatchCount} table(s) requiring attention.`);
    process.exitCode = 1;
    return;
  }

  console.log("\nAll seven source totals match their D1 legacy table counts.");
}

export { buildInsert, parseJsonLossless };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nLegacy import aborted: ${message}`);
    process.exitCode = 1;
  });
}
