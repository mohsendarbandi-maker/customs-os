#!/usr/bin/env node
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const parameterPath = new URL('../worker/auth-password-parameters.json', import.meta.url);
const parameters = JSON.parse(readFileSync(parameterPath, 'utf8'));
const iterations = Number(parameters.iterations);
const saltBytes = Number(parameters.saltBytes);
const derivedKeyBytes = Number(parameters.derivedKeyBytes);
const minVerifierIterations = Number(parameters.minVerifierIterations);
const maxVerifierIterations = Number(parameters.maxVerifierIterations);

function assertParameters() {
  if (!Number.isSafeInteger(iterations) || iterations < minVerifierIterations || iterations > maxVerifierIterations ||
      !Number.isSafeInteger(minVerifierIterations) || minVerifierIterations < 1 ||
      !Number.isSafeInteger(maxVerifierIterations) || maxVerifierIterations < minVerifierIterations ||
      !Number.isSafeInteger(saltBytes) || saltBytes < 16 || saltBytes > 64 ||
      !Number.isSafeInteger(derivedKeyBytes) || derivedKeyBytes < 32 || derivedKeyBytes > 64) {
    throw new Error('Unsupported auth password parameter file; no verifier was generated.');
  }
}

function readHiddenPassword() {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Run this command in an interactive terminal so the password can be entered without echo.');
  }

  return new Promise((resolve, reject) => {
    const input = process.stdin;
    let password = '';
    let finished = false;
    const cleanup = () => {
      input.removeListener('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stderr.write('\n');
    };
    const finish = (error) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (error) reject(error);
      else resolve(password);
    };
    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === '\u0003') return finish(new Error('Cancelled.'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') {
          if (password.length) {
            password = password.slice(0, -1);
            process.stderr.write('\b \b');
          }
          continue;
        }
        if (character >= ' ' && character !== '\u007f') {
          password += character;
          process.stderr.write('*');
        }
      }
    };
    process.stderr.write('Enter the new administrator password (input hidden): ');
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

async function main() {
  assertParameters();

  if (process.argv.includes('--check')) {
    process.stdout.write(JSON.stringify({
      algorithm: 'pbkdf2-sha256',
      iterations,
      minVerifierIterations,
      maxVerifierIterations,
      saltBytes,
      derivedKeyBytes,
      source: 'worker/auth-password-parameters.json',
      secretRead: false,
      verifierGenerated: false,
    }, null, 2) + '\n');
    return;
  }

  if (process.argv.length > 2) {
    throw new Error('No password may be supplied as an argument. Run without arguments and enter it at the hidden prompt.');
  }

  const password = await readHiddenPassword();
  if (password.length < 8 || password.length > 256) {
    throw new Error('Password length must be between 8 and 256 characters.');
  }

  const salt = randomBytes(saltBytes);
  const derived = pbkdf2Sync(password, salt, iterations, derivedKeyBytes, 'sha256');
  const verifier = [
    'pbkdf2-sha256',
    String(iterations),
    salt.toString('hex'),
    derived.toString('hex'),
  ].join('$');

  // The verifier is emitted only to this local terminal for the administrator's manual D1 update.
  process.stdout.write(verifier + '\n');
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : 'Verifier generation failed.') + '\n');
  process.exitCode = 1;
});
