/**
 * A local stop: an organization whose reminders and digests wait for its pending deletion, with
 * the `deleteAt` (epoch milliseconds) by which the stops are paged.
 */
export interface OrganizationStop {
  // #region Properties
  /** The organization, lower-case. */
  readonly organizationId: string;

  /** When its pending deletion becomes final, as this service applied it. */
  readonly deleteAt: number;
  // #endregion
}
