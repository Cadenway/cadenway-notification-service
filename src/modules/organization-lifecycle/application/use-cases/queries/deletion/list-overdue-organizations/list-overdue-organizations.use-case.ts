import type { OrganizationDeletionDirectory } from '../../../../ports/outbound/persistence/deletion/organization-deletion-directory.port.js';
import type { ListOverdueOrganizationsInput } from './list-overdue-organizations.input.js';
import type { ListOverdueOrganizationsOutput } from './list-overdue-organizations.output.js';

/** Lists the pending organizations whose deletion is long overdue, for the recovery. */
export class ListOverdueOrganizations {
  // #region Constructor
  /** Binds the system directory. */
  public constructor(private readonly directory: OrganizationDeletionDirectory) {}
  // #endregion

  // #region Methods
  /** A bounded page, oldest deletion first. */
  public execute(input: ListOverdueOrganizationsInput): Promise<ListOverdueOrganizationsOutput> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100) {
      throw new RangeError('The page of overdue organizations holds 1 to 100 entries.');
    }
    return this.directory.listOverduePending(input.deleteBefore, input.limit);
  }
  // #endregion
}
