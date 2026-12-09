import {
  historicalCreationNomenclature,
  historicalZoneRecords,
} from './sandre-historical-records';
import { fingerprint } from './sandre-zone-reconciliation';
import type {
  SandreMdmNomenclatureExpectation,
  SandreMdmZoneExpectation,
} from './sandre-zone-sync-approvals';

const recordsByCode = new Map(Object.entries(historicalZoneRecords));

// Preserve the evidence format used by the existing audit decisions.
export function historicalSandreZoneEvidence(
  expectation: SandreMdmZoneExpectation,
) {
  const { codeSandre, projectionSha256, requiredEvolution } = expectation;
  const record = recordsByCode.get(codeSandre);
  if (
    !record ||
    record.code[0]?.value !== codeSandre ||
    fingerprint(record) !== projectionSha256
  ) {
    throw new Error(
      `Missing or changed historical SANDRE record for zone ${codeSandre}`,
    );
  }
  if (requiredEvolution) {
    const matches = record.evolutionTypes.filter(
      (type, index) =>
        type.nid === requiredEvolution.typeNid &&
        record.evolutionDates[index]?.value === requiredEvolution.date &&
        record.evolutionComments[index]?.value === requiredEvolution.comment,
    );
    if (matches.length !== 1) {
      throw new Error(
        `Missing historical SANDRE division for zone ${codeSandre}`,
      );
    }
  }
  return {
    codeSandre,
    projection: 'zone_alert_evolution_v1',
    projectionSha256,
    requiredEvolution,
  };
}

export function historicalSandreNomenclatureEvidence(
  expectation: SandreMdmNomenclatureExpectation,
) {
  const { projectionSha256, ...projection } = expectation;
  if (
    fingerprint(historicalCreationNomenclature) !== projectionSha256 ||
    fingerprint(projection) !== projectionSha256
  ) {
    throw new Error('Changed historical SANDRE nomenclature');
  }
  return { projection: historicalCreationNomenclature, projectionSha256 };
}
