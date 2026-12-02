import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { and, asc, eq, inArray, isNull, lt } from 'drizzle-orm';

import type { OrganizationDeletionDirectory } from '../../../../../application/ports/outbound/persistence/deletion/organization-deletion-directory.port.js';
import { organizationDeletionStates as states } from '../../schemas/deletion/organization-deletion-states.schema.js';

/**
 * Reads the deletion states across organizations in short, read-only system transactions: the
 * pending and deleted organizations among a bounded list (primary key lookups) and the oldest unerased
 * tombstones (partial index `organization_deletion_states_unerased_index`).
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

  /** The pending organizations whose deletion was due before the instant, oldest first. */
  public listOverduePending(deleteBefore: number, limit: number): Promise<readonly string[]> {
    return this.system.run(async (scope) => {
      const rows = await scope.db
        .select({ organizationId: states.organizationId })
        .from(states)
        .where(and(eq(states.status, 'pending'), lt(states.deleteAt, new Date(deleteBefore))))
        .orderBy(asc(states.deleteAt), asc(states.organizationId))
        .limit(limit);
      return rows.map(({ organizationId }) => organizationId.toLowerCase());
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
