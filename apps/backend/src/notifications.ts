import { NestFactory } from '@nestjs/core';
import { NotificationsModule } from './notifications/notifications.module';
import {
  NotificationsService,
  enabled,
} from './notifications/notifications.service';

async function bootstrap() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--dry-run')) {
    throw new Error('Argument invalide');
  }
  const dryRun = args[0] === '--dry-run';
  if (!dryRun && !enabled(process.env)) {
    console.log('NOTIFICATIONS_DISABLED');
    return;
  }
  process.env.VIGIEAU_PROCESS_ROLE = 'notifications';
  const app = await NestFactory.createApplicationContext(NotificationsModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    const result = await app.get(NotificationsService).run(dryRun);
    if (!result) {
      console.log('NOTIFICATIONS_LOCKED');
      process.exitCode = 1;
    } else if (result.rejected || result.pending) {
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

void bootstrap().catch(() => {
  // Les erreurs des pilotes SQL et HTTP peuvent contenir des données personnelles.
  console.error('NOTIFICATIONS_FAILED');
  process.exitCode = 1;
});
