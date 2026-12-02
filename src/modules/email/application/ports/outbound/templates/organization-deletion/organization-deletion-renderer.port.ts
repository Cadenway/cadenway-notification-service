import type { RenderedEmail } from '../../../../models/code-email/rendered-email.model.js';
import type { OrganizationDeletionEmailMessage } from '../../../../models/organization-deletion/organization-deletion-email-message.model.js';

/** Renders the e-mails of the deletion of an organization to its owner. */
export interface OrganizationDeletionRenderer {
  // #region Methods
  /** English, or French for a French account; the organization name is escaped in HTML. */
  renderOrganizationDeletion(message: OrganizationDeletionEmailMessage): RenderedEmail;
  // #endregion
}
