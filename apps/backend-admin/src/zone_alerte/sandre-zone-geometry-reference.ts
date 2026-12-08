import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

export const SANDRE_GEOMETRY_REFERENCE_MANIFEST_SHA256 =
  '8310c0d3cb1a2b19ebf5ff0f30ca338628671161c31f13f7701b381c8bd25a25';

const SHA256 = /^[a-f0-9]{64}$/;
const DEPARTMENT_CODE = /^(?:\d{2,3}|2[AB])$/;

interface GeometryReferenceEntry {
  gid: number;
  oldGeometryJson: string;
}

export interface SandreGeometryReference {
  restorePage(rawFeatures: any[]): Promise<any[]>;
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function bundledDirectory(): string {
  // Both the TypeScript sources and Nest's nested dist directory belong to the
  // backend-admin package. Scalingo runs that package as the application root.
  let directory = __dirname;
  while (!existsSync(join(directory, 'package.json'))) {
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error('Cannot locate the Sandre geometry reference package');
    }
    directory = parent;
  }
  return join(directory, 'assets', 'sandre-zas-20261208');
}

export async function loadSandreGeometryReference(
  departmentCode: string,
  directory = bundledDirectory(),
  manifestSha256 = SANDRE_GEOMETRY_REFERENCE_MANIFEST_SHA256,
): Promise<SandreGeometryReference> {
  if (!DEPARTMENT_CODE.test(departmentCode)) {
    throw new Error('Invalid department for Sandre geometry reference');
  }
  const bytes = await readFile(join(directory, 'manifest.json'));
  if (!SHA256.test(manifestSha256) || sha256(bytes) !== manifestSha256) {
    throw new Error('Sandre geometry reference manifest checksum mismatch');
  }

  const manifest = JSON.parse(bytes.toString('utf8'));
  if (
    manifest?.version !== 1 ||
    !manifest.departments ||
    typeof manifest.departments !== 'object' ||
    Array.isArray(manifest.departments)
  ) {
    throw new Error('Invalid Sandre geometry reference manifest');
  }
  const shard = manifest.departments[departmentCode];
  if (shard === undefined) {
    return { restorePage: async (features) => features };
  }
  if (
    typeof shard?.sha256 !== 'string' ||
    !SHA256.test(shard.sha256) ||
    !shard.geometries ||
    typeof shard.geometries !== 'object' ||
    Array.isArray(shard.geometries) ||
    !Object.entries(shard.geometries).every(
      ([code, hash]) =>
        /^\d{1,32}$/.test(code) &&
        typeof hash === 'string' &&
        SHA256.test(hash),
    )
  ) {
    throw new Error(
      `Invalid Sandre geometry reference index for ${departmentCode}`,
    );
  }
  const geometries = new Map<string, string>(Object.entries(shard.geometries));
  // Keep the decompressed shard for this snapshot (including its verification
  // pass) only if a feature actually has one of the certified new geometries.
  let loaded: Promise<Map<string, GeometryReferenceEntry>> | undefined;
  return {
    async restorePage(rawFeatures: any[]) {
      let result = rawFeatures;
      for (const [index, rawFeature] of rawFeatures.entries()) {
        const properties = rawFeature?.properties;
        if (
          properties?.CdDepartement !== departmentCode ||
          !rawFeature.geometry
        ) {
          continue;
        }
        const code = properties.CdZAS;
        if (typeof code !== 'string' && !Number.isSafeInteger(code)) {
          continue;
        }
        const expected = geometries.get(String(code));
        if (
          !expected ||
          sha256(JSON.stringify(rawFeature.geometry)) !== expected
        ) {
          continue;
        }
        loaded ??= loadShard(
          directory,
          departmentCode,
          shard.sha256,
          geometries,
        );
        const entry = (await loaded).get(String(code))!;
        if (
          properties.gid !== entry.gid &&
          properties.gid !== String(entry.gid)
        ) {
          continue;
        }
        if (result === rawFeatures) {
          result = rawFeatures.slice();
        }
        result[index] = {
          ...rawFeature,
          geometry: JSON.parse(entry.oldGeometryJson),
        };
      }
      return result;
    },
  };
}

async function loadShard(
  directory: string,
  departmentCode: string,
  shardSha256: string,
  geometries: ReadonlyMap<string, string>,
): Promise<Map<string, GeometryReferenceEntry>> {
  const compressed = await readFile(
    join(directory, departmentCode + '.jsonl.gz'),
  );
  if (sha256(compressed) !== shardSha256) {
    throw new Error(
      `Sandre geometry reference checksum mismatch for ${departmentCode}`,
    );
  }
  const entries = new Map<string, GeometryReferenceEntry>();
  const gunzip = createGunzip();
  const lines = createInterface({ input: gunzip, crlfDelay: Infinity });
  try {
    gunzip.end(compressed);
    for await (const line of lines) {
      const row = JSON.parse(line);
      if (
        row?.departmentCode !== departmentCode ||
        typeof row.codeSandre !== 'string' ||
        !Number.isSafeInteger(row.gid) ||
        row.gid <= 0 ||
        typeof row.newGeometrySha256 !== 'string' ||
        row.newGeometrySha256 !== geometries.get(row.codeSandre) ||
        row.newGeometrySha256 === row.oldGeometrySha256 ||
        !['Polygon', 'MultiPolygon'].includes(row.oldGeometry?.type) ||
        !Array.isArray(row.oldGeometry.coordinates) ||
        entries.has(row.codeSandre)
      ) {
        throw new Error(
          `Invalid Sandre geometry reference record for ${departmentCode}`,
        );
      }
      const oldGeometryJson = JSON.stringify(row.oldGeometry);
      if (sha256(oldGeometryJson) !== row.oldGeometrySha256) {
        throw new Error(
          `Sandre historical geometry checksum mismatch for zone ${row.codeSandre}`,
        );
      }
      entries.set(row.codeSandre, {
        gid: row.gid,
        oldGeometryJson,
      });
    }
  } finally {
    lines.close();
    gunzip.destroy();
  }

  if (entries.size !== geometries.size) {
    throw new Error(
      `Incomplete Sandre geometry reference for ${departmentCode}`,
    );
  }
  return entries;
}
