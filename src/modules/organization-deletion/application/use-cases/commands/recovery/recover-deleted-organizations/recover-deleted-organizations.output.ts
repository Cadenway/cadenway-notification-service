/** What one recovery run did. */
export interface RecoverDeletedOrganizationsOutput {
  // #region Properties
  /** Pages of the export read. */
  readonly pages: number;

  /** Deletions this service had missed and has now applied. */
  readonly recovered: number;

  /** Erasures that had not finished and were enqueued again. */
  readonly resumed: number;

  /** Erasures that could not be enqueued again this run; the next run tries again. */
  readonly resumeFailures: number;

  /** Organizations whose missed cancellation made them active again, after a full scan. */
  readonly reactivated: readonly string[];
  // #endregion
}
