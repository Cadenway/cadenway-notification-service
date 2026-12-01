import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';

import type { DeliverSalesRequest } from '../../../../application/use-cases/commands/sales/deliver-sales-request/deliver-sales-request.use-case.js';

/**
 * What a job of `email.send-sales-request` holds, as the unit of work enqueues it: the delivery id
 * as payload and the organization of the tenant transaction that enqueued it. The stored job comes
 * back after a JSON round trip, so it is read again.
 */
const jobSchema = z.object({
  payload: z.strictObject({ deliveryId: z.uuid() }),
  organizationId: z.uuid(),
});

/** Fixed error of a failed attempt: it names neither an address nor the message. */
const DELIVERY_FAILED: string = 'Sales request delivery failed.';

/**
 * Works the jobs of `email.send-sales-request`, one per recorded sales request, inside the
 * organization context the service recorded with the job. A refused attempt fails the job, which
 * pg-boss retries with backoff, five attempts in all; the last one settles the delivery `failed`
 * and the job moves to its dead-letter queue, which holds the delivery id only. An unconfirmed
 * delivery completes the job without sending. Logs carry ids and sanitized SMTP codes only.
 */
export class DeliverSalesRequestJobHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(DeliverSalesRequestJobHandler.name);
  // #endregion

  // #region Constructor
  /** Receives the queue name and the attempt count declared at provisioning. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work'>,
    private readonly delivery: Pick<DeliverSalesRequest, 'execute'>,
    private readonly queueName: string,
    private readonly maxAttempts: number,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the worker of the queue. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.jobs.work(this.queueName, (job: Job) => this.handle(job));
  }

  /**
   * Runs one attempt in the organization of the job.
   *
   * @throws {Error} With a fixed message when the job is malformed or the attempt failed.
   */
  public async handle(job: Job): Promise<void> {
    const parsed = jobSchema.safeParse({
      payload: job.payload,
      organizationId: job.organizationId,
    });
    if (!parsed.success) throw new Error('Invalid sales request delivery job.');
    const { deliveryId } = parsed.data.payload;
    const { organizationId } = parsed.data;

    const result = await runWithOrganizationContext(
      { organizationId, actor: { type: 'system', id: null }, role: null, scopes: [] },
      () =>
        this.delivery.execute({
          deliveryId,
          organizationId,
          lastAttempt: job.attempt >= this.maxAttempts,
          signal: job.signal,
        }),
    );
    const fields = { deliveryId, organizationId, jobId: job.id, attempt: job.attempt };
    switch (result.outcome) {
      case 'sent':
        this.logger.log(fields, 'sales request e-mail sent');
        return;
      case 'already-settled':
        this.logger.log(fields, 'sales request already settled');
        return;
      case 'unconfirmed':
        // The e-mail may have left: the operator checks the sales mailbox.
        this.logger.warn(
          { ...fields, failureCode: result.failureCode },
          'sales request e-mail unconfirmed, not sent again',
        );
        return;
      case 'contended':
        this.logger.warn(fields, 'sales request held by another attempt, retrying');
        throw new Error(DELIVERY_FAILED);
      case 'retry':
        this.logger.warn(
          { ...fields, failureCode: result.failureCode },
          'sales request e-mail refused, retrying',
        );
        throw new Error(DELIVERY_FAILED);
      case 'failed':
        this.logger.error(
          { ...fields, failureCode: result.failureCode },
          'sales request e-mail failed on its last attempt',
        );
        throw new Error(DELIVERY_FAILED);
    }
  }
  // #endregion
}
