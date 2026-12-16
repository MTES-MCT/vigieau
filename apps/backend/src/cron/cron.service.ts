import { Injectable } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';

// Même clé que l'ancien cron intégré au web, y compris pendant une bascule.
const MAIL_LOCK = '5944578563374335';

@Injectable()
export class CronService {
  constructor(private readonly dataSource: DataSource) {}

  async withMailLock<T>(
    task: (runner: QueryRunner) => Promise<T>,
  ): Promise<T | null> {
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [lock] = await runner.query(
        'SELECT pg_try_advisory_lock($1) AS acquired',
        [MAIL_LOCK],
      );
      if (!lock.acquired) return null;
      try {
        return await task(runner);
      } finally {
        const [unlock] = await runner.query(
          'SELECT pg_advisory_unlock($1) AS released',
          [MAIL_LOCK],
        );
        if (!unlock.released) throw new Error('Verrou des notifications perdu');
      }
    } finally {
      await runner.release();
    }
  }
}
