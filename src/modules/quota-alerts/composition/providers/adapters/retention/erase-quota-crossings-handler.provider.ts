import { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import type { FactoryProvider } from '@nestjs/common';

import {
  ERASE_QUOTA_CROSSINGS_CRON,
  ERASE_QUOTA_CROSSINGS_QUEUE,
} from '../../../../../../config/job-queues.js';
import { EraseQuotaCrossings } from '../../../../application/use-cases/commands/retention/erase-quota-crossings/erase-quota-crossings.use-case.js';
import { DrizzleQuotaCrossingRetentionRepository } from '../../../../infrastructure/persistence/drizzle/repositories/retention/drizzle-quota-crossing-retention.repository.js';
import { EraseQuotaCrossingsHandler } from '../../../../presentation/jobs/handlers/retention/erase-quota-crossings.handler.js';

/** Binds the hourly retention sweep of the quota crossing receipts, always on. */
export const eraseQuotaCrossingsHandlerProvider: FactoryProvider<EraseQuotaCrossingsHandler> = {
  provide: EraseQuotaCrossingsHandler,
  inject: [SystemTransactionRunner, JobsService],
  useFactory: (system: SystemTransactionRunner, jobs: JobsService): EraseQuotaCrossingsHandler =>
    new EraseQuotaCrossingsHandler(
      jobs,
      new EraseQuotaCrossings(new DrizzleQuotaCrossingRetentionRepository(system)),
      ERASE_QUOTA_CROSSINGS_QUEUE,
      ERASE_QUOTA_CROSSINGS_CRON,
    ),
};
