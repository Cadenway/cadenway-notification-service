import { salesRequestRetention } from '../../../../../domain/policies/sales/sales-request-retention.policy.js';
import type { SalesRequestRetentionStore } from '../../../../ports/outbound/persistence/retention/sales-request-retention-store.port.js';
import type { EraseSalesRequestsOutput } from './erase-sales-requests.output.js';

/**
 * Applies the retention of the sales requests: a delivery pending past its deadline has
 * definitively failed, and a request is erased 30 days after its outcome, never while it is
 * pending. Each step handles a bounded batch; the next sweep takes the rest.
 */
export class EraseSalesRequests {
  // #region Constructor
  /** Binds the system-scoped retention statements. */
  public constructor(private readonly store: SalesRequestRetentionStore) {}
  // #endregion

  // #region Methods
  /** Settles the overdue deliveries first, so they start their own 30 days. */
  public async execute(): Promise<EraseSalesRequestsOutput> {
    const failed = await this.store.failPendingOlderThan(
      salesRequestRetention.pendingDeadlineHours,
    );
    const erased = await this.store.eraseSettledOlderThan(
      salesRequestRetention.erasedAfterOutcomeDays,
    );
    return { failed, erased };
  }
  // #endregion
}
