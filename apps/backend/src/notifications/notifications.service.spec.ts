import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SituationMailError } from '../brevo/brevo.service';
import { notificationOptions } from './notifications.module';
import { NotificationsService, enabled } from './notifications.service';
import { transition } from './transition';

const clear = {
  AEP: 'pas_restriction',
  SUP: 'pas_restriction',
  SOU: 'pas_restriction',
  zones: [],
};
const initial = { AEP: 'alerte', SUP: 'crise', SOU: 'vigilance' };
const prod = {
  NODE_ENV: 'prod',
  EMAIL_NOTIFICATIONS_ENABLED: '1',
  BREVO_API_KEY: 'fake',
};
const id = 'fc4342ba-b580-4d00-9f8f-49997e0f5641';
const subscription = {
  id: 14,
  version: '5',
  situation: initial,
  typesEau: ['SUP', 'AEP'],
  commune: '37001',
  lon: null,
  lat: null,
};

describe('alert transitions', () => {
  it('initializes unknown levels silently and only flags known changes on subscribed types', () => {
    expect(transition(null, ['AEP'], clear)).toMatchObject({
      initialize: true,
      changed: [],
    });
    expect(transition({}, ['AEP'], clear)).toMatchObject({
      initialize: true,
      changed: [],
    });
    expect(
      transition({ SUP: 'vigilance' }, ['AEP', 'SUP'], clear),
    ).toMatchObject({ initialize: true, changed: ['SUP'] });
    expect(
      transition(initial, ['SOU'], { ...clear, SOU: 'vigilance' }),
    ).toMatchObject({ initialize: false, changed: [] });
    expect(
      transition(initial, ['AEP', 'SUP'], {
        ...clear,
        SUP: 'crise',
        AEP: 'alerte_renforcee',
      }),
    ).toMatchObject({ changed: ['AEP'] });
  });
  it('preserves unconfirmed levels and permits a confirmed lift on another type', () => {
    const partial = { ...clear, SOU: 'indisponible' };
    expect(transition(initial, ['SOU', 'AEP'], partial)).toMatchObject({
      unavailable: true,
      changed: ['AEP'],
      target: {
        SOU: 'vigilance',
        SUP: 'pas_restriction',
        AEP: 'pas_restriction',
      },
    });
    expect(transition(null, ['SOU'], partial)).toMatchObject({
      unavailable: true,
      initialize: false,
      changed: [],
    });
    expect(
      transition(initial, ['SOU'], { ...clear, SOU: 'incorrect' }).changed,
    ).toEqual([]);
  });
  it('is disabled by default, outside prod and in redirection mode', () => {
    expect(enabled({})).toBe(false);
    expect(enabled({ ...prod, NODE_ENV: 'test' })).toBe(false);
    expect(
      enabled({
        ...prod,
        EMAIL_NOTIFICATIONS_DEV_RECIPIENT: 'test@example.com',
      }),
    ).toBe(false);
    expect(enabled({ ...prod, EMAIL_NOTIFICATIONS_ENABLED: '0' })).toBe(false);
    expect(enabled(prod)).toBe(true);
    expect(notificationOptions(new ConfigService(), true)).toMatchObject({
      logging: false,
      installExtensions: false,
      synchronize: false,
      migrationsRun: false,
      extra: {
        max: 3,
        options: expect.stringContaining('default_transaction_read_only=on'),
      },
    });
  });
});

