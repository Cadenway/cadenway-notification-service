import type { TransactionScope } from '@cadenway/nest-common/database';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';

/** A tenant table: its rows carry the organization that owns them. */
export type OrganizationOwnedTable = PgTable & { readonly organizationId: PgColumn };

/** A tenant table whose rows are erased only when they also match a condition. */
export interface ConditionalOrganizationTable {
  // #region Properties
  /** The table. */
  readonly table: OrganizationOwnedTable;

  /** What the erased rows also match, such as the outbox rows that will never be relayed. */
  readonly condition: SQL;
  // #endregion
}

/** Largest batch one call erases, to keep each statement and lock short. */
const MAX_BATCH = 1_000;

/**
 * Deletes at most `limit` rows of an organization from the given tables, in their order (children
 * before parents), in the caller's tenant transaction, a conditional table only where its condition
 * also holds. Each statement selects its rows through the index that leads with `organization_id`,
 * where the table has one, so a batch stays bounded whatever the size of the organization. Repeating the call until it returns 0 erases everything; a call after that, or a
 * call resumed after a crash, deletes nothing more.
 *
 * @returns The number of rows deleted, cascades excluded.
 * @throws {Error} When the transaction is not the tenant transaction of the organization.
 */
export async function eraseOrganizationRows(
  scope: TransactionScope,
  tables: readonly (OrganizationOwnedTable | ConditionalOrganizationTable)[],
  organizationId: string,
  limit: number,
): Promise<number> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_BATCH) {
    throw new RangeError('An erasure batch holds 1 to 1,000 rows.');
  }
  const tenant = organizationId.toLowerCase();
  if (scope.kind !== 'tenant' || scope.organizationId?.toLowerCase() !== tenant) {
    throw new Error('An organization is erased in its own tenant transaction.');
  }
  let erased = 0;
  for (const entry of tables) {
    const remaining = limit - erased;
    if (remaining <= 0) break;
    const { table, condition } =
      'condition' in entry ? entry : { table: entry, condition: undefined };
    const selected = and(eq(table.organizationId, tenant), condition);
    const result = await scope.db.execute(
      sql`delete from ${table} where ctid in (select ctid from ${table} where ${selected} limit ${remaining})`,
    );
    erased += result.rowCount ?? 0;
  }
  return erased;
}
