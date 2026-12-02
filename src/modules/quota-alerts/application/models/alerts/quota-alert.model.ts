import type { QuotaAlertMetric } from './quota-alert-metric.model.js';

/** The committed quota data needed to deliver an administration email. */
export interface QuotaAlert {
  // #region Properties
  /** The Billing event that carried this alert first. */
  readonly eventId: string;

  /** The counter that crossed its threshold. */
  readonly metric: QuotaAlertMetric;

  /** The crossed percentage declared by Billing. */
  readonly thresholdPercent: number;

  /** The committed measured value. */
  readonly used: number;

  /** The committed plan limit or monthly allowance. */
  readonly limit: number;

  /** First instant (ISO 8601, UTC) of the measured month of a monthly allowance, otherwise null. */
  readonly periodStart: string | null;
  // #endregion
}
