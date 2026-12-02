import { sql } from 'drizzle-orm';
import { check, integer, pgPolicy, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';

/**
 * The organizations `GET /internal/v1/pending-organization-deletions` listed in a generation of the
 * reconciliation of the stops, kept across the runs its export spans, so that the lookup of step 2
 * confirms only the stops that export did not list. Rows of earlier generations are deleted when a
 * generation is requested or completed. It belongs to no organization: only the system runner of
 * the recovery job reads and writes it; row-level security is forced by the migration.
 */
export const organizationDeletionReconciliationListings = pgTable(
  'organization_deletion_reconciliation_listings',
  {
    generation: integer('generation').notNull(),
    organizationId: uuid('organization_id').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'organization_deletion_reconciliation_listings_pkey',
      columns: [table.generation, table.organizationId],
    }),
    check(
      'organization_deletion_reconciliation_listings_generation_check',
      sql`${table.generation} > 0`,
    ),
    pgPolicy('organization_deletion_reconciliation_listings_system_access', {
      as: 'permissive',
      for: 'all',
      using: sql`current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`current_setting('app.system_access', true) = 'on'`,
    }),
  ],
);
