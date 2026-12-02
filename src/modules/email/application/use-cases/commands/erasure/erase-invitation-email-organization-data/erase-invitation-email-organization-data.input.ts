/** One erasure batch of a deleted organization. */
export interface EraseInvitationEmailOrganizationDataInput {
  // #region Properties
  /** The deleted organization, that of the job's tenant context. */
  readonly organizationId: string;

  /** Most rows the batch deletes, from 1 to 1,000. */
  readonly limit: number;
  // #endregion
}
