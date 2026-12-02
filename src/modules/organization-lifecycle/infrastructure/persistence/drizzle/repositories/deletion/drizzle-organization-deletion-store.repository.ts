import type { TransactionScope } from '@cadenway/nest-common/database';
import { and, eq, isNull, sql } from 'drizzle-orm';

import type { OrganizationDeletionStore } from '../../../../../application/ports/outbound/transactions/deletion/organization-deletion-store.port.js';
import { OrganizationDeletionState } from '../../../../../domain/aggregates/deletion/organization-deletion-state.aggregate.js';
import type { OrganizationDeletionStatus } from '../../../../../domain/value-objects/deletion/organization-deletion-status.value-object.js';
import { organizationDeletionStates as states } from '../../schemas/deletion/organization-deletion-states.schema.js';

/**
 * Key of the transaction-scoped advisory lock of an organization's deletion state. A writer takes
 * it exclusively, a status reader shares it, so a transaction that read `active` or `pending`
 * commits before the tombstone, and a transaction that starts reading after the tombstone sees it.
 */
function lockKey(organizationId: string) {
  return sql`hashtextextended(${`organization-lifecycle:${organizationId}`}, 0)`;
}

/** Converts an optional instant column to epoch milliseconds. */
function instant(value: Date | null): number | null {
  return value === null ? null : value.getTime();
}

/** Maps the deletion state of the organization of a tenant transaction. */
export class DrizzleOrganizationDeletionStore implements OrganizationDeletionStore {
  // #region Constructor
  /** Binds the tenant transaction of the organization. */
  public constructor(private readonly scope: TransactionScope) {}
  // #endregion

  // #region Methods
  /** Takes the exclusive lock, then reads the row or the initial state. */
  public async lock(organizationId: string): Promise<OrganizationDeletionState> {
    const id = organizationId.toLowerCase();
    await this.scope.db.execute(sql`select pg_advisory_xact_lock(${lockKey(id)})`);
    const [row] = await this.scope.db
      .select()
      .from(states)
      .where(eq(states.organizationId, id))
      .for('update');
    if (row === undefined) return OrganizationDeletionState.initial(id);
    return OrganizationDeletionState.restore({
      organizationId: row.organizationId,
      status: row.status,
      appliedSequence: row.appliedSequence,
      emailedSequence: row.emailedSequence,
      terminalFence: row.terminalFence,
      finalSequence: row.finalSequence,
      deletionId: row.deletionId,
      organizationName: row.organizationName,
      deleteAt: instant(row.deleteAt),
      deletedAt: instant(row.deletedAt),
    });
  }

  /** Inserts or replaces the row of the state. */
  public async save(state: OrganizationDeletionState): Promise<void> {
    const snapshot = state.snapshot;
    const values = {
      status: snapshot.status,
      appliedSequence: snapshot.appliedSequence,
      emailedSequence: snapshot.emailedSequence,
      terminalFence: snapshot.terminalFence,
      finalSequence: snapshot.finalSequence,
      deletionId: snapshot.deletionId,
      organizationName: snapshot.organizationName,
      deleteAt: snapshot.deleteAt === null ? null : new Date(snapshot.deleteAt),
      deletedAt: snapshot.deletedAt === null ? null : new Date(snapshot.deletedAt),
    };
    await this.scope.db
      .insert(states)
      .values({ organizationId: snapshot.organizationId.toLowerCase(), ...values })
      .onConflictDoUpdate({
        target: states.organizationId,
        set: { ...values, updatedAt: sql`clock_timestamp()` },
      });
  }

  /** Shares the lock, then reads the status. */
  public async readStatus(organizationId: string): Promise<OrganizationDeletionStatus> {
    const id = organizationId.toLowerCase();
    await this.scope.db.execute(sql`select pg_advisory_xact_lock_shared(${lockKey(id)})`);
    const [row] = await this.scope.db
      .select({ status: states.status })
      .from(states)
      .where(eq(states.organizationId, id));
    return row?.status ?? 'active';
  }

  /** Sets `erased_at` once, on the tombstone only. */
  public async markErased(organizationId: string, erasedAt: number): Promise<boolean> {
    const rows = await this.scope.db
      .update(states)
      .set({ erasedAt: new Date(erasedAt), updatedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(states.organizationId, organizationId.toLowerCase()),
          eq(states.status, 'deleted'),
          isNull(states.erasedAt),
        ),
      )
      .returning({ organizationId: states.organizationId });
    return rows.length === 1;
  }
  // #endregion
}
