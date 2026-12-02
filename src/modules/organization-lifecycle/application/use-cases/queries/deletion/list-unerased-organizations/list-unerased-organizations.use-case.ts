import type { OrganizationDeletionDirectory } from '../../../../ports/outbound/persistence/deletion/organization-deletion-directory.port.js';
import type { ListUnerasedOrganizationsInput } from './list-unerased-organizations.input.js';
import type { ListUnerasedOrganizationsOutput } from './list-unerased-organizations.output.js';

/** Lists tombstones whose erasure did not finish, for the sweep that resumes it. */
export class ListUnerasedOrganizations {
  // #region Constructor
  /** Binds the system directory. */
  public constructor(private readonly directory: OrganizationDeletionDirectory) {}
  // #endregion

  // #region Methods
  /** A bounded page, oldest deletion first. */
  public execute(input: ListUnerasedOrganizationsInput): Promise<ListUnerasedOrganizationsOutput> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100) {
      throw new RangeError('The page of unerased organizations holds 1 to 100 entries.');
    }
    return this.directory.listUnerased(input.deletedBefore, input.limit);
  }
  // #endregion
}
