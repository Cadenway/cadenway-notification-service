import type { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { outboxEvents } from '@cadenway/nest-messaging/outbox/schema';
import { inArray } from 'drizzle-orm';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { PlatformOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/platform-organization-erasure.port.js';

/** Deletes the outbox rows that will never be relayed again (sent or failed; pending rows stay for the relay) of an organization, in its tenant transaction. The outbox has no index on the organization; the
 * relay purges sent rows after 7 days, so the scan stays bounded. */
export class DrizzlePlatformOrganizationErasure implements PlatformOrganizationErasure {
  // #region Constructor
  /** Binds the tenant runner of the job's organization context. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows of the organization. */
  public eraseBatch(organizationId: string, limit: number): Promise<number> {
    return this.tenant.run((scope) =>
      eraseOrganizationRows(
        scope,
        [{ table: outboxEvents, condition: inArray(outboxEvents.status, ['sent', 'failed']) }],
        organizationId,
        limit,
      ),
    );
  }
  // #endregion
}
