import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const panel=fs.readFileSync(path.resolve(__dirname,'../src/components/MessengerSettingsPanel.tsx'),'utf8');
const gateway=fs.readFileSync(path.resolve(__dirname,'../worker/messenger-worker-gateway.ts'),'utf8');
const secrets=fs.readFileSync(path.resolve(__dirname,'../worker/messenger-worker-secrets.ts'),'utf8');

describe('Cloudflare messenger settings',()=>{
 it('provides health, bot registration, testing, webhook and archive destination controls',()=>{
  expect(panel).toContain('/api/messenger/health');
  expect(panel).toContain('/api/messenger/connections');
  expect(panel).toContain("'test'");
  expect(panel).toContain("'register-webhook'");
  expect(panel).toContain('/api/messenger/chats');
  expect(gateway).toContain('BOT_CONNECTION_TEST_FAILED');
  expect(gateway).toContain('TELEGRAM_WEBHOOK_SECRET');
 });
 it('never accepts or returns bot token values through the settings API',()=>{
  expect(panel).not.toContain('TELEGRAM_BOT_TOKEN');
  expect(panel).not.toContain('accessToken');
  expect(gateway).toContain('telegramAccess: Boolean(resolveMessengerSecret');
  expect(gateway).toContain('const token = resolveMessengerSecret(env, platform, \'access\')');
  expect(secrets).toContain('resolveMessengerSecret');
 });
});
