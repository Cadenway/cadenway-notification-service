/**
 * The metrics this service can describe in a quota alert: the seat and storage stock quotas, and
 * the monthly allowances of public API calls and automation runs (`quota.threshold-reached.v2`).
 */
export const QUOTA_ALERT_METRICS = ['seats', 'storage', 'api-calls', 'automation-runs'] as const;

/** A metric of `QUOTA_ALERT_METRICS`. */
export type QuotaAlertMetric = (typeof QUOTA_ALERT_METRICS)[number];

/** Whether a Billing metric, an extensible value, is one this service can describe. */
export function isQuotaAlertMetric(metric: string): metric is QuotaAlertMetric {
  return (QUOTA_ALERT_METRICS as readonly string[]).includes(metric);
}

/**
 * Whether a metric is a monthly allowance (API calls, automation runs), whose alerts carry their
 * month on `quota.alert.v2`; seats and storage are stock quotas, alerted on `quota.alert`.
 */
export function isMonthlyQuotaAlertMetric(metric: QuotaAlertMetric): boolean {
  return metric === 'api-calls' || metric === 'automation-runs';
}
