import { salesRequestReplyAddress } from '../../../../../domain/policies/sales/sales-request-reply.policy.js';
import type { SalesRequestMail } from '../../../../ports/outbound/mail/sales/sales-request-mail.port.js';
import type { SalesRequestDeliveries } from '../../../../ports/outbound/persistence/sales/sales-request-deliveries.port.js';
import type { DeliverSalesRequestInput } from './deliver-sales-request.input.js';
import type { DeliverSalesRequestOutput } from './deliver-sales-request.output.js';

/** Fixed error of a failed attempt: it names neither an address nor the message. */
const DELIVERY_FAILED: string = 'Sales request delivery failed.';

/**
 * Sends the e-mail of one pending sales request to the sales mailbox, outside any database
 * transaction, then settles the delivery. A failed attempt throws so the queue retries it; the
 * last one settles the delivery `failed`. Delivery is at least once: a crash between the SMTP
 * answer and the settlement sends the e-mail again, with the same Message-ID.
 */
export class DeliverSalesRequest {
  // #region Constructor
  /** Receives the persistence and mail ports and the server-controlled sales mailbox. */
  public constructor(
    private readonly deliveries: SalesRequestDeliveries,
    private readonly mail: SalesRequestMail,
    private readonly salesAddress: string,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Sends a pending request and settles it `sent`; skips a settled or erased one.
   *
   * @throws {Error} With a fixed message when the attempt was abandoned or the e-mail not sent.
   */
  public async execute(input: DeliverSalesRequestInput): Promise<DeliverSalesRequestOutput> {
    const request = await this.deliveries.loadPending(input.deliveryId);
    if (request === null) return { outcome: 'already-settled' };
    if (input.signal.aborted) return await this.fail(input);

    try {
      await this.mail.send({
        deliveryId: input.deliveryId,
        organizationId: input.organizationId,
        salesAddress: this.salesAddress,
        replyTo: salesRequestReplyAddress(request.contactEmail, request.requesterEmail),
        request,
      });
    } catch {
      return await this.fail(input);
    }

    // An accepted e-mail is recorded even when the job lease expired while SMTP was answering.
    await this.deliveries.settlePending(input.deliveryId, 'sent');
    return { outcome: 'sent' };
  }

  /** Settles the delivery `failed` on the last attempt and fails the attempt. */
  private async fail(input: DeliverSalesRequestInput): Promise<never> {
    if (input.lastAttempt) await this.deliveries.settlePending(input.deliveryId, 'failed');
    throw new Error(DELIVERY_FAILED);
  }
  // #endregion
}
