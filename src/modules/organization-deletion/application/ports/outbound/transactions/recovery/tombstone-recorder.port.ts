import type { DeletedOrganizationTombstone } from '../../../../models/recovery/deleted-organization-tombstone.model.js';

/**
 * Applies a tombstone of the export as the final deletion of its organization, in the tenant
 * context and transaction of that organization, with the same side effects as
 * `organization.deleted.v1`: the last e-mail to the owner and the erasure, unless the deletion was
 * already applied.
 */
export interface TombstoneRecorder {
  // #region Methods
  /** `applied` when the deletion was missed until now, `dropped` when it was already applied. */
  record(tombstone: DeletedOrganizationTombstone): Promise<'applied' | 'stale' | 'dropped'>;
  // #endregion
}
