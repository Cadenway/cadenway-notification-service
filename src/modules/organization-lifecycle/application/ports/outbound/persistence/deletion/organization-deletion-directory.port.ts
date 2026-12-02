/** Reads across organizations, in system transactions, for the account jobs and the sweeps. */
export interface OrganizationDeletionDirectory {
  // #region Methods
  /** The organizations among the given ones whose deletion is pending. */
  listPending(organizationIds: readonly string[]): Promise<readonly string[]>;

  /** Tombstones deleted before an instant (epoch milliseconds) whose erasure is not recorded. */
  listUnerased(deletedBefore: number, limit: number): Promise<readonly string[]>;
  // #endregion
}
