#!/usr/bin/env node
/**
 * Prevent new Supabase runtime dependencies in changed frontend/Worker source.
 * Existing callsites remain temporarily allowlisted by their count on the PR
 * base. This is a regression guard, not proof of zero production traffic.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_ROOTS = ['src/', 'worker/'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const IGNORED_SUFFIXES = ['.test.', '.spec.'];

export const SUPABASE_RUNTIME_PATTERNS = [
  { name: 'Supabase SDK import', regex: /from\s*['"]@supabase\/supabase-js['"]/g },
  { name: 'Supabase table queries', regex: /\b(?:supabase|baseClient)\s*\.\s*from\b/g },
  { name: 'Supabase RPC calls', regex: /\b(?:supabase|baseClient)\s*\.\s*rpc\b/g },
  { name: 'Supabase Realtime channels', regex: /\b(?:supabase|baseClient)\s*\.\s*channel\b/g },
  { name: 'Supabase Auth access', regex: /\b(?:supabase|baseClient)\s*\.\s*auth\b/g },
  { name: 'Supabase Edge Function calls', regex: /\b(?:supabase|baseClient)\s*\.\s*functions\b/g },
  { name: 'Supabase Storage calls', regex: /\b(?:supabase|baseClient)\s*\.\s*storage\b/g },
  { name: 'Supabase environment variables', regex: /\b(?:VITE_)?SUPABASE_(?:URL|ANON_KEY|SECRET_KEY)\b/g },
  { name: 'Supabase project URLs', regex: /https?:\/\/[a-z0-9-]+\.supabase\.co/gi },
];

export function isRuntimeSource(file) {
  if (!SOURCE_ROOTS.some(root => file.startsWith(root))) return false;
  if (!SOURCE_EXTENSIONS.has(path.extname(file))) return false;
  return !IGNORED_SUFFIXES.some(suffix => file.includes(suffix));
}

export function countMatches(source, regex) {
  return [...source.matchAll(new RegExp(regex.source, regex.flags))].length;
}

export function findRegressions(files, readBase, readHead) {
  const regressions = [];
  for (const file of files.filter(isRuntimeSource)) {
    const base = readBase(file) ?? '';
    const head = readHead(file) ?? '';
    for (const pattern of SUPABASE_RUNTIME_PATTERNS) {
      const before = countMatches(base, pattern.regex);
      const after = countMatches(head, pattern.regex);
      if (after > before) {
        regressions.push({ file, pattern: pattern.name, baseline: before, current: after, added: after - before });
      }
    }
  }
  return regressions;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function main() {
  const baseRef = process.env.GITHUB_BASE_REF;
  if (!baseRef || !/^[A-Za-z0-9._/-]+$/.test(baseRef)) {
    throw new Error('GITHUB_BASE_REF is missing or invalid; refusing to skip the Supabase regression check.');
  }
  const base = 'origin/' + baseRef;
  const files = git(['diff', '--name-only', '--diff-filter=ACMR', base + '...HEAD'])
    .split('\n').filter(Boolean);
  const regressions = findRegressions(
    files,
    file => {
      try { return git(['show', base + ':' + file]); } catch { return ''; }
    },
    file => fs.readFileSync(file, 'utf8'),
  );

  if (regressions.length) {
    process.stderr.write('New Supabase runtime references are not allowed in changed source files:\n');
    for (const item of regressions) {
      process.stderr.write('- ' + item.file + ': ' + item.pattern + ' (base ' + item.baseline + ', PR ' + item.current + ')\n');
    }
    process.stderr.write('Port the caller to Worker/D1 or document a narrowly reviewed exception before adding it.\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('No new Supabase runtime references in changed frontend/Worker source. Existing baseline callsites remain tracked separately.\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
