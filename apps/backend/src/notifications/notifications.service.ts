import { HttpException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { BrevoService, SituationMailError } from '../brevo/brevo.service';
import { CronService } from '../cron/cron.service';
import { MattermostService } from '../mattermost/mattermost.service';
import { NotificationZonesService } from '../zones/notification-zones.service';
import type {
  SubscriptionLocation,
  ZoneType,
} from '../zones/zone-publication-reader';
import { transition } from './transition';

const PAGE_SIZE = 1000;
type Row = SubscriptionLocation & {
  id: number;
  version: string;
  typesEau: string[];
  situation: Partial<Record<ZoneType, string>> | null;
  recent: boolean;
  pending: boolean;
  address: boolean;
};
type Change = ReturnType<typeof transition>;

export function enabled(env: NodeJS.ProcessEnv) {
  return (
    env.NODE_ENV === 'prod' &&
    env.EMAIL_NOTIFICATIONS_ENABLED === '1' &&
    !env.EMAIL_NOTIFICATIONS_DEV_RECIPIENT
  );
}

function counters() {
  return {
    read: 0,
    recent: 0,
    unchanged: 0,
    unavailable: 0,
    unresolved: 0,
    conflicts: 0,
    baseline: 0,
    changes: 0,
    accepted: 0,
    rejected: 0,
    pending: 0,
    concurrent: 0,
    levels: {
      pas_restriction: 0,
      vigilance: 0,
      alerte: 0,
      alerte_renforcee: 0,
      crise: 0,
    },
  };
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly cron: CronService,
    private readonly zones: NotificationZonesService,
    private readonly brevo: BrevoService,
    private readonly mattermost: MattermostService,
  ) {}

  async run(dryRun: boolean) {
    if (!dryRun && (!enabled(process.env) || !process.env.BREVO_API_KEY)) {
      throw new Error('Envoi non configuré');
    }
    return this.cron.withMailLock(async (runner) => {
      const stats = counters();
      const started = Date.now();
      const departments = new Set<string>();
      let completed = false;
      let publication: string;
      console.log('NOTIFICATIONS_START', JSON.stringify({ dryRun }));
      try {
        await this.zones.prepare();
        publication = this.zones.publicationId;
        const [{ upper }] = await runner.query(
          'SELECT max(id) AS upper FROM abonnement_mail',
        );
        let after = 0;
        let consecutiveFailures = 0;
        while (after < upper) {
          await this.zones.assertCurrent();
          const rows: Row[] = await runner.query(
            `
            SELECT a.id, a.xmin::text AS version, a.commune, a.lon, a.lat, a.situation, a."idAdresse" IS NOT NULL AS address,
              string_to_array(a."typesEau", ',') AS "typesEau",
              a."createdAt" > now() - interval '24 hours' AS recent,
              p.subscription_id IS NOT NULL AS pending
            FROM abonnement_mail a
            LEFT JOIN subscription_mail_pending p ON p.subscription_id = a.id
            WHERE a.id > $1 AND a.id <= $2 ORDER BY a.id LIMIT $3
          `,
            [after, upper, PAGE_SIZE],
          );
          if (!rows.length) break;
          for (const row of rows) {
            stats.read++;
            if (row.recent) stats.recent++;
            if (row.pending) {
              stats.pending++;
              continue;
            }
            if (row.address && (row.lon == null || row.lat == null)) {
              stats.unresolved++;
              continue;
            }
            let change: Change;
            try {
              change = transition(
                row.situation,
                row.typesEau,
                this.zones.resolve(row),
              );
            } catch (error) {
              if (!(error instanceof HttpException)) throw error;
              if (error.getStatus() === 409) stats.conflicts++;
              stats.unresolved++;
              continue;
            }
            if (change.unavailable) stats.unavailable++;
            if (change.changed.length) {
              stats.changes++;
              for (const type of change.changed)
                stats.levels[change.current[type]]++;
              if (row.commune)
                departments.add(
                  row.commune.slice(0, row.commune >= '97' ? 3 : 2),
                );
            } else if (change.initialize) {
              stats.baseline++;
            } else {
              if (!change.unavailable) stats.unchanged++;
              continue;
            }
            if (dryRun) continue;
            await this.zones.assertCurrent();
            if (change.changed.length) {
              const result = await this.deliver(runner, row, change);
              stats[result]++;
              if (result === 'accepted') consecutiveFailures = 0;
              if (
                (result === 'rejected' || result === 'pending') &&
                ++consecutiveFailures >= 5
              ) {
                // Une panne de Brevo ne doit pas placer tout le lot en attente.
                throw new Error('Échecs Brevo consécutifs');
              }
            } else {
              // Pas d'historique pour ce type d'eau : établir un point de départ sans courriel.
              const [, count] = await runner.query(
                'UPDATE abonnement_mail SET situation = $1, "updatedAt" = now() WHERE id = $2 AND xmin::text = $3',
                [change.target, row.id, row.version],
              );
              if (count !== 1) stats.concurrent++;
            }
          }
          after = rows[rows.length - 1].id;
        }
        await this.zones.assertCurrent();
        completed = true;
        return stats;
      } finally {
        console.log(
          'NOTIFICATIONS_SUMMARY',
          JSON.stringify({
            dryRun,
            completed,
            publication,
            ...stats,
            durationMs: Date.now() - started,
            peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
          }),
        );
        if (!dryRun) {
          const message = [
            completed
              ? '**Bilan des alertes VigiEau**'
              : '**Alertes VigiEau interrompues**',
            `${stats.read} abonnements lus, ${stats.recent} nouveaux, ${stats.unchanged} inchangés, ${stats.baseline} à initialiser.`,
            `${stats.accepted} envois acceptés par Brevo, ${stats.rejected} refusés, ${stats.pending} à vérifier.`,
            `${stats.unavailable} avec données incomplètes, ${stats.unresolved} non résolus, ${stats.concurrent} modifiés en parallèle.`,
            `Changements par type d’eau : ${Object.entries(stats.levels)
              .map(([k, v]) => k + ' ' + v)
              .join(', ')}.`,
            ...(departments.size
              ? [
                  'Départements concernés : ' +
                    [...departments].sort().join(', '),
                ]
              : []),
          ].join('\n');
          try {
            await this.mattermost.sendMessage(message);
            console.log('NOTIFICATIONS_REPORT_SENT');
          } catch {
            console.warn('NOTIFICATIONS_REPORT_UNAVAILABLE');
          }
        }
      }
    });
  }

  private async deliver(
    runner: QueryRunner,
    row: Row,
    change: Change,
  ): Promise<'pending' | 'accepted' | 'rejected' | 'concurrent'> {
    // Réservation validée AVANT l'appel externe. Une coupure, même juste après
    // acceptation par Brevo, laisse un marqueur à rapprocher plutôt qu'un doublon.
    const requestId = randomUUID();
    const reserved = await runner.query(
      `
      INSERT INTO subscription_mail_pending (subscription_id, request_id, publication_id, target)
      SELECT id, $3, $4, $5 FROM abonnement_mail WHERE id = $1 AND xmin::text = $2
      ON CONFLICT (subscription_id) DO NOTHING RETURNING subscription_id
    `,
      [row.id, row.version, requestId, this.zones.publicationId, change.target],
    );
    if (!reserved.length) return 'concurrent';
    return runner.manager.transaction(async (manager) => {
      const clear = () =>
        manager.query(
          'DELETE FROM subscription_mail_pending WHERE request_id = $1',
          [requestId],
        );
      // Une seule ligne verrouillée, uniquement le temps de l'envoi borné.
      const [recipient] = await manager.query(
        `
        SELECT email, profil, "libelleLocalisation" FROM abonnement_mail
        WHERE id = $1 AND xmin::text = $2 FOR UPDATE SKIP LOCKED
      `,
        [row.id, row.version],
      );
      if (!recipient) {
        await clear();
        return 'concurrent';
      }
      const { current, changed } = change;
      try {
        const response = await this.brevo.sendSituationUpdate(
          recipient.email,
          current.AEP,
          changed.includes('AEP'),
          current.SUP,
          changed.includes('SUP'),
          current.SOU,
          changed.includes('SOU'),
          row.commune,
          recipient.libelleLocalisation,
          recipient.profil,
          row.lon != null && row.lat != null
            ? { lon: row.lon, lat: row.lat }
            : undefined,
          requestId,
        );
        if (!response?.messageId) return 'pending';
      } catch (error) {
        if (
          !(error instanceof SituationMailError) ||
          error.kind === 'uncertain'
        )
          return 'pending';
        await clear();
        return 'rejected';
      }
      const [, count] = await manager.query(
        'UPDATE abonnement_mail SET situation = $1, "updatedAt" = now() WHERE id = $2',
        [change.target, row.id],
      );
      if (count !== 1)
        throw new Error('Mise à jour de la situation impossible');
      await clear();
      return 'accepted';
    });
  }
}
