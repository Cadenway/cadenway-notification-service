/**
 * Interface QuotaCrossingRetention
 *
 * @description
 * How long the receipt of a staged quota crossing is kept to recognise its twin of the other event
 * version, then erased.
 */
export interface QuotaCrossingRetention {
  // #region Properties
  /**
   * Days a receipt is kept after it was recorded. A twin can be delivered while `EVENTS` keeps it
   * (7 days), then, once its consumer gave up, copied into `EVENTS_DLQ` by the dead-letter worker
   * and replayed by an operator while that stream keeps it (30 days), as both streams are defined
   * in `compose.dev.yaml` and cadenway-ops. 45 days cover those 37 days, the delay of the copy and
   * a margin; a twin delivered later than that would alert a second time.
   */
  readonly erasedAfterDays: number;
  // #endregion
}

/** The retention of the quota crossing receipts: the whole replay window of a twin, with a margin. */
export const quotaCrossingRetention: QuotaCrossingRetention = {
  erasedAfterDays: 45,
};
