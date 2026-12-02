import type { OrganizationDeletionStore } from './organization-deletion-store.port.js';

/**
 * Runs work in the tenant transaction of an organization, joining the one already open for it
 * (the transaction of an event handler or of a caller that stages jobs beside the transition).
 */
export interface OrganizationLifecycleUnitOfWork {
  // #region Methods
  /** Runs the work with a store bound to the organization's transaction. */
  run<TResult>(
    organizationId: string,
    work: (store: OrganizationDeletionStore) => Promise<TResult>,
  ): Promise<TResult>;
  // #endregion
}
