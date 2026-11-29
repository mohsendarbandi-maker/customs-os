#!/usr/bin/env node
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const parametersPath = fileURLToPath(
  new URL('../worker/auth-password-parameters.json', import.meta.url),
);
const parameters = JSON.parse(readFileSync(parametersPath, 'utf8'));
const ADMIN_EMAIL = 'admin@darbandicommercial.ir';

function readArgument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : '';
}

function sqlString(value) {
  return "'" + String(value).replaceAll("'", "''") + "'";
}

async function readPasswordFromStdin() {
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  }

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let password = '';
    let finished = false;

    const finish = (error) => {
      if (finished) return;
      finished = true;
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write('\n');
      if (error) reject(error);
      else resolve(password);
    };

    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === '\u0003') {
          finish(new Error('Password input cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          finish();
          return;
        }
        if (character === '\u0008' || character === '\u007f') {
          password = password.slice(0, -1);
          continue;
        }
        password += character;
      }
    };

    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', onData);
    process.stderr.write('Admin password (hidden): ');
  });
}

async function main() {
  const userId = readArgument('--user-id');
  if (!userId || process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stderr.write(
      'Usage: node scripts/generate-admin-verifier.mjs --user-id <profiles.id> < admin-password.txt\n' +
      'Or run interactively and type the password at the hidden stdin prompt.\n',
    );
    process.exitCode = 2;
    return;
  }

  const password = await readPasswordFromStdin();
  if (password.length < 12 || password.length > 256) {
    throw new Error('Password must contain between 12 and 256 characters.');
  }

  const salt = randomBytes(parameters.saltBytes);
  const hash = pbkdf2Sync(
    password,
    salt,
    parameters.iterations,
    parameters.derivedKeyBytes,
    'sha256',
  );
  const verifier = [
    'pbkdf2-sha256',
    String(parameters.iterations),
    salt.toString('hex'),
    hash.toString('hex'),
  ].join('$');

  const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  const sql =
    'INSERT INTO customs_admin_credentials (email, user_id, verifier, created_at, updated_at)\n' +
    'VALUES (' + [
      sqlString(ADMIN_EMAIL),
      sqlString(userId),
      sqlString(verifier),
      now,
      now,
    ].join(', ') + ')\n' +
    'ON CONFLICT(email) DO UPDATE SET\n' +
    '  user_id = excluded.user_id,\n' +
    '  verifier = excluded.verifier,\n' +
    '  updated_at = ' + now + ';\n';

  // Standard output intentionally contains only the SQL statement.
  // Never log, echo, persist, or transmit the supplied password.
  process.stdout.write(sql);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'Verifier generation failed.';
  process.stderr.write(message + '\n');
  process.exitCode = 1;
});
