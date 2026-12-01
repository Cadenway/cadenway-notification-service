import { salesRequestFailure } from '../../../../../domain/policies/sales/sales-request-failure.policy.js';
import { salesRequestReplyAddress } from '../../../../../domain/policies/sales/sales-request-reply.policy.js';
import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';
import type { SalesRequestMail } from '../../../../ports/outbound/mail/sales/sales-request-mail.port.js';
import type { SalesRequestDeliveries } from '../../../../ports/outbound/persistence/sales/sales-request-deliveries.port.js';
import type { DeliverSalesRequestInput } from './deliver-sales-request.input.js';
import type { DeliverSalesRequestOutput } from './deliver-sales-request.output.js';

/** Failure code of an attempt the queue gave up on before SMTP was called. */
const ABORTED: string = 'aborted';

/** Failure code of a delivery an earlier attempt claimed and never settled. */
const UNCONFIRMED: string = 'unconfirmed';

/**
 * Claims a delivery stolen back by an overlapping attempt at most this many times per attempt; past
 * it, the attempt gives up and the queue retries it later.
 */
const CLAIM_ROUNDS: number = 2;

/**
 * Sends the e-mail of one sales request at most once. The attempt first claims the delivery
 * (`pending` to `sending`, committed), then hands the e-mail to SMTP outside any transaction, then
 * settles it `sent`. Only a refusal the server provably gave (an SMTP 4xx or 5xx reply, a failure
 * before the envelope) returns the delivery to `pending` for a retry, or settles it `failed` on the
 * last attempt. Any other failure (a timeout or a connection closed during the transaction, an
 * unknown error) may have delivered the e-mail: the delivery is settled `unconfirmed` with its
 * code. When an attempt ends between the claim and the settlement (a crash, a lost database write,
 * an attempt the queue expired), the next attempt finds the delivery `sending` and settles it
 * `unconfirmed`, unsent. Every transition is conditional: when another attempt moved the delivery
 * first, this one reads it again and acts on what it finds. The Message-ID derives from the
 * delivery id, so a copy a mail relay retried on its own can be recognized as the same e-mail.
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
    for (let round = 0; round < CLAIM_ROUNDS; round += 1) {
      const claim = await this.deliveries.claim(input.deliveryId);
      if (claim.status === 'settled') return { outcome: 'already-settled' };
      if (claim.status === 'claimed') return await this.send(input, claim.request);
      // An earlier attempt claimed it and never settled it; if another attempt moved it first,
      // read it again: back to `pending` is this attempt's to send, settled is done.
      if (await this.deliveries.settleUnconfirmed(input.deliveryId, UNCONFIRMED)) {
        return { outcome: 'unconfirmed', failureCode: UNCONFIRMED };
      }
    }
    return { outcome: 'contended' };
  }

  /** Sends a claimed request and settles it by what the attempt proves. */
  private async send(
    input: DeliverSalesRequestInput,
    request: SalesRequest,
  ): Promise<DeliverSalesRequestOutput> {
    if (input.signal.aborted) return await this.release(input, ABORTED);

    try {
      await this.mail.send({
        deliveryId: input.deliveryId,
        organizationId: input.organizationId,
        salesAddress: this.salesAddress,
        replyTo: salesRequestReplyAddress(request.contactEmail, request.requesterEmail),
        request,
      });
    } catch (error) {
      const failure = salesRequestFailure(error);
      if (failure.refused) return await this.release(input, failure.code);
      return (await this.deliveries.settleUnconfirmed(input.deliveryId, failure.code))
        ? { outcome: 'unconfirmed', failureCode: failure.code }
        : { outcome: 'already-settled' };
    }

    // A failure here leaves the delivery `sending`: the retry settles it `unconfirmed`, unsent.
    // The e-mail left whatever the write finds, since only this attempt held the claim.
    await this.deliveries.settleSent(input.deliveryId);
    return { outcome: 'sent' };
  }

  /** Gives the claimed delivery back for a retry, or fails it on the last attempt. */
  private async release(
    input: DeliverSalesRequestInput,
    failureCode: string,
  ): Promise<DeliverSalesRequestOutput> {
    const changed = await this.deliveries.release(
      input.deliveryId,
      failureCode,
      input.lastAttempt ? 'failed' : 'pending',
    );
    if (!changed) return { outcome: 'already-settled' };
    return input.lastAttempt
      ? { outcome: 'failed', failureCode }
      : { outcome: 'retry', failureCode };
  }
  // #endregion
}
