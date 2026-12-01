import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';

/** A validated sales request event, handled in the organization of its context. */
export interface RecordSalesRequestInput {
  // #region Properties
  /** The request the event carries. */
  readonly request: SalesRequest;
  // #endregion
}
