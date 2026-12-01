# Sales Requests

## Purpose

E-mails each Enterprise sales request recorded by billing-service to the sales mailbox of the
configuration (`SALES_CONTACT_EMAIL`), without a CRM, and keeps the request only as long as the
contract of `sales-request.submitted.v1` allows. Billing owns the request, its 7-day throttle and
its own copy; Email renders and submits the message; nothing here confirms anything to the
requester.

## Public entry points

None.

## Owned tables

| Table                  | Holds                                                                                                                                                                                     | Organization scoping                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `sales_request_emails` | One row per event (unique `(organization_id, event_id)`): every member of the payload, the contact and account addresses and the message included, the delivery `status` and `settled_at` | `organization_id` of the event, first in its unique index; organization policy of the kit, forced |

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

## Invariants

- The addresses and the message never reach a log line, a job payload or an error message: the
  job carries the delivery id only, every log carries ids only, and a failed attempt throws a
  fixed message.
- One e-mail per event id: the deduplicator and the unique `(organization_id, event_id)` keep
  one row, and the job's occurrence key is the row id. SMTP delivery is at least once, with a
  Message-ID derived from the row id.
- The e-mail goes to `SALES_CONTACT_EMAIL` only, with `Reply-To` set to `contactEmail`, or to
  `requesterEmail` when it is `null` (`salesRequestReplyAddress`); a request with neither carries
  no `Reply-To`.
- A request is kept until its delivery is `sent` or `failed`, then erased 30 days after that
  outcome (`settled_at`), never while it is `pending` (`salesRequestRetention`).
- A delivery still `pending` 48 hours after it was recorded has definitively failed: its job waits
  a day at most and retries within about 15 minutes, so no attempt is still running.

## Transactions

- The event handler runs in the deduplicator's tenant transaction; `RecordSalesRequest` joins it
  through `SalesRequestUnitOfWork`, so the processed id, the row and its job commit together.
- `email.send-sales-request` runs in the organization the service recorded with the job: it reads
  the pending row in a short tenant transaction, sends outside any transaction unless pg-boss
  gave up on the attempt, then settles the row `sent` in another. Five attempts, from 30 seconds
  apart up to 10 minutes, 120 seconds each; the last failure settles the row `failed` and the job
  moves to its dead-letter queue, which holds the delivery id only.
- `sales-request.erase` (`EraseSalesRequests`, every hour in UTC) runs two bounded system
  transactions across organizations, the only reads outside a tenant transaction: it settles
  `failed` up to 500 overdue pending rows, then deletes up to 500 rows settled more than 30 days
  ago, both with `for update skip locked`. It runs whether or not the mailbox is configured.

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
- **Operator recovery.** A `failed` request is not retried: the operator reads the dead-letter
  delivery id and the warning of the sweep, checks SMTP, and finds the request by its
  `salesRequestId`, which billing-service also keeps for 30 days after publishing it.
