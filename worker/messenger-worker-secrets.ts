export type MessengerPlatform = 'telegram' | 'bale';

export interface MessengerWorkerEnv {
  MESSENGER_PORT_ENABLED?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  BALE_BOT_TOKEN?: string;
  BALE_WEBHOOK_SECRET?: string;
  [key: string]: unknown;
}

/**
 * Resolve only fixed Worker secret bindings approved for the current
 * one-Telegram-bot / one-Bale-bot deployment. Never use D1 metadata to
 * derive a secret binding name and never read provider tokens from D1.
 */
export function resolveMessengerSecret(
  env: MessengerWorkerEnv,
  platform: MessengerPlatform,
  kind: 'access' | 'webhook',
): string | null {
  const bindingName = platform === 'telegram'
    ? (kind === 'access' ? 'TELEGRAM_BOT_TOKEN' : 'TELEGRAM_WEBHOOK_SECRET')
    : (kind === 'access' ? 'BALE_BOT_TOKEN' : 'BALE_WEBHOOK_SECRET');
  const value = Reflect.get(env, bindingName);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
