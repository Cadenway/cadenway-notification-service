/**
 * Runs one erasure pass of an organization in its tenant transaction, under an exclusive lock of
 * the erasure of that organization held until the commit: two erasure jobs of the same
 * organization never run a pass at the same time, and the erasers and the tombstone join that
 * transaction.
 */
export interface OrganizationErasureUnitOfWork {
  // #region Methods
  /** Runs the work in the locked tenant transaction of the organization. */
  run<TResult>(organizationId: string, work: () => Promise<TResult>): Promise<TResult>;
  // #endregion
}
