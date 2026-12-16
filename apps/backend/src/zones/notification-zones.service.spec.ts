import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Commune } from '@shared/entities/commune.entity';
import { ZonePublication } from '@shared/entities/zone_publication.entity';
import {
  buildZonePublicationAggregate,
  computeZonePublicationFingerprint,
} from '@shared/zone_publication_materialization';
import {
  NotificationZonesModule,
  NotificationZonesService,
} from './notification-zones.service';

jest.mock('flatbush', () => ({
  __esModule: true,
  default: class Flatbush {
    private indexes: number[] = [];
    add() {
      this.indexes.push(this.indexes.length);
    }
    finish() {}
    search() {
      return this.indexes;
    }
  },
}));

const publicationId = 'c0e0a07e-632a-4729-a93a-c31eae9d5a31';
const zone = {
  id: 101,
  type: 'SUP',
  departement: '75',
  ressourceInfluencee: false,
  niveauGravite: 'alerte',
};
const geom = JSON.stringify({
  type: 'Polygon',
  coordinates: [
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ],
  ],
});

function publication(zones = [zone]) {
  const aggregate = buildZonePublicationAggregate(zones, zones.length);
  const rows = zones.map((publicPayload) => ({
    sourceZoneId: publicPayload.id,
    departmentCode: publicPayload.departement,
    type: publicPayload.type,
    geometry: geom,
    publicPayload,
    communeCodes: ['75056'],
  }));
  const contentFingerprint = computeZonePublicationFingerprint({
    zones: rows,
    aggregate,
  });
  return rows.map((row) => ({
    ...row,
    geom,
    publicationId,
    publicationZoneId: String(row.sourceZoneId),
    contentFingerprint,
    revision: '48',
    sourceRevision: '42',
    status: 'active',
    sourceComputedAt: new Date(),
    aggregatePayload: aggregate,
    zoneCount: zones.length,
    departmentCount: Object.keys(aggregate.departments).length,
    communeLinkCount: zones.length,
  }));
}

const certified = (
  zoneType: string,
  status = 'available',
  revision = '42',
  departmentCode = '75',
) => ({
  departmentCode,
  zoneType,
  status,
  asOf: new Date(),
  availabilityPublicRevision: revision,
});

