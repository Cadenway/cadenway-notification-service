import type { EmailSender } from '../../../../ports/outbound/smtp/code-email/email-sender.port.js';
import type { OrganizationDeletionRenderer } from '../../../../ports/outbound/templates/organization-deletion/organization-deletion-renderer.port.js';
import type { SendOrganizationDeletionEmailInput } from './send-organization-deletion-email.input.js';

/**
 * Sends one e-mail of the deletion of an organization to its owner. It cannot be turned off, like
 * a security e-mail: it carries no `List-Unsubscribe`. At least once: a retry after a lost SMTP
 * answer sends the same `Message-ID`.
 */
export class SendOrganizationDeletionEmail {
  // #region Constructor
  /** Binds the renderer and the SMTP sender. */
  public constructor(
    private readonly renderer: OrganizationDeletionRenderer,
    private readonly sender: EmailSender,
  ) {}
  // #endregion

  // #region Methods
  /** Renders and hands the e-mail to the SMTP server. */
  public async execute(input: SendOrganizationDeletionEmailInput): Promise<void> {
    const { sendId, address, ...message } = input;
    const rendered = this.renderer.renderOrganizationDeletion(message);
    await this.sender.send({
      ...rendered,
      id: `organization-deletion-${sendId}`,
      to: { address, name: '' },
      unsubscribe: false,
    });
  }
  // #endregion
}
