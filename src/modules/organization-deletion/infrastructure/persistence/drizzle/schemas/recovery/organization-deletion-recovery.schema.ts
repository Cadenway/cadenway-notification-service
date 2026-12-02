import { sql } from 'drizzle-orm';
import { check, pgPolicy, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * The position of this service in the tombstone export of organization-service
 * (`GET /internal/v1/deleted-organizations`): one row per export, today `deleted-organizations`,
 * with the opaque cursor of the next page to read. It belongs to no organization: only the system
 * runner of the recovery job reads and writes it; row-level security is forced by the migration.
 */
export const organizationDeletionRecovery = pgTable(
  'organization_deletion_recovery',
  {
    source: text('source').primaryKey(),
    cursor: text('cursor').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'organization_deletion_recovery_source_check',
      sql`${table.source} = 'deleted-organizations'`,
    ),
    check(
      'organization_deletion_recovery_cursor_check',
      sql`char_length(${table.cursor}) between 1 and 1024`,
    ),
    pgPolicy('organization_deletion_recovery_system_access', {
      as: 'permissive',
      for: 'all',
      using: sql`current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`current_setting('app.system_access', true) = 'on'`,
    }),
  ],
);
