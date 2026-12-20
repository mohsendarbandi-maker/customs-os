#!/usr/bin/env node
import { Buffer } from "node:buffer";
import { pathToFileURL } from "node:url";

const SOURCE_URL = "https://bjngfgiecvihofemptub.supabase.co/functions/v1/tmp-readonly-export";
const EXPECTED_DATABASE_ID = "253f07bd-69b7-4bbe-a555-973b84fa7e83";
const TABLES = ["knowledge_sources", "knowledge_page_extractions", "knowledge_chunks"];
const PAGE_SIZE = 50;
const BATCH_SIZE = 20;
const MAX_ATTEMPTS = 5;

class JsonNumber { constructor(raw) { this.raw = raw; } }

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}
function config() {
  const accountId = required("CF_ACCOUNT_ID");
  const apiToken = required("CF_API_TOKEN");
  const databaseId = required("D1_DATABASE_ID");
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("Invalid CF_ACCOUNT_ID.");
  if (databaseId !== EXPECTED_DATABASE_ID) throw new Error("Refusing unapproved D1_DATABASE_ID.");
  return { accountId, apiToken, databaseId };
}
let oidcCache;
async function oidc() {
  if (oidcCache && oidcCache.exp > Date.now() + 60000) return oidcCache.token;
  const url = new URL(required("ACTIONS_ID_TOKEN_REQUEST_URL"));
  url.searchParams.set("audience", "customs-os-legacy-export");
  const response = await fetch(url, { headers: { Authorization: `Bearer ${required("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}`, Accept: "application/json" } });
  if (!response.ok) throw new Error(`GitHub OIDC request failed: HTTP ${response.status}`);
  const payload = await response.json();
  if (typeof payload.value !== "string" || payload.value.split(".").length !== 3) throw new Error("Invalid GitHub OIDC token.");
  const claims = JSON.parse(Buffer.from(payload.value.split(".")[1], "base64url").toString("utf8"));
  const exp = Number(claims.exp) * 1000;
  if (!Number.isFinite(exp) || exp <= Date.now()) throw new Error("Expired/invalid GitHub OIDC token.");
  oidcCache = { token: payload.value, exp };
  return payload.value;
}
async function requestJson(url, options, label) {
  let last;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) });
      const body = await response.text();
      let payload;
      try { payload = body ? JSON.parse(body, (_k, v) => v) : {}; } catch { throw new Error(`${label}: invalid JSON (HTTP ${response.status})`); }
      if (!response.ok || payload?.success === false) throw new Error(`${label}: HTTP ${response.status} ${JSON.stringify(payload.errors ?? payload.messages ?? payload).slice(0, 1000)}`);
      return payload;
    } catch (error) {
      last = error;
      if (attempt === MAX_ATTEMPTS) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(1000 * 2 ** (attempt - 1), 15000)));
    }
  }
  throw last;
}
function parseLossless(text) {
  return JSON.parse(text, (_key, value) => value);
}
async function sourcePage(table, offset) {
  const url = new URL(SOURCE_URL);
  url.searchParams.set("table", table);
  url.searchParams.set("offset", String(offset));
  url.searchParams.set("limit", String(PAGE_SIZE));
  const payload = await requestJson(url, { headers: { Accept: "application/json", "x-github-oidc-token": await oidc() } }, `Supabase export ${table} @${offset}`);
  if (!Number.isSafeInteger(payload.total) || payload.total < 0 || !Array.isArray(payload.rows)) throw new Error(`Invalid export page for ${table}`);
  return payload;
}
function quoteId(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error(`Unsafe identifier: ${value}`);
  return '"' + value + '"';
}
function paramValue(value) {
  if (value === null || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") return value;
  if (value instanceof JsonNumber) return value.raw;
  if (typeof value === "string") return value;
  if (Array.isArray(value) || (value && typeof value === "object")) {
    return JSON.stringify(value, (_k, v) => v instanceof JsonNumber ? Number(v.raw) : v);
  }
  throw new Error("Unsupported source value.");
}
function buildInsert(table, row) {
  const cols = Object.keys(row).sort();
  if (!cols.length || !cols.includes("id")) throw new Error(`Missing id/columns in ${table}`);
  const qcols = cols.map(quoteId);
  const values = [];
  const params = [];
  for (const col of cols) {
    const value = row[col];
    if (value === null || typeof value === "boolean") {
      values.push("json_extract(?, '$')");
      params.push(JSON.stringify(value));
    } else {
      values.push("?");
      params.push(paramValue(value));
    }
  }
  const prefix = table === "knowledge_chunks" ? "INSERT OR IGNORE" : "INSERT";
  let sql = `${prefix} INTO ${quoteId("legacy_" + table)} (${qcols.join(",")}) VALUES (${values.join(",")})`;
  if (table !== "knowledge_chunks") {
    const mutable = cols.filter(c => c !== "id");
    sql += mutable.length
      ? ` ON CONFLICT("id") DO UPDATE SET ${mutable.map(c => `${quoteId(c)}=excluded.${quoteId(c)}`).join(",")}`
      : ' ON CONFLICT("id") DO NOTHING';
  }
  return { sql, params };
}
function stable(value) {
  if (value instanceof JsonNumber) return Number(value.raw);
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  }
  return value;
}
function equivalent(source, target) {
  if (typeof source === "boolean" && (target === 0 || target === 1)) return source === Boolean(target);
  if (source && typeof source === "object" && !(source instanceof JsonNumber)) {
    if (typeof target === "string") {
      try { target = JSON.parse(target); } catch { return false; }
    }
  }
  return JSON.stringify(stable(source)) === JSON.stringify(stable(target));
}
function changedColumns(source, target) {
  return Object.keys(source).filter(column => !equivalent(source[column], target?.[column])).sort();
}
function changed(source, target) {
  return changedColumns(source, target).length > 0;
}
function d1Url(cfg) {
  return `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/d1/database/${cfg.databaseId}/query`;
}
async function d1(body, cfg, label) {
  return requestJson(d1Url(cfg), {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiToken}` },
    body: JSON.stringify(body),
  }, label);
}
function results(payload) {
  const rows = payload?.result?.[0]?.results;
  if (!Array.isArray(rows)) throw new Error("Unexpected D1 response shape.");
  return rows;
}
async function fetchAllSource(table) {
  const all = [];
  let total = null;
  for (let offset = 0; total === null || offset < total; offset += PAGE_SIZE) {
    const page = await sourcePage(table, offset);
    if (total === null) total = page.total;
    if (page.total !== total) throw new Error(`Source total changed while paging ${table}`);
    const expected = Math.min(PAGE_SIZE, total - offset);
    if (page.rows.length !== expected) throw new Error(`Incomplete Supabase page ${table} @${offset}: expected ${expected}, got ${page.rows.length}`);
    all.push(...page.rows);
  }
  return { total, rows: all };
}
async function fetchAllD1(table, cfg) {
  const target = quoteId("legacy_" + table);
  const countPayload = await d1({ sql: `SELECT COUNT(*) AS count FROM ${target}` }, cfg, `D1 count ${table}`);
  const total = Number(results(countPayload)[0]?.count);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error(`Invalid D1 count for ${table}`);
  const all = [];
  for (let offset = 0; offset < total; offset += PAGE_SIZE) {
    const payload = await d1({ sql: `SELECT * FROM ${target} ORDER BY id LIMIT ? OFFSET ?`, params: [PAGE_SIZE, offset] }, cfg, `D1 rows ${table} @${offset}`);
    all.push(...results(payload));
  }
  return all;
}
async function writeRows(table, rows, cfg) {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE).map(row => buildInsert(table, row));
    const payload = await d1({ batch }, cfg, `D1 sync ${table} ${i + 1}-${i + batch.length}`);
    if (!Array.isArray(payload.result) || payload.result.length !== batch.length || payload.result.some(item => item.success !== true)) {
      throw new Error(`D1 batch failed for ${table} at offset ${i}`);
    }
    console.log(`  wrote batch ${Math.floor(i / BATCH_SIZE) + 1} for ${table} (${Math.min(i + batch.length, rows.length)}/${rows.length})`);
  }
}
async function countAndSplit(table, cfg) {
  const sql = table === "knowledge_sources"
    ? 'SELECT status, COUNT(*) AS count FROM "legacy_knowledge_sources" GROUP BY status ORDER BY status'
    : `SELECT COUNT(*) AS count FROM ${quoteId("legacy_" + table)}`;
  return results(await d1({ sql }, cfg, `D1 final count ${table}`));
}
async function main() {
  const cfg = config();
  const apply = process.argv.includes("--confirm-write");
  console.log(`Mode: ${apply ? "APPLY" : "DRY_RUN"}; D1 database: ${cfg.databaseId}`);
  console.log("Source auth: short-lived GitHub Actions OIDC; no Supabase writes.");
  const reports = [];
  const sourceStatusCounts = new Map();
  const sourceTotals = new Map();
  for (const table of TABLES) {
    console.log(`\nChecking ${table} ...`);
    const source = await fetchAllSource(table);
    const targetRows = await fetchAllD1(table, cfg);
    const targetById = new Map(targetRows.map(row => [String(row.id), row]));
    sourceTotals.set(table, source.total);
    if (table === "knowledge_sources") {
      const split = {};
      for (const row of source.rows) split[String(row.status ?? "null")] = (split[String(row.status ?? "null")] ?? 0) + 1;
      sourceStatusCounts.set(table, split);
    }
    let newRows = 0, changedRows = 0, unchangedRows = 0;
    const changedRowsDetail = [];
    const changedColumnCounts = {};
    for (const row of source.rows) {
      const old = targetById.get(String(row.id));
      if (!old) newRows++;
      else {
        const columns = changedColumns(row, old);
        if (columns.length) {
          changedRows++;
          changedRowsDetail.push({ id: String(row.id), columns });
          for (const column of columns) changedColumnCounts[column] = (changedColumnCounts[column] ?? 0) + 1;
        } else unchangedRows++;
      }
    }
    const d1StatusSplit = table === "knowledge_sources"
      ? targetRows.reduce((split, row) => {
          const status = String(row.status ?? "null");
          split[status] = (split[status] ?? 0) + 1;
          return split;
        }, {})
      : undefined;
    const report = {
      table,
      source_total: source.total,
      d1_total: targetRows.length,
      new_rows: newRows,
      changed_rows: changedRows,
      changed_columns: changedColumnCounts,
      changed_rows_detail: changedRowsDetail,
      unchanged_rows: unchangedRows,
      ...(table === "knowledge_sources" ? {
        source_status_split: sourceStatusCounts.get(table),
        d1_status_split: d1StatusSplit,
      } : {}),
      mode: apply ? "apply" : "dry-run",
    };
    reports.push(report);
    console.log(JSON.stringify(report));
    if (apply) await writeRows(table, source.rows, cfg);
  }
  console.log("\nFinal D1 counts:");
  let finalMismatch = false;
  for (const table of TABLES) {
    const rows = await countAndSplit(table, cfg);
    if (table === "knowledge_sources") {
      const split = Object.fromEntries(rows.map(row => [row.status, Number(row.count)]));
      const total = rows.reduce((sum, row) => sum + Number(row.count), 0);
      const expected = sourceStatusCounts.get(table) ?? {};
      const sourceTotal = sourceTotals.get(table) ?? 0;
      const statusMatch = Object.keys({ ...split, ...expected }).every(status => (split[status] ?? 0) === (expected[status] ?? 0));
      const matches = total === sourceTotal && statusMatch;
      if (!matches) finalMismatch = true;
      console.log(JSON.stringify({ table, total, active: split.active ?? 0, pending_review: split.pending_review ?? 0, statuses: split, source_total: sourceTotal, source_statuses: expected, match: matches }));
    } else {
      const count = Number(rows[0]?.count ?? 0);
      const sourceTotal = sourceTotals.get(table) ?? 0;
      const matches = count === sourceTotal;
      if (!matches) finalMismatch = true;
      console.log(JSON.stringify({ table, count, source_total: sourceTotal, match: matches }));
    }
  }
  if (!apply) console.log("\nDRY RUN ONLY: no D1 statements were written; no source rows were modified.");
  else {
    console.log("\nSync finished. No DELETE statements were issued; knowledge_chunks used INSERT OR IGNORE.");
    if (finalMismatch) { console.error("Final D1 counts/statuses do not yet match the Supabase source."); process.exitCode = 1; }
  }
  console.log("\nDIFF_SUMMARY " + JSON.stringify(reports));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(`Knowledge sync aborted: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
}
export { buildInsert, equivalent, changed, changedColumns };
