/** What one erasure round did. */
export interface EraseOrganizationDataOutput {
  // #region Properties
  /** Rows deleted in this round, cascades excluded. */
  readonly erased: number;

  /** Whether every module is erased; otherwise the next round is enqueued. */
  readonly finished: boolean;
  // #endregion
}
