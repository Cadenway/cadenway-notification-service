import type { SalesRequestStore } from './sales-request-store.port.js';

/**
 * Runs the recording of a sales request in one tenant transaction of the organization of the
 * current context, joining the one the event deduplicator opened around the handler: the
 * processed event id, the request and its job commit together, or not at all.
 */
export interface SalesRequestUnitOfWork {
  // #region Methods
  /** Runs the work in the transaction and resolves with its result once committed. */
  run<TResult>(work: (store: SalesRequestStore) => Promise<TResult>): Promise<TResult>;
  // #endregion
}
