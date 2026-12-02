import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { and, eq, isNull, lt, lte, ne, sql } from 'drizzle-orm';

import type { OrganizationStop } from '../../../../../application/models/recovery/organization-stop.model.js';
import type { ReconciliationProgressStore } from '../../../../../application/ports/outbound/persistence/recovery/reconciliation-progress-store.port.js';
import { organizationDeletionReconciliationListings as listings } from '../../schemas/recovery/organization-deletion-reconciliation-listings.schema.js';
import { organizationDeletionRecovery as recovery } from '../../schemas/recovery/organization-deletion-recovery.schema.js';

/** Key of the row the reconciliation shares with the tombstone export. */
const SOURCE = 'deleted-organizations';

/** The stop position as stored, `null` before the first lookup. */
function stopOf(deleteAt: Date | null, organizationId: string | null): OrganizationStop | null {
  return deleteAt === null || organizationId === null
    ? null
    : { deleteAt: deleteAt.getTime(), organizationId: organizationId.toLowerCase() };
}

/** Matches the stored stop position against the one the caller read. */
function atStop(from: OrganizationStop | null) {
  return from === null
    ? and(isNull(recovery.stopsAfterDeleteAt), isNull(recovery.stopsAfterOrganizationId))
    : and(
        eq(recovery.stopsAfterDeleteAt, new Date(from.deleteAt)),
        eq(recovery.stopsAfterOrganizationId, from.organizationId),
      );
}

/**
 * Keeps the progress of the reconciliation of the stops on the row of the tombstone export, in
 * short system transactions. Every write after `request` is an `update ... where` against the
 * generation and the position read, so the write of an overlapping run is never overwritten; the
 * columns of the tombstone export are never written here.
 */
export class DrizzleReconciliationProgress implements ReconciliationProgressStore {
  // #region Constructor
  /** Binds the system runner. */
  public constructor(private readonly system: SystemTransactionRunner) {}
  // #endregion

  // #region Methods
  /** The progress, generation 0 before the first request. */
  public read(): ReturnType<ReconciliationProgressStore['read']> {
    return this.system.run(async (scope) => {
      const [row] = await scope.db
        .select({
          generation: recovery.reconciliationGeneration,
          reconciledGeneration: recovery.reconciledGeneration,
          pendingCursor: recovery.pendingCursor,
          pendingComplete: recovery.pendingComplete,
          stopsAfterDeleteAt: recovery.stopsAfterDeleteAt,
          stopsAfterOrganizationId: recovery.stopsAfterOrganizationId,
        })
        .from(recovery)
        .where(eq(recovery.source, SOURCE));
      return {
        generation: row?.generation ?? 0,
        reconciledGeneration: row?.reconciledGeneration ?? 0,
        pendingCursor: row?.pendingCursor ?? null,
        pendingComplete: row?.pendingComplete ?? false,
        stopsAfter: stopOf(row?.stopsAfterDeleteAt ?? null, row?.stopsAfterOrganizationId ?? null),
      };
    });
  }

  /**
   * Starts a new generation when none is pending, or queues it behind the one in progress, in one
   * statement, so two runs that finish a full scan together request at most one more generation.
   */
  public request(): Promise<number> {
    return this.system.run(async (scope) => {
      const idle = sql`${recovery.reconciledGeneration} = ${recovery.reconciliationGeneration}`;
      const [row] = await scope.db
        .insert(recovery)
        .values({ source: SOURCE, reconciliationGeneration: 1 })
        .onConflictDoUpdate({
          target: recovery.source,
          set: {
            reconciliationGeneration: sql`case when ${idle} then ${recovery.reconciliationGeneration} + 1 else ${recovery.reconciliationGeneration} end`,
            reconciliationQueued: sql`not (${idle})`,
            pendingCursor: sql`case when ${idle} then null else ${recovery.pendingCursor} end`,
            pendingComplete: sql`case when ${idle} then false else ${recovery.pendingComplete} end`,
            stopsAfterDeleteAt: sql`case when ${idle} then null else ${recovery.stopsAfterDeleteAt} end`,
            stopsAfterOrganizationId: sql`case when ${idle} then null else ${recovery.stopsAfterOrganizationId} end`,
            updatedAt: sql`clock_timestamp()`,
          },
        })
        .returning({ generation: recovery.reconciliationGeneration });
      if (row === undefined) throw new Error('The reconciliation generation was not recorded.');
      await scope.db.delete(listings).where(lt(listings.generation, row.generation));
      return row.generation;
    });
  }