describe('NotificationZonesService', () => {
  let module: TestingModule;
  let reader: NotificationZonesService;
  let rows: ReturnType<typeof publication>;
  let active: {
    id: string;
    sourceRevision: string;
    contentFingerprint: string;
  } | null;
  let certifications: ReturnType<typeof certified>[];
  const find = jest.fn();
  const query = jest.fn();
  const env = process.env;
  beforeEach(async () => {
    process.env = {
      ...env,
      VIGIEAU_PROCESS_ROLE: 'notifications',
      PUBLIC_SOURCE_REVISION_ENABLED: 'true',
    };
    rows = publication();
    active = {
      id: publicationId,
      sourceRevision: '42',
      contentFingerprint: rows[0].contentFingerprint,
    };
    certifications = [
      certified('AEP', 'confirmed_none'),
      certified('SUP', 'available', '40'),
    ];
    find
      .mockReset()
      .mockResolvedValue([
        { code: '75056' },
        { code: '75001' },
        { code: '97101' },
        { code: '75002', disabled: true },
      ]);
    query.mockReset().mockImplementation(async (sql: string) => {
      if (sql.includes('FROM "zone_publication_state"'))
        return active ? [active] : [];
      if (sql.includes('FROM "zone_publication" publication')) return rows;
      if (sql.includes('FROM "zone_type_availability"')) return certifications;
      throw new Error('Unexpected SQL: ' + sql);
    });
    module = await Test.createTestingModule({
      imports: [NotificationZonesModule],
    })
      .overrideProvider(getRepositoryToken(Commune))
      .useValue({ find })
      .overrideProvider(getRepositoryToken(ZonePublication))
      .useValue({ query })
      .compile();
    await module.init();
    reader = module.get(NotificationZonesService);
  });

  afterEach(async () => {
    process.env = env;
    await module.close();
  });

  it('does no startup work, then awaits the active commune index and caches one verified publication and all certifications', async () => {
    expect(query).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    expect(() => reader.resolve({ commune: '75056' })).toThrow('non chargée');
    let ready: () => void;
    find.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          ready = () => resolve([{ code: '75056' }]);
        }),
    );
    const loading = reader.prepare();
    await new Promise((resolve) => setImmediate(resolve));
    expect(find).toHaveBeenCalledWith({
      select: { code: true, nom: true },
      order: { code: 'ASC' },
      where: { disabled: false },
    });
    expect(() => reader.publicationId).toThrow('non chargée');
    ready();
    await loading;
    expect(reader.publicationId).toEqual(publicationId);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('FROM "zone_publication" publication'),
      [publicationId, ['active']],
    );
    expect(query).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 5; i++) {
      expect(reader.resolve({ commune: '75101' })).toEqual({
        SUP: 'alerte',
        AEP: 'pas_restriction',
        SOU: 'indisponible',
        zones: [101],
      });
    }
    expect(query).toHaveBeenCalledTimes(4);
    expect(find).toHaveBeenCalledTimes(1);
    expect(query.mock.calls.every(([sql]) => /^\s*SELECT/i.test(sql))).toBe(
      true,
    );
    await reader.assertCurrent();
    expect(query).toHaveBeenCalledTimes(5);
    expect(query.mock.calls.at(-1)[0]).toContain(
      'publication."sourceRevision" = source."publicRevision"',
    );
    expect(query.mock.calls.at(-1)[0]).toContain('request."currentPending"');
    expect(query.mock.calls.at(-1)[0]).toContain('request."scheduledFor" <=');
  });

  it('requires a current certification per absent type on an active commune (including overseas)', async () => {
    certifications.push(
      certified('SOU', 'unavailable'),
      certified('AEP', 'confirmed_none', '43', '971'),
      certified('SUP', 'confirmed_none', '42', '971'),
    );
    await reader.prepare();
    expect(reader.resolve({ commune: '75001' })).toEqual({
      SUP: 'pas_restriction',
      AEP: 'pas_restriction',
      SOU: 'indisponible',
      zones: [],
    });
    expect(reader.resolve({ commune: '97101' })).toEqual({
      AEP: 'indisponible',
      SUP: 'pas_restriction',
      SOU: 'indisponible',
      zones: [],
    });
    for (const commune of [undefined, '99999', '75002']) {
      expect(() => reader.resolve({ commune })).toThrow('commune');
    }
  });

  it('resolves decimal coordinates including zero, independently of missing or invalid commune data', async () => {
    await reader.prepare();
    for (const input of [
      { lon: '0.0', lat: '0' },
      { lon: 0, lat: 0, commune: '99999' },
    ]) {
      expect(reader.resolve(input)).toEqual({
        SUP: 'alerte',
        AEP: 'pas_restriction',
        SOU: 'indisponible',
        zones: [101],
      });
    }
    expect(reader.resolve({ lon: '2', lat: '2' })).toEqual({
      SUP: 'indisponible',
      AEP: 'indisponible',
      SOU: 'indisponible',
      zones: [],
    });
    expect(
      reader.resolve({ lon: '2', lat: '2', commune: '75101' }),
    ).toMatchObject({ SUP: 'pas_restriction' });
    for (const lon of [undefined, '', '2x', NaN, 181, Infinity]) {
      expect(() => reader.resolve({ commune: '75056', lon, lat: 0 })).toThrow(
        'coordonnées',
      );
    }
  });

  it('keeps strict conflict handling for both lookups and never merges different departments', async () => {
    rows = publication([zone, { ...zone, id: 102 }]);
    active.contentFingerprint = rows[0].contentFingerprint;
    await reader.prepare();
    expect(() => reader.resolve({ commune: '75056' })).toThrow(
      'plusieurs zones',
    );
    expect(() => reader.resolve({ lon: 0, lat: 0 })).toThrow('chevauchent');
    rows = publication([
      zone,
      { ...zone, id: 102, type: 'AEP', departement: '77' },
    ]);
    active.contentFingerprint = rows[0].contentFingerprint;
    await reader.prepare();
    expect(() => reader.resolve({ lon: 0, lat: 0 })).toThrow('incompatibles');
  });

  it('keeps an explicit local alert without a certification and never interprets contradictory or missing levels as a lift', async () => {
    certifications = [];
    await reader.prepare();
    expect(reader.resolve({ commune: '75056' }).SUP).toBe('alerte');
    certifications = [certified('SUP', 'confirmed_none')];
    await reader.prepare();
    expect(reader.resolve({ commune: '75056' }).SUP).toBe('indisponible');
    rows = publication([{ ...zone, niveauGravite: null }]);
    active.contentFingerprint = rows[0].contentFingerprint;
    certifications = [certified('SUP')];
    await reader.prepare();
    expect(reader.resolve({ commune: '75056' }).SUP).toBe('indisponible');
  });

  it('stops on missing, stale or changed publication and never reuses a previous run after a bad reload', async () => {
    await reader.prepare();
    const previous = active;
    for (const changed of [
      null,
      { ...previous, id: 'changed' },
      { ...previous, sourceRevision: '43' },
      { ...previous, contentFingerprint: 'changed' },
    ]) {
      active = changed;
      await expect(reader.assertCurrent()).rejects.toThrow(
        'publication active',
      );
    }
    active = previous;
    rows[0].contentFingerprint = 'invalid';
    await expect(reader.prepare()).rejects.toThrow('empreinte');
    expect(() => reader.resolve({ commune: '75056' })).toThrow('non chargée');
    active = null;
    await expect(reader.prepare()).rejects.toThrow('publication active');
  });

  it('rejects a switch while loading', async () => {
    find.mockImplementationOnce(async () => {
      active = null;
      return [{ code: '75056' }];
    });
    await expect(reader.prepare()).rejects.toThrow('publication active');
    expect(() => reader.publicationId).toThrow('non chargée');
  });
});
