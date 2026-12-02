import type { OrganizationDeletionEmail } from '../../../../models/deletion/organization-deletion-email.model.js';

/** Renders and sends an e-mail of the deletion of an organization (Email module). */
export interface OrganizationDeletionEmailSender {
  // #region Methods
  /** Sends at least once; the same `sendId` gives the same `Message-ID`. */
  send(
    sendId: string,
    recipient: { readonly address: string; readonly language: string; readonly timeZone: string },
    email: OrganizationDeletionEmail,
  ): Promise<void>;
  // #endregion
}
