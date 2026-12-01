import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import { eq } from 'drizzle-orm';

import type { SalesRequest } from '../../../../../application/models/sales/sales-request.model.js';
import type { SalesRequestStore } from '../../../../../application/ports/outbound/transactions/sales/sales-request-store.port.js';
import type { SalesRequestUnitOfWork } from '../../../../../application/ports/outbound/transactions/sales/sales-request-unit-of-work.port.js';
import { salesRequestToRow } from '../../mappers/sales/sales-request-row.mapper.js';
import { salesRequestEmails } from '../../schemas/sales/sales-request-emails.schema.js';

/** Enqueues the send job of a delivery in the transaction that recorded it; resolves its job id. */
type EnqueueSalesRequestDelivery = (scope: TransactionScope, deliveryId: string) => Promise<string>;

/**
 * `SalesRequestUnitOfWork` in a tenant transaction of the organization of the current context.
 * Called from the event handler, it joins the transaction of the kit's deduplicator, so the
 * processed event id, the row and its job commit together.
 */
export class TenantSalesRequestUnitOfWork implements SalesRequestUnitOfWork {
  // #region Constructor
  /** Binds the tenant runner and the job producer. */
  public constructor(
    private readonly tenant: TenantTransactionRunner,
    private readonly enqueue: EnqueueSalesRequestDelivery,
  ) {}
  // #endregion

  // #region Methods
  /** Runs the work with a store bound to the tenant transaction. */
  public run<TResult>(work: (store: SalesRequestStore) => Promise<TResult>): Promise<TResult> {
    return this.tenant.run((scope) => work(new TenantSalesRequestStore(scope, this.enqueue)));
  }
  // #endregion
}

/** The writes of one recording, in its tenant transaction. */
class TenantSalesRequestStore implements SalesRequestStore {
  // #region Constructor
  /** Binds the transaction and the job producer. */
  public constructor(
    private readonly scope: TransactionScope,
    private readonly enqueue: EnqueueSalesRequestDelivery,
  ) {}
  // #endregion

  // #region Methods
  /** Inserts the row once per event of the organization; a known event inserts nothing. */
  public async record(request: SalesRequest): Promise<string | null> {
    const organizationId = this.scope.organizationId;
    if (organizationId === null) {
      throw new Error('A sales request is recorded in a tenant transaction of its organization.');
    }
    const [row] = await this.scope.db
      .insert(salesRequestEmails)
      .values({ organizationId, ...salesRequestToRow(request) })
      .onConflictDoNothing({
        target: [salesRequestEmails.organizationId, salesRequestEmails.eventId],
      })
      .returning({ id: salesRequestEmails.id });
    return row?.id ?? null;
  }

  /** Enqueues the single job of the delivery and stores its id with the row, for the sweep. */
  public async enqueueDelivery(deliveryId: string): Promise<void> {
    const jobId = await this.enqueue(this.scope, deliveryId);
    await this.scope.db
      .update(salesRequestEmails)
      .set({ jobId })
      .where(eq(salesRequestEmails.id, deliveryId));
  }
  // #endregion
}
