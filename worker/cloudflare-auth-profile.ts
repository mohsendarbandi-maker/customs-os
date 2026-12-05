export interface CloudflareAuthProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id: string | null;
  full_name: string;
  phone: string | null;
  directory: Array<{
    id: string;
    full_name: string | null;
    phone: string | null;
    role: string;
    client_id: string | null;
  }>;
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

function readBearerToken(request: Request): string | null {
  const value = request.headers.get('authorization') || '';
  const match = /^Bearer\s+([^\s]+)$/i.exec(value);
  return match?.[1] ?? null;
}

function profileFromRow(row: SupabaseProfileRow): CloudflareAuthProfile {
  return {
    id: row.id,
    organization_id: row.organization_id,
    role: row.role,
    is_active: Boolean(row.is_active),
    client_id: row.client_id ?? null,
    full_name: row.full_name || '',
    phone: row.phone ?? null,
    directory: [],
  };
}

/**
 * Supabase remains the identity authority while chat storage moves to D1.
 * The JWT is verified by Auth, then the active organization profile and user
 * directory are loaded under that same user's RLS context. No D1-local or
 * staging identity is trusted for authorization.
 */
export async function resolveCloudflareAuthProfile(
  request: Request,
  supabaseUrl: string,
  publishableKey?: string,
): Promise<CloudflareAuthProfile | null> {
  const token = readBearerToken(request);
  if (!token || !publishableKey || !supabaseUrl) return null;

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
    if (!user?.id) return null;

    const profileUrl = new URL('/rest/v1/profiles', supabaseUrl);
    profileUrl.searchParams.set('id', 'eq.' + user.id);
    profileUrl.searchParams.set('select', 'id,organization_id,role,is_active,client_id,full_name,phone');
    profileUrl.searchParams.set('limit', '1');
    const profileResponse = await fetch(profileUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });
    if (!profileResponse.ok) return null;
    const profileRows = await profileResponse.json() as SupabaseProfileRow[];
    const profile = Array.isArray(profileRows) ? profileRows[0] : null;
    if (!profile?.id || !profile.organization_id || !profile.role || !profile.is_active) return null;

    const directoryUrl = new URL('/rest/v1/profiles', supabaseUrl);
    directoryUrl.searchParams.set('organization_id', 'eq.' + profile.organization_id);
    directoryUrl.searchParams.set('is_active', 'eq.true');
    directoryUrl.searchParams.set('select', 'id,organization_id,role,is_active,client_id,full_name,phone');
    directoryUrl.searchParams.set('order', 'full_name.asc');
    directoryUrl.searchParams.set('limit', '250');
    const directoryResponse = await fetch(directoryUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });

    let directory: SupabaseProfileRow[] = [profile];
    if (directoryResponse.ok) {
      const rows = await directoryResponse.json() as SupabaseProfileRow[];
      if (Array.isArray(rows)) {
        directory = rows.filter((row) =>
          Boolean(row.id) &&
          row.organization_id === profile.organization_id &&
          row.is_active &&
          Boolean(row.role) &&
          ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'].includes(row.role),
        );
      }
    }

    const result = profileFromRow(profile);
    result.directory = directory.map((row) => ({
      id: row.id,
      full_name: row.full_name ?? null,
      phone: row.phone ?? null,
      role: row.role,
      client_id: row.client_id ?? null,
    }));
    if (!result.directory.some((row) => row.id === result.id)) {
      result.directory.unshift({
        id: result.id,
        full_name: result.full_name,
        phone: result.phone,
        role: result.role,
        client_id: result.client_id,
      });
    }
    return result;
  } catch {
    return null;
  }
}
