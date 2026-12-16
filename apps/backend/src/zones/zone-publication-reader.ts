import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Repository } from 'typeorm';
import type {
  ZonePublication,
  ZonePublicationStatus,
} from '@shared/entities/zone_publication.entity';
import type { CommunesService } from '../communes/communes.service';
import { statisticSourceRevisionSql } from '../data/statistic-cache-config';
import computeBbox from '@turf/bbox';
import { VigieauLogger } from '../logger/vigieau.logger';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { keyBy } from 'lodash';
import {
  buildZonePublicationAggregate,
  computeZonePublicationFingerprint,
  stableJson,
  type ZonePublicationAggregatePayload,
} from '@shared/zone_publication_materialization';
import type {
  ZoneAvailabilityStatus,
  ZoneLookupConflictDto,
  ZoneTypeAvailabilityDto,
} from './dto/zone.dto';
import { haveEquivalentZoneRestrictions } from './equivalent-zone-restrictions';

type ZoneSpatialFeature = Readonly<{
  geometry: string;
  zoneId: string | number;
}>;

export type ZoneQuerySnapshot = Readonly<{
  zones: readonly any[];
  features: readonly ZoneSpatialFeature[];
  zonesIndex: Readonly<Record<string, any>>;
  zonesCommunesIndex: Readonly<Record<string, readonly any[]>>;
  zoneTree: any;
  version: Date | null;
  loadedAt: Date;
  communeAssociationCount: number;
  aggregate: ZonePublicationAggregatePayload;
  publication: ZonePublicationManifest | null;
}>;

export type ZonePublicationManifest = Readonly<{
  id: string;
  revision: string;
  sourceRevision: string;
  geojsonUrl: string | null;
  geojsonChecksum: string | null;
  pmtilesUrl: string | null;
  pmtilesChecksum: string | null;
  zoneCount: number;
  contentFingerprint: string | null;
  sourceComputedAt: Date;
  activatedAt: Date | null;
  status: ZonePublicationStatus;
}>;

export type ZoneType = 'AEP' | 'SUP' | 'SOU';

export type ZoneCertification = {
  status: ZoneAvailabilityStatus | null;
  asOf: Date | string | null;
  availabilityPublicRevision: string | null;
  officialUrl: string | null;
};

export type AvailabilityRow = ZoneCertification & {
  sourcePublicRevision: string;
  pendingSince: Date | string | null;
};

export type AvailabilityContext = {
  sourcePublicRevision: string | null;
  freshness: 'current' | 'updating';
  pendingSince: string | null;
  certifications: Map<ZoneType, AvailabilityRow>;
};

export const ZONE_TYPES: readonly ZoneType[] = ['AEP', 'SUP', 'SOU'];

export type SubscriptionLocation = {
  commune?: string;
  lon?: string | number;
  lat?: string | number;
};

export type SubscriptionSituation = Record<ZoneType, string> & {
  zones: number[];
};

type SubscriptionMatch = {
  departmentCode: string | null;
  zones: readonly any[];
};

function coordinate(value: number | string): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' &&
    /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())
    ? Number(value)
    : NaN;
}

const OFFICIAL_AEP_URLS: Readonly<Record<string, string>> = Object.freeze({
  '49': 'https://www.maine-et-loire.gouv.fr/Actions-de-l-Etat/Eau-et-Environnement/Eau-et-milieux-aquatiques/Les-restrictions-en-eau-liees-a-la-secheresse',
  '79': 'https://www.deux-sevres.gouv.fr/Publications/Annonces-et-avis/Arretes-de-restriction-d-eau-prelevee-a-partir-du-reseau-d-eau-potable',
});

// Lecture seule, sans cycle de vie, chargement de candidat ni acquittement web.
export abstract class ZonePublicationReader {
  protected readonly logger = new VigieauLogger(this.constructor.name);

  protected constructor(
    protected readonly zonePublicationRepository: Repository<ZonePublication>,
    protected readonly communesService: CommunesService,
  ) {}

  protected abstract requireSnapshot(): ZoneQuerySnapshot;

