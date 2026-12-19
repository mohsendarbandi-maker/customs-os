import { describe, expect, it } from 'vitest';
import {
  handleRemindersApi,
  type RemindersD1Database,
  type RemindersD1Profile,
  type RemindersD1Statement,
} from './reminders-api';

type Device = {
  id: string;
  organization_id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  platform: string | null;
  created_at: string;
  last_seen_at: string | null;
  last_success_at: string | null;
  failure_count: number;
  is_active: number;
};

const profile: RemindersD1Profile = {
  id: 'user-owner-1',
  organization_id: 'org-primary',
  role: 'owner',
  is_active: true,
  client_id: null,
};
const endpoint = 'https://fcm.googleapis.com/fcm/send/subscription-1';
const makeDevice = (overrides: Partial<Device> = {}): Device => ({
  id: 'device-1',
  organization_id: profile.organization_id,
  user_id: profile.id,
  endpoint,
  p256dh: 'public-key-value',
  auth: 'auth-key-value',
  user_agent: 'Customs OS test',
  platform: 'desktop',
  created_at: '2026-12-19T10:00:00.000Z',
  last_seen_at: '2026-12-19T10:00:00.000Z',
  last_success_at: null,
  failure_count: 0,
  is_active: 1,
  ...overrides,
});

class PushSubscriptionsD1Mock implements RemindersD1Database {
  devices: Device[];
  preferences = new Set<string>();

  constructor(devices: Device[] = []) {
    this.devices = devices.map(row => ({ ...row }));
  }

