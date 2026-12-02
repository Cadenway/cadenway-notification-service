/**
 * What one run did of the pending generation of the reconciliation of the stops: `complete` when
 * both steps reached their end and the generation is reconciled; otherwise the generation stays
 * pending at the position reached, for the next run: `in-progress` when the budget of the run ran
 * out, `pending-export-failed` when the pending deletions could not be read (step 2 waits for
 * their end), `lookup-failed` when a lookup failed (the stops not confirmed yet are kept),
 * `superseded` when another run moved the progress meanwhile.
 */
export interface StopsReconciliation {
  // #region Properties
  /** The generation worked on. */
  readonly generation: number;

  /** How far it went. */
  readonly status:
    'complete' | 'in-progress' | 'pending-export-failed' | 'lookup-failed' | 'superseded';

  /** Pending deletions newer than the state applied as missed schedulings, steps 1 and 2. */
  readonly scheduled: number;

  /** Organizations whose stop was released as a missed cancellation. */
  readonly released: readonly string[];

  /** Organizations whose final deletion was observed and fenced, waiting for their tombstone. */
  readonly fenced: readonly string[];

  /** Local stops organization-service answered `unknown`: an anomaly, the stop is kept. */
  readonly unknown: readonly string[];
  // #endregion
}
