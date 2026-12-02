/** Deletes the activity e-mail candidates and their authorization attempts (the account-owned occurrences stay and find no candidate of the organization) of an organization in bounded batches. */
export interface ActivityDigestsOrganizationErasure {
  // #region Methods
  /** Deletes at most `limit` rows of the organization in its tenant transaction; 0 when none is left. */
  eraseBatch(organizationId: string, limit: number): Promise<number>;
  // #endregion
}
