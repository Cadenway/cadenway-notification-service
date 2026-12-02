# Organization Deletion

## Purpose

Applies the deletion of organizations for this service (`asyncapi/organization-service.yaml`,
`x-consumers` of notification-service): it consumes the three deletion events, e-mails the owner at
each step, erases the data every module keeps of a deleted organization, recovers the deletions it
missed from the tombstone export of organization-service, and reconciles the stops of the reminders
and digests with organization-service after each full scan of that export. The deletion state
belongs to
organization lifecycle; each module erases its own tables through its public erasure.

## Public entry points

None.

## Owned tables

`organization_deletion_recovery` (migrations `0016` and `0017`): the positions of this service in
`GET /internal/v1/deleted-organizations`, one row keyed `deleted-organizations`: the opaque cursor of
the next incremental page, the cursor of the daily full rescan in progress with when it started,
and when the last full scan reached the end of the export; and the progress of the reconciliation
of the stops: the generation the last full scan requested (`reconciliation_generation`), the last
one reconciled (`reconciled_generation`), whether a full scan queued the next one
(`reconciliation_queued`), the cursor of the pending deletions in the generation,
whether they reached their end (`pending_complete`), and the last local stop looked up. System
policy only, row-level security forced.

`organization_deletion_reconciliation_listings` (migration `0017`): the organizations the pending
deletions listed in a generation, keyed `(generation, organization_id)`, deleted once their
generation is reconciled or a newer one requested. System policy only, row-level security forced.

