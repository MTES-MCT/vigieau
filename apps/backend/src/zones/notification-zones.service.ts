import { Injectable, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { ZonePublication } from '@shared/entities/zone_publication.entity';
import { Repository } from 'typeorm';
import { CommunesModule } from '../communes/communes.module';
import { CommunesService } from '../communes/communes.service';
import {
  ZonePublicationReader,
  type SubscriptionLocation,
  type SubscriptionSituation,
  type ZoneCertification,
  type ZoneQuerySnapshot,
  type ZoneType,
} from './zone-publication-reader';

@Injectable()
export class NotificationZonesService extends ZonePublicationReader {
  // Un polygone peut être interrogé par des milliers d'abonnements. Ne le
  // décoder qu'une fois pendant cette exécution, sans alourdir les instances web.
  private readonly geometries = new WeakMap<
    object,
    ReturnType<ZonePublicationReader['geometryForSearch']>
  >();

  protected override geometryForSearch(feature: { geometry: string }) {
    let geometry = this.geometries.get(feature);
    if (!geometry) {
      geometry = super.geometryForSearch(feature);
      this.geometries.set(feature, geometry);
    }
    return geometry;
  }

  protected override logZoneLookupConflict(): void {
    // Ces cas sont comptés dans le bilan, sans journaliser les zones des abonnés.
  }

  private snapshot: ZoneQuerySnapshot | null = null;
  private readonly certifications = new Map<
    string,
    Map<ZoneType, ZoneCertification>
  >();

  constructor(
    @InjectRepository(ZonePublication) repository: Repository<ZonePublication>,
    communes: CommunesService,
  ) {
    super(repository, communes);
  }

  get publicationId(): string {
    return this.requireSnapshot().publication.id;
  }

  // Appelé uniquement par le traitement détenteur du verrou d'envoi.
  async prepare(): Promise<void> {
    this.snapshot = null;
    this.certifications.clear();
    const id = await this.currentSubscriptionPublication();
    await this.communesService.loadCommunes(true);
    const snapshot = await this.readPublicationSnapshot(id, ['active']);
    const rows: (ZoneCertification & {
      departmentCode: string;
      zoneType: ZoneType;
    })[] = await this.zonePublicationRepository.query(`
        SELECT "departmentCode", "zoneType", "status", "asOf",
          "publicRevision"::text AS "availabilityPublicRevision", "officialUrl"
        FROM "zone_type_availability"
      `);
    for (const row of rows) {
      let department = this.certifications.get(row.departmentCode);
      if (!department) {
        department = new Map();
        this.certifications.set(row.departmentCode, department);
      }
      department.set(row.zoneType, row);
    }
    await this.currentSubscriptionPublication(snapshot.publication);
    this.snapshot = snapshot;
  }

  async assertCurrent(): Promise<void> {
    await this.currentSubscriptionPublication(
      this.requireSnapshot().publication,
    );
  }

  resolve(input: SubscriptionLocation): SubscriptionSituation {
    const snapshot = this.requireSnapshot();
    const match = this.lookupSubscription(snapshot, input);
    return this.subscriptionSituation(
      snapshot.publication,
      match,
      this.certifications.get(match.departmentCode),
    );
  }

  protected requireSnapshot(): ZoneQuerySnapshot {
    if (!this.snapshot)
      throw new Error('Publication des notifications non chargée.');
    return this.snapshot;
  }
}

@Module({
  imports: [CommunesModule, TypeOrmModule.forFeature([ZonePublication])],
  providers: [NotificationZonesService],
  exports: [NotificationZonesService],
})
export class NotificationZonesModule {}
