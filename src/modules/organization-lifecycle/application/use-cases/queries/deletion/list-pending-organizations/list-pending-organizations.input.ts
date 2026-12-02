/** The organizations an account job is about to act for. */
export interface ListPendingOrganizationsInput {
  // #region Properties
  /** At most 1,000 organizations. */
  readonly organizationIds: readonly string[];
  // #endregion
}
