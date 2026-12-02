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

  /**
   * Highest `deletionSequence` whose scheduling or cancellation e-mail was staged, 0 before any;
   * never above `appliedSequence`.
   */
  readonly emailedSequence: number;

  /**
   * Whether the lookup of organization-service answered `deleted` before this service applied the
   * tombstone: every later scheduling or cancellation is dropped, the final deletion still applies.
   */
  readonly terminalFence: boolean;

  /** `deletionSequence` of the final deletion the lookup answered, when the fence holds one. */
  readonly finalSequence: number | null;

  /** The deletion of the last applied transition, `null` before any or for a recovered tombstone. */
  readonly deletionId: string | null;

  /**
   * Name of the organization from the scheduling, for the e-mail of its cancellation; `null` when
   * the scheduling was reconciled from an export, which carries no name.
   */
  readonly organizationName: string | null;

  /** When the pending deletion becomes final (epoch milliseconds), while pending. */
  readonly deleteAt: number | null;

  /** When the organization was deleted for good (epoch milliseconds), on the tombstone. */
  readonly deletedAt: number | null;
  // #endregion
}
