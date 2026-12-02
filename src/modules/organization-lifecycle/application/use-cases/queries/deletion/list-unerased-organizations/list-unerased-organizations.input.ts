/** A bounded page of the tombstones whose erasure is not recorded. */
export interface ListUnerasedOrganizationsInput {
  // #region Properties
  /** Only tombstones deleted before this instant (epoch milliseconds). */
  readonly deletedBefore: number;

  /** From 1 to 100. */
  readonly limit: number;
  // #endregion
}
