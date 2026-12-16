import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { BrevoModule } from '../brevo/brevo.module';
import { MattermostModule } from '../mattermost/mattermost.module';
import { CronModule } from '../cron/cron.module';
import { createDatabaseOptions } from '../database-options';
import { NotificationZonesModule } from '../zones/notification-zones.service';
import { NotificationsService } from './notifications.service';

export function notificationOptions(
  config: ConfigService,
  dryRun: boolean,
): TypeOrmModuleOptions {
  const options = createDatabaseOptions(config);
  if (options.type !== 'postgres') throw new Error('PostgreSQL requis');
  return {
    ...options,
    installExtensions: false,
    synchronize: false,
    migrationsRun: false,
    logging: false,
    maxQueryExecutionTime: undefined,
    retryAttempts: 1,
    extra: {
      ...options.extra,
      max: 3,
      connectionTimeoutMillis: 10000,
      application_name: dryRun
        ? 'vigieau-notifications-dry'
        : 'vigieau-notifications',
      options:
        '-c statement_timeout=60000 -c lock_timeout=500 -c idle_in_transaction_session_timeout=30000 -c max_parallel_workers_per_gather=0' +
        (dryRun ? ' -c default_transaction_read_only=on' : ''),
    },
  };
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        notificationOptions(config, process.argv.includes('--dry-run')),
    }),
    NotificationZonesModule,
    CronModule,
    BrevoModule,
    MattermostModule,
  ],
  providers: [NotificationsService],
})
export class NotificationsModule {}
