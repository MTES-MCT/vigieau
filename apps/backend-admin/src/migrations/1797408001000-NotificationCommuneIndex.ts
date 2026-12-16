import type { MigrationInterface, QueryRunner } from 'typeorm';

// Les notifications n'ont besoin que du code et du nom des communes actives.
// Éviter la lecture quotidienne des pages de la table géographique complète.
export class NotificationCommuneIndex1797408001000 implements MigrationInterface {
  transaction = false;

  async up(queryRunner: QueryRunner): Promise<void> {
    const [existing] = await queryRunner.query(`
      SELECT indisvalid AND indisready AS valid
      FROM pg_index WHERE indexrelid = to_regclass('idx_notification_commune')
        AND indrelid = 'commune'::regclass
    `);
    if (existing?.valid) return;
    if (existing) {
      await queryRunner.query(
        'DROP INDEX CONCURRENTLY idx_notification_commune',
      );
    }
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY idx_notification_commune
      ON commune (code) INCLUDE (nom) WHERE disabled = false
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX CONCURRENTLY IF EXISTS idx_notification_commune',
    );
  }
}
