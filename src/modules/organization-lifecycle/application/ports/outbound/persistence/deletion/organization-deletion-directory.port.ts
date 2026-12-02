/** Reads across organizations, in system transactions, for the account jobs and the sweeps. */
export interface OrganizationDeletionDirectory {
  // #region Methods
  /** The organizations among the given ones whose deletion is pending or done, with that status. */
  listInactive(
    organizationIds: readonly string[],
  ): Promise<
    readonly { readonly organizationId: string; readonly status: 'pending' | 'deleted' }[]
  >;

  /**
   * The pending organizations without a terminal fence, ordered by `deleteAt` (epoch milliseconds)
   * then id, strictly after the given stop.
   */
  listStops(
    after: { readonly deleteAt: number; readonly organizationId: string } | null,
    limit: number,
  ): Promise<readonly { readonly organizationId: string; readonly deleteAt: number }[]>;

  /** Tombstones deleted before an instant (epoch milliseconds) whose erasure is not recorded. */
  listUnerased(deletedBefore: number, limit: number): Promise<readonly string[]>;
  // #endregion
}
