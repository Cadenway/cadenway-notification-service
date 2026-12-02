import type { QuotaAlert } from '../../../../models/alerts/quota-alert.model.js';

/** Writes of one accepted crossing, bound to the transaction of its unit of work. */
export interface QuotaAlertIntakeStore {
  // #region Methods
  /**
   * Records the receipt of the crossing, identified in the organization of the transaction by the
   * alert's metric and Billing's quota version, with the alert's event as its source.
   *
   * @returns `true` when this call recorded it, `false` when a receipt already existed.
   */
  claimCrossing(alert: QuotaAlert, quotaVersion: number): Promise<boolean>;

  /** Stages the first discovery page of the alert on the queue of its event version. */
  stageFirstPage(alert: QuotaAlert): Promise<void>;
  // #endregion
}
