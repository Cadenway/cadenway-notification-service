import type { OrganizationDeletionEmail } from '../../../../models/deletion/organization-deletion-email.model.js';

/** The staged content of the e-mails of the deletion of an organization, in its tenant. */
export interface OrganizationDeletionEmails {
  // #region Methods
  /** The staged e-mail, or `null` once it was sent, skipped or given up. */
  find(organizationId: string, emailId: string): Promise<OrganizationDeletionEmail | null>;

  /** Deletes the staged content of the e-mail; idempotent. */
  discard(organizationId: string, emailId: string): Promise<void>;
  // #endregion
}
