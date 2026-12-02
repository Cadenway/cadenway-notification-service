import type { QuotaAlertIntakeStore } from './quota-alert-intake-store.port.js';

/**
 * Runs the intake of a crossing in one tenant transaction of its organization, joining the one the
 * event deduplicator opened around the handler: the processed event id, the crossing receipt and
 * the first job commit together, or not at all.
 */
export interface QuotaAlertIntakeUnitOfWork {
  // #region Methods
  /** Runs the work in the organization's transaction and resolves once it committed. */
  run<TResult>(
    organizationId: string,
    work: (store: QuotaAlertIntakeStore) => Promise<TResult>,
  ): Promise<TResult>;
  // #endregion
}
