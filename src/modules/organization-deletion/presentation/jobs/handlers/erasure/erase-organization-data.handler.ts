import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';

import type { EraseOrganizationData } from '../../../../application/use-cases/commands/erasure/erase-organization-data/erase-organization-data.use-case.js';

/** The payload of a round: its chain and number. */
const roundSchema = z.strictObject({
  chain: z.string().regex(/^[a-z0-9:-]{1,64}$/u),
  round: z.number().int().min(1),
});

/**
 * Works `organization-deletion.erase`, one round of the erasure of an organization deleted for
 * good, in the organization context of the job, so each batch runs in its tenant transaction.
 * A failed round is retried with backoff; it is idempotent.
 */
export class EraseOrganizationDataHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(EraseOrganizationDataHandler.name);
  // #endregion

  // #region Constructor
  /** Binds the worker registry, the use case and the queue name. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work'>,
    private readonly erase: Pick<EraseOrganizationData, 'execute'>,
    private readonly queueName: string,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the worker of the queue. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.jobs.work(this.queueName, (job: Job) => this.handle(job));
  }

  /**
   * Runs one round.
   *
   * @throws {Error} With a fixed message when the job is malformed; the error of the batch otherwise.
   */
  public async handle(job: Job): Promise<void> {
    const organizationId = z.uuid().safeParse(job.organizationId);
    const payload = roundSchema.safeParse(job.payload);
    if (!organizationId.success || !payload.success) {
      throw new Error('Invalid organization erasure job.');
    }
    const { erased, finished } = await runWithOrganizationContext(
      {
        organizationId: organizationId.data,
        actor: { type: 'system', id: null },
        role: null,
        scopes: [],
      },
      () =>
        this.erase.execute({
          organizationId: organizationId.data,
          chain: payload.data.chain,
          round: payload.data.round,
          signal: job.signal,
        }),
    );
    this.logger.log(
      { jobId: job.id, organizationId: organizationId.data, ...payload.data, erased, finished },
      finished ? 'organization erased' : 'organization erasure continues',
    );
  }
  // #endregion
}
