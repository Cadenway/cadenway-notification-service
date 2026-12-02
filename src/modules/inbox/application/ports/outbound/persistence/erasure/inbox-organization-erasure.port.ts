/** Deletes the inbox notifications, their generations and their delivery authorization attempts of an organization in bounded batches. */
export interface InboxOrganizationErasure {
  // #region Methods
  /** Deletes at most `limit` rows of the organization in its tenant transaction; 0 when none is left. */
  eraseBatch(organizationId: string, limit: number): Promise<number>;
  // #endregion
}