  prepare(sql: string): RemindersD1Statement {
    let values: unknown[] = [];
    const statement = {
      bind: (...next: unknown[]) => {
        values = next;
        return statement;
      },
      first: async <T = Record<string, unknown>>() => {
        if (sql.includes('SELECT id,user_id,organization_id FROM push_subscriptions WHERE endpoint')) {
          const row = this.devices.find(item => item.endpoint === values[0]);
          return (row ? {
            id: row.id,
            user_id: row.user_id,
            organization_id: row.organization_id,
          } : null) as T | null;
        }
        if (sql.includes('SELECT id,endpoint,user_agent,platform,created_at,last_seen_at,last_success_at,is_active,failure_count FROM push_subscriptions WHERE endpoint=?')) {
          const [deviceEndpoint, organizationId, userId] = values as string[];
          const row = this.devices.find(item =>
            item.endpoint === deviceEndpoint &&
            item.organization_id === organizationId &&
            item.user_id === userId,
          );
          if (!row) return null;
          const { p256dh: _p256dh, auth: _auth, ...safe } = row;
          return safe as T;
        }
        if (sql.includes('SELECT COUNT(*) AS n FROM push_subscriptions')) {
          const [userId, organizationId, cutoff] = values as string[];
          return {
            n: this.devices.filter(item =>
              item.user_id === userId &&
              item.organization_id === organizationId &&
              item.created_at >= cutoff,
            ).length,
          } as T;
        }
        if (sql.includes('FROM push_subscriptions WHERE endpoint=? AND organization_id=? AND user_id=?')) {
          const [deviceEndpoint, organizationId, userId] = values as string[];
          const row = this.devices.find(item =>
            item.endpoint === deviceEndpoint &&
            item.organization_id === organizationId &&
            item.user_id === userId,
          );
          return (row ? { id: row.id } : null) as T | null;
        }
        if (sql.includes('FROM push_subscriptions WHERE endpoint=? AND organization_id=? AND user_id=?')) {
          return null as T | null;
        }
        return null as T | null;
      },
      all: async <T = Record<string, unknown>>() => {
        if (sql.includes('FROM push_subscriptions WHERE organization_id=? AND user_id=?')) {
          const [organizationId, userId] = values as string[];
          const rows = this.devices
            .filter(item => item.organization_id === organizationId && item.user_id === userId)
            .sort((a, b) => String(b.last_seen_at).localeCompare(String(a.last_seen_at)))
            .map(({ p256dh: _p256dh, auth: _auth, ...safe }) => safe);
          return { results: rows as T[] };
        }
        return { results: [] as T[] };
      },
      run: async () => {
        if (sql.includes('INSERT INTO push_subscriptions(')) {
          const [
            id, organizationId, userId, deviceEndpoint, p256dh, auth,
            userAgent, platform, createdAt, lastSeenAt,
          ] = values as [string, string, string, string, string, string, string | null, string, string, string];
          const existing = this.devices.find(item => item.endpoint === deviceEndpoint);
          if (existing) {
            if (existing.user_id !== userId || existing.organization_id !== organizationId) {
              return { meta: { changes: 0 } };
            }
            Object.assign(existing, {
              organization_id: organizationId,
              user_id: userId,
              p256dh,
              auth,
              user_agent: userAgent,
              platform,
              last_seen_at: lastSeenAt,
              failure_count: 0,
              is_active: 1,
            });
            return { meta: { changes: 1 } };
          }
          this.devices.push({
            id,
            organization_id: organizationId,
            user_id: userId,
            endpoint: deviceEndpoint,
            p256dh,
            auth,
            user_agent: userAgent,
            platform,
            created_at: createdAt,
            last_seen_at: lastSeenAt,
            last_success_at: null,
            failure_count: 0,
            is_active: 1,
          });
          return { meta: { changes: 1 } };
        }
        if (sql.includes('INSERT OR IGNORE INTO notification_preferences')) {
          this.preferences.add(String(values[0]));
          return { meta: { changes: 1 } };
        }
        if (sql.includes('UPDATE push_subscriptions SET is_active=0')) {
          const [lastSeen, deviceEndpoint, organizationId, userId] = values as string[];
          const row = this.devices.find(item =>
            item.endpoint === deviceEndpoint &&
            item.organization_id === organizationId &&
            item.user_id === userId &&
            item.is_active !== 0,
          );
          if (!row) return { meta: { changes: 0 } };
          row.is_active = 0;
          row.last_seen_at = lastSeen;
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
    };
    return statement as unknown as RemindersD1Statement;
  }

  async batch(): Promise<unknown[]> {
    return [];
  }
}

const request = (
  method: string,
  body?: Record<string, unknown>,
  query = '',
  origin = 'https://customs.example',
) => new Request('https://customs.example/api/reminders/push-subscriptions' + query, {
  method,
  headers: {
    origin,
    'sec-fetch-site': 'same-origin',
    ...(body ? { 'content-type': 'application/json' } : {}),
  },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

const subscribeBody = (overrides: Record<string, unknown> = {}) => ({
  endpoint,
  p256dh: 'new-public-key',
  auth: 'new-auth-secret',
  user_agent: 'iPhone Safari',
  platform: 'ios',
  ...overrides,
});

async function invoke(db: PushSubscriptionsD1Mock, req: Request, asProfile = profile) {
  return handleRemindersApi(req, db, new URL(req.url), asProfile);
}

describe('D1 Push subscription API', () => {
  it('lists only the current user devices and never returns push encryption keys', async () => {
    const db = new PushSubscriptionsD1Mock([
      makeDevice(),
      makeDevice({ id: 'other-user-device', user_id: 'user-other', endpoint: 'https://fcm.googleapis.com/fcm/send/other' }),
      makeDevice({ id: 'other-org-device', organization_id: 'org-other', endpoint: 'https://fcm.googleapis.com/fcm/send/org-other' }),
    ]);
    const response = await invoke(db, request('GET'));
    const payload = await response.json() as { devices: Array<Record<string, unknown>> };

    expect(response.status).toBe(200);
    expect(payload.devices).toHaveLength(1);
    expect(payload.devices[0]).toMatchObject({ id: 'device-1', endpoint, is_active: true });
    expect(payload.devices[0]).not.toHaveProperty('p256dh');
    expect(payload.devices[0]).not.toHaveProperty('auth');
  });

  it('registers a supported HTTPS provider endpoint and creates the preference row without opting in', async () => {
    const db = new PushSubscriptionsD1Mock();
    const response = await invoke(db, request('POST', subscribeBody()));
    const payload = await response.json() as { device: Record<string, unknown> };

    expect(response.status).toBe(201);
    expect(db.devices).toHaveLength(1);
    expect(db.devices[0]).toMatchObject({
      organization_id: profile.organization_id,
      user_id: profile.id,
      endpoint,
      p256dh: 'new-public-key',
      auth: 'new-auth-secret',
      user_agent: 'iPhone Safari',
      platform: 'ios',
      is_active: 1,
    });
    expect(db.preferences.has(profile.id)).toBe(true);
    expect(payload.device).not.toHaveProperty('p256dh');
    expect(payload.device).not.toHaveProperty('auth');
  });

  it('preserves the existing device ID when the same user refreshes an endpoint', async () => {
    const db = new PushSubscriptionsD1Mock([makeDevice({ failure_count: 5 })]);
    const response = await invoke(db, request('POST', subscribeBody({ p256dh: 'rotated-key' })));
    const payload = await response.json() as { device: Record<string, unknown> };

    expect(response.status).toBe(200);
    expect(db.devices).toHaveLength(1);
    expect(db.devices[0].id).toBe('device-1');
    expect(db.devices[0].p256dh).toBe('rotated-key');
    expect(db.devices[0].failure_count).toBe(0);
    expect(db.devices[0].is_active).toBe(1);
    expect(payload.device.id).toBe('device-1');
  });

  it('rejects missing encryption keys and non-HTTPS or unapproved provider endpoints', async () => {
    const db = new PushSubscriptionsD1Mock();
    const missingKey = await invoke(db, request('POST', subscribeBody({ p256dh: '' })));
    const wrongScheme = await invoke(db, request('POST', subscribeBody({ endpoint: 'http://fcm.googleapis.com/fcm/send/nope' })));
    const wrongHost = await invoke(db, request('POST', subscribeBody({ endpoint: 'https://attacker.example/push' })));

    expect(missingKey.status).toBe(422);
    expect(wrongScheme.status).toBe(422);
    expect(wrongHost.status).toBe(422);
    expect(db.devices).toHaveLength(0);
  });

  it('rejects attempts to claim an endpoint already owned by another user', async () => {
    const db = new PushSubscriptionsD1Mock([makeDevice({ user_id: 'user-other' })]);
    const response = await invoke(db, request('POST', subscribeBody()));
    expect(response.status).toBe(409);
    expect(db.devices[0].user_id).toBe('user-other');
    expect(db.devices[0].p256dh).toBe('public-key-value');
  });

  it('limits new endpoint registrations to 20 per user per hour but permits refresh of an existing device', async () => {
    const devices = Array.from({ length: 20 }, (_, i) =>
      makeDevice({
        id: 'device-' + i,
        endpoint: 'https://fcm.googleapis.com/fcm/send/' + i,
        created_at: new Date().toISOString(),
      }),
    );
    const db = new PushSubscriptionsD1Mock(devices);
    const limited = await invoke(db, request('POST', subscribeBody({ endpoint: 'https://fcm.googleapis.com/fcm/send/new-device' })));
    const refreshed = await invoke(db, request('POST', subscribeBody({ endpoint: devices[0].endpoint })));

    expect(limited.status).toBe(429);
    expect(refreshed.status).toBe(200);
    expect(db.devices).toHaveLength(20);
    expect(db.devices[0].id).toBe('device-0');
  });

  it('soft-deactivates only a device owned by the current organization and user', async () => {
    const db = new PushSubscriptionsD1Mock([
      makeDevice(),
      makeDevice({ id: 'not-mine', user_id: 'user-other', endpoint: 'https://fcm.googleapis.com/fcm/send/not-mine' }),
    ]);
    const response = await invoke(db, request('DELETE', undefined, '?endpoint=' + encodeURIComponent(endpoint)));
    const payload = await response.json() as { disabled: boolean };

    expect(response.status).toBe(200);
    expect(payload.disabled).toBe(true);
    expect(db.devices).toHaveLength(2);
    expect(db.devices.find(item => item.id === 'device-1')?.is_active).toBe(0);
    expect(db.devices.find(item => item.id === 'not-mine')?.is_active).toBe(1);
  });

  it('rejects cross-origin calls and client-role registrations before touching device data', async () => {
    const db = new PushSubscriptionsD1Mock();
    const crossOrigin = await invoke(db, request('POST', subscribeBody(), '', 'https://attacker.example'));
    const clientProfile = { ...profile, role: 'client' };
    const client = await invoke(db, request('POST', subscribeBody()), clientProfile);

    expect(crossOrigin.status).toBe(403);
    expect(client.status).toBe(403);
    expect(db.devices).toHaveLength(0);
  });
});
