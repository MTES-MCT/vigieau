import type { MigrationInterface, QueryRunner } from 'typeorm';

// Marqueur durable entre l'appel Brevo et l'enregistrement de la situation.
// Les succès et les refus explicites le suppriment immédiatement.
export class SubscriptionMailPending1797408000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE subscription_mail_pending (
        subscription_id integer PRIMARY KEY REFERENCES abonnement_mail(id) ON DELETE CASCADE,
        request_id uuid NOT NULL UNIQUE,
        started_at timestamptz NOT NULL DEFAULT now(),
        publication_id uuid NOT NULL,
        target jsonb NOT NULL
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE subscription_mail_pending');
  }
}
