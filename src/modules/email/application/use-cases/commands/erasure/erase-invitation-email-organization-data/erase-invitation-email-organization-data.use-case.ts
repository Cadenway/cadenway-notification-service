import type { InvitationEmailOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/invitation-email-organization-erasure.port.js';
import type { EraseInvitationEmailOrganizationDataInput } from './erase-invitation-email-organization-data.input.js';
import type { EraseInvitationEmailOrganizationDataOutput } from './erase-invitation-email-organization-data.output.js';

/**
 * Erases one batch of the invitation e-mail deliveries, their pending content by cascade of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class EraseInvitationEmailOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: InvitationEmailOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: EraseInvitationEmailOrganizationDataInput,
  ): Promise<EraseInvitationEmailOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
