/** The positions of this service in the tombstone export, kept across runs and replicas. */
export interface RecoveryCursorStore {
  // #region Methods
  /**
   * The cursor of the next incremental page (`null` before the first page), the cursor of the full
   * rescan in progress (`null` when none is), and when the last full scan reached the end of the
   * export (epoch milliseconds, `null` before the first).
   */
  read(): Promise<{
    readonly cursor: string | null;
    readonly scanCursor: string | null;
    readonly scannedAt: number | null;
  }>;

  /** Keeps the cursor of the next incremental page; `null` starts again from the first page. */
  saveCursor(cursor: string | null): Promise<void>;

  /** Keeps the progress of the full rescan and when the last one reached the end. */
  saveScan(scanCursor: string | null, scannedAt: number | null): Promise<void>;
  // #endregion
}
