/** What the transition did, whether its e-mail goes out, and the name that e-mail may show. */
export interface ApplyOrganizationDeletionOutput {
  // #region Properties
  /** `applied` only when the state changed: its state side effects run then and only then. */
  readonly outcome: 'applied' | 'stale' | 'dropped';

  /**
   * Whether the e-mail of the step goes out: for a scheduling or a cancellation, once, when its
   * `deletionSequence` is at least the applied one and greater than the last e-mailed one, never
   * behind the terminal fence; for the final deletion, when it applied.
   */
  readonly emailDue: boolean;

  /**
   * Name the e-mail may show: that of a scheduling; for a cancellation, that of the scheduling of
   * the same deletion when it was seen, `null` otherwise; `null` for the final deletion.
   */
  readonly organizationName: string | null;
  // #endregion
}
