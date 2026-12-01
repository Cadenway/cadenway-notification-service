import { salesRequestFailureCode } from '../../../../../domain/policies/sales/sales-request-failure-code.policy.js';
import { salesRequestReplyAddress } from '../../../../../domain/policies/sales/sales-request-reply.policy.js';
import type { SalesRequestMail } from '../../../../ports/outbound/mail/sales/sales-request-mail.port.js';
import type { SalesRequestDeliveries } from '../../../../ports/outbound/persistence/sales/sales-request-deliveries.port.js';
import type { DeliverSalesRequestInput } from './deliver-sales-request.input.js';
import type { DeliverSalesRequestOutput } from './deliver-sales-request.output.js';

/** Failure code of an attempt the queue gave up on before SMTP was called. */
const ABORTED: string = 'aborted';

/**
 * Sends the e-mail of one sales request at most once. The attempt first claims the delivery
 * (`pending` to `sending`, committed), then hands the e-mail to SMTP outside any transaction, then
 * settles it `sent`. A refusal SMTP answered returns the delivery to `pending` for a retry, or
 * settles it `failed` on the last attempt. When an attempt ends between the claim and the
 * settlement (a crash, a lost database write, an attempt the queue expired), the e-mail may have
 * left: the next attempt finds the delivery `sending`, settles it `unconfirmed` and does not send
 * it again. The Message-ID derives from the delivery id, so even a copy a mail relay retried
 * itself can be recognized as the same e-mail.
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
  /** Claims, sends and settles one delivery; never sends a delivery claimed before. */
  public async execute(input: DeliverSalesRequestInput): Promise<DeliverSalesRequestOutput> {
    const claim = await this.deliveries.claim(input.deliveryId);
    if (claim.status === 'settled') return { outcome: 'already-settled' };
    if (claim.status === 'in-doubt') {
      await this.deliveries.settleUnconfirmed(input.deliveryId);
      return { outcome: 'unconfirmed' };
    }
    if (input.signal.aborted) return await this.release(input, ABORTED);

    try {
      await this.mail.send({
        deliveryId: input.deliveryId,
        organizationId: input.organizationId,
        salesAddress: this.salesAddress,
        replyTo: salesRequestReplyAddress(claim.request.contactEmail, claim.request.requesterEmail),
        request: claim.request,
      });
    } catch (error) {
      return await this.release(input, salesRequestFailureCode(error));
    }

    // A failure here leaves the delivery `sending`: the retry settles it `unconfirmed`, unsent.
    await this.deliveries.settleSent(input.deliveryId);
    return { outcome: 'sent' };
  }

  /** Gives the claimed delivery back for a retry, or fails it on the last attempt. */
  private async release(
    input: DeliverSalesRequestInput,
    failureCode: string,
  ): Promise<DeliverSalesRequestOutput> {
    const outcome = input.lastAttempt ? 'failed' : 'pending';
    await this.deliveries.release(input.deliveryId, failureCode, outcome);
    return input.lastAttempt
      ? { outcome: 'failed', failureCode }
      : { outcome: 'retry', failureCode };
  }
  // #endregion
}
