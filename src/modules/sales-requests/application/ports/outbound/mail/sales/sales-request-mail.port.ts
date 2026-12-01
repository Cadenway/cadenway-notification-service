import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';

/** Hands one sales request to the sales mailbox under a stable identity across retries. */
export interface SalesRequestMail {
  // #region Methods
  /**
   * Sends the request to the configured mailbox, answering `replyTo` when one is given.
   *
   * @throws {Error} When the e-mail could not be rendered or was not accepted.
   */
  send(input: {
    readonly deliveryId: string;
    readonly organizationId: string;
    readonly salesAddress: string;
    readonly replyTo: string | null;
    readonly request: SalesRequest;
  }): Promise<void>;
  // #endregion
}