`organization_deletion_emails` (migration `0016`): the content of each deletion e-mail not sent yet
(the step, the owner's account id, the organization name, the dates of the scheduling), one row per
organization and occurrence key. The e-mail job carries the id of its row only and deletes it once
the e-mail left, was skipped, or failed its last attempt; the erasure leaves it to the job, so the
last e-mail still goes out. Organization policy of the kit, row-level security forced.

The kit owns, in `pgboss`, the tenant queues
`organization-deletion.send-email` and `organization-deletion.erase` and the system queue
`organization-deletion.recover`.

## API

None. It calls, of organization-service, `GET /internal/v1/deleted-organizations`
(`listDeletedOrganizationsInternal`), `GET /internal/v1/pending-organization-deletions`
(`listPendingOrganizationDeletionsInternal`) and
`POST /internal/v1/organization-deletion-states/lookup` (`getOrganizationDeletionStatesInternal`),
as the system actor `notification-service`, without an organization, and
`GET /internal/v1/users/{userId}/notification-recipient` of identity-service.

## Events emitted

None.

## Events consumed

With `NOTIFICATION_ORGANIZATION_DELETION_ENABLED`, on `EVENTS`, from the whole retained stream:

- `organization.deleted.v1`, durable `notification-service__apply-organization-deleted`;
- `organization.deletion-scheduled.v1`, durable
  `notification-service__apply-organization-deletion-scheduled`;
- `organization.deletion-cancelled.v1`, durable
  `notification-service__apply-organization-deletion-cancelled`.

Each runs in the tenant transaction of its organization, deduplicated on the event id.

## Invariants

- A scheduling newer than the applied `deletionSequence` makes the organization `pending`, which
  stops its reminders and digests; a newer cancellation makes it `active` again. An older fact
  changes no state.
- A scheduling or a cancellation e-mails the owner (the actor) exactly once, when its
  `deletionSequence` is at least the applied one and greater than the last e-mailed one, and never
  behind the terminal fence: the scheduling with the organization name, the deletion date and
  "Cancel deletion" to the organization picker (`/organizations`), the cancellation with the name
  of the scheduling when it was seen. So the event of a transition the reconciliation already
  applied still sends its e-mail; an older event sends none.
- `organization.deleted.v1` is final: whatever was applied, it writes the tombstone, e-mails
  `ownerUserId` with `organization.name` once per organization and stages the erasure; every later
  fact of the organization, in any module, is dropped. A tombstone of the export has the same
  effects, unless the deletion was already applied, in which case nothing is sent again.
- The erasure deletes, module after module, the inbox notifications, generations and attempts, the
  reminders, their generations and attempts, the activity e-mail candidates and attempts, the
  invitation e-mail deliveries and their pending content, the quota crossing receipts and the sales
  request e-mails of the organization, and emits no event. Each pass deletes at most 500 rows per
  module in one tenant transaction that holds the exclusive erasure lock of the organization
  (`organization-erasure:<organization>`), so overlapping erasure jobs never run a pass at the same
  time. Only a pass that finds nothing left records the end of the erasure on the tombstone, in the
  same locked transaction. A round runs at most 50 passes, then enqueues the next. Preferences
  belong to accounts, not organizations, and are kept.
- E-mail job payloads carry the id of the staged content only; Identity gives the current verified
  address, language and time zone at the send, and an account without one gets nothing.
- The erasure also deletes, through the platform module, the `sent` and `failed` outbox rows of the
  organization, which will never be relayed again, and keeps its `pending` rows for the relay.
- A newer cancellation also plans again at once, through activity digests, every account whose
  digest items of the organization waited for the deletion.

- Each full scan of the tombstone export that reaches its end requests a new generation of the
  reconciliation of the stops (`asyncapi/organization-service.yaml`, "Reconciliation of the
  stops"), which stays pending until reconciled; a full scan that ends while one is pending never
  replaces it but queues the next, which starts when it is reconciled. Every run continues the
  pending generation, even when its scans of the tombstones fail, state only, sending no e-mail,
  within 20 pages (of pending deletions or of local stops, each with at most one lookup). Step 1
  walks the pending deletions from the kept cursor, across runs, and applies each listed one newer
  than the state as a missed scheduling, each in the tenant transaction of its organization, then
  records the page's listings and next cursor. Step 2 starts only once that walk reached
  `nextCursor: null` in the generation, and looks up, 100 per call, from the last stop recorded
  after each page, every local stop (pending, not fenced, with or without the name of its
  scheduling) the walk did not list, applying each answer in the tenant transaction of its
  organization against the sequence held then: `active` at least as recent releases the stop,
  plans its held digests at once and lets its reminders fire at their next check; a newer
  `pending-deletion` is applied as the scheduling; `deleted` records the terminal fence, which
  drops every later scheduling or cancellation while the tombstone, its last e-mail and the erasure
  still come from `organization.deleted.v1` or the tombstone export. Any other answer and `unknown`
  (logged as a warning) keep the stop; an error, `404` or `503` keeps the stop and the generation
  pending at the position reached, for the next run. A refused cursor walks the generation again
  from the first page, its listings cleared. The generation is reconciled only when step 2
  reaches the last stop.
- The progress is written only by conditional updates against the generation and the position the
  run read; the generation is marked reconciled, and the queued one started, by one such update. A
  run that overlaps another stops at its first refused write and never overwrites it.

## Transactions

The processed event, the deletion state, the e-mail job and the first erasure round commit together.
The e-mail job reads Identity and sends outside any transaction, with `organization-deletion-<job id>`
as the stable `Message-ID`. The recovery first enqueues again the unfinished erasures, whatever the
export answers. It then reads each page outside any transaction, applies each tombstone in the
tenant transaction of its organization, and keeps the cursor of the next page in a system
transaction; at the end of the export it keeps the cursor of the last page, read again by the next
run. A cursor organization-service refuses (`400 request.invalid`) starts the scan again from the
first page. A full scan that reaches the end requests its reconciliation generation, then records
the scan, each in its own system transaction. The reconciliation reads organization-service
outside any transaction, applies each answer in its own tenant transaction, then records its
progress in a system transaction.

## Decisions

- Everything is behind `NOTIFICATION_ORGANIZATION_DELETION_ENABLED` (default `false`), which
  requires `IDENTITY_SERVICE_URL`, `ORGANIZATION_SERVICE_URL` and `INTERNAL_TOKEN_PRIVATE_JWK`. Off,
  no consumer or worker starts, the stored recovery schedule is removed at start-up, and every
  organization reads `active`. The workers start
  before the consumers, and the consumers before the recovery, so `organization.deleted.v1` is
  subscribed before the first page of tombstones.
- The recovery runs every 15 minutes (`organization-deletion.recover`, UTC). It enqueues again,
  once per hour, the erasures not recorded an hour after their deletion, before and independently
  of the export; a failure for one organization does not stop the others, and the next run tries
  again. It reads at most 20 pages per run, incremental scan and rescan together, and once a
  day reads the whole export again from its first page, on a cursor of its own, since a tombstone
  committed during a scan can sort behind the kept cursor.
- Retries: e-mails 4 retries with backoff from 30 seconds to 10 minutes; erasure rounds 10 retries
  with the same backoff and 10 minutes per attempt; the recovery 2 retries. Exhausted jobs go to
  their dead-letter queues, kept a week (a day for the recovery); an operator replays an erasure by
  waiting for the next recovery run, which resumes it.
- Operators grant the three durables to the `notification` NATS user and the trust of the
  `notification-service` issuer at organization-service for the export before enabling the flag,
  and enable it before organization-service enables the scheduling.
- Rollout rule, minimum rollback target: step 1 of the reconciliation of the stops (a scheduling listed by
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
