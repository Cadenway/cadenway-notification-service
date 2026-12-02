/**
 * The identity of a quota crossing within its organization: Billing's metric and quota version.
 * Billing publishes the v1 and v2 events of one seat or storage crossing in one transaction with
 * the same `version` and two ids, and asks a consumer moving from v1 to v2 to deduplicate them on
 * `organizationId`, `metric` and `version` (`quota.threshold-reached.v2`, AsyncAPI of
 * billing-service). The organization is the tenant of the job, so the key leaves it out. A job
 * staged by an earlier release has no version and keeps the identity of its event.
 */
export function quotaCrossingKey(eventId: string, metric: string, version: number | null): string {
  return version === null ? eventId : `crossing:${metric}:${String(version)}`;
}
