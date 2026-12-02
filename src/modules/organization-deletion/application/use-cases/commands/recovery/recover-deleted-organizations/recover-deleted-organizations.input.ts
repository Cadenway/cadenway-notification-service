/** One run of the recovery of missed deletions. */
export interface RecoverDeletedOrganizationsInput {
  // #region Properties
  /** Aborted when the attempt can no longer succeed: the next run resumes from the kept cursor. */
  readonly signal: AbortSignal;
  // #endregion
}
