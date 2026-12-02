import type { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { OrganizationErasureUnitOfWork } from '../../../../../application/ports/outbound/transactions/erasure/organization-erasure-unit-of-work.port.js';

/**
 * `OrganizationErasureUnitOfWork` in the tenant transaction of the organization of the job's
 * context, under the transaction-scoped advisory lock `organization-erasure:<organization>`, which
 * a second erasure job of the same organization waits for.
 */
export class TenantOrganizationErasureUnitOfWork implements OrganizationErasureUnitOfWork {
  // #region Constructor
  /** Binds the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Takes the lock first, then runs the pass; the lock is released at the commit. */
  public run<TResult>(organizationId: string, work: () => Promise<TResult>): Promise<TResult> {
    const tenant = organizationId.toLowerCase();
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId?.toLowerCase() !== tenant) {
        throw new Error('An organization is erased in its own tenant transaction.');
      }
      await scope.db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`organization-erasure:${tenant}`}, 0))`,
      );
      return work();
    });
  }
  // #endregion
}
