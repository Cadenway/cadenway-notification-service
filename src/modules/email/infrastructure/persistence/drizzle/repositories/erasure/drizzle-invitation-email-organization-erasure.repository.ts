import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { InvitationEmailOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/invitation-email-organization-erasure.port.js';
import invitationEmailDeliveries from '../../schemas/invitation-email/invitation-email-deliveries.schema.js';

/** Deletes the invitation e-mail deliveries, their pending content by cascade of an organization, children first, in its tenant transaction. */
export class DrizzleInvitationEmailOrganizationErasure implements InvitationEmailOrganizationErasure {
  // #region Constructor
  /** Binds the tenant runner of the job's organization context. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows of the organization. */
  public eraseBatch(organizationId: string, limit: number): Promise<number> {
    return this.tenant.run((scope) =>
      eraseOrganizationRows(scope, [invitationEmailDeliveries], organizationId, limit),
    );
  }
  // #endregion
}
