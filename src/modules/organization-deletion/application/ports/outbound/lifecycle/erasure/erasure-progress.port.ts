/** Where the erasure of deleted organizations stands, on their tombstones (organization lifecycle). */
export interface ErasureProgress {
  // #region Methods
  /** Records that every module erased the organization, in its tenant transaction. */
  markErased(organizationId: string): Promise<void>;

  /** Tombstones deleted before the instant (epoch milliseconds) whose erasure is not recorded. */
  listUnerased(deletedBefore: number, limit: number): Promise<readonly string[]>;
  // #endregion
}
