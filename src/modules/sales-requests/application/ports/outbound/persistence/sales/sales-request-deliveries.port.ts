import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';

/**
 * Reads and settles one delivery in short tenant transactions of the organization of the current
 * context, outside the SMTP call.
 */
export interface SalesRequestDeliveries {
  // #region Methods
  /** Reads the request of a delivery still pending, or `null` once it is settled or erased. */
  loadPending(deliveryId: string): Promise<SalesRequest | null>;

  /** Settles a pending delivery once; an already settled one keeps its outcome. */
  settlePending(deliveryId: string, outcome: 'sent' | 'failed'): Promise<void>;
  // #endregion
}
