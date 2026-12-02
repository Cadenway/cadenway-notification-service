import type { TransactionScope } from '@cadenway/nest-common/database';
import type { JobsService } from '@cadenway/nest-jobs';

import type { OrganizationDeletionEmail } from '../../../../application/models/deletion/organization-deletion-email.model.js';
import { stageOrganizationDeletionEmail } from '../../../persistence/drizzle/repositories/deletion/drizzle-organization-deletion-emails.repository.js';

/** Name of the chain of rounds the final deletion starts. */
export const INITIAL_ERASURE_CHAIN = 'initial';

/**
 * Enqueues the jobs of the deletion of an organization in the caller's tenant transaction: one
 * e-mail job per occurrence key (deletion and step, or the final deletion of the organization),
 * whose content is staged in `organization_deletion_emails` and whose payload is the id of that row,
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
  /** Stages the content of the e-mail once, and its job with the id of the row only. */
  public async stageEmail(
    scope: TransactionScope,
    occurrenceKey: string,
    email: OrganizationDeletionEmail,
  ): Promise<void> {
    if (scope.organizationId === null) throw new Error('A deletion e-mail has an organization.');
    const emailId = await stageOrganizationDeletionEmail(
      scope,
      scope.organizationId,
      occurrenceKey,
      email,
    );
    if (emailId === null) return;
    await this.jobs.enqueue(scope, this.queues.email, { emailId }, { occurrenceKey: emailId });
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
