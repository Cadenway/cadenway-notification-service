/**
 * The organizations whose deletion is pending (`asyncapi/organization-service.yaml`: the digests
 * of an organization stop at the scheduling of its deletion and start again at its cancellation).
 */
export interface PendingOrganizations {
  // #region Methods
  /** The pending organizations among the given ones, at most 1,000, lower-case. */
  listPending(organizationIds: readonly string[]): Promise<readonly string[]>;
  // #endregion
}
