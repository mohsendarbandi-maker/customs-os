#!/usr/bin/env node
/**
 * Static, read-only inventory of remaining Supabase runtime dependencies.
 *
 * This intentionally reports dependencies instead of failing the build: the
 * migration is incremental, and a hard failure would hide useful inventory.
 * It never reads process.env, prints credential values, or makes network calls.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_ROOTS = ['src', 'worker', 'supabase/functions'];
const CONFIG_FILES = ['package.json', 'wrangler.jsonc', 'wrangler.migration-staging.jsonc'];
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'staging-dist', '.git']);
const sourceFiles = [];

function walk(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) walk(path.join(directory, entry.name));
      continue;
    }
    const absolute = path.join(directory, entry.name);
    if (EXTENSIONS.has(path.extname(entry.name)) && !/\.test\.[^.]+$/.test(entry.name)) {
      sourceFiles.push(absolute);
    }
  }
}

for (const root of SCAN_ROOTS) walk(path.join(ROOT, root));
for (const relative of CONFIG_FILES) {
  const absolute = path.join(ROOT, relative);
  if (fs.existsSync(absolute)) sourceFiles.push(absolute);
}
const uniqueSourceFiles = [...new Set(sourceFiles)].sort();

const patterns = {
  supabaseMentions: /\bsupabase\b/gi,
  supabaseImports: /from\s*['"]@supabase\/supabase-js['"]/g,
  supabaseSdkPackage: /@supabase\/supabase-js/gi,
  supabaseEnvNames: /\b[A-Z][A-Z0-9_]*SUPABASE[A-Z0-9_]*\b/g,
  legacyV1Paths: /\/(?:auth|rest|storage|realtime|functions|graphql)\/v1(?:\/[^\s"'\x60?#]*)?/gi,
  tables: /\b(?:supabase|baseClient)\s*\.\s*from\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]/g,
  rpc: /\b(?:supabase|baseClient)\s*\.\s*rpc\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]/g,
  edgeFunctions: /\b(?:supabase|baseClient)\s*\.\s*functions\s*\.\s*invoke\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]/g,
  edgeFunctionWrappers: /\binvokeEdgeFunction(?:\s*<[^>]+>)?\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]/g,
  storageBuckets: /\b(?:supabase|baseClient)\s*\.\s*storage\s*\.\s*from\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]/g,
  realtimeChannels: /\b(?:supabase|baseClient)\s*\.\s*channel\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]/g,
  authMethods: /\b(?:supabase|baseClient)\s*\.\s*auth\s*\.\s*([A-Za-z_$][\w$]*)/g,
  supabaseHosts: /https?:\/\/[a-z0-9-]+\.supabase\.co/gi,
};

const results = Object.fromEntries(Object.keys(patterns).map((key) => [key, new Set()]));
const callsites = [];
const perFile = [];

for (const absolute of uniqueSourceFiles) {
  const content = fs.readFileSync(absolute, 'utf8');
  const relative = path.relative(ROOT, absolute).split(path.sep).join('/');
  const found = {};

  for (const [category, pattern] of Object.entries(patterns)) {
    pattern.lastIndex = 0;
    const values = new Set();
    for (const match of content.matchAll(pattern)) {
      const value = match[1] ?? match[0];
      values.add(value);
      results[category].add(value);
      const before = content.slice(0, match.index ?? 0);
      const line = before.split('\n').length;
      callsites.push({ file: relative, line, category, value });
    }
    if (values.size) found[category] = [...values].sort();
  }

  if (Object.keys(found).length) perFile.push({ file: relative, dependencies: found });
}

const summary = {
  generatedAt: new Date().toISOString(),
  mode: 'static-source-scan',
  networkAccess: false,
  environmentVariablesRead: false,
  credentialValuesPrinted: false,
  scannedRoots: SCAN_ROOTS,
  configFilesScanned: CONFIG_FILES.filter((relative) => fs.existsSync(path.join(ROOT, relative))),
  sourceFilesScanned: uniqueSourceFiles.length,
  categories: Object.fromEntries(
    Object.entries(results).map(([key, values]) => [key, [...values].sort()]),
  ),
  counts: Object.fromEntries(
    Object.entries(results).map(([key, values]) => [key, values.size]),
  ),
  callsiteCount: callsites.length,
  callsites,
  perFile,
  limitations: [
    'Only literal and syntactically recognizable call sites are found.',
    'Dynamically constructed table, RPC, bucket, channel, URL and alias names may not be detected.',
    'The scan excludes tests, generated output, dependencies, docs and historical SQL migrations.',
    'This report is not proof of deployed runtime traffic or data parity.',
    'No dependency is removed or modified by this scanner.',
  ],
};

process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
