import type { OrganizationDeletionEmailSender } from '../../../../ports/outbound/email/deletion/organization-deletion-email-sender.port.js';
import type { OwnerRecipientReader } from '../../../../ports/outbound/identity/deletion/owner-recipient-reader.port.js';
import type { DeliverOrganizationDeletionEmailInput } from './deliver-organization-deletion-email.input.js';
import type { DeliverOrganizationDeletionEmailOutput } from './deliver-organization-deletion-email.output.js';

/**
 * Sends a staged e-mail of the deletion of an organization to the current verified address of
 * the owner, read from Identity at the time of the send. An account without one (missing,
 * unverified or scheduled for deletion) gets nothing. Outside any transaction: Identity and SMTP
 * failures fail the attempt, which the job retries.
 */
export class DeliverOrganizationDeletionEmail {
  // #region Constructor
  /** Binds Identity and the Email module. */
  public constructor(
    private readonly recipients: OwnerRecipientReader,
    private readonly sender: OrganizationDeletionEmailSender,
  ) {}
  // #endregion

  // #region Methods
  /** Resolves the owner, then sends. */
  public async execute(
    input: DeliverOrganizationDeletionEmailInput,
  ): Promise<DeliverOrganizationDeletionEmailOutput> {
    input.signal.throwIfAborted();
    const recipient = await this.recipients.findCurrent(input.email.recipientUserId, input.signal);
    if (recipient === null) return 'skipped';
    input.signal.throwIfAborted();
    await this.sender.send(input.sendId, recipient, input.email);
    return 'sent';
  }
  // #endregion
}
