import { quotaCrossingRetention } from '../../../../../domain/policies/alerts/quota-crossing-retention.policy.js';
import type { QuotaCrossingRetentionStore } from '../../../../ports/outbound/persistence/retention/quota-crossing-retention-store.port.js';

/**
 * Applies the retention of the quota crossing receipts: a receipt is erased 30 days after it was
 * recorded. Each sweep handles a bounded batch; the next one takes the rest.
 */
export class EraseQuotaCrossings {
  // #region Constructor
  /** Binds the system-scoped retention statement. */
  public constructor(private readonly store: QuotaCrossingRetentionStore) {}
  // #endregion

  // #region Methods
  /** Erases one batch and resolves with how many receipts it erased. */
  public execute(): Promise<number> {
    return this.store.eraseOlderThan(quotaCrossingRetention.erasedAfterDays);
  }
  // #endregion
}
