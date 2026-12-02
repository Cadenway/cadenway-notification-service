import type { OrganizationDeletionDirectory } from '../../../../ports/outbound/persistence/deletion/organization-deletion-directory.port.js';
import type { ListOrganizationStopsInput } from './list-organization-stops.input.js';
import type { ListOrganizationStopsOutput } from './list-organization-stops.output.js';

/**
 * Lists, for the reconciliation of the stops, the organizations still pending and not fenced: the
 * stops whose deletion organization-service may have cancelled or finalized without this service
 * seeing it. A fenced stop waits for its tombstone and needs no lookup.
 */
export class ListOrganizationStops {
  // #region Constructor
  /** Binds the system directory. */
  public constructor(private readonly directory: OrganizationDeletionDirectory) {}
  // #endregion

  // #region Methods
  /** A bounded page, earliest deletion first, stable across pages. */
  public execute(input: ListOrganizationStopsInput): Promise<ListOrganizationStopsOutput> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100) {
      throw new RangeError('The page of organization stops holds 1 to 100 entries.');
    }
    return this.directory.listStops(input.after, input.limit);
  }
  // #endregion
}
