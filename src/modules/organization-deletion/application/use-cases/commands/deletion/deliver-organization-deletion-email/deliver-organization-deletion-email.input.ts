import type { OrganizationDeletionEmail } from '../../../../models/deletion/organization-deletion-email.model.js';

/** One staged e-mail of the deletion of an organization. */
export interface DeliverOrganizationDeletionEmailInput {
  // #region Properties
  /** Id of the job, stable across its attempts. */
  readonly sendId: string;

  /** What the e-mail says and to whom. */
  readonly email: OrganizationDeletionEmail;

  /** Aborted when the attempt can no longer succeed. */
  readonly signal: AbortSignal;
  // #endregion
}
