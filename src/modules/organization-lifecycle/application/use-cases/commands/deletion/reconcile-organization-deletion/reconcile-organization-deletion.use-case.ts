import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import type { ReconcileOrganizationDeletionInput } from './reconcile-organization-deletion.input.js';
import type { ReconcileOrganizationDeletionOutput } from './reconcile-organization-deletion.output.js';

/**
 * Applies one answer of the reconciliation of the stops to the state of its organization, under
 * the exclusive lock of the organization, in its tenant transaction (joined when already open), so
 * the decision is taken against the sequence held at that moment and an event applied meanwhile
 * wins. It changes the state only and stages nothing. Idempotent.
 */
export class ReconcileOrganizationDeletion {
  // #region Constructor
  /** Binds the tenant unit of work. */
  public constructor(private readonly work: OrganizationLifecycleUnitOfWork) {}
  // #endregion

  // #region Methods
  /**
   * Saves the new state when it changed: the answer applied, or a newer release only advanced the
   * sequence of an organization already active (`stale`, nothing to start again).
   */
  public execute(
    input: ReconcileOrganizationDeletionInput,
  ): Promise<ReconcileOrganizationDeletionOutput> {
    return this.work.run(input.organizationId, async (store) => {
      const current = await store.lock(input.organizationId);
      const { state, outcome } = current.reconcile(input.reconciliation);
      if (state !== current) await store.save(state);
      return outcome;
    });
  }
  // #endregion
}
