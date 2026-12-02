/** What a quota alert says: the Billing crossing snapshot and the recipient's language. */
export interface QuotaAlertEmailMessage {
  // #region Properties
  /** The stock quota or monthly allowance that reached its threshold. */
  readonly metric: 'seats' | 'storage' | 'api-calls' | 'automation-runs';

  /** The crossed percentage communicated by Billing. */
  readonly thresholdPercent: number;

  /** The committed usage at the crossing. */
  readonly used: number;

  /** The plan cap or monthly allowance at the crossing. */
  readonly limit: number;

  /** First instant (ISO 8601, UTC) of the measured month of a monthly allowance, otherwise null. */
  readonly periodStart: string | null;

  /** The BCP 47 language tag of the recipient's account. */
  readonly language: string;
  // #endregion
}
