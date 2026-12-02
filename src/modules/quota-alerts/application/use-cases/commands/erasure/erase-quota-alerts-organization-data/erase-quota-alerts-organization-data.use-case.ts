import type { QuotaAlertsOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/quota-alerts-organization-erasure.port.js';
import type { EraseQuotaAlertsOrganizationDataInput } from './erase-quota-alerts-organization-data.input.js';
import type { EraseQuotaAlertsOrganizationDataOutput } from './erase-quota-alerts-organization-data.output.js';

/**
 * Erases one batch of the quota crossing receipts of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class EraseQuotaAlertsOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: QuotaAlertsOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: EraseQuotaAlertsOrganizationDataInput,
  ): Promise<EraseQuotaAlertsOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
