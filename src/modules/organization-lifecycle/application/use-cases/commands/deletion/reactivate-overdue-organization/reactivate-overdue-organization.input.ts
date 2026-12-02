/** A pending organization whose deletion may be long overdue. */
export interface ReactivateOverdueOrganizationInput {
  // #region Properties
  /** The organization, that of the open tenant context. */
  readonly organizationId: string;

  /** It becomes active again only when its deletion was due before this instant (epoch milliseconds). */
  readonly deleteBefore: number;
  // #endregion
}
