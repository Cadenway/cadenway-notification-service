/**
 * An item of `GET /internal/v1/pending-organization-deletions`: an organization whose deletion was
 * pending when organization-service read its page, with its current `deletionSequence` and the
 * deletion and `deleteAt` (epoch milliseconds) of the pending deletion. A hint, not a lock.
 */
export interface PendingOrganizationDeletion {
  // #region Properties
  /** The organization, lower-case. */
  readonly organizationId: string;

  /** The current `deletionSequence` of the organization. */
  readonly deletionSequence: number;

  /** The pending deletion. */
  readonly deletionId: string;

  /** When the pending deletion becomes final. */
  readonly deleteAt: number;
  // #endregion
}
