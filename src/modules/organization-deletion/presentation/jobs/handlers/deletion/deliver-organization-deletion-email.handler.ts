import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';

import type { DeliverOrganizationDeletionEmail } from '../../../../application/use-cases/commands/deletion/deliver-organization-deletion-email/deliver-organization-deletion-email.use-case.js';

/** The payload of a job: the id of the staged content, nothing else. */
const payloadSchema = z.strictObject({ emailId: z.uuid() });

/**
 * Works `organization-deletion.send-email`, one job per e-mail of the deletion of an organization,
 * in the organization context of the job. Identity or SMTP failures fail the attempt, retried with
 * backoff; the last one discards the staged content and moves the job to its dead-letter queue,
 * which holds the id only. Logs carry ids only.
 */
export class DeliverOrganizationDeletionEmailHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(DeliverOrganizationDeletionEmailHandler.name);
  // #endregion

  // #region Constructor
  /** Binds the worker registry, the use case, the queue name and its attempts. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work'>,
    private readonly deliver: Pick<DeliverOrganizationDeletionEmail, 'execute'>,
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
   * Sends one e-mail.
   *
   * @throws {Error} With a fixed message when the job is malformed; the error of the attempt otherwise.
   */
  public async handle(job: Job): Promise<void> {
    const organizationId = z.uuid().safeParse(job.organizationId);
    const payload = payloadSchema.safeParse(job.payload);
    if (!organizationId.success || !payload.success) {
      throw new Error('Invalid organization deletion e-mail job.');
    }
    const outcome = await runWithOrganizationContext(
      {
        organizationId: organizationId.data,
        actor: { type: 'system', id: null },
        role: null,
        scopes: [],
      },
      () =>
        this.deliver.execute({
          organizationId: organizationId.data,
          emailId: payload.data.emailId,
          sendId: job.id,
          lastAttempt: job.attempt >= this.maxAttempts,
          signal: job.signal,
        }),
    );
    this.logger.log(
      {
        jobId: job.id,
        organizationId: organizationId.data,
        emailId: payload.data.emailId,
        outcome,
      },
      'organization deletion e-mail handled',
    );
  }
  // #endregion
}
