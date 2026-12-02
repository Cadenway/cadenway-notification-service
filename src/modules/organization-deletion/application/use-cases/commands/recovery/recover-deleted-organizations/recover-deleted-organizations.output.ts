import type { StopsReconciliation } from '../../../../models/recovery/stops-reconciliation.model.js';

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

  /** What the run did of the pending reconciliation of the stops; `null` when none is pending. */
  readonly reconciliation: StopsReconciliation | null;
  // #endregion
}
