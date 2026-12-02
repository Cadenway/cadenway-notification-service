import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import type { OrganizationDeletionFact } from '../../../../../application/models/deletion/organization-deletion-fact.model.js';
import type { OrganizationDeletionStore } from '../../../../../application/ports/outbound/transactions/deletion/organization-deletion-store.port.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../../application/ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import {
  INITIAL_ERASURE_CHAIN,
  type JobsOrganizationDeletionQueue,
} from '../../../../jobs/pg-boss/erasure/jobs-organization-deletion-queue.adapter.js';

/**
 * `OrganizationDeletionUnitOfWork` in the tenant transaction of the organization of the context:
 * in an event handler, the transaction of the deduplicator, so the processed event, the deletion
 * state (applied by the organization lifecycle, which joins it) and the jobs commit together.
 */
export class TenantOrganizationDeletionUnitOfWork implements OrganizationDeletionUnitOfWork {
  // #region Constructor
  /** Binds the tenant runner, the lifecycle transition and the jobs. */
  public constructor(
    private readonly tenant: TenantTransactionRunner,
    private readonly applyFact: (
      organizationId: string,
      fact: OrganizationDeletionFact,
    ) => ReturnType<OrganizationDeletionStore['apply']>,
    private readonly queue: JobsOrganizationDeletionQueue,
    private readonly resumeDigests: (organizationId: string) => Promise<void>,
  ) {}
  // #endregion

  // #region Methods
  /** Refuses a transaction of another organization. */
  public run<TResult>(
    organizationId: string,
    work: (store: OrganizationDeletionStore) => Promise<TResult>,
  ): Promise<TResult> {
    return this.tenant.run((scope) => {
      if (
        scope.kind !== 'tenant' ||
        scope.organizationId?.toLowerCase() !== organizationId.toLowerCase()
      ) {
        throw new Error('A deletion fact is applied in the transaction of its organization.');
      }
      return work({
        apply: (fact) => this.applyFact(organizationId, fact),
        stageEmail: (occurrenceKey, email) => this.queue.stageEmail(scope, occurrenceKey, email),
        stageErasure: () => this.queue.stageErasure(scope, INITIAL_ERASURE_CHAIN, 1),
        resumeActivity: () => this.resumeDigests(organizationId),
      });
    });
  }
  // #endregion
}
