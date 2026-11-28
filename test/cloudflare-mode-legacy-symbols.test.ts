import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) ? [path] : [];
  });

describe('Cloudflare mode source migration', () => {
  it('contains no imports or references to the retired host-gate names', () => {
    const retiredNames = [
      ['isCloudflareStaging', 'Host'].join(''),
      ['isCloudflareRecovery', 'Host'].join(''),
    ];
    const roots = ['src', 'test', 'worker', 'scripts']
      .map((root) => join(process.cwd(), root))
      .filter(existsSync);
    const findings = roots.flatMap(sourceFiles).flatMap((path) => {
      const content = readFileSync(path, 'utf8');
      return retiredNames
        .filter((name) => content.includes(name))
        .map((name) => ({ path, name }));
    });
    expect(findings).toEqual([]);
  });
});
