import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadSandreGeometryReference } from './sandre-zone-geometry-reference';
import { createSandreZoneSnapshot } from './sandre-zone-sync';

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
const geometryHash = (value: unknown) => sha(JSON.stringify(value));
const ring = [
  [1, 1],
  [1, 2],
  [2, 1],
  [1, 1],
];
const oldGeometry = { type: 'MultiPolygon', coordinates: [[ring]] };
const newGeometry = { type: 'Polygon', coordinates: [ring] };
const row = {
  departmentCode: '01',
  codeSandre: '1428',
  gid: 1498,
  newGeometrySha256: geometryHash(newGeometry),
  oldGeometrySha256: geometryHash(oldGeometry),
  oldGeometry,
};
const properties = {
  CdDepartement: '01',
  CdZAS: 1428,
  gid: 1498,
  StZAS: 'Validé',
  TypeZAS: 'SUP',
  LbZAS: 'Test',
  DateMajZAS: '2026-02-01',
  NumCircAdminBassin: 1,
  RessInfluenceeZAS: 0,
};
const incoming = { type: 'Feature', properties, geometry: newGeometry };

describe('Sandre WFS geometry migration reference', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'sandre-geometry-reference-'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function archive(rows = [row], compressed?: Buffer): Promise<string> {
    const shard =
      compressed ??
      gzipSync(rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
    await writeFile(join(directory, '01.jsonl.gz'), shard);
    const manifest = JSON.stringify({
      version: 1,
      departments: {
        '01': {
          sha256: sha(shard),
          geometries: { [row.codeSandre]: row.newGeometrySha256 },
        },
      },
    });
    await writeFile(join(directory, 'manifest.json'), manifest);
    return sha(manifest);
  }

  it('reproduces the exact old snapshot through the standard parser and retains live attributes', async () => {
    const reference = await loadSandreGeometryReference(
      '01',
      directory,
      await archive(),
    );
    const [restored] = await reference.restorePage([incoming]);
    // The verification pass reuses the already validated department archive.
    await rm(join(directory, '01.jsonl.gz'));
    expect(restored.geometry).toEqual(oldGeometry);
    expect(restored.properties).toBe(properties);
    const old = {
      ...incoming,
      properties: { ...properties, gid: '1498', CdZAS: '1428' },
      geometry: oldGeometry,
    };
    const snapshot = (feature: unknown) =>
      createSandreZoneSnapshot([feature], 1, '01');
    expect(snapshot(restored)).toEqual(snapshot(old));
    const updated = {
      ...incoming,
      properties: { ...properties, StZAS: 'Gelé', LbZAS: 'Renommée' },
    };
    const [restoredUpdate] = await reference.restorePage([updated]);
    expect(snapshot(restoredUpdate).features[0]).toMatchObject({
      name: 'Renommée',
      status: 'Gelé',
      geometry: oldGeometry,
    });
    expect(snapshot(restoredUpdate).snapshotHash).not.toBe(
      snapshot(old).snapshotHash,
    );
    restored.geometry.coordinates.length = 0;
    expect((await reference.restorePage([incoming]))[0].geometry).toEqual(
      oldGeometry,
    );
    expect(incoming.geometry).toEqual(newGeometry);
  });

  it('passes through future contours and every unknown or mismatched identity', async () => {
    const reference = await loadSandreGeometryReference(
      '01',
      directory,
      await archive(),
    );
    const otherGeometry = {
      ...newGeometry,
      coordinates: [
        [
          [1, 1],
          [1, 2.00000000001],
          [2, 1],
          [1, 1],
        ],
      ],
    };
    for (const feature of [
      { ...incoming, geometry: otherGeometry },
      { ...incoming, geometry: oldGeometry },
      { ...incoming, geometry: null },
      { ...incoming, properties: { ...properties, CdZAS: 1429 } },
      { ...incoming, properties: { ...properties, CdDepartement: '02' } },
      { ...incoming, properties: { ...properties, gid: 1499 } },
      { ...incoming, properties: { ...properties, gid: undefined } },
    ]) {
      const page = [feature];
      expect(await reference.restorePage(page)).toBe(page);
    }
    const outside = await loadSandreGeometryReference(
      '02',
      directory,
      await archive(),
    );
    const outsidePage = [incoming];
    expect(await outside.restorePage(outsidePage)).toBe(outsidePage);
  });

  it('reads no department archive for the old feed, future shapes, unknown codes or an empty result', async () => {
    const digest = await archive();
    await rm(join(directory, '01.jsonl.gz'));
    const reference = await loadSandreGeometryReference(
      '01',
      directory,
      digest,
    );
    const untouched = [
      { ...incoming, geometry: oldGeometry },
      {
        ...incoming,
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [1, 1],
              [1, 2.00000000001],
              [2, 1],
              [1, 1],
            ],
          ],
        },
      },
      { ...incoming, properties: { ...properties, CdZAS: 42 } },
    ];
    expect(await reference.restorePage([])).toEqual([]);
    expect(await reference.restorePage(untouched)).toBe(untouched);
    await expect(reference.restorePage([incoming])).rejects.toThrow('ENOENT');
  });

  it('rejects an incorrect manifest, shard, geometry or catalog before restoring a feature', async () => {
    async function restoreWithDigest(digest: string) {
      const reference = await loadSandreGeometryReference(
        '01',
        directory,
        digest,
      );
      return reference.restorePage([incoming]);
    }
    const digest = await archive();
    await expect(restoreWithDigest('0'.repeat(64))).rejects.toThrow(
      'manifest checksum',
    );
    await writeFile(join(directory, '01.jsonl.gz'), gzipSync('changed'));
    await expect(restoreWithDigest(digest)).rejects.toThrow(
      'checksum mismatch',
    );
    await expect(
      restoreWithDigest(
        await archive([{ ...row, oldGeometrySha256: '0'.repeat(64) }]),
      ),
    ).rejects.toThrow('historical geometry checksum');
    await expect(restoreWithDigest(await archive([row, row]))).rejects.toThrow(
      'Invalid Sandre geometry reference record',
    );
    await expect(
      restoreWithDigest(
        await archive([{ ...row, newGeometrySha256: '0'.repeat(64) }]),
      ),
    ).rejects.toThrow('Invalid Sandre geometry reference record');
    await expect(
      restoreWithDigest(await archive([], gzipSync(''))),
    ).rejects.toThrow('Incomplete Sandre geometry reference');
    await expect(
      restoreWithDigest(await archive([row], Buffer.from('not gzip'))),
    ).rejects.toThrow();
  });
});
