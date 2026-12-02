import type { OrganizationDeletionDirectory } from '../../../../ports/outbound/persistence/deletion/organization-deletion-directory.port.js';
import type { ListInactiveOrganizationsInput } from './list-inactive-organizations.input.js';
import type { ListInactiveOrganizationsOutput } from './list-inactive-organizations.output.js';

/** Largest list an account job may check at once: far above the organizations of one account. */
const MAX_ORGANIZATIONS = 1_000;

/**
 * Tells an account job, which works across organizations (the activity digests), which of its
 * organizations wait for their deletion and which are deleted for good. Empty while the deletion is
 * not enabled.
 */
export class ListInactiveOrganizations {
  // #region Constructor
  /** Binds the system directory and whether the deletion events are applied. */
  public constructor(
    private readonly directory: OrganizationDeletionDirectory,
    private readonly enabled: boolean,
  ) {}
  // #endregion

  // #region Methods
  /** The inactive organizations among the given ones, with their status. */
  public async execute(
    input: ListInactiveOrganizationsInput,
  ): Promise<ListInactiveOrganizationsOutput> {
    if (input.organizationIds.length > MAX_ORGANIZATIONS) {
      throw new RangeError('Too many organizations to check at once.');
    }
    if (!this.enabled || input.organizationIds.length === 0) return [];
    const ids = [...new Set(input.organizationIds.map((id) => id.toLowerCase()))];
    return this.directory.listInactive(ids);
  }
  // #endregion
}
