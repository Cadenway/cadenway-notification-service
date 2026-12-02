/**
 * A tombstone of `GET /internal/v1/deleted-organizations`: an organization deleted for good, when
 * (epoch milliseconds), its owner at that time and its name, the same as `organization.deleted.v1`.
 */
export interface DeletedOrganizationTombstone {
  // #region Properties
  /** The deleted organization. */
  readonly organizationId: string;

  /** When the final deletion committed. */
  readonly deletedAt: number;

  /** The owner at the final deletion, to whom the last e-mail goes. */
  readonly ownerUserId: string;

  /** The name the last e-mail shows. */
  readonly organizationName: string;
  // #endregion
}
