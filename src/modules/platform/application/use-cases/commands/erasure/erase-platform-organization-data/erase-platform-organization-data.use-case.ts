import type { PlatformOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/platform-organization-erasure.port.js';
import type { ErasePlatformOrganizationDataInput } from './erase-platform-organization-data.input.js';
import type { ErasePlatformOrganizationDataOutput } from './erase-platform-organization-data.output.js';

/**
 * Erases one batch of the outbox rows that will never be relayed again (sent or failed; pending rows stay for the relay) of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class ErasePlatformOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: PlatformOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: ErasePlatformOrganizationDataInput,
  ): Promise<ErasePlatformOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
