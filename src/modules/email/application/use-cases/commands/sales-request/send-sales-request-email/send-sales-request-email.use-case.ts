import type { EmailSender } from '../../../../ports/outbound/smtp/code-email/email-sender.port.js';
import type { SalesRequestRenderer } from '../../../../ports/outbound/templates/sales-request/sales-request-renderer.port.js';
import type { SendSalesRequestEmailInput } from './send-sales-request-email.input.js';

/** Renders one Enterprise sales request and submits it to the sales mailbox. */
export class SendSalesRequestEmail {
  // #region Constructor
  /** Binds the sales request renderer and the shared SMTP sender. */
  public constructor(
    private readonly renderer: SalesRequestRenderer,
    private readonly sender: EmailSender,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Sends to the configured mailbox, with `Reply-To` set to the requester's address when one is
   * given. The Message-ID derives from the delivery id, so a retry repeats it.
   *
   * @throws {Error} When rendering fails or the SMTP server does not accept the e-mail; the error
   * names neither an address nor the message.
   */
  public async execute(input: SendSalesRequestEmailInput): Promise<void> {
    const rendered = this.renderer.renderSalesRequest({
      organizationId: input.organizationId,
      eventId: input.eventId,
      eventVersion: input.eventVersion,
      salesRequestId: input.salesRequestId,
      requesterType: input.requesterType,
      requesterId: input.requesterId,
      submittedAt: input.submittedAt,
      plan: input.plan,
      currentPlan: input.currentPlan,
      seatQuantity: input.seatQuantity,
      seatsInUse: input.seatsInUse,
      teamSize: input.teamSize,
      message: input.message,
      contactEmail: input.contactEmail,
      requesterEmail: input.requesterEmail,
      replyTo: input.replyTo,
    });
    await this.sender.send({
      ...rendered,
      id: `sales-${input.deliveryId}`,
      to: { address: input.salesAddress, name: '' },
      ...(input.replyTo === null ? {} : { replyTo: input.replyTo }),
      unsubscribe: false,
    });
  }
  // #endregion
}
