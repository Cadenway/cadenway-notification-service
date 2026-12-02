# Quota Alerts

## Purpose

Sends email and Inbox notices when Billing reports a committed organization quota crossing.
Organization owns current administrator eligibility, Identity owns verified addresses, and
Notification Preferences owns the recipient's delivery settings.

## Public entry points

None.

## Owned tables

None. The kit owns the consumer receipts and the tenant queue `quota.alert` in `pgboss`.

## API

None.

## Events emitted

None.

## Events consumed

`quota.threshold-reached.v1` on `EVENTS`, durable `notification-service__notify-quota-threshold`, for
seats and storage. With `QUOTA_ALERTS_V2_ENABLED`, `quota.threshold-reached.v2` on `EVENTS`, durable
`notification-service__notify-quota-threshold-v2` (filter `evt.quota.threshold-reached.v2`), also
for the monthly `api-calls` and `automation-runs` allowances. Each consumer starts with new events on
first enablement and keeps its position across restarts. An event from the Billing system principal
stages one discovery job in the receipt transaction. A v2 metric this release cannot describe is
logged and acknowledged without an alert. The messaging kit retries receipt failures with backoff and moves exhausted events to `EVENTS_DLQ`.

## Invariants

The signed tenant claim comes from the event or job scope. A crossing is identified by its
organization, metric and Billing quota version: every job occurrence key starts with that crossing
key, so the v1 and v2 events of one seat or storage crossing, which share their version, stage one
plan, one email and one Inbox receipt per recipient, sourced from the first event staged. Discovery
reads at most 100 accounts per page and enqueues separate Inbox and email jobs per recipient and crossing. Inbox retries check the
current Organization role before recording the receipt and `billing.inApp` in one Inbox transaction.
Email retries check `billing.email`, the current verified Identity address, and live Organization
membership in that order. Unavailable authorities cause a retry for the affected channel. A revoked
recipient cannot receive either channel. Queue data contains no addresses or profile fields and the
Inbox job carries only the source event and recipient identifiers.

## Transactions

The first job joins the kit's tenant receipt transaction. Each discovery job commits one page of
recipient jobs and its continuation in one transaction after the Organization call. Inbox commits its
record and outbox fact together, deduplicated by organization, recipient and source event. Email reads
preferences in a short tenant transaction before external calls. SMTP uses the job ID as the stable
Message-ID. A retry after a lost SMTP acknowledgement can result in another email.

## Decisions

Workers and subscription are enabled when Organization, Identity and the Notification signer are
configured. The quota queue retries four times with backoff starting at ten seconds and capped at two
minutes. Exhausted jobs go to the queue's dead-letter queue. Completed jobs and dead letters are kept
for seven days, which bounds the cross-version deduplication window: Billing appends both twins in
one transaction, so they arrive within that window. Operators enable each consumer before Billing
starts publishing its version.

Cutover to v2 runs both consumers, never v2 alone: v1 keeps covering seats and storage while Billing
may not yet publish v2 and during the gap before the new durable exists, and the shared crossing key
keeps the twins from alerting twice. The order is: grant the v2 durable to the `notification` NATS
user, deploy this release with the flag off (jobs are already keyed by crossing), set
`QUOTA_ALERTS_V2_ENABLED`, then enable `BILLING_QUOTA_THRESHOLD_V2_ENABLED` in Billing. The v1 consumer
and its durable are removed in a later change, once Billing stops publishing v1. Seat and storage
emails keep their French copy; the monthly allowance emails are English with a French translation
chosen by the account language, French by default.