describe('NotificationsService', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, ...prod, EMAIL_NOTIFICATIONS_DEV_RECIPIENT: '' };
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
  });
  afterEach(() => {
    process.env = env;
    jest.restoreAllMocks();
  });

  function setup(rows: any[] = [subscription]) {
    const query = jest.fn(async (sql: string, params: any[]) => {
      if (sql.includes('max(id)')) return [{ upper: rows.at(-1)?.id ?? null }];
      if (sql.includes('LEFT JOIN'))
        return rows.filter((r) => r.id > params[0]).slice(0, 1);
      if (sql.includes('INSERT INTO')) return [{ subscription_id: params[0] }];
      if (sql.includes('FOR UPDATE'))
        return [
          {
            email: 'test@example.com',
            profil: 'particulier',
            libelleLocalisation: 'test',
          },
        ];
      if (sql.includes('UPDATE abonnement')) return [[], 1];
      if (sql.includes('DELETE')) return [[], 1];
      throw new Error('unexpected query');
    });
    const runner = {
      query,
      manager: { transaction: jest.fn((fn) => fn({ query })) },
    };
    const cron = { withMailLock: jest.fn((fn) => fn(runner)) };
    const zones = {
      prepare: jest.fn(),
      assertCurrent: jest.fn(),
      resolve: jest.fn(() => clear),
      publicationId: id,
    };
    const sendSituationUpdate = jest
      .fn()
      .mockResolvedValue({ messageId: 'ok' });
    const sendMessage = jest.fn();
    const service = new NotificationsService(
      cron as any,
      zones as any,
      { sendSituationUpdate } as any,
      { sendMessage } as any,
    );
    const calls = (keyword: string) =>
      query.mock.calls.filter(([sql]) => sql.includes(keyword));
    return {
      service,
      query,
      zones,
      sendSituationUpdate,
      sendMessage,
      cron,
      calls,
    };
  }
  it('never sends, reserves, writes or reports a simulation, even for an active transition', async () => {
    const s = setup([
      subscription,
      { ...subscription, id: 15, situation: {} },
      { ...subscription, id: 16, pending: true },
    ]);
    process.env.NODE_ENV = 'test';
    await expect(s.service.run(true)).resolves.toMatchObject({
      read: 3,
      changes: 1,
      baseline: 1,
      pending: 1,
      accepted: 0,
    });
    expect(s.calls('LEFT JOIN').map(([, p]) => p)).toEqual([
      [0, 16, 1000],
      [14, 16, 1000],
      [15, 16, 1000],
    ]);
    expect(s.calls('SELECT')).toHaveLength(s.query.mock.calls.length);
    expect(s.sendSituationUpdate).not.toHaveBeenCalled();
    expect(s.sendMessage).not.toHaveBeenCalled();
    await expect(s.service.run(false)).rejects.toThrow();
  });
  it('prepares only after acquiring the lock and stops if the publication changes', async () => {
    const s = setup();
    s.cron.withMailLock.mockResolvedValueOnce(null);
    await expect(s.service.run(false)).resolves.toBeNull();
    expect(s.zones.prepare).not.toHaveBeenCalled();
    s.zones.assertCurrent
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('stale'));
    await expect(s.service.run(false)).rejects.toThrow('stale');
    expect(s.sendSituationUpdate).not.toHaveBeenCalled();
    expect(s.calls('UPDATE')).toHaveLength(0);
  });
  it.each([
    { lon: null, lat: null },
    { lon: '0', lat: '48' },
    { lon: 0, lat: 48 },
  ])('delivers one accepted lift for %p', async (coords) => {
    const s = setup([
      {
        ...subscription,
        ...coords,
        commune: coords.lon == null ? '37001' : null,
      },
    ]);
    s.sendMessage.mockRejectedValue(new Error('offline'));
    await expect(s.service.run(false)).resolves.toMatchObject({
      changes: 1,
      accepted: 1,
      levels: { pas_restriction: 2 },
    });
    expect(s.sendSituationUpdate).toHaveBeenCalledWith(
      'test@example.com',
      'pas_restriction',
      true,
      'pas_restriction',
      true,
      'pas_restriction',
      false,
      coords.lon == null ? '37001' : null,
      'test',
      'particulier',
      coords.lon == null ? undefined : coords,
      s.calls('INSERT')[0][1][2],
    );
    expect(s.calls('UPDATE abonnement')).toHaveLength(1);
    expect(s.calls('DELETE')).toHaveLength(1);
    expect(console.warn).toHaveBeenCalledWith(
      'NOTIFICATIONS_REPORT_UNAVAILABLE',
    );
    expect(JSON.stringify((console.log as jest.Mock).mock.calls)).not.toContain(
      'test@example.com',
    );
  });
  it('does not send if deleted or edited between paging and send', async () => {
    const s = setup();
    s.query
      .mockResolvedValueOnce([{ upper: 14 }] as any)
      .mockResolvedValueOnce([subscription] as any)
      .mockResolvedValueOnce([{}] as any)
      .mockResolvedValueOnce([]);
    await expect(s.service.run(false)).resolves.toMatchObject({
      concurrent: 1,
    });
    expect(s.sendSituationUpdate).not.toHaveBeenCalled();
    expect(s.calls('UPDATE abonnement')).toHaveLength(0);
    expect(s.calls('DELETE')).toHaveLength(1);
  });
  it('continues past unresolvable subscriptions, unknown delivery, rejection and missing history', async () => {
    const s = setup([
      subscription,
      { ...subscription, id: 15 },
      { ...subscription, id: 16 },
      { ...subscription, id: 17, situation: null },
      { ...subscription, id: 18 },
      { ...subscription, id: 19, pending: true },
    ]);
    s.zones.resolve.mockImplementationOnce(() => {
      throw new ConflictException('ambigu');
    });
    s.sendSituationUpdate
      .mockRejectedValueOnce(new SituationMailError('rejected', 400))
      .mockRejectedValueOnce(new SituationMailError('uncertain', 503));
    await expect(s.service.run(false)).resolves.toMatchObject({
      read: 6,
      unresolved: 1,
      rejected: 1,
      pending: 2,
      accepted: 1,
      baseline: 1,
    });
    expect(s.zones.prepare).toHaveBeenCalledTimes(1);
    expect(s.calls('INSERT')).toHaveLength(3);
    expect(s.calls('DELETE')).toHaveLength(2);
    expect(s.calls('UPDATE abonnement').map(([, p]) => p[1])).toEqual([17, 18]);
  });

  it('stops during a persistent outage instead of reserving every subscription', async () => {
    const s = setup(
      Array.from({ length: 8 }, (_, index) => ({
        ...subscription,
        id: index + 1,
      })),
    );
    s.sendSituationUpdate.mockRejectedValue(
      new SituationMailError('uncertain', 503),
    );
    await expect(s.service.run(false)).rejects.toThrow(
      'Échecs Brevo consécutifs',
    );
    expect(s.sendSituationUpdate).toHaveBeenCalledTimes(5);
    expect(s.calls('DELETE')).toHaveLength(0);
    expect(s.calls('UPDATE abonnement')).toHaveLength(0);
  });

  it('never falls back to commune-only for an address missing coordinates', async () => {
    const s = setup([{ ...subscription, address: true }]);
    await expect(s.service.run(false)).resolves.toMatchObject({
      unresolved: 1,
    });
    expect(s.sendSituationUpdate).not.toHaveBeenCalled();
    expect(s.zones.resolve).not.toHaveBeenCalled();
  });
});
