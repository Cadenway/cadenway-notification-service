/** The organizations an account job is about to act for. */
export interface ListInactiveOrganizationsInput {
  // #region Properties
  /** At most 1,000 organizations. */
  readonly organizationIds: readonly string[];
  // #endregion
}
