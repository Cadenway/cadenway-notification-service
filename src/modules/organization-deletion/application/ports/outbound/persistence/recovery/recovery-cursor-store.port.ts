/** Where the full rescan of the export stands. */
interface ScanProgress {
  // #region Properties
  /** Cursor of the rescan in progress, `null` when none is. */
  readonly scanCursor: string | null;

  /** When the last full scan reached the end of the export (epoch milliseconds), `null` before. */
  readonly scannedAt: number | null;

  /** When the rescan in progress started from the first page (epoch milliseconds). */
  readonly scanStartedAt: number | null;
  // #endregion
}

/** The positions of this service in the tombstone export, kept across runs and replicas. */
export interface RecoveryCursorStore {
  // #region Methods
  /** The cursor of the next incremental page (`null` before the first page) and the rescan. */
  read(): Promise<ScanProgress & { readonly cursor: string | null }>;

  /** Keeps the cursor of the next incremental page; `null` starts again from the first page. */
  saveCursor(cursor: string | null): Promise<void>;

  /** Keeps the progress of the full rescan and when the last one reached the end. */
  saveScan(progress: ScanProgress): Promise<void>;
  // #endregion
}
