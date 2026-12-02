/**
 * The retention statement of the quota crossing receipts, in one bounded system transaction across
 * organizations: the only access to `quota_alert_crossings` outside a tenant transaction.
 */
export interface QuotaCrossingRetentionStore {
  // #region Methods
  /**
   * Deletes a bounded batch of receipts recorded more than the given days ago.
   *
   * @returns How many receipts it erased.
   */
  eraseOlderThan(days: number): Promise<number>;
  // #endregion
}
