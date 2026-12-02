import type { TransactionScope } from '@cadenway/nest-common/database';
import type { JobsService } from '@cadenway/nest-jobs';

import type { OrganizationDeletionEmail } from '../../../../application/models/deletion/organization-deletion-email.model.js';

/** Name of the chain of rounds the final deletion starts. */
export const INITIAL_ERASURE_CHAIN = 'initial';

/**
 * Enqueues the jobs of the deletion of an organization in the caller's tenant transaction: one
 * e-mail job per occurrence key (deletion and step, or the final deletion of the organization),
 * and the erasure rounds, keyed by chain and round, so a repeated enqueue is a no-op while the job
 * row exists (the deletion state stays the source of truth beyond that).
 */
export class JobsOrganizationDeletionQueue {
  // #region Constructor
  /** Binds the job producer and the queue names of the configuration. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'enqueue'>,
    private readonly queues: { readonly email: string; readonly erase: string },
  ) {}
  // #endregion

  // #region Methods
  /** Stages the e-mail job. The payload holds no address. */
  public async stageEmail(
    scope: TransactionScope,
    occurrenceKey: string,
    email: OrganizationDeletionEmail,
  ): Promise<void> {
    await this.jobs.enqueue(scope, this.queues.email, email, { occurrenceKey });
  }

  /** Stages one erasure round of a chain. */
  public async stageErasure(scope: TransactionScope, chain: string, round: number): Promise<void> {
    await this.jobs.enqueue(
      scope,
      this.queues.erase,
      { chain, round },
      { occurrenceKey: `erase:${chain}:${String(round)}` },
    );
  }
  // #endregion
}
