/** What one retention sweep of the sales requests changed. */
export interface EraseSalesRequestsOutput {
  // #region Properties
  /** Pending deliveries settled `failed` because their job can no longer run. */
  readonly failed: number;

  /** Requests erased 30 days after their outcome. */
  readonly erased: number;
  // #endregion
}
