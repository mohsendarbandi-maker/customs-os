export type MessengerPlatform = 'telegram' | 'bale';
export interface MessengerWorkerEnv {
  MESSENGER_PORT_ENABLED?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  BALE_BOT_TOKEN?: string;
  BALE_WEBHOOK_SECRET?: string;
  [key: string]: unknown;
}
const secretSuffix = (connectionId: string) => connectionId.replace(/-/g, '_').toUpperCase();

export function resolveMessengerSecret(
  env: MessengerWorkerEnv,
  platform: MessengerPlatform,
  connectionId: string,
  kind: 'access' | 'webhook',
  configuredName?: string,
): string | null {
  const suffix = secretSuffix(connectionId);
  const generatedName = 'MESSENGER_' + platform.toUpperCase() + '_' + (kind === 'access' ? 'ACCESS_' : 'WEBHOOK_') + suffix;
  const fallbackName = platform === 'telegram'
    ? (kind === 'access' ? 'TELEGRAM_BOT_TOKEN' : 'TELEGRAM_WEBHOOK_SECRET')
    : (kind === 'access' ? 'BALE_BOT_TOKEN' : 'BALE_WEBHOOK_SECRET');
  const expectedPrefix = 'MESSENGER_' + platform.toUpperCase() + '_' + (kind === 'access' ? 'ACCESS_' : 'WEBHOOK_');
  const configuredBinding = configuredName && configuredName.startsWith(expectedPrefix) && /^[A-Z0-9_]+$/.test(configuredName)
    ? configuredName
    : undefined;
  const candidates = [configuredBinding, generatedName, fallbackName].filter((name): name is string => Boolean(name));
  for (const name of candidates) {
    const value = Reflect.get(env, name);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

export function messengerBotBase(platform: MessengerPlatform, token: string): string {
  return platform === 'telegram'
    ? 'https://api.telegram.org/bot' + token + '/'
    : 'https://tapi.bale.ai/bot' + token + '/';
}

export async function messengerProvider(
  token: string,
  platform: MessengerPlatform,
  method: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch(messengerBotBase(platform, token) + method, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !data || data.ok === false || data.error) {
    throw new Error(platform.toUpperCase() + '_API_' + response.status);
  }
  return data;
}

export function messengerFileBase(platform: MessengerPlatform, token: string): string {
  return platform === 'telegram'
    ? 'https://api.telegram.org/file/bot' + token + '/'
    : 'https://tapi.bale.ai/file/bot' + token + '/';
}
