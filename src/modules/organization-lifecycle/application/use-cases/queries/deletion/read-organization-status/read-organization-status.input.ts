/** The organization whose deletion status a handler or a job checks before acting for it. */
export interface ReadOrganizationStatusInput {
  // #region Properties
  /** The organization of the open tenant transaction. */
  readonly organizationId: string;
  // #endregion
}
