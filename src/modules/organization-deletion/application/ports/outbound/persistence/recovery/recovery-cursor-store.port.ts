/** The position of this service in the tombstone export, kept across runs and replicas. */
export interface RecoveryCursorStore {
  // #region Methods
  /** The cursor after the last page read entirely, or `null` before the first page. */
  read(): Promise<string | null>;

  /** Keeps the cursor of the next page. */
  save(cursor: string): Promise<void>;
  // #endregion
}
