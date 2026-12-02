import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';

import type { OrganizationDeletionEmail } from '../../../../application/models/deletion/organization-deletion-email.model.js';
import type { DeliverOrganizationDeletionEmail } from '../../../../application/use-cases/commands/deletion/deliver-organization-deletion-email/deliver-organization-deletion-email.use-case.js';

/** Organization name as the contract bounds it. */
const organizationName = z.string().min(1).max(120);

/** The payload of a job, as the unit of work enqueues it, read again after its JSON round trip. */
const emailSchema: z.ZodType<OrganizationDeletionEmail> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('scheduled'),
    recipientUserId: z.uuid(),
    organizationName,
    scheduledAt: z.number().int(),
    deleteAt: z.number().int(),
  }),
  z.strictObject({
    kind: z.literal('cancelled'),
    recipientUserId: z.uuid(),
    organizationName: organizationName.nullable(),
  }),
  z.strictObject({
    kind: z.literal('deleted'),
    recipientUserId: z.uuid(),
    organizationName,
  }),
]);

/**
 * Works `organization-deletion.send-email`, one job per e-mail of the deletion of an organization,
 * in the organization context of the job. Identity or SMTP failures fail the attempt, retried with
 * backoff; the last one moves the job to its dead-letter queue, which holds no address. Logs carry
 * ids and the step only.
 */
export class DeliverOrganizationDeletionEmailHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(DeliverOrganizationDeletionEmailHandler.name);
  // #endregion

  // #region Constructor
  /** Binds the worker registry, the use case and the queue name. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work'>,
    private readonly deliver: Pick<DeliverOrganizationDeletionEmail, 'execute'>,
    private readonly queueName: string,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the worker of the queue. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.jobs.work(this.queueName, (job: Job) => this.handle(job));
  }

  /**
   * Sends one e-mail.
   *
   * @throws {Error} With a fixed message when the job is malformed; the error of the attempt otherwise.
   */
  public async handle(job: Job): Promise<void> {
    const organizationId = z.uuid().safeParse(job.organizationId);
    const email = emailSchema.safeParse(job.payload);
    if (!organizationId.success || !email.success) {
      throw new Error('Invalid organization deletion e-mail job.');
    }
    const outcome = await runWithOrganizationContext(
      {
        organizationId: organizationId.data,
        actor: { type: 'system', id: null },
        role: null,
        scopes: [],
      },
      () => this.deliver.execute({ sendId: job.id, email: email.data, signal: job.signal }),
    );
    this.logger.log(
      {
        jobId: job.id,
        organizationId: organizationId.data,
        step: email.data.kind,
        outcome,
      },
      'organization deletion e-mail handled',
    );
  }
  // #endregion
}
