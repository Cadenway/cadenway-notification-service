import type { OrganizationStopReconciliation } from '../../../../models/recovery/organization-stop-reconciliation.model.js';
import type { OrganizationStop } from '../../../../models/recovery/organization-stop.model.js';

/** The local stops of the pending deletions (organization lifecycle) and their reconciliation. */
export interface OrganizationStops {
  // #region Methods
  /**
   * The pending organizations without a terminal fence, by `deleteAt` then id, strictly after
   * the given stop (`null` for the first page); at most `limit`, from 1 to 100.
   */
  list(after: OrganizationStop | null, limit: number): Promise<readonly OrganizationStop[]>;

  /**
   * Applies one reconciliation in the tenant transaction of the organization, against the
   * sequence held at that moment; a release that applied also plans again the digests it held.
   * Sends no e-mail. `applied` when the state changed.
   */
  reconcile(
    organizationId: string,
    reconciliation: OrganizationStopReconciliation,
  ): Promise<'applied' | 'stale' | 'dropped'>;
  // #endregion
}
