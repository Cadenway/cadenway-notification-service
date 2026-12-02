import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { QuotaAlertsOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/quota-alerts-organization-erasure.port.js';
import { quotaAlertCrossings } from '../../schemas/alerts/quota-alert-crossings.schema.js';

/** Deletes the quota crossing receipts of an organization, children first, in its tenant transaction. */
export class DrizzleQuotaAlertsOrganizationErasure implements QuotaAlertsOrganizationErasure {
  // #region Constructor
  /** Binds the tenant runner of the job's organization context. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows of the organization. */
  public eraseBatch(organizationId: string, limit: number): Promise<number> {
    return this.tenant.run((scope) =>
      eraseOrganizationRows(scope, [quotaAlertCrossings], organizationId, limit),
    );
  }
  // #endregion
}
