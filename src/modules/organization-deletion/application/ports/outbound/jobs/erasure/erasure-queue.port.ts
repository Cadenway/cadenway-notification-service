/** The jobs of the erasure of an organization. */
export interface ErasureQueue {
  // #region Methods
  /** Enqueues the next round of a chain, in a tenant transaction of the organization. */
  continueErasure(organizationId: string, chain: string, round: number): Promise<void>;

  /** Starts a new chain for an erasure that did not finish, once per chain name. */
  resumeErasure(organizationId: string, chain: string): Promise<void>;
  // #endregion
}
