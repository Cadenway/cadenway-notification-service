/**
 * The organizations still pending long after their deletion was due (organization lifecycle):
 * their cancellation was missed when a full scan of the tombstone export, started after that time,
 * holds no tombstone of them.
 */
export interface OverduePendingOrganizations {
  // #region Methods
  /** Pending organizations whose deletion was due before the instant (epoch milliseconds). */
  list(deleteBefore: number, limit: number): Promise<readonly string[]>;

  /**
   * Makes the organization active again, in its tenant transaction, when it is still pending and
   * overdue, and plans its held digests again; `false` when a fact applied meanwhile.
   */
  reactivate(organizationId: string, deleteBefore: number): Promise<boolean>;
  // #endregion
}
