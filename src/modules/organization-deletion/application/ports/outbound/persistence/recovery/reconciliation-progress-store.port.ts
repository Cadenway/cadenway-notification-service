import type { OrganizationStop } from '../../../../models/recovery/organization-stop.model.js';

/** Where the reconciliation of the stops stands. */
interface ReconciliationProgress {
  // #region Properties
  /** The generation the last full scan of the tombstones requested, 0 before any. */
  readonly generation: number;

  /** The last generation reconciled to its end; below `generation` while one is pending. */
  readonly reconciledGeneration: number;

  /** Cursor of the next page of the pending deletions in this generation, `null` for the first. */
  readonly pendingCursor: string | null;

  /** Whether the pending deletions reached `nextCursor: null` in this generation (step 1 done). */
  readonly pendingComplete: boolean;

  /** The last local stop looked up in this generation, `null` before the first (step 2). */
  readonly stopsAfter: OrganizationStop | null;
  // #endregion
}

/**
 * The durable progress of the reconciliation of the stops, kept across runs and replicas. Each
 * write after `request` is a conditional update against the generation and the position the
 * caller read, so a run that overlaps a newer one never rewrites what that one wrote: it gets
 * `false` and stops.
 */
export interface ReconciliationProgressStore {
  // #region Methods
  /** The progress, all at its start before the first run. */
  read(): Promise<ReconciliationProgress>;

  /**
   * Requests a new generation after a full scan of the tombstones. With none pending, it
   * increments the generation, starts its walk from the first page of the pending deletions and
   * forgets the listings of earlier generations; with one pending, it never replaces it mid-walk
   * but queues the next one, which `complete` starts. Returns the generation pending now.
   */
  request(): Promise<number>;

  /**
   * Records a page of the pending deletions of the generation, read from `from`: the organizations
   * it listed and the cursor of the next page, `null` at the end of the export.
   */
  advancePending(
    generation: number,
    from: string | null,
    listed: readonly string[],
    next: string | null,
  ): Promise<boolean>;

  /**
   * Starts the walk of the generation again from the first page, after `from` was refused, and
   * clears the listings of the generation.
   */
  restartPending(generation: number, from: string): Promise<boolean>;

  /** The organizations the pending deletions listed in the generation, lower-case. */
  listed(generation: number): Promise<ReadonlySet<string>>;

  /** Records the last local stop looked up in the generation, after `from`. */
  advanceStops(
    generation: number,
    from: OrganizationStop | null,
    next: OrganizationStop,
  ): Promise<boolean>;

  /**
   * Marks the generation reconciled once both steps reached their end, from the stop position
   * `from`, forgets its listings, and starts the queued generation if a full scan requested one
   * meanwhile; `false` when another run moved on.
   */
  complete(generation: number, from: OrganizationStop | null): Promise<boolean>;
  // #endregion
}
