# Organization Deletion

## Purpose

Applies the deletion of organizations for this service (`asyncapi/organization-service.yaml`,
`x-consumers` of notification-service): it consumes the three deletion events, e-mails the owner at
each step, erases the data every module keeps of a deleted organization, and recovers the deletions
it missed from the tombstone export of organization-service. The deletion state belongs to
organization lifecycle; each module erases its own tables through its public erasure.

## Public entry points

None.

## Owned tables

`organization_deletion_recovery` (migration `0016`): the opaque cursor of the next page of
`GET /internal/v1/deleted-organizations`, one row keyed `deleted-organizations`. System policy only,
row-level security forced. The kit owns, in `pgboss`, the tenant queues
`organization-deletion.send-email` and `organization-deletion.erase` and the system queue
`organization-deletion.recover`.

## API

None. It calls `GET /internal/v1/deleted-organizations` of organization-service
(`listDeletedOrganizationsInternal`) as the system actor `notification-service`, without an
organization, and `GET /internal/v1/users/{userId}/notification-recipient` of identity-service.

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
  stops its reminders and digests, and e-mails the owner (the actor) once per deletion: the
  organization name, the deletion date and "Cancel deletion" to the organization picker
  (`/organizations`). A newer cancellation makes it `active` again and e-mails the owner once per
  deletion, with the name of the scheduling when it was seen. An older fact changes nothing and
  sends nothing.
- `organization.deleted.v1` is final: whatever was applied, it writes the tombstone, e-mails
  `ownerUserId` with `organization.name` once per organization and stages the erasure; every later
  fact of the organization, in any module, is dropped. A tombstone of the export has the same
  effects, unless the deletion was already applied, in which case nothing is sent again.
- The erasure deletes, module after module, the inbox notifications, generations and attempts, the
  reminders, their generations and attempts, the activity e-mail candidates and attempts, the
  invitation e-mail deliveries and their pending content, the quota crossing receipts and the sales
  request e-mails of the organization, in batches of 500 rows, each in its own tenant transaction,
  and emits no event. A round runs at most 100 batches, then enqueues the next; the end of the
  erasure is recorded on the tombstone. Preferences belong to accounts, not organizations, and are
  kept.
- E-mail job payloads carry the step, the owner's account id, the organization name and the
  dates, never an address; Identity gives the current verified address, language and time zone at
  the send, and an account without one gets nothing.

## Transactions

The processed event, the deletion state, the e-mail job and the first erasure round commit together.
The e-mail job reads Identity and sends outside any transaction, with `organization-deletion-<job id>`
as the stable `Message-ID`. The recovery reads each page outside any transaction, applies each
tombstone in the tenant transaction of its organization, then keeps the cursor of the next page in a
system transaction; at the end of the export it keeps the cursor of the last page, read again by the
next run.

## Decisions

- Everything is behind `NOTIFICATION_ORGANIZATION_DELETION_ENABLED` (default `false`), which
  requires `IDENTITY_SERVICE_URL`, `ORGANIZATION_SERVICE_URL` and `INTERNAL_TOKEN_PRIVATE_JWK`. Off,
  no consumer, worker or schedule starts and every organization reads `active`. The workers start
  before the consumers, and the consumers before the recovery, so `organization.deleted.v1` is
  subscribed before the first page of tombstones.
- The recovery runs every 15 minutes (`organization-deletion.recover`, UTC), reads at most 20 pages
  per run, and enqueues again, once per hour, the erasures not recorded an hour after their
  deletion.
- Retries: e-mails 4 retries with backoff from 30 seconds to 10 minutes; erasure rounds 10 retries
  with the same backoff and 10 minutes per attempt; the recovery 2 retries. Exhausted jobs go to
  their dead-letter queues, kept a week (a day for the recovery); an operator replays an erasure by
  waiting for the next recovery run, which resumes it.
- Operators grant the three durables to the `notification` NATS user and the trust of the
  `notification-service` issuer at organization-service for the export before enabling the flag,
  and enable it before organization-service enables the scheduling.
