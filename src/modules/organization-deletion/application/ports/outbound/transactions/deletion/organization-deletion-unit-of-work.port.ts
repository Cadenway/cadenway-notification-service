import type { OrganizationDeletionStore } from './organization-deletion-store.port.js';

/**
 * Runs the writes of a deletion fact in the tenant transaction of its organization, joining the
 * transaction of the event deduplicator, so the processed event, the deletion state and the jobs
 * commit together or not at all.
 */
export interface OrganizationDeletionUnitOfWork {
  // #region Methods
  /** Runs the work with a store bound to the organization's transaction. */
  run<TResult>(
    organizationId: string,
    work: (store: OrganizationDeletionStore) => Promise<TResult>,
  ): Promise<TResult>;
  // #endregion
}
