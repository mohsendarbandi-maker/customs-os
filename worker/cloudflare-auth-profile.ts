import { resolveCloudflareAuthSession, type CloudflareAuthSessionDatabase } from './cloudflare-auth-session';

export interface CloudflareAppD1Statement {
  bind(...values: unknown[]): CloudflareAppD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface CloudflareAppDatabase extends CloudflareAuthSessionDatabase {
  prepare(sql: string): CloudflareAppD1Statement;
  batch(statements: CloudflareAppD1Statement[]): Promise<unknown[]>;
}

export interface CloudflareAuthProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id: string | null;
}

interface ProfileRow {
  id: string;
  organization_id: string;
  role: string;
  is_active: number | boolean;
  client_id: string | null;
}

export async function resolveCloudflareAuthProfile(
  request: Request,
  database: CloudflareAppDatabase,
): Promise<CloudflareAuthProfile | null> {
  const session = await resolveCloudflareAuthSession(request, database);
  if (!session) return null;

  const profile = await database.prepare(
    'SELECT id, organization_id, role, is_active, NULL AS client_id FROM profiles WHERE id = ? LIMIT 1',
  ).bind(session.user_id).first<ProfileRow>();

  if (!profile || !profile.id || !profile.organization_id || !profile.role) return null;
  return {
    id: profile.id,
    organization_id: profile.organization_id,
    role: profile.role,
    is_active: profile.is_active === true || profile.is_active === 1,
    client_id: profile.client_id || null,
  };
}
