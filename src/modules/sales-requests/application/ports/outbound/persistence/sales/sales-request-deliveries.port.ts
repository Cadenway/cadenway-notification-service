import type { SalesRequestClaim } from '../../../../models/sales/sales-request-claim.model.js';

/**
 * Moves one delivery through its states, each step a short conditional update in a tenant
 * transaction of the organization of the current context, outside the SMTP call. The claim is
 * committed before the e-mail leaves, so a later attempt never sends a claimed request again.
 * Each transition resolves whether it changed the delivery: `false` means another attempt or the
 * sweep moved it first, and the caller acts on the state it finds.
 */
export interface SalesRequestDeliveries {
  // #region Methods
  /** Moves a `pending` delivery to `sending` and returns its request, or reports why it cannot. */
  claim(deliveryId: string): Promise<SalesRequestClaim>;

  /** Settles a `sending` or `unconfirmed` delivery `sent`: SMTP accepted the e-mail. */
  settleSent(deliveryId: string): Promise<boolean>;

  /**
   * Returns a `sending` delivery to `pending` for a retry, or settles it `failed` on the last
   * attempt, keeping the sanitized code of the refusal.
   */
  release(deliveryId: string, failureCode: string, outcome: 'pending' | 'failed'): Promise<boolean>;

  /**
   * Settles a `sending` delivery `unconfirmed`: an attempt ended without telling whether SMTP took
   * the e-mail. Keeps the sanitized code of what ended it.
   */
  settleUnconfirmed(deliveryId: string, failureCode: string): Promise<boolean>;
  // #endregion
}
