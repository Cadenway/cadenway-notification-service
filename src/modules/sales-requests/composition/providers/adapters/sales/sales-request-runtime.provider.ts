import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { TransactionScope } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider, OnApplicationBootstrap } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import {
  SEND_SALES_REQUEST_EMAIL_MAX_ATTEMPTS,
  SEND_SALES_REQUEST_EMAIL_QUEUE,
} from '../../../../../../config/job-queues.js';
import { SendSalesRequestEmail } from '../../../../../email/public/sales-request/send-sales-request-email.js';
import { ReadOrganizationStatus } from '../../../../../organization-lifecycle/public/deletion/read-organization-status.js';
import { ReadOrganizationActivity } from '../../../../application/use-cases/queries/lifecycle/read-organization-activity/read-organization-activity.use-case.js';
import { DeliverSalesRequest } from '../../../../application/use-cases/commands/sales/deliver-sales-request/deliver-sales-request.use-case.js';
import { RecordSalesRequest } from '../../../../application/use-cases/commands/sales/record-sales-request/record-sales-request.use-case.js';
import { DrizzleSalesRequestDeliveryRepository } from '../../../../infrastructure/persistence/drizzle/repositories/sales/drizzle-sales-request-delivery.repository.js';
import { TenantSalesRequestUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/sales/tenant-sales-request.unit-of-work.js';
import { DeliverSalesRequestJobHandler } from '../../../../presentation/jobs/handlers/sales/deliver-sales-request-job.handler.js';
import { SalesRequestSubmittedHandler } from '../../../../presentation/messaging/handlers/billing/sales-request-submitted.handler.js';

/** Token of the sales request runtime, resolved only for its bootstrap hook. */
const SALES_REQUEST_RUNTIME: unique symbol = Symbol('SALES_REQUEST_RUNTIME');

/**
 * Starts the consumer of `sales-request.submitted.v1` and the worker of
 * `email.send-sales-request` when `SALES_CONTACT_EMAIL` is configured, and neither otherwise: no
 * durable consumer is created, nothing is read from `EVENTS_RESTRICTED` for it and no request is
 * kept. The worker starts before the consumer, so a recorded request always finds its worker.
 */
export const salesRequestRuntimeProvider: FactoryProvider<OnApplicationBootstrap | null> = {
  provide: SALES_REQUEST_RUNTIME,
  inject: [
    CONFIG,
    TenantTransactionRunner,
    JobsService,
    EventConsumers,
    SendSalesRequestEmail,
    ReadOrganizationStatus,
  ],
  useFactory: (
    config: AppConfig,
    tenant: TenantTransactionRunner,
    jobs: JobsService,
    consumers: EventConsumers,
    email: SendSalesRequestEmail,
    status: ReadOrganizationStatus,
  ): OnApplicationBootstrap | null => {
    const salesAddress = config.SALES_CONTACT_EMAIL;
    if (salesAddress === undefined) return null;

    const enqueue = async (scope: TransactionScope, deliveryId: string): Promise<string> => {
      const { jobId } = await jobs.enqueue(
        scope,
        SEND_SALES_REQUEST_EMAIL_QUEUE,
        { deliveryId },
        { occurrenceKey: deliveryId },
      );
      return jobId;
    };
    const worker = new DeliverSalesRequestJobHandler(
      jobs,
      new DeliverSalesRequest(
        new DrizzleSalesRequestDeliveryRepository(tenant),
        {
          send: ({ deliveryId, organizationId, salesAddress: to, replyTo, request }) =>
            email.execute({
              deliveryId,
              salesAddress: to,
              replyTo,
              organizationId,
              eventId: request.eventId,
              eventVersion: request.eventVersion,
              salesRequestId: request.salesRequestId,
              requesterType: request.requesterType,
              requesterId: request.requesterId,
              submittedAt: request.submittedAt,
              plan: request.plan,
              currentPlan: request.currentPlan,
              seatQuantity: request.seatQuantity,
              seatsInUse: request.seatsInUse,
              teamSize: request.teamSize,
              message: request.message,
              contactEmail: request.contactEmail,
              requesterEmail: request.requesterEmail,
            }),
        },
        salesAddress,
      ),
      SEND_SALES_REQUEST_EMAIL_QUEUE,
      SEND_SALES_REQUEST_EMAIL_MAX_ATTEMPTS,
    );
    const handler = new SalesRequestSubmittedHandler(
      consumers,
      new RecordSalesRequest(new TenantSalesRequestUnitOfWork(tenant, enqueue)),
      new ReadOrganizationActivity({
        read: (organizationId) => status.execute({ organizationId }),
      }),
    );

    return {
      async onApplicationBootstrap(): Promise<void> {
        await worker.onApplicationBootstrap();
        await handler.onApplicationBootstrap();
      },
    };
  },
};