  /** Moves the walk from `from` and records its listings, only when nobody moved it meanwhile. */
  public advancePending(
    generation: number,
    from: string | null,
    listed: readonly string[],
    next: string | null,
  ): Promise<boolean> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .update(recovery)
        .set({
          pendingCursor: next,
          pendingComplete: next === null,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(recovery.source, SOURCE),
            eq(recovery.reconciliationGeneration, generation),
            eq(recovery.pendingComplete, false),
            from === null ? isNull(recovery.pendingCursor) : eq(recovery.pendingCursor, from),
          ),
        )
        .returning({ source: recovery.source });
      if (rows.length !== 1) return false;
      if (listed.length > 0) {
        await scope.db
          .insert(listings)
          .values(listed.map((organizationId) => ({ generation, organizationId })))
          .onConflictDoNothing();
      }
      return true;
    });
  }

  /**
   * Clears a refused cursor of the generation and its listings, only when it is still the cursor
   * kept.
   */
  public restartPending(generation: number, from: string): Promise<boolean> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .update(recovery)
        .set({ pendingCursor: null, updatedAt: sql`clock_timestamp()` })
        .where(
          and(
            eq(recovery.source, SOURCE),
            eq(recovery.reconciliationGeneration, generation),
            eq(recovery.pendingCursor, from),
          ),
        )
        .returning({ source: recovery.source });
      if (rows.length !== 1) return false;
      await scope.db.delete(listings).where(eq(listings.generation, generation));
      return true;
    });
  }

  /** The organizations listed in the generation. */
  public listed(generation: number): Promise<ReadonlySet<string>> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .select({ organizationId: listings.organizationId })
        .from(listings)
        .where(eq(listings.generation, generation));
      return new Set(rows.map(({ organizationId }) => organizationId.toLowerCase()));
    });
  }

  /** Moves the stop position from `from`, only when step 1 is done and nobody moved it. */
  public advanceStops(
    generation: number,
    from: OrganizationStop | null,
    next: OrganizationStop,
  ): Promise<boolean> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .update(recovery)
        .set({
          stopsAfterDeleteAt: new Date(next.deleteAt),
          stopsAfterOrganizationId: next.organizationId,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(recovery.source, SOURCE),
            eq(recovery.reconciliationGeneration, generation),
            eq(recovery.pendingComplete, true),
            atStop(from),
          ),
        )
        .returning({ source: recovery.source });
      return rows.length === 1;
    });
  }

  /**
   * Records the generation reconciled when it is still the current one at the same position, and
   * starts the queued generation, if any, in the same statement.
   */
  public complete(generation: number, from: OrganizationStop | null): Promise<boolean> {
    return this.system.run(async (scope) => {
      const queued = recovery.reconciliationQueued;
      const rows = await scope.db
        .update(recovery)
        .set({
          reconciledGeneration: generation,
          reconciliationGeneration: sql`${recovery.reconciliationGeneration} + case when ${queued} then 1 else 0 end`,
          reconciliationQueued: false,
          pendingCursor: null,
          pendingComplete: sql`case when ${queued} then false else true end`,
          stopsAfterDeleteAt: sql`case when ${queued} then null else ${recovery.stopsAfterDeleteAt} end`,
          stopsAfterOrganizationId: sql`case when ${queued} then null else ${recovery.stopsAfterOrganizationId} end`,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(recovery.source, SOURCE),
            eq(recovery.reconciliationGeneration, generation),
            eq(recovery.pendingComplete, true),
            ne(recovery.reconciledGeneration, generation),
            atStop(from),
          ),
        )
        .returning({ source: recovery.source });
      if (rows.length !== 1) return false;
      await scope.db.delete(listings).where(lte(listings.generation, generation));
      return true;
    });
  }
  // #endregion
}
