import { invokeEdgeFunction } from './edgeFunction';

type OwnerConsoleArgs = { body: Record<string, unknown> };

export async function invokeOwnerConsole<T = unknown>({ body }: OwnerConsoleArgs) {
  return invokeEdgeFunction<T>('owner-console', { body });
}
