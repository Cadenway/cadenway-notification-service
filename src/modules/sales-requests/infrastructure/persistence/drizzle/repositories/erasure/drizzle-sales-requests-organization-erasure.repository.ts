import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { SalesRequestsOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/sales-requests-organization-erasure.port.js';
import { salesRequestEmails } from '../../schemas/sales/sales-request-emails.schema.js';

/** Deletes the sales request e-mails of an organization, children first, in its tenant transaction. */
export class DrizzleSalesRequestsOrganizationErasure implements SalesRequestsOrganizationErasure {
  // #region Constructor
  /** Binds the tenant runner of the job's organization context. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows of the organization. */
  public eraseBatch(organizationId: string, limit: number): Promise<number> {
    return this.tenant.run((scope) =>
      eraseOrganizationRows(scope, [salesRequestEmails], organizationId, limit),
    );
  }
  // #endregion
}
