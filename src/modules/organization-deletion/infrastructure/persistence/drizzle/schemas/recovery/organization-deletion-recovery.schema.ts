import { sql } from 'drizzle-orm';
import { check, pgPolicy, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * The positions of this service in the tombstone export of organization-service
 * (`GET /internal/v1/deleted-organizations`): one row per export, today `deleted-organizations`,
 * with the opaque cursor of the next incremental page, the cursor of the daily full rescan in
 * progress with when it started, and when the last full scan reached the end of the export. It belongs to no
 * organization: only the system runner of the recovery job reads and writes it; row-level security
 * is forced by the migration.
 */
export const organizationDeletionRecovery = pgTable(
  'organization_deletion_recovery',
  {
    source: text('source').primaryKey(),
    cursor: text('cursor'),
    scanCursor: text('scan_cursor'),
    scannedAt: timestamp('scanned_at', { withTimezone: true, precision: 3 }),
    scanStartedAt: timestamp('scan_started_at', { withTimezone: true, precision: 3 }),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'organization_deletion_recovery_source_check',
      sql`${table.source} = 'deleted-organizations'`,
    ),
    check(
      'organization_deletion_recovery_cursor_check',
      sql`${table.cursor} is null or char_length(${table.cursor}) between 1 and 1024`,
    ),
    check(
      'organization_deletion_recovery_scan_cursor_check',
      sql`${table.scanCursor} is null or char_length(${table.scanCursor}) between 1 and 1024`,
    ),
    pgPolicy('organization_deletion_recovery_system_access', {
      as: 'permissive',
      for: 'all',
      using: sql`current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`current_setting('app.system_access', true) = 'on'`,
    }),
  ],
);
