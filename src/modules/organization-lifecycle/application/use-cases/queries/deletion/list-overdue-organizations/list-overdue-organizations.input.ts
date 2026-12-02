/** A bounded page of the organizations still pending long after their deletion was due. */
export interface ListOverdueOrganizationsInput {
  // #region Properties
  /** Only deletions due before this instant (epoch milliseconds). */
  readonly deleteBefore: number;

  /** From 1 to 100. */
  readonly limit: number;
  // #endregion
}