  // Une publication encore servie par le web pendant un recalcul ne doit
  // jamais donner lieu à un envoi ou à une levée de restriction.
  protected async currentSubscriptionPublication(
    expected?: ZonePublicationManifest,
  ): Promise<string> {
    const [active] = await this.zonePublicationRepository.query(`
      SELECT publication."id", publication."sourceRevision"::text AS "sourceRevision",
        publication."contentFingerprint"
      FROM "zone_publication_state" state
      JOIN "zone_publication" publication ON publication."id" = state."activePublicationId"
      JOIN "zone_publication_source_state" source ON source."id" = 1
      WHERE state."id" = 1 AND publication."status" = 'active'
        AND publication."contentFingerprint" IS NOT NULL
        AND publication."sourceRevision" = ${statisticSourceRevisionSql('source')}
        AND NOT EXISTS (
          SELECT 1 FROM "current_zone_recompute_request" request
          WHERE request."currentPending"
            OR request."scheduledFor" <= (now() AT TIME ZONE 'Europe/Paris')::date
        )
    `);
    if (
      !active?.id ||
      !active.contentFingerprint ||
      (expected &&
        (expected.status !== 'active' ||
          active.id !== expected.id ||
          active.sourceRevision !== expected.sourceRevision ||
          active.contentFingerprint !== expected.contentFingerprint))
    ) {
      throw new ServiceUnavailableException(
        'La publication active des zones est indisponible ou en cours de mise à jour.',
      );
    }
    return active.id;
  }

