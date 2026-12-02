/** The erasure of the data one module keeps of an organization (its public erasure use case). */
export interface OrganizationDataEraser {
  // #region Properties
  /** Name of the module, for the logs. */
  readonly name: string;
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows in one tenant transaction; fewer means nothing is left. */
  eraseBatch(organizationId: string, limit: number): Promise<number>;
  // #endregion
}
