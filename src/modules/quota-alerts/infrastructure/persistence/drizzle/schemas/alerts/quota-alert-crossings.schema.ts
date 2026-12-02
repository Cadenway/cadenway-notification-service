import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The receipts of the quota crossings this service staged an alert for: one row per organization,
 * metric and Billing quota version, the identity Billing shares between the v1 and v2 events of
 * one seat or storage crossing (`quota.threshold-reached.v2`). The consumer that stages a crossing
 * first inserts its row, in the transaction that stages the alert; the twin finds it and stages
 * nothing. `source_event_id` is the event that staged it. The hourly sweep deletes a row 45 days
 * after `created_at`, past the 7 days of `EVENTS`, the copy into `EVENTS_DLQ` and its 30 days, from
 * which an event can be delivered again, with a margin. Owned by the organization of the event, behind the organization
 * policy of the kit, which also admits the system runner of the sweep; row-level security is
 * forced by the migration.
 */
export const quotaAlertCrossings = pgTable(
  'quota_alert_crossings',
  {
    organizationId: uuid('organization_id').notNull(),
    metric: text('metric').notNull(),
    quotaVersion: bigint('quota_version', { mode: 'number' }).notNull(),
    sourceEventId: uuid('source_event_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'quota_alert_crossings_pkey',
      columns: [table.organizationId, table.metric, table.quotaVersion],
    }),
    // The sweep erases, across organizations, the receipts older than their retention.
    index('quota_alert_crossings_created_at_index').on(table.createdAt),
    check('quota_alert_crossings_quota_version_check', sql`${table.quotaVersion} >= 1`),
    check('quota_alert_crossings_metric_check', sql`${table.metric} ~ '^[a-z][a-z0-9-]{0,63}$'`),
    organizationPolicy('quota_alert_crossings_organization_isolation'),
  ],
);
