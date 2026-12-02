import type { QuotaAlert } from '../../../../models/alerts/quota-alert.model.js';

/** One threshold crossing accepted from the Billing event stream. */
export interface RequestQuotaAlertInput {
  // #region Properties
  /** The signed organization of the event. */
  readonly organizationId: string;

  /**
   * Billing's quota version of the crossing for the organization and metric, which the v1 and v2
   * events of one seat or storage crossing share.
   */
  readonly quotaVersion: number;

  /** The committed crossing. */
  readonly alert: QuotaAlert;
  // #endregion
}
