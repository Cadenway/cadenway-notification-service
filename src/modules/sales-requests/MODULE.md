# Sales Requests

## Purpose

E-mails each Enterprise sales request recorded by billing-service to the sales mailbox of the
configuration (`SALES_CONTACT_EMAIL`), without a CRM, and keeps the request only as long as the
contract of `sales-request.submitted.v1` allows. Billing owns the request, its 7-day throttle and
its own copy; Email renders and submits the message; nothing here confirms anything to the
requester.

## Public entry points

| Entry point                                             | Consumers             |
| ------------------------------------------------------- | --------------------- |
| `sales-requests.module`                                 | organization-deletion |
| `public/erasure/erase-sales-requests-organization-data` | organization-deletion |

`SalesRequestsModule` exports `EraseSalesRequestsOrganizationData`, which deletes one batch of the
sales request e-mails of an organization deleted for good.

## Owned tables

| Table                  | Holds                                                                                                                                                                                     | Organization scoping                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `sales_request_emails` | One row per event (unique `(organization_id, event_id)`): every member of the payload, the contact and account addresses and the message included, the delivery `status` and `settled_at` | `organization_id` of the event, first in its unique index; organization policy of the kit, forced |

The row also keeps the `job_id` of its delivery, `sending_at` while an attempt owns it, and the
sanitized `failure_code` of its last failure.

Created by `migrations/0014_sales_request_emails.sql`, which forces row-level security by hand.
The two partial indexes serve the system sweep only. The jobs live in the `pgboss` schema.

## API

None.

## Events emitted

None.

## Events consumed

| Event                        | Stream, consumer                                                        | Effect                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `sales-request.submitted.v1` | `EVENTS_RESTRICTED`, `notification-service__email-sales-request`, `all` | `RecordSalesRequest`: records the request in the organization of the event and enqueues one `email.send-sales-request` job |

The event is restricted: it is in `RESTRICTED_EVENT_NAMES` of the billing contracts, listed in the
`restrictedEvents` of `AppModule`, published on `restricted.sales-request.submitted.v1`, and this
service is the only NATS user allowed to read its stream. The kit validates it with
`eventSchemas`; an invalid payload is terminated at once and its dead letter in `EVENTS_DLQ` keeps
the headers only. The PostgreSQL deduplicator records the event id in the tenant transaction of
the event's organization, which the use case joins. `deliverPolicy: 'all'`: a new consumer still
e-mails the requests `EVENTS_RESTRICTED` retains (one hour); each event id gives one row at most.

The consumer and the send worker start only when `SALES_CONTACT_EMAIL` is set. Unset, no durable
consumer is created and nothing is recorded; a consumer created earlier keeps its position, and
the broker drops what it holds after the hour of the stream. cadenway-ops grants the consumer by
its exact name before the address is set (the four subjects of `compose.dev.yaml`).

Once `organization.deleted.v1` of an organization is applied (organization lifecycle), every later
fact of it is dropped before any write: the handler reads the status first in its tenant
transaction, under the lock that orders it with the tombstone.

## Invariants

- The addresses and the message never reach a log line, a job payload or an error message: the
  job carries the delivery id only, every log carries ids only, and a failed attempt throws a
  fixed message.
- One row per event id: the deduplicator and the unique `(organization_id, event_id)` keep one
  row, and the job's occurrence key is the row id; the row keeps its `job_id`.
- At most one SMTP submission per row: an attempt claims the row (`pending` to `sending`,
  committed) before it calls SMTP. Only a refusal the server provably gave
  (`EmailNotSentError.acceptance` is `refused`: an SMTP 4xx or 5xx reply, or a failure before the
  envelope such as a refused connection, DNS, TLS or login) returns it to `pending` (or `failed`
  on the last attempt). A failure that may come after the server took the message (a timeout, a
  connection closed or reset during the transaction, an undescribed error) settles it
  `unconfirmed` with its code and completes the job. An attempt that ends after the claim without
  settling it (crash, lost write of `sent`, expired attempt) leaves `sending`: the next attempt,
  or the sweep once the job is over, settles it `unconfirmed` and never sends it again. The
  Message-ID is `sales-<row id>`, so a copy a mail relay retried on its own is recognizable as the
  same e-mail. A late `sent` from an attempt still running replaces `unconfirmed`.
