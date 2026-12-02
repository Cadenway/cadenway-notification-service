import type { ActivityDigestsOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/activity-digests-organization-erasure.port.js';
import type { EraseActivityDigestsOrganizationDataInput } from './erase-activity-digests-organization-data.input.js';
import type { EraseActivityDigestsOrganizationDataOutput } from './erase-activity-digests-organization-data.output.js';

/**
 * Erases one batch of the activity e-mail candidates and their authorization attempts (the account-owned occurrences stay and find no candidate of the organization) of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class EraseActivityDigestsOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: ActivityDigestsOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: EraseActivityDigestsOrganizationDataInput,
  ): Promise<EraseActivityDigestsOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
