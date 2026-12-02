# Reminders

## Purpose

Owns personal task reminders, their schedules and their firing and completion state. Task owns the
task identity and its access rules.

## Public entry points

| Entry point                                        | Consumers             |
| -------------------------------------------------- | --------------------- |
| `reminders.module`                                 | organization-deletion |
| `public/erasure/erase-reminders-organization-data` | organization-deletion |

`RemindersModule` exports `EraseRemindersOrganizationData`, which deletes one batch of the
reminders, generations and authorization attempts of an organization deleted for good.

## Owned tables

This module owns `reminders`, `reminder_generations` and `reminder_authorization_attempts`.
Migrations `0005` and `0006` enforce tenant isolation with forced row-level security.

## API

`openapi/internal/notification-service.yaml` defines the internal routes. The API gateway verifies
current task access and supplies the signed user and organization. Candidate routes return only
identifiers, even before the task check. The selected read verifies the original owner generation
and exact reminder/task pairs before returning private notes.

| Method and path                         | Operation                            |
| --------------------------------------- | ------------------------------------ |
| `GET /reminders`                        | Page pending reminder references     |
| `POST /reminders/visible`               | Read already-authorized references   |
| `GET /tasks/{taskId}/reminder`          | Read the pending reminder for a task |
| `PUT /tasks/{taskId}/reminder`          | Set the pending reminder for a task  |
| `GET /reminders/{reminderId}/candidate` | Resolve a reminder reference         |
| `GET /reminders/{reminderId}`           | Read a personal reminder             |
| `PATCH /reminders/{reminderId}`         | Update a pending reminder's note     |
| `DELETE /reminders/{reminderId}`        | Delete a reminder and its schedule   |
| `POST /reminders/{reminderId}/snooze`   | Postpone a pending reminder          |
| `POST /reminders/{reminderId}/complete` | Complete a reminder                  |

## Events emitted

`notification.delivery-authorization-requested.v1` requests authorization from Task.
`reminder.due.v1` records a permitted delivery. Both are written through the
transactional outbox and carry no reminder note or task display data.

## Events consumed

`task.notification-delivery-authorized.v1` is consumed by
`notification-service__reminder-task-delivery-authorized`. A pg-boss job reloads the reminder
and its schedule revision at the scheduled instant and on bounded authorization retries.

Once `organization.deleted.v1` of an organization is applied (organization lifecycle), every later
fact of it is dropped before any write: the handler reads the status first in its tenant
transaction, under the lock that orders it with the tombstone.

## Invariants

- Each organization, user and task has at most one pending reminder. Completion frees that slot.
  The database must enforce the uniqueness of incomplete reminders under concurrent scheduling.
- New or changed times are in the future. A changed time clears the previous firing and advances
  the schedule revision. Note-only edits preserve that revision, and exact repeats preserve the
  record version.
- Missing, completed, superseded or already-fired schedules produce no additional due fact. Read
  and delivery require current access to the task. Omit inaccessible tasks from lists and counts,
  conceal them on individual routes, and defer delivery while access cannot be verified.

- While the deletion of the organization is pending, a due reminder does not ask Task: its job is
  enqueued again 15 minutes later with the same schedule, retry count and previous attempt, and a
  Task decision that arrives meanwhile is ignored, so the reminder fires within 15 minutes of a
  cancellation. Once the organization is deleted, the job and the decision are dropped and the
  erasure deletes the reminders.

- With `NOTIFICATION_ORGANIZATION_DELETION_ENABLED`, every transaction of the routes that may write
  for an organization reads its deletion status first, under the lock ordered with the tombstone,
  and answers `404 organization.not-found` for an organization deleted for good, so a request in
  flight when the tombstone commits writes nothing after the erasure.

## Transactions

Write the reminder and its durable schedule in one tenant transaction. The handler locks the current
record, checks the scheduled revision and delivery eligibility, and writes the fired state and outbox
fact together. A retry after commit does not emit another due fact.

## Decisions

Jobs carry the organization, owner, reminder identifier and schedule revision. Retry jobs also
carry an attempt identifier and counter. Task decides delivery using its current access rules.
An expired attempt can be replaced up to the retry limit. An explicit denial stops the chain.
