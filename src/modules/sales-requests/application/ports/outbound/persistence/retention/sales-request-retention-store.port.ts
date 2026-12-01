/**
 * The retention statements of the sales requests, each in one bounded system transaction across
 * organizations: the only reads of `sales_request_emails` outside a tenant transaction.
 */
export interface SalesRequestRetentionStore {
  // #region Methods
  /**
   * Settles as `failed` a bounded batch of pending deliveries recorded more than the given hours
   * ago, whose job can no longer run.
   *
   * @returns How many deliveries it settled.
   */
  failPendingOlderThan(hours: number): Promise<number>;

  /**
   * Deletes a bounded batch of requests settled more than the given days ago, with their
   * addresses and message.
   *
   * @returns How many requests it erased.
   */
  eraseSettledOlderThan(days: number): Promise<number>;
  // #endregion
}
