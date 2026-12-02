# Quota Alerts

## Purpose

Sends email and Inbox notices when Billing reports a committed organization quota crossing.
Organization owns current administrator eligibility, Identity owns verified addresses, and
Notification Preferences owns the recipient's delivery settings.

## Public entry points

| Entry point                                           | Consumers             |
| ----------------------------------------------------- | --------------------- |
| `quota-alerts.module`                                 | organization-deletion |
| `public/erasure/erase-quota-alerts-organization-data` | organization-deletion |

`QuotaAlertsModule` exports `EraseQuotaAlertsOrganizationData`, which deletes one batch of the
crossing receipts of an organization deleted for good.

## Owned tables

`quota_alert_crossings`: one receipt per organization, metric and Billing quota version, with the
event that staged it and `created_at`. Primary key `(organization_id, metric, quota_version)`,
index on `created_at` for the sweep, organization policy of the kit with row-level security forced.
The kit owns the consumer receipts and, in `pgboss`, the tenant queues `quota.alert` and
`quota.alert.v2` and the system queue `quota.erase-crossings`.

## API

None.

## Events emitted

None.

## Events consumed

`quota.threshold-reached.v1` on `EVENTS`, durable `notification-service__notify-quota-threshold`, for
seats and storage. With `QUOTA_ALERTS_V2_ENABLED`, `quota.threshold-reached.v2` on `EVENTS`, durable
`notification-service__notify-quota-threshold-v2` (filter `evt.quota.threshold-reached.v2`), also
for the monthly `api-calls` and `automation-runs` allowances. Seat and storage crossings, from
either version, are staged on `quota.alert`; monthly allowances on `quota.alert.v2`. Each consumer
starts with new events on first enablement and keeps its position across restarts. An event from the Billing system principal claims its
crossing and stages one discovery job in the receipt transaction. A v2 metric this release cannot
describe is logged and acknowledged without an alert. The messaging kit retries receipt failures
with backoff and moves exhausted events to `EVENTS_DLQ`.

Once `organization.deleted.v1` of an organization is applied (organization lifecycle), every later
fact of it is dropped before any write: the handler reads the status first in its tenant
transaction, under the lock that orders it with the tombstone.

## Invariants

The signed tenant claim comes from the event or job scope. A crossing is identified by its
organization, metric and Billing quota version, which the v1 and v2 events of one seat or storage
crossing share: the first event inserts its receipt and stages the alert, its twin finds the
receipt and stages nothing, whichever queue the first one used. So a crossing gets one plan, one
email and one Inbox receipt per recipient, sourced from the first event. Discovery reads at most
100 accounts per page and enqueues separate Inbox and email jobs per recipient and event. Inbox
retries check the current Organization role before recording the receipt and `billing.inApp` in
one Inbox transaction. Email retries check `billing.email`, the current verified Identity address,
and live Organization membership in that order. Unavailable authorities cause a retry for the
affected channel. A revoked recipient cannot receive either channel. Queue data contains no
addresses or profile fields and the Inbox job carries only the source event and recipient
identifiers. `quota.alert` jobs keep the payload and occurrence keys, based on the claiming event,
of the releases before v2, whichever event version claimed the crossing.

## Transactions

The crossing receipt and the first job join the kit's tenant receipt transaction: the processed
event, the receipt and the job commit together. Each discovery job commits one page of recipient
jobs and its continuation in one transaction after the Organization call. Inbox commits its record
and outbox fact together, deduplicated by organization, recipient and source event. Email reads
preferences in a short tenant transaction before external calls. SMTP uses the job ID as the stable
Message-ID. A retry after a lost SMTP acknowledgement can result in another email. The sweep
deletes up to 500 receipts older than 45 days in one system transaction, the only access across
organizations.

## Decisions

Workers and subscriptions are enabled when Organization, Identity and the Notification signer are
configured. Both quota workers always run then, so accepted jobs drain whatever the flag says;
`QUOTA_ALERTS_V2_ENABLED` only adds the v2 consumer. Both quota queues retry four times with backoff
starting at ten seconds and capped at two minutes. Exhausted jobs go to the queue's dead-letter
queue. Completed jobs and dead letters are kept for seven days. A crossing receipt is kept 45 days
(`quota.erase-crossings`, hourly in UTC, always on): an event can be delivered again while `EVENTS`
keeps it (7 days), then copied into `EVENTS_DLQ` and replayed while that stream keeps it (30 days);
the rest is a margin for the copy. Operators enable each consumer before Billing starts publishing
its version.

Cutover to v2 runs both consumers, never v2 alone: v1 keeps covering seats and storage while Billing
may not yet publish v2 and during the gap before the new durable exists, and the crossing receipts
keep the twins from alerting twice. The order is: grant the v2 durable to the `notification` NATS
user, deploy this release with the flag off (it already records receipts for v1 crossings), set
`QUOTA_ALERTS_V2_ENABLED`, then enable `BILLING_QUOTA_THRESHOLD_V2_ENABLED` in Billing. The v1 consumer
and its durable are removed in a later change, once Billing stops publishing v1.

A rollback to a release before v2 keeps working the `quota.alert` jobs, whose shape is unchanged
and which carry every seat and storage alert, and ignores `quota_alert_crossings`. It does not
know `quota.alert.v2`: monthly allowance jobs still waiting there are dropped, so drain the queue
first: stop Billing's v2 publication or turn `QUOTA_ALERTS_V2_ENABLED` off, then wait until this
query, run as the migrator role, returns 0:

```sql
select count(*) from pgboss.job
 where name = 'quota.alert.v2' and state in ('created', 'retry', 'active');
```

An earlier release records no receipts: crossings handled during a rollback are not deduplicated
against their twins after the roll-forward.

Quota emails are English, with the French translation only for an account whose Identity language
is French. Each has a short preheader with the counts; monthly allowance emails say usage passed
the threshold and name the month and the reset date.
