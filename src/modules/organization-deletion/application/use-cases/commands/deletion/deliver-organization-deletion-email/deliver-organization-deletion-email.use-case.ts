import type { OrganizationDeletionEmailSender } from '../../../../ports/outbound/email/deletion/organization-deletion-email-sender.port.js';
import type { OwnerRecipientReader } from '../../../../ports/outbound/identity/deletion/owner-recipient-reader.port.js';
import type { OrganizationDeletionEmails } from '../../../../ports/outbound/persistence/deletion/organization-deletion-emails.port.js';
import type { DeliverOrganizationDeletionEmailInput } from './deliver-organization-deletion-email.input.js';
import type { DeliverOrganizationDeletionEmailOutput } from './deliver-organization-deletion-email.output.js';

/**
 * Sends a staged e-mail of the deletion of an organization to the current verified address of
 * the owner, read from Identity at the time of the send, then discards its staged content (the
 * organization name and the dates), which no job payload ever carries. An account without an
 * address (missing, unverified or scheduled for deletion) gets nothing. Identity and SMTP failures
 * fail the attempt, which the job retries; the last attempt discards the content before failing.
 */
export class DeliverOrganizationDeletionEmail {
  // #region Constructor
  /** Binds the staged content, Identity and the Email module. */
  public constructor(
    private readonly emails: OrganizationDeletionEmails,
    private readonly recipients: OwnerRecipientReader,
    private readonly sender: OrganizationDeletionEmailSender,
  ) {}
  // #endregion

  // #region Methods
  /** Resolves the owner, sends, then discards the content. */
  public async execute(
    input: DeliverOrganizationDeletionEmailInput,
  ): Promise<DeliverOrganizationDeletionEmailOutput> {
    const { organizationId, emailId, signal } = input;
    signal.throwIfAborted();
    const email = await this.emails.find(organizationId, emailId);
    if (email === null) return 'already-handled';
    let outcome: 'sent' | 'skipped';
    try {
      const recipient = await this.recipients.findCurrent(email.recipientUserId, signal);
      signal.throwIfAborted();
      if (recipient === null) {
        outcome = 'skipped';
      } else {
        await this.sender.send(input.sendId, recipient, email);
        outcome = 'sent';
      }
    } catch (error: unknown) {
      if (input.lastAttempt) await this.emails.discard(organizationId, emailId);
      throw error;
    }
    await this.emails.discard(organizationId, emailId);
    return outcome;
  }
  // #endregion
}
