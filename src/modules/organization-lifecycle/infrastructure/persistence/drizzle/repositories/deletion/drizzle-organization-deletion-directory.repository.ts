import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';

import type { OrganizationDeletionDirectory } from '../../../../../application/ports/outbound/persistence/deletion/organization-deletion-directory.port.js';
import { organizationDeletionStates as states } from '../../schemas/deletion/organization-deletion-states.schema.js';

/**
 * Reads the deletion states across organizations in short, read-only system transactions: the
 * pending and deleted organizations among a bounded list (primary key lookups) and the oldest unerased
 * tombstones (partial index `organization_deletion_states_unerased_index`), and the stops of
 * the pending deletions (partial index `organization_deletion_states_overdue_index`).
 */
export class DrizzleOrganizationDeletionDirectory implements OrganizationDeletionDirectory {
  // #region Constructor
  /** Binds the system runner. */
  public constructor(private readonly system: SystemTransactionRunner) {}
  // #endregion

  // #region Methods
  /** The pending and deleted organizations among the given ones. */
  public listInactive(
    organizationIds: readonly string[],
  ): Promise<
    readonly { readonly organizationId: string; readonly status: 'pending' | 'deleted' }[]
  > {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .select({ organizationId: states.organizationId, status: states.status })
        .from(states)
        .where(
          and(
            inArray(states.organizationId, [...organizationIds]),
            inArray(states.status, ['pending', 'deleted']),
          ),
        );
      return rows.flatMap(({ organizationId, status }) =>
        status === 'active' ? [] : [{ organizationId: organizationId.toLowerCase(), status }],
      );
    });
  }

  /**
   * The pending organizations without a terminal fence after the given stop, by a keyset on
   * `(delete_at, organization_id)` of the partial index of the pending deletions.
   */
  public listStops(
    after: { readonly deleteAt: number; readonly organizationId: string } | null,
    limit: number,
  ): Promise<readonly { readonly organizationId: string; readonly deleteAt: number }[]> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .select({ organizationId: states.organizationId, deleteAt: states.deleteAt })
        .from(states)
        .where(
          and(
            eq(states.status, 'pending'),
            eq(states.terminalFence, false),
            after === null
              ? undefined
              : sql`(${states.deleteAt}, ${states.organizationId}) > (${new Date(after.deleteAt)}, ${after.organizationId.toLowerCase()})`,
          ),
        )
        .orderBy(asc(states.deleteAt), asc(states.organizationId))
        .limit(limit);
      return rows.flatMap(({ organizationId, deleteAt }) =>
        deleteAt === null
          ? []
          : [{ organizationId: organizationId.toLowerCase(), deleteAt: deleteAt.getTime() }],
      );
    });
  }

  /** The oldest tombstones deleted before the instant whose erasure is not recorded. */
  public listUnerased(deletedBefore: number, limit: number): Promise<readonly string[]> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .select({ organizationId: states.organizationId })
        .from(states)
        .where(
          and(
            eq(states.status, 'deleted'),
            isNull(states.erasedAt),
            lt(states.deletedAt, new Date(deletedBefore)),
          ),
        )
        .orderBy(asc(states.deletedAt), asc(states.organizationId))
        .limit(limit);
      return rows.map(({ organizationId }) => organizationId.toLowerCase());
    });
  }
  // #endregion
}
