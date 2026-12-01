import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';

/** Writes of one recorded sales request, bound to the transaction of its unit of work. */
export interface SalesRequestStore {
  // #region Methods
  /**
   * Records the request in the organization of the transaction, once per event id.
   *
   * @returns The id of the new delivery, or `null` when the event was already recorded.
   */
  record(request: SalesRequest): Promise<string | null>;

  /**
   * Enqueues the single send job of a delivery, its id being the payload and occurrence key, and
   * records the job with the delivery so the sweep can tell whether it may still run.
   */
  enqueueDelivery(deliveryId: string): Promise<void>;
  // #endregion
}
