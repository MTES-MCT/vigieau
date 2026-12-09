import {
  historicalSandreNomenclatureEvidence,
  historicalSandreZoneEvidence,
} from './sandre-historical-evidence';
import { SANDRE_LKG_APPROVALS } from './sandre-zone-lkg-approvals';
import { SANDRE_APPROVED_SYNC_SNAPSHOTS } from './sandre-zone-sync-approvals';
import { fingerprint } from './sandre-zone-reconciliation';

describe('archived SANDRE history', () => {
  const saintCassien = SANDRE_LKG_APPROVALS.find(
    (a) => a.feature.codeSandre === '3862',
  )!;
  const vendee = SANDRE_APPROVED_SYNC_SNAPSHOTS.find(
    (a) => a.departmentCode === '85',
  )!;

  // Digests of the evidence used by production on 2026-12-08, excluding transport metadata.
  it.each([
    [
      saintCassien,
      'a73eb3f8f728b41a9225e9c24a4c84c48c6d2f3e729ef4ca882e2b297108a248',
    ],
    [
      vendee,
      '0af854a57e83f00f2dea1b9593b41229e79a6c8f645dfce687f1c653a477b7ae',
    ],
  ] as const)(
    'preserves the approved audit evidence for $departmentCode',
    (approval, expected) => {
      const evidence = {
        zoneRecords: approval.mdmRecords.map(historicalSandreZoneEvidence),
        nomenclature: approval.mdmNomenclature
          ? historicalSandreNomenclatureEvidence(approval.mdmNomenclature)
          : null,
      };
      expect(fingerprint(evidence)).toBe(expected);
    },
  );

  it('rejects unknown zones and altered fingerprints', () => {
    const record = saintCassien.mdmRecords[0];
    expect(() =>
      historicalSandreZoneEvidence({ ...record, codeSandre: '3946' }),
    ).toThrow();
    expect(() =>
      historicalSandreZoneEvidence({
        ...record,
        projectionSha256: '0'.repeat(64),
      }),
    ).toThrow();
  });

  it('rejects an incorrect parent even for an authenticated zone record', () => {
    const record = vendee.mdmRecords.find((r) => r.codeSandre === '3947')!;
    expect(() =>
      historicalSandreZoneEvidence({
        ...record,
        requiredEvolution: {
          ...record.requiredEvolution!,
          comment: 'Division de la ZAS 356',
        },
      }),
    ).toThrow('division');
  });
});
