import type { OrganizationDeletionStatus } from './organization-deletion-status.value-object.js';

/** The deletion state of one organization, as persisted. */
export interface OrganizationDeletionSnapshot {
  // #region Properties
  /** The organization. */
  readonly organizationId: string;

  /** Current status; `deleted` is the tombstone. */
  readonly status: OrganizationDeletionStatus;

  /** Highest `deletionSequence` applied to the state, 0 before any. */
  readonly appliedSequence: number;

  /** The deletion of the last applied transition, `null` before any or for a recovered tombstone. */
  readonly deletionId: string | null;

  /** Name of the organization from the pending scheduling, for the e-mail of its cancellation. */
  readonly organizationName: string | null;

  /** When the pending deletion becomes final (epoch milliseconds), while pending. */
  readonly deleteAt: number | null;

  /** When the organization was deleted for good (epoch milliseconds), on the tombstone. */
  readonly deletedAt: number | null;
  // #endregion
}
