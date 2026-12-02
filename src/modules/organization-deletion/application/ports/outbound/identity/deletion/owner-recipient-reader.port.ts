/** The current verified address, language and time zone of the owner's account, from Identity. */
export interface OwnerRecipientReader {
  // #region Methods
  /**
   * The recipient, or `null` for a missing, unverified or deleted account (no e-mail then).
   *
   * @throws {Error} When Identity cannot answer: the job retries.
   */
  findCurrent(
    userId: string,
    signal: AbortSignal,
  ): Promise<{
    readonly address: string;
    readonly language: string;
    readonly timeZone: string;
  } | null>;
  // #endregion
}
