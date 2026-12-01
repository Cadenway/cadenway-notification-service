/**
 * The retention statements of the sales requests, each in one bounded system transaction across
 * organizations: the only reads of `sales_request_emails` outside a tenant transaction.
 */
export interface SalesRequestRetentionStore {
  // #region Methods
  /**
   * Settles a bounded batch of deliveries left `pending` or `sending` whose job can no longer run
   * (deleted, completed, failed or cancelled in the job queue): `pending` ones become `failed`,
   * `sending` ones `unconfirmed`. A delivery whose job is waiting, retrying or running is kept.
   *
   * @returns How many deliveries it settled `failed` and `unconfirmed`.
   */
  settleStranded(): Promise<{ readonly failed: number; readonly unconfirmed: number }>;

  /**
   * Deletes a bounded batch of requests settled more than the given days ago, with their
   * addresses and message.
   *
   * @returns How many requests it erased.
   */
  eraseSettledOlderThan(days: number): Promise<number>;
  // #endregion
}
