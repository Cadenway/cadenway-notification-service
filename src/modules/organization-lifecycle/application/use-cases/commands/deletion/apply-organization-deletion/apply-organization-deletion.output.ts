/** What the transition did, and the name the e-mails of the deletion may show. */
export interface ApplyOrganizationDeletionOutput {
  // #region Properties
  /** `applied` only when the state changed: its side effects run then and only then. */
  readonly outcome: 'applied' | 'stale' | 'dropped';

  /**
   * Name of the organization after the transition: that of the scheduling while pending, kept
   * by the cancellation of the same deletion, `null` otherwise and on the tombstone.
   */
  readonly organizationName: string | null;
  // #endregion
}