- Every transition is an update conditional on the state it leaves and reports whether it changed
  the row. When an attempt finds its write overtaken, it acts on the current state: a row another
  attempt gave back to `pending` is claimed and sent in this attempt (at most twice, then the job
  retries), a settled row completes the job.
- The row keeps the whole payload: the event's `version` as `event_version` and its actor as
  `requester_type` and `requester_id`, apart from the row's own `version`.
- `failure_code` keeps the SMTP codes of the last refusal (`EmailNotSentError.diagnostic`), the
  error class, `aborted`, `job-ended` or `unconfirmed`: a check constraint admits letters, digits
  and `_., -` only, so no address or reply text is stored.
- The e-mail goes to `SALES_CONTACT_EMAIL` only, with `Reply-To` set to `contactEmail`, or to
  `requesterEmail` when it is `null` (`salesRequestReplyAddress`); a request with neither carries
  no `Reply-To`.
- A request is kept until its delivery is `sent`, `failed` or `unconfirmed`, then erased 30 days
  after that outcome (`settled_at`), never while it is `pending` or `sending`
  (`salesRequestRetention`).
- The sweep settles a `pending` or `sending` row only when its job can no longer run: pg-boss
  holds no `created`, `retry` or `active` job with its `job_id` in `email.send-sales-request`. A row
  whose job still waits or retries stays open, however old.

## Transactions

- The event handler runs in the deduplicator's tenant transaction; `RecordSalesRequest` joins it
  through `SalesRequestUnitOfWork`, so the processed id, the row and its job commit together.
- `email.send-sales-request` runs in the organization the service recorded with the job: it
  claims the row in a short tenant transaction, sends outside any transaction unless pg-boss gave
  up on the attempt, then settles the row in another. Five attempts, from 30 seconds apart up to
  10 minutes, 120 seconds each; a refused attempt fails the job with a warning carrying
  `failureCode`, the last one settles the row `failed` and the job moves to its dead-letter queue,
  which holds the delivery id only. An `unconfirmed` row completes the job with a warning.
- `sales-request.erase` (`EraseSalesRequests`, every hour in UTC) runs two bounded system
  transactions across organizations, the only reads outside a tenant transaction: it settles up
  to 500 open rows whose job can no longer run (`pending` to `failed` with `job-ended`, `sending`
  to `unconfirmed`), then deletes up to 500 rows settled more than 30 days ago, both with
  `for update skip locked`. It runs whether or not the mailbox is configured.

## Decisions

- **Opt-in by configuration.** The repository enables optional deliveries by the presence of
  their configuration (`SITE_CONTACT_SUPPORT_ADDRESS`, the quota origins), so an empty
  `SALES_CONTACT_EMAIL` disables the feature instead of a separate flag. Not subscribing, rather
  than acknowledging and skipping, keeps personal data out of this service while it cannot be
  delivered.
- **English e-mail.** The sales team is internal and the mockup has no artboard for it: the
  template `sales-request` is new English copy listing every member of the payload, the
  organization by its id (the contract carries no name and asks for no other lookup), the time in
  UTC, and "Not given" for a `null` member.
- **At most once over at least once.** A sales request is not urgent and a duplicate reaches a
  person, so an uncertain delivery is reported `unconfirmed` rather than sent again; the remaining
  gap is an e-mail SMTP accepted while its `sent` write was lost, which reads `unconfirmed` though
  it arrived.
- **Job state from pg-boss.** `@cadenway/nest-jobs` exposes no job state, so the sweep reads
  `pgboss.job` by the queue and the stored `job_id` (its primary key), read-only. Replace it with a
  kit API once one exists.
- **English e-mail with its trace.** It also names the event id, its version and its
  `occurredAt`, and the kind and id of its actor, so the sales team and operators can tie an
  e-mail to its event.
- **What counts as refused.** The classification of `EmailNotSentError` follows nodemailer 10.5,
  which reports a timeout or a closed connection with the command `CONN` whatever the stage: such
  a failure is never taken as a refusal, even before `MAIL FROM`. A render failure is undescribed
  and also settles `unconfirmed`, which only loses a retry.
- **Operator recovery.** A `failed` or `unconfirmed` request is not retried: the operator reads
  the dead-letter delivery id, the warning with its `failureCode` or the sweep's counts, checks
  SMTP and the sales mailbox, and finds the request by its `salesRequestId`, which billing-service
  also keeps for 30 days after publishing it.
