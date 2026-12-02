import type { SalesRequestsOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/sales-requests-organization-erasure.port.js';
import type { EraseSalesRequestsOrganizationDataInput } from './erase-sales-requests-organization-data.input.js';
import type { EraseSalesRequestsOrganizationDataOutput } from './erase-sales-requests-organization-data.output.js';

/**
 * Erases one batch of the sales request e-mails of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class EraseSalesRequestsOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: SalesRequestsOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: EraseSalesRequestsOrganizationDataInput,
  ): Promise<EraseSalesRequestsOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
