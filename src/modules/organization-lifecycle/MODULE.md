# Organization Lifecycle

## Purpose

Owns the deletion state of each organization as this service applied the deletion events of
organization-service and the reconciliation of its stops: the highest `deletionSequence` applied,
the highest whose scheduling or cancellation e-mail was staged, the pending deletion, the terminal
fence of a final deletion observed before its tombstone, and the tombstone of an organization
deleted for good. Every module that acts for an organization reads its
status here. It does not own the events, the e-mails or the erasure (organization deletion), nor the
deletion itself (organization-service).

## Public entry points

| Entry point                                       | Consumers                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `organization-lifecycle.module`                   | activity-digests, email, inbox, organization-deletion, quota-alerts, reminders, sales-requests |
| `public/deletion/apply-organization-deletion`     | organization-deletion                                                                          |
| `public/deletion/mark-organization-erased`        | organization-deletion                                                                          |
| `public/deletion/list-unerased-organizations`     | organization-deletion                                                                          |
| `public/deletion/list-organization-stops`         | organization-deletion                                                                          |
| `public/deletion/reconcile-organization-deletion` | organization-deletion                                                                          |
| `public/deletion/read-organization-status`        | activity-digests, email, inbox, quota-alerts, reminders, sales-requests                        |
| `public/deletion/list-inactive-organizations`     | activity-digests                                                                               |

## Owned tables

`organization_deletion_states` (migrations `0016` and `0017`): one row per organization whose
deletion events were applied, keyed by `organization_id`, with `status` (`active`, `pending`,
`deleted`), `applied_sequence`, `emailed_sequence` (at most `applied_sequence`), the last
`deletion_id`, the organization name of the scheduling (none when reconciled from an export),
`delete_at` (set exactly while pending), `deleted_at`, `erased_at`, `terminal_fence` and its
nullable `final_sequence`. A partial index on the unerased tombstones serves the erasure sweep; one
on the pending `(delete_at, organization_id)` serves `ListOrganizationStops`. Organization policy of
the kit, row-level security forced. No personal data; the tombstone is never removed.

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
- The e-mail of a scheduling or a cancellation is due exactly once: when its `deletionSequence` is
  at least the applied one and greater than `emailed_sequence`, which it then becomes; never behind
  the terminal fence (`x-consumers` of notification-service). A scheduling not newer than the state
  gives its name to the reconciled scheduling of the same deletion.
- `ReconcileOrganizationDeletion` applies what organization-service answered, state only, against
  the sequence held under the exclusive lock ("Reconciliation of the stops"): a pending deletion
  newer than the state stops the organization and records `deleteAt`, the deletion and the
  sequence; a release at least as recent as a pending state starts it again and records the
  sequence as the cancellation, and a newer release of an organization already active (a
  cancellation applied meanwhile) only advances its sequence, so a delayed event between the two
  stays stale; a final deletion sets the terminal fence, whatever the sequence,
  and keeps the status. Behind the fence every scheduling, cancellation or reconciliation is
  `dropped`; the final deletion still applies and writes the tombstone.
- `ReadOrganizationStatus` takes a shared transaction lock of the organization and a transition its
  exclusive form: a transaction that read `active` or `pending` commits before the tombstone, and a
  transaction that reads after the tombstone sees it. A handler reads the status first, in the
  tenant transaction it writes in, so nothing it admits survives the erasure.
- While `NOTIFICATION_ORGANIZATION_DELETION_ENABLED` is off, every organization reads `active` and
  nothing is read or locked.

## Transactions

Transitions and status reads run in the tenant transaction of the organization, joined when the
caller already opened it (the event deduplicator, a job). `ListInactiveOrganizations`,
`ListUnerasedOrganizations` and `ListOrganizationStops` run in short system transactions, joined by
an account job.

## Decisions

The state lives in this lower module so that every module can read it while organization deletion,
which erases every module, depends on them: no module cycle. The version of the organization the
events carry is never used for ordering. The e-mailed sequence lives beside the applied one, under
the same lock, since the rule that makes an e-mail due compares both and the fence. Migration `0017`
only adds defaulted columns and checks the previous version's writes satisfy, and relaxes the
pending check so a reconciled stop may have no name.

Rollout rule, minimum rollback target: step 1 of the reconciliation of the stops (a scheduling listed by
`GET /internal/v1/pending-organization-deletions` that no event applied) and step 2 (a newer
`pending-deletion` answer of the lookup for another deletion) write a nameless reconciled pending
state: a `pending` row whose `organization_name` is `null`, since the exports carry no name. The
aggregate validation of the previous release (`OrganizationDeletionState` refuses a `pending`
state without an organization name) cannot load such a row, and that release also ignores the
terminal fence. No such row can exist before organization-service enables
`ORGANIZATION_DELETION_ENABLED`, never switched on so far: until then nothing is pending. The
rollout order puts every replica of this service on this release, with
`NOTIFICATION_ORGANIZATION_DELETION_ENABLED` on, before that switch; from the switch on, this
release is the minimum rollback target of notification-service.
