# Organization Lifecycle

## Purpose

Owns the deletion state of each organization as this service applied the deletion events of
organization-service: the highest `deletionSequence` applied, the pending deletion, and the
tombstone of an organization deleted for good. Every module that acts for an organization reads its
status here. It does not own the events, the e-mails or the erasure (organization deletion), nor the
deletion itself (organization-service).

## Public entry points

| Entry point                                       | Consumers                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `organization-lifecycle.module`                   | activity-digests, email, inbox, organization-deletion, quota-alerts, reminders, sales-requests |
| `public/deletion/apply-organization-deletion`     | organization-deletion                                                                          |
| `public/deletion/mark-organization-erased`        | organization-deletion                                                                          |
| `public/deletion/list-unerased-organizations`     | organization-deletion                                                                          |
| `public/deletion/list-overdue-organizations`      | organization-deletion                                                                          |
| `public/deletion/reactivate-overdue-organization` | organization-deletion                                                                          |
| `public/deletion/read-organization-status`        | activity-digests, email, inbox, quota-alerts, reminders, sales-requests                        |
| `public/deletion/list-inactive-organizations`     | activity-digests                                                                               |

## Owned tables

`organization_deletion_states` (migration `0016`): one row per organization whose deletion events
were applied, keyed by `organization_id`, with `status` (`active`, `pending`, `deleted`),
`applied_sequence`, the last `deletion_id`, the organization name while a deletion is pending,
`delete_at`, `deleted_at` and `erased_at`. A partial index on the unerased tombstones serves the
erasure sweep. Organization policy of the kit, row-level security forced. No personal data; the
tombstone is never removed.

## API

None.

## Events emitted

None.

## Events consumed

None: organization deletion applies the events through `ApplyOrganizationDeletion`.

## Invariants

- A scheduling or a cancellation applies only when its `deletionSequence` is greater than the
  highest applied; an older one changes nothing (`asyncapi/organization-service.yaml`, "Ordering of
  the deletion events"). The final deletion applies whatever was applied before, and every fact
  after the tombstone is dropped.
- A cancellation keeps the name of the scheduling only when it cancels the same deletion.
- `ReadOrganizationStatus` takes a shared transaction lock of the organization and a transition its
  exclusive form: a transaction that read `active` or `pending` commits before the tombstone, and a
  transaction that reads after the tombstone sees it. A handler reads the status first, in the
  tenant transaction it writes in, so nothing it admits survives the erasure.
- While `NOTIFICATION_ORGANIZATION_DELETION_ENABLED` is off, every organization reads `active` and
  nothing is read or locked.

- `ReactivateOverdueOrganization` makes a pending organization `active` again, under its exclusive
  lock, when its `deleteAt` is before the instant the caller gives; it keeps the applied sequence,
  so a later fact still applies by it and the final deletion still wins. A partial index on the
  pending `delete_at` serves `ListOverdueOrganizations`.

## Transactions

Transitions and status reads run in the tenant transaction of the organization, joined when the
caller already opened it (the event deduplicator, a job). `ListInactiveOrganizations` and
`ListUnerasedOrganizations` run in short system transactions, joined by an account job.

## Decisions

The state lives in this lower module so that every module can read it while organization deletion,
which erases every module, depends on them: no module cycle. The version of the organization the
events carry is never used for ordering.
