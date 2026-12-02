/**
 * The organizations being deleted (`asyncapi/organization-service.yaml`: the digests of an
 * organization stop at the scheduling of its deletion and start again at its cancellation, and
 * nothing of it is sent once it is deleted for good).
 */
export interface InactiveOrganizations {
  // #region Methods
  /** The pending or deleted organizations among the given ones, at most 1,000, lower-case. */
  listInactive(
    organizationIds: readonly string[],
  ): Promise<
    readonly { readonly organizationId: string; readonly status: 'pending' | 'deleted' }[]
  >;
  // #endregion
}
