/** One staged e-mail of the deletion of an organization. */
export interface DeliverOrganizationDeletionEmailInput {
  // #region Properties
  /** The organization of the e-mail, that of the job's tenant context. */
  readonly organizationId: string;

  /** Id of the staged content, the payload of the job. */
  readonly emailId: string;

  /** Id of the job, stable across its attempts. */
  readonly sendId: string;

  /** Whether this attempt is the last one: on failure, the staged content is discarded. */
  readonly lastAttempt: boolean;

  /** Aborted when the attempt can no longer succeed. */
  readonly signal: AbortSignal;
  // #endregion
}
