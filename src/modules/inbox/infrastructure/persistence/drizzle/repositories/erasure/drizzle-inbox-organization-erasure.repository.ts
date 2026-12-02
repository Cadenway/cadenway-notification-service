import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { InboxOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/inbox-organization-erasure.port.js';
import { inboxDeliveryAuthorizationAttempts } from '../../schemas/inbox/inbox-delivery-authorization-attempts.schema.js';
import { inboxGenerations } from '../../schemas/inbox/inbox-generations.schema.js';
import { inboxNotifications } from '../../schemas/inbox/inbox-notifications.schema.js';

/** Deletes the inbox notifications, their generations and their delivery authorization attempts of an organization, children first, in its tenant transaction. */
export class DrizzleInboxOrganizationErasure implements InboxOrganizationErasure {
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
        [inboxDeliveryAuthorizationAttempts, inboxNotifications, inboxGenerations],
        organizationId,
        limit,
      ),
    );
  }
  // #endregion
}
