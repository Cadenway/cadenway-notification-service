import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import type { OrganizationDeletionStore } from '../../../../../application/ports/outbound/transactions/deletion/organization-deletion-store.port.js';
import type { OrganizationLifecycleUnitOfWork } from '../../../../../application/ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import { DrizzleOrganizationDeletionStore } from '../../repositories/deletion/drizzle-organization-deletion-store.repository.js';

/**
 * `OrganizationLifecycleUnitOfWork` in the tenant transaction of the organization of the request
 * context, joined when an event handler, a job or a caller already opened it.
 */
export class TenantOrganizationLifecycleUnitOfWork implements OrganizationLifecycleUnitOfWork {
  // #region Constructor
  /** Binds the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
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
        throw new Error('The deletion state is read in the transaction of its organization.');
      }
      return work(new DrizzleOrganizationDeletionStore(scope));
    });
  }
  // #endregion
}
