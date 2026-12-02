/** The current verified address of an account and the language of its emails. */
export interface QuotaEmailRecipient {
  // #region Properties
  /** The current verified address, never logged. */
  readonly address: string;

  /** The BCP 47 language tag of the account. */
  readonly language: string;
  // #endregion
}
