/** One round of the erasure of an organization deleted for good. */
export interface EraseOrganizationDataInput {
  // #region Properties
  /** The deleted organization, that of the job's tenant context. */
  readonly organizationId: string;

  /** The chain of rounds: `initial` from the deletion, or the name of a resumption. */
  readonly chain: string;

  /** Round number in the chain, from 1. */
  readonly round: number;

  /** Aborted when the attempt can no longer succeed: the job retries the round. */
  readonly signal: AbortSignal;
  // #endregion
}
