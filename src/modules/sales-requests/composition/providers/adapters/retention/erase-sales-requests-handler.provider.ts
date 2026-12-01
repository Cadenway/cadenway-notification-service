import { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import type { FactoryProvider } from '@nestjs/common';

import {
  ERASE_SALES_REQUESTS_CRON,
  ERASE_SALES_REQUESTS_QUEUE,
  SEND_SALES_REQUEST_EMAIL_QUEUE,
} from '../../../../../../config/job-queues.js';
import { EraseSalesRequests } from '../../../../application/use-cases/commands/retention/erase-sales-requests/erase-sales-requests.use-case.js';
import { DrizzleSalesRequestRetentionRepository } from '../../../../infrastructure/persistence/drizzle/repositories/retention/drizzle-sales-request-retention.repository.js';
import { EraseSalesRequestsHandler } from '../../../../presentation/jobs/handlers/retention/erase-sales-requests.handler.js';

/** Binds the hourly retention sweep of the sales requests, always on. */
export const eraseSalesRequestsHandlerProvider: FactoryProvider<EraseSalesRequestsHandler> = {
  provide: EraseSalesRequestsHandler,
  inject: [SystemTransactionRunner, JobsService],
  useFactory: (system: SystemTransactionRunner, jobs: JobsService): EraseSalesRequestsHandler =>
    new EraseSalesRequestsHandler(
      jobs,
      new EraseSalesRequests(
        new DrizzleSalesRequestRetentionRepository(system, SEND_SALES_REQUEST_EMAIL_QUEUE),
      ),
      ERASE_SALES_REQUESTS_QUEUE,
      ERASE_SALES_REQUESTS_CRON,
    ),
};
