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
  source_user_id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id: string | null;
  full_name: string;
  phone: string | null;
  directory: Array<{ id: string; full_name: string | null; phone: string | null; role: string; client_id: string | null }>;
}

interface D1ProfileCredential {
  email: string;
  organization_id: string;
  role: string;
  is_active: number | boolean;
}

interface SupabaseUser {
  id: string;
  email?: string;
}

interface SupabaseProfileRow {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id: string | null;
  full_name: string | null;
  phone: string | null;
}

// Temporary identity bridge while the D1 admin account replaces the legacy
// Auth identity. The actual Supabase account remains the authority for all
// existing RLS-protected modules and supplies the canonical user id for chat.
const LEGACY_EMAIL_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'admin@darbandicommercial.ir': 'mrcrypto181@gmail.com',
});

function readBearerToken(request: Request): string | null {
  const value = request.headers.get('authorization') || '';
  const match = /^Bearer\s+([^\s]+)$/i.exec(value);
  return match?.[1] ?? null;
}

async function resolveSupabaseProfile(
  request: Request,
  supabaseUrl: string,
  publishableKey: string,
): Promise<SupabaseProfileRow | null> {
  const token = readBearerToken(request);
  if (!token || !publishableKey) return null;

  const headers = {
    Authorization: 'Bearer ' + token,
    apikey: publishableKey,
    Accept: 'application/json',
  };

  try {
    const userResponse = await fetch(new URL('/auth/v1/user', supabaseUrl), {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });
    if (!userResponse.ok) return null;
    const user = await userResponse.json() as SupabaseUser;
    if (!user?.id || !user.email) return null;

    const expectedEmail = LEGACY_EMAIL_ALIASES[user.email.toLowerCase()] ?? null;
    if (!expectedEmail) {
      // Only a configured identity bridge may use a D1-only cookie. Ordinary
      // Supabase users continue to use their existing authentication path.
      return null;
    }

    const profileUrl = new URL('/rest/v1/profiles', supabaseUrl);
    profileUrl.searchParams.set('id', 'eq.' + user.id);
    profileUrl.searchParams.set(
      'select',
      'id,organization_id,role,is_active,client_id,full_name,phone',
    );
    profileUrl.searchParams.set('limit', '1');
    const profileResponse = await fetch(profileUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });
    if (!profileResponse.ok) return null;
    const profiles = await profileResponse.json() as SupabaseProfileRow[];
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    if (
      !profile?.id ||
      !profile.organization_id ||
      !profile.role ||
      !profile.is_active ||
      user.email.toLowerCase() !== expectedEmail
    ) return null;

    return profile;
  } catch {
    return null;
  }
}

async function resolveSupabaseDirectory(
  request: Request,
  supabaseUrl: string,
  publishableKey: string,
  organizationId: string,
): Promise<Array<{ id: string; full_name: string | null; phone: string | null; role: string; client_id: string | null }>> {
  const token = readBearerToken(request);
  if (!token || !publishableKey) return [];
  const directoryUrl = new URL('/rest/v1/profiles', supabaseUrl);
  directoryUrl.searchParams.set('organization_id', 'eq.' + organizationId);
  directoryUrl.searchParams.set('is_active', 'eq.true');
  directoryUrl.searchParams.set('select', 'id,full_name,phone,role,client_id');
  directoryUrl.searchParams.set('order', 'full_name.asc');
  directoryUrl.searchParams.set('limit', '250');
  try {
    const response = await fetch(directoryUrl, {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        apikey: publishableKey,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return [];
    const rows = await response.json() as Array<{
      id: string;
      full_name: string | null;
      phone: string | null;
      role: string;
      client_id: string | null;
    }>;
    return Array.isArray(rows)
      ? rows.filter((row) =>
          Boolean(row.id) &&
          Boolean(row.role) &&
          ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'].includes(row.role))
      : [];
  } catch {
    return [];
  }
}

export async function resolveCloudflareAuthProfile(
  request: Request,
  database: CloudflareAppDatabase,
  supabaseUrl: string,
  publishableKey?: string,
): Promise<CloudflareAuthProfile | null> {
  const session = await resolveCloudflareAuthSession(request, database);
  if (!session) return null;

  const d1 = await database.prepare(
    'SELECT c.email,p.organization_id,p.role,p.is_active ' +
    'FROM customs_admin_credentials c JOIN profiles p ON p.id=c.user_id ' +
    'WHERE c.user_id=? LIMIT 1',
  ).bind(session.user_id).first<D1ProfileCredential>();

  if (
    !d1?.email ||
    !d1.organization_id ||
    !['owner', 'admin'].includes(d1.role) ||
    !(d1.is_active === true || d1.is_active === 1)
  ) return null;

  const legacyProfile = await resolveSupabaseProfile(request, supabaseUrl, publishableKey || '');
  if (
    !legacyProfile ||
    legacyProfile.organization_id !== d1.organization_id ||
    legacyProfile.role !== d1.role
  ) return null;

  const directory = await resolveSupabaseDirectory(
    request,
    supabaseUrl,
    publishableKey || '',
    legacyProfile.organization_id,
  );
  const currentUser = directory.find((user) => user.id === legacyProfile.id);
  if (!currentUser) return null;

  return {
    id: legacyProfile.id,
    source_user_id: session.user_id,
    organization_id: legacyProfile.organization_id,
    role: legacyProfile.role,
    is_active: legacyProfile.is_active,
    client_id: legacyProfile.client_id || null,
    full_name: legacyProfile.full_name || '',
    phone: legacyProfile.phone || null,
    directory,
  };
}
