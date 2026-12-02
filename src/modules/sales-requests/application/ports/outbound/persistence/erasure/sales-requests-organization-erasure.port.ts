/** Deletes the sales request e-mails of an organization in bounded batches. */
export interface SalesRequestsOrganizationErasure {
  // #region Methods
  /** Deletes at most `limit` rows of the organization in its tenant transaction; 0 when none is left. */
  eraseBatch(organizationId: string, limit: number): Promise<number>;
  // #endregion
}
