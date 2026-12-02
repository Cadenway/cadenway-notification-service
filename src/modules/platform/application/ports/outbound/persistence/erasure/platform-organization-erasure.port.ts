/** Deletes the outbox rows that will never be relayed again (sent or failed; pending rows stay for the relay) of an organization in bounded batches. */
export interface PlatformOrganizationErasure {
  // #region Methods
  /** Deletes at most `limit` rows of the organization in its tenant transaction; 0 when none is left. */
  eraseBatch(organizationId: string, limit: number): Promise<number>;
  // #endregion
}