  protected lookupSubscription(
    snapshot: ZoneQuerySnapshot,
    input: SubscriptionLocation,
  ): SubscriptionMatch {
    const code = input.commune?.trim().toUpperCase();
    const commune = code && this.communesService.getCommune(code);
    const communeCode = commune && !commune.disabled ? commune.code : undefined;
    let zones: readonly any[];
    if (input.lon != null || input.lat != null) {
      // Les décimaux PostgreSQL des abonnements sont lus comme chaînes.
      const lon = coordinate(input.lon);
      const lat = coordinate(input.lat);
      if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) {
        throw new ServiceUnavailableException(
          'Les coordonnées de cet abonnement sont invalides.',
        );
      }
      zones = this.searchZonesByLonLat({ lon, lat }, false, snapshot);
    } else {
      if (!communeCode) {
        throw new ServiceUnavailableException(
          'La commune de cet abonnement est indisponible.',
        );
      }
      zones = this.searchZonesByCommune(communeCode, false, snapshot) ?? [];
    }
    const departmentCode = this.resolveDepartmentCode(communeCode, zones);
    if (
      zones.some(
        (zone) => zone.departement && zone.departement !== departmentCode,
      )
    ) {
      throw new ServiceUnavailableException(
        'Départements incompatibles pour cet abonnement.',
      );
    }
    return { departmentCode, zones };
  }

  protected subscriptionSituation(
    publication: ZonePublicationManifest,
    { departmentCode, zones }: SubscriptionMatch,
    certifications?: ReadonlyMap<ZoneType, ZoneCertification>,
  ): SubscriptionSituation {
    const level = (type: ZoneType): string => {
      const zone = zones.find((z) => z.type === type);
      const { status } = this.buildZoneTypeAvailability(
        type,
        zones,
        departmentCode,
        publication.sourceRevision,
        certifications?.get(type),
      );
      if (!zone && status === 'confirmed_none') return 'pas_restriction';
      if (
        zone &&
        status === 'available' &&
        ['vigilance', 'alerte', 'alerte_renforcee', 'crise'].includes(
          zone.niveauGravite,
        )
      ) {
        return zone.niveauGravite;
      }
      return 'indisponible';
    };

    return {
      AEP: level('AEP'),
      SOU: level('SOU'),
      SUP: level('SUP'),
      zones: zones.map((zone) => zone.id),
    };
  }

  protected async readPublicationSnapshot(
    publicationId: string,
    allowedStatuses: ZonePublicationStatus[],
  ): Promise<ZoneQuerySnapshot> {
    const rows = await this.zonePublicationRepository.query(
      `
        SELECT
          publication."id" AS "publicationId",
          publication."revision" AS "revision",
          publication."sourceRevision"::text AS "sourceRevision",
          publication."status" AS "status",
          publication."sourceComputedAt" AS "sourceComputedAt",
          publication."zoneCount" AS "zoneCount",
          publication."communeLinkCount" AS "communeLinkCount",
          publication."departmentCount" AS "departmentCount",
          publication."contentFingerprint" AS "contentFingerprint",
          publication."geojsonUrl" AS "geojsonUrl",
          publication."geojsonChecksum" AS "geojsonChecksum",
          publication."pmtilesUrl" AS "pmtilesUrl",
          publication."pmtilesChecksum" AS "pmtilesChecksum",
          publication."activatedAt" AS "activatedAt",
          aggregate."payload" AS "aggregatePayload",
          zone."id" AS "publicationZoneId",
          zone."sourceZoneId" AS "sourceZoneId",
          zone."departmentCode" AS "departmentCode",
          zone."publicPayload" AS "publicPayload",
          ST_AsGeoJSON(ST_Transform(zone."geom", 4326)) AS "geom",
          COALESCE(
            array_agg(commune."communeCode" ORDER BY commune."communeCode")
              FILTER (WHERE commune."communeCode" IS NOT NULL),
            ARRAY[]::varchar[]
          ) AS "communeCodes"
        FROM "zone_publication" publication
        LEFT JOIN "zone_publication_zone" zone
          ON zone."publicationId" = publication."id"
        LEFT JOIN "zone_publication_commune" commune
          ON commune."publicationId" = publication."id"
          AND commune."publicationZoneId" = zone."id"
        LEFT JOIN "zone_publication_aggregate" aggregate
          ON aggregate."publicationId" = publication."id"
        WHERE publication."id" = $1
          AND publication."status" = ANY($2::varchar[])
        GROUP BY
          publication."id",
          publication."revision",
          publication."sourceRevision",
          publication."status",
          publication."sourceComputedAt",
          publication."zoneCount",
          publication."communeLinkCount",
          publication."departmentCount",
          publication."contentFingerprint",
          publication."geojsonUrl",
          publication."geojsonChecksum",
          publication."pmtilesUrl",
          publication."pmtilesChecksum",
          publication."activatedAt",
          aggregate."payload",
          zone."id",
          zone."sourceZoneId",
          zone."departmentCode",
          zone."publicPayload",
          zone."geom"
        ORDER BY zone."id"
      `,
      [publicationId, allowedStatuses],
    );

    if (!rows.length) {
      throw new HttpException(
        `Cette publication n'est plus disponible.`,
        HttpStatus.GONE,
      );
    }

    const metadata = rows[0];
    const zoneRows = rows.filter((row) => row.publicationZoneId !== null);
    const expectedZoneCount = Number(metadata.zoneCount);
    const expectedCommuneLinkCount = Number(metadata.communeLinkCount);
    const communeAssociationCount = zoneRows.reduce(
      (count, row) => count + row.communeCodes.length,
      0,
    );
    if (
      zoneRows.length !== expectedZoneCount ||
      communeAssociationCount !== expectedCommuneLinkCount
    ) {
      throw new Error(
        `Publication ${publicationId} incohérente (zones ${zoneRows.length}/${expectedZoneCount}, communes ${communeAssociationCount}/${expectedCommuneLinkCount}).`,
      );
    }

    const zones = Object.freeze(
      zoneRows.map((row) => {
        if (
          !row.publicPayload ||
          typeof row.publicPayload !== 'object' ||
          row.publicPayload.id === undefined
        ) {
          throw new Error(
            `Publication ${publicationId}: payload public invalide pour la zone ${row.sourceZoneId}.`,
          );
        }
        return this.deepFreeze({ ...row.publicPayload });
      }),
    );
    const zonesWithGeom = zoneRows.map((row, index) => ({
      ...zones[index],
      geom: row.geom,
      communes: row.communeCodes.map((code) => ({ code })),
    }));
    const indexes = await this.buildZoneIndexes(zonesWithGeom, zones);
    const expectedAggregate = buildZonePublicationAggregate(
      zones,
      indexes.communeAssociationCount,
    );
    const aggregate = metadata.aggregatePayload || expectedAggregate;
    if (
      metadata.contentFingerprint &&
      stableJson(aggregate) !== stableJson(expectedAggregate)
    ) {
      throw new Error(
        `Publication ${publicationId}: agrégat départemental incohérent.`,
      );
    }
    if (
      metadata.contentFingerprint &&
      Number(metadata.departmentCount) !==
        Object.keys(aggregate.departments).length
    ) {
      throw new Error(
        `Publication ${publicationId}: nombre de départements incohérent.`,
      );
    }
    if (metadata.contentFingerprint) {
      const actualFingerprint = computeZonePublicationFingerprint({
        zones: zoneRows.map((row) => ({
          sourceZoneId: row.sourceZoneId,
          departmentCode: row.departmentCode,
          type: row.publicPayload.type,
          geometry: row.geom,
          publicPayload: row.publicPayload,
          communeCodes: row.communeCodes,
        })),
        aggregate,
      });
      if (actualFingerprint !== metadata.contentFingerprint) {
        throw new Error(
          `Publication ${publicationId}: empreinte de matérialisation incohérente.`,
        );
      }
    }
    const sourceComputedAt = new Date(metadata.sourceComputedAt);
    if (Number.isNaN(sourceComputedAt.getTime())) {
      throw new Error(
        `Publication ${publicationId}: date de calcul source invalide.`,
      );
    }
    const sourceRevision = String(metadata.sourceRevision ?? '');
    if (!/^\d+$/.test(sourceRevision)) {
      throw new Error(
        `Publication ${publicationId}: revision source invalide.`,
      );
    }

    return Object.freeze({
      zones,
      features: indexes.features,
      zonesIndex: indexes.zonesIndex,
      zonesCommunesIndex: indexes.zonesCommunesIndex,
      zoneTree: indexes.zoneTree,
      version: sourceComputedAt,
      loadedAt: new Date(),
      communeAssociationCount: indexes.communeAssociationCount,
      aggregate,
      publication: Object.freeze({
        id: metadata.publicationId,
        revision: String(metadata.revision),
        sourceRevision,
        geojsonUrl: metadata.geojsonUrl || null,
        geojsonChecksum: metadata.geojsonChecksum || null,
        pmtilesUrl: metadata.pmtilesUrl || null,
        pmtilesChecksum: metadata.pmtilesChecksum || null,
        zoneCount: expectedZoneCount,
        contentFingerprint: metadata.contentFingerprint || null,
        sourceComputedAt,
        activatedAt: metadata.activatedAt
          ? new Date(metadata.activatedAt)
          : null,
        status: metadata.status,
      }),
    });
  }

  protected deepFreeze<T>(value: T): T {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
      return value;
    }
    Object.values(value).forEach((child) => this.deepFreeze(child));
    return Object.freeze(value);
  }

  /**
   * Étape 4 : Construire une structure optimisée pour les recherches spatiales.
   */
  protected async buildZoneIndexes(
    zonesWithGeom: any[],
    zones: readonly any[],
  ): Promise<{
    features: readonly ZoneSpatialFeature[];
    zonesIndex: Readonly<Record<string, any>>;
    zonesCommunesIndex: Readonly<Record<string, readonly any[]>>;
    zoneTree: any;
    communeAssociationCount: number;
  }> {
    const features: ZoneSpatialFeature[] = [];
    const zonesCommunesIndex: Record<string, any[]> = {};
    const zonesIndex = keyBy(zones, 'id');
    let communeAssociationCount = 0;

    if (zones.length === 0) {
      return {
        features: Object.freeze(features),
        zonesIndex: Object.freeze(zonesIndex),
        zonesCommunesIndex: Object.freeze(zonesCommunesIndex),
        zoneTree: Object.freeze({ search: () => [] }),
        communeAssociationCount,
      };
    }

    // Import dynamique de Flatbush pour éviter les problèmes avec SSR.
    const Flatbush = (await import('flatbush')).default;
    const zoneTree = new Flatbush(zones.length);

    for (const zone of zones) {
      const fullZone = zonesWithGeom.find((z) => z.id === zone.id);
      const geojson = JSON.parse(fullZone.geom);
      const bbox = computeBbox(geojson);
      features.push(
        Object.freeze({
          geometry: fullZone.geom,
          zoneId: zone.id,
        }),
      );
      zoneTree.add(bbox[0], bbox[1], bbox[2], bbox[3]);

      for (const commune of fullZone.communes) {
        if (!zonesCommunesIndex[commune.code]) {
          zonesCommunesIndex[commune.code] = [];
        }
        zonesCommunesIndex[commune.code].push(zone);
        communeAssociationCount++;
      }
    }

    zoneTree.finish();
    Object.values(zonesCommunesIndex).forEach(Object.freeze);
    this.logger.log('ZONE TREE BUILT');
    return {
      features: Object.freeze(features),
      zonesIndex: Object.freeze(zonesIndex),
      zonesCommunesIndex: Object.freeze(zonesCommunesIndex),
      zoneTree,
      communeAssociationCount,
    };
  }

  protected geometryForSearch(feature: {
    geometry: string;
  }): Parameters<typeof booleanPointInPolygon>[1] {
    return JSON.parse(feature.geometry);
  }

  /**
   * Recherche les zones en fonction des coordonnées géographiques (lon/lat).
   * @param coords - Coordonnées géographiques
   * @param allowMultiple - Autoriser plusieurs zones du même type
   * @param overlapPolicy - Tolérance explicite des prescriptions équivalentes pour la consultation publique
   * @returns Les zones correspondant aux coordonnées
   */
  searchZonesByLonLat(
    coords: { lon: number; lat: number },
    allowMultiple = false,
    snapshot = this.requireSnapshot(),
    overlapPolicy: 'strict' | 'equivalent-restrictions' = 'strict',
  ): any[] {
    const { lon, lat } = coords;
    const zones = snapshot.zoneTree
      .search(lon, lat, lon, lat)
      .map((idx) => snapshot.features[idx])
      .filter((feature) =>
        booleanPointInPolygon([lon, lat], this.geometryForSearch(feature)),
      )
      .map((feature) => snapshot.zonesIndex[feature.zoneId])
      .filter(Boolean);

    const conflictingGroups = allowMultiple
      ? []
      : this.findConflictingZoneGroups(zones, overlapPolicy);

    if (conflictingGroups.length > 0) {
      this.rejectZoneLookupConflict(conflictingGroups, true, overlapPolicy);
    }

    return zones;
  }

  protected findConflictingZoneGroups(
    zones: readonly any[],
    overlapPolicy: 'strict' | 'equivalent-restrictions',
  ): any[][] {
    return ZONE_TYPES.map((type) =>
      zones.filter((zone) => zone.type === type && !zone.ressourceInfluencee),
    ).filter(
      (group) =>
        group.length > 1 &&
        (overlapPolicy === 'strict' || !haveEquivalentZoneRestrictions(group)),
    );
  }

  protected logZoneLookupConflict(
    groups: readonly any[][],
    byCoordinates: boolean,
    overlapPolicy:
      | 'strict'
      | 'equivalent-restrictions' = 'equivalent-restrictions',
  ) {
    this.logger.warn(
      JSON.stringify({
        event: 'zone_lookup_conflict',
        cause: byCoordinates
          ? overlapPolicy === 'strict'
            ? 'multiple_coordinate_zones'
            : 'non_equivalent_restrictions'
          : 'multiple_commune_zones',
        groups: groups.map((group) => ({
          type: group[0].type,
          zoneIds: group
            .map((zone) => zone.id)
            .filter((id) => Number.isSafeInteger(id) && id > 0),
        })),
      }),
    );
  }

  protected rejectZoneLookupConflict(
    groups: readonly any[][],
    byCoordinates: boolean,
    overlapPolicy:
      | 'strict'
      | 'equivalent-restrictions' = 'equivalent-restrictions',
  ): never {
    this.logZoneLookupConflict(groups, byCoordinates, overlapPolicy);
    const response: ZoneLookupConflictDto = {
      statusCode: HttpStatus.CONFLICT,
      error: 'Conflict',
      code: byCoordinates
        ? 'ZONE_RESTRICTIONS_CONFLICT'
        : 'ZONE_LOCATION_AMBIGUOUS',
      message: byCoordinates
        ? `Les zones d’alerte se chevauchent à cette localisation et ne permettent pas de déterminer les restrictions applicables.`
        : `La commune comporte plusieurs zones d’alerte de même type.`,
      zoneTypes: groups.map((group) => group[0].type),
    };
    throw new HttpException(response, HttpStatus.CONFLICT);
  }

  /**
   * Recherche les zones associées à une commune donnée.
   * @param commune - Code commune INSEE
   * @param allowMultiple - Autoriser plusieurs zones du même type
   * @returns Les zones correspondant à la commune
   */
  searchZonesByCommune(
    commune,
    allowMultiple = false,
    snapshot = this.requireSnapshot(),
  ) {
    const zones = snapshot.zonesCommunesIndex[commune];
    const conflicts = allowMultiple
      ? []
      : this.findConflictingZoneGroups(zones ?? [], 'strict');
    if (conflicts.length > 0) {
      this.rejectZoneLookupConflict(conflicts, false);
    }

    return zones;
  }

  protected resolveDepartmentCode(
    commune: string | undefined,
    zones: readonly any[],
  ): string | null {
    if (commune) {
      const normalized = this.communesService.normalizeCodeCommune(commune);
      return normalized.startsWith('97')
        ? normalized.slice(0, 3)
        : normalized.slice(0, 2);
    }
    const zoneDepartment = zones.find((zone) => zone?.departement)?.departement;
    if (zoneDepartment) {
      return String(zoneDepartment);
    }
    return null;
  }

  protected buildZoneTypeAvailability(
    type: ZoneType,
    zones: readonly any[],
    departmentCode: string | null,
    sourcePublicRevision: string | null,
    certification?: ZoneCertification,
    hasLocalZone = false,
    departmentTypeWasPublished = false,
    publishedAt: Date | null = null,
    freshness: 'current' | 'updating' = 'current',
    pendingSince: string | null = null,
  ): ZoneTypeAvailabilityDto {
    const officialUrl =
      certification?.officialUrl ??
      (type === 'AEP' && departmentCode
        ? (OFFICIAL_AEP_URLS[departmentCode] ?? null)
        : null);
    if (sourcePublicRevision === null) {
      return {
        status: 'unavailable',
        asOf: null,
        sourceRevision: null,
        officialUrl,
      };
    }
    const updatingMetadata =
      freshness === 'updating'
        ? {
            freshness,
            pendingSince,
          }
        : {};
    const lastPublishedAt = publishedAt?.toISOString() ?? null;
    if (freshness === 'updating' && hasLocalZone) {
      return {
        status: 'available',
        asOf: lastPublishedAt,
        sourceRevision: sourcePublicRevision,
        officialUrl,
        ...updatingMetadata,
      };
    }
    if (freshness === 'updating' && departmentTypeWasPublished) {
      return {
        status: 'confirmed_none',
        asOf: lastPublishedAt,
        sourceRevision: sourcePublicRevision,
        officialUrl,
        ...updatingMetadata,
      };
    }
    const certificationApplies = this.publicRevisionIsAtOrBefore(
      certification?.availabilityPublicRevision,
      sourcePublicRevision,
    );
    if (certification && !certificationApplies) {
      return {
        status: 'unavailable',
        asOf: certification.asOf
          ? new Date(certification.asOf).toISOString()
          : null,
        sourceRevision: sourcePublicRevision,
        officialUrl,
        ...updatingMetadata,
      };
    }
    if (certificationApplies && certification?.status !== 'available') {
      return {
        status:
          certification?.status === 'confirmed_none'
            ? 'confirmed_none'
            : 'unavailable',
        asOf: certification.asOf
          ? new Date(certification.asOf).toISOString()
          : null,
        sourceRevision: sourcePublicRevision,
        officialUrl,
        ...updatingMetadata,
      };
    }
    if (zones.some((zone) => zone?.type === type && zone?.id !== null)) {
      return {
        status: 'available',
        asOf: lastPublishedAt,
        sourceRevision: sourcePublicRevision,
        officialUrl,
        ...updatingMetadata,
      };
    }
    // Once the recalculated department/type data is certified available,
    // no matching local zone is a certified local absence.
    if (certificationApplies && certification?.status === 'available') {
      return {
        status: 'confirmed_none',
        asOf: certification.asOf
          ? new Date(certification.asOf).toISOString()
          : null,
        sourceRevision: sourcePublicRevision,
        officialUrl,
        ...updatingMetadata,
      };
    }
    return {
      status: 'unavailable',
      asOf: certification?.asOf
        ? new Date(certification.asOf).toISOString()
        : null,
      sourceRevision: sourcePublicRevision,
      officialUrl,
      ...updatingMetadata,
    };
  }

  private publicRevisionIsAtOrBefore(
    certificationRevision?: string | null,
    sourceRevision?: string | null,
  ): boolean {
    if (
      !certificationRevision ||
      !sourceRevision ||
      !/^\d+$/.test(certificationRevision) ||
      !/^\d+$/.test(sourceRevision)
    ) {
      return false;
    }
    return BigInt(certificationRevision) <= BigInt(sourceRevision);
  }
}
