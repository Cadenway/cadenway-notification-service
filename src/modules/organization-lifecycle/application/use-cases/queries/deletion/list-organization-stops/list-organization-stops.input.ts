/** A bounded page of the organizations whose activity waits for a pending deletion. */
export interface ListOrganizationStopsInput {
  // #region Properties
  /** The last stop of the previous page, `null` for the first page. */
  readonly after: {
    readonly deleteAt: number;
    readonly organizationId: string;
  } | null;

  /** From 1 to 100. */
  readonly limit: number;
  // #endregion
}
