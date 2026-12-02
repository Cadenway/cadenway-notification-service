import type { InboxOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/inbox-organization-erasure.port.js';
import type { EraseInboxOrganizationDataInput } from './erase-inbox-organization-data.input.js';
import type { EraseInboxOrganizationDataOutput } from './erase-inbox-organization-data.output.js';

/**
 * Erases one batch of the inbox notifications, their generations and their delivery authorization attempts of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class EraseInboxOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: InboxOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: EraseInboxOrganizationDataInput,
  ): Promise<EraseInboxOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
