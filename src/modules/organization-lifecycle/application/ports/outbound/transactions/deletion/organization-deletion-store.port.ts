import type { OrganizationDeletionState } from '../../../../../domain/aggregates/deletion/organization-deletion-state.aggregate.js';
import type { OrganizationDeletionStatus } from '../../../../../domain/value-objects/deletion/organization-deletion-status.value-object.js';

/**
 * The deletion state of one organization inside its tenant transaction. `lock` and `readStatus`
 * serialize on a transaction-scoped lock of the organization: a writer of the tombstone waits for
 * every transaction that read the status before it, and every later reader sees the tombstone, so
 * a write admitted by a status read always commits before the erasure starts.
 */
export interface OrganizationDeletionStore {
  // #region Methods
  /** Locks the state exclusively for a transition, the initial one when none is stored. */
  lock(organizationId: string): Promise<OrganizationDeletionState>;

  /** Persists the state locked by `lock`. */
  save(state: OrganizationDeletionState): Promise<void>;

  /** Reads the status under the shared lock; `active` when no state is stored. */
  readStatus(organizationId: string): Promise<OrganizationDeletionStatus>;

  /** Records that every module erased the organization; false when it is not a tombstone. */
  markErased(organizationId: string, erasedAt: number): Promise<boolean>;
  // #endregion
}
