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
   * Days a receipt is kept after it was recorded. An event can be delivered again while `EVENTS`
   * keeps it (7 days) and while an operator can replay it from `EVENTS_DLQ` (30 days), as both
   * streams are defined in `compose.dev.yaml` and cadenway-ops; a twin delivered later than that
   * would alert a second time.
   */
  readonly erasedAfterDays: number;
  // #endregion
}

/** The retention of the quota crossing receipts: the 30 days of the dead-letter stream. */
export const quotaCrossingRetention: QuotaCrossingRetention = {
  erasedAfterDays: 30,
};
