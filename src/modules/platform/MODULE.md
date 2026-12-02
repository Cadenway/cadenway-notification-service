# Platform

## Purpose

Gives the tables of the service kit their place in this service's own migrations. drizzle-kit reads
`src/modules/*/infrastructure/persistence/drizzle/schemas/*/*.schema.ts` only. A kit table enters the migration history through a schema re-export in this module. It owns:

- `outbox_events`, `processed_events` and `event_versions`, defined by
  `@cadenway/nest-messaging/outbox/schema`;
- `idempotency_keys`, defined by `@cadenway/nest-common/database`.

It holds no business rule, no route and no handler: product data and its rules belong to the
business modules. Its one use case erases, for the deletion of an organization, the outbox rows of
that organization that will never be relayed again. The definition and the behavior of the tables belong to
the kit, through `DatabaseModule`, `MessagingModule` and `OutboxModule` registered in
`src/app.module.ts`.

## Public entry points

| Entry point                                       | Consumers             |
| ------------------------------------------------- | --------------------- |
| `platform.module`                                 | organization-deletion |
| `public/erasure/erase-platform-organization-data` | organization-deletion |

The globally registered HTTP interceptor maps recognized database availability failures to
the owner-state problem. The kit reads and writes platform tables through its transaction runners.

## Owned tables

| Table              | Defined by                        | Organization scoping                                                         |
| ------------------ | --------------------------------- | ---------------------------------------------------------------------------- |
| `outbox_events`    | `@cadenway/nest-messaging/outbox` | `organization_id`, null for an event outside any organization; policy forced |
| `processed_events` | `@cadenway/nest-messaging/outbox` | None: consumer and event id only, no organization data, no policy            |
| `event_versions`   | `@cadenway/nest-messaging/outbox` | `organization_id`, part of the unique key; policy forced                     |
| `idempotency_keys` | `@cadenway/nest-common/database`  | `organization_id`, part of the unique key; policy forced                     |

Created by `migrations/0000_platform_tables.sql`, owned by the migrator role `notification_migrator`. The
application role `notification_app` reads and writes their rows and holds no DDL right on them.

## API

None. The `Idempotency-Key` interceptor of `DatabaseModule` (`idempotency: true`) stores the key and
the response of the automation notification route in `idempotency_keys` with the rule actor in
the receipt's scope.

## Events emitted

None. The outbox relay of `OutboxModule` publishes the rows the use cases of the business modules
append with `OutboxWriter.append`; `@cadenway/contracts` defines no event of this service yet, so
nothing is appended.

## Events consumed

None. `processed_events` and `event_versions` record what the handlers of the business modules
consumed, through the PostgreSQL deduplicator of `OutboxModule`: today the handler of
`one-time-code.issued.v1` of the email module.

## Invariants

- No business rule, column, index or policy of this service is added to these tables: they keep the
  definition of the installed kit version.
- Row-level security is enabled and forced on `outbox_events`, `event_versions` and
  `idempotency_keys`; `processed_events` has none.
- Only a migration, run by the migrator role, changes their structure.
- The erasure of a deleted organization deletes its `sent` and `failed` outbox rows in batches,
  in its tenant transaction, and keeps its `pending` rows for the relay. The outbox has no index on
  the organization: the relay purges sent rows after 7 days, which bounds the scan.

## Transactions

None of its own. The rows are written inside the units of work of others: an outbox row in the
transaction of the use case that changes the data (tenant runner, or system runner for an event
without organization), a processed id and a version in the transaction of the handler, an
idempotency key in the transaction the interceptor opens for its route. The relay locks, publishes
and marks pending rows in system transactions, and purges sent rows after 7 days and processed ids
after 14.

## Decisions

- The outbox lease fields and checks expand the schema while the current relay still writes
  `pending`, `sent` and `failed`. The migrator builds the expiry index concurrently and validates
  the checks after Drizzle commits.

- Named `platform` because it holds the plumbing every Cadenway backend shares, not one capability:
  `outbox` or `messaging` would leave out `idempotency_keys`, and `kit` would suggest that the code
  of the kit lives here, when only its tables do.
- drizzle-kit enables row-level security but does not force it: the `FORCE ROW LEVEL SECURITY`
  statements of the migration are written by hand, as the READMEs of both kit packages require. A
  kit version that changes a table is applied with `pnpm migration:generate` in a new migration,
  following the note of its changeset; a forced policy on a new tenant table is added by hand again.
- `tests/service-wiring.int-spec.ts` proves that `src/migrate.ts` applies the migration as the
  migrator role, that the policies are forced, that the application role reads and writes the rows
  of its organization only and runs no DDL, and that the relay runs against an empty outbox.
