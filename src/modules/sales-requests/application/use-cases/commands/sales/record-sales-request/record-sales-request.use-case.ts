import type { SalesRequestStore } from '../../../../ports/outbound/transactions/sales/sales-request-store.port.js';
import type { SalesRequestUnitOfWork } from '../../../../ports/outbound/transactions/sales/sales-request-unit-of-work.port.js';
import type { RecordSalesRequestInput } from './record-sales-request.input.js';
import type { RecordSalesRequestOutput } from './record-sales-request.output.js';

/**
 * Records one Enterprise sales request and enqueues its e-mail to the sales team, in one tenant
 * transaction of the event's organization. Idempotent per event id: a second delivery of the same
 * event records and enqueues nothing.
 */
export class RecordSalesRequest {
  // #region Constructor
  /** Binds the unit of work of the sales requests. */
  public constructor(private readonly unitOfWork: SalesRequestUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Records the request and its job together, or reports a duplicate. */
  public execute(input: RecordSalesRequestInput): Promise<RecordSalesRequestOutput> {
    return this.unitOfWork.run(
      async (store: SalesRequestStore): Promise<RecordSalesRequestOutput> => {
        const deliveryId = await store.record(input.request);
        if (deliveryId === null) return { outcome: 'duplicate' };
        await store.enqueueDelivery(deliveryId);
        return { outcome: 'queued', deliveryId };
      },
    );
  }
  // #endregion
}
