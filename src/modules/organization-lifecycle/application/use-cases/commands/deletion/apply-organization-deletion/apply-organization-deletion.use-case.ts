import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import type { ApplyOrganizationDeletionInput } from './apply-organization-deletion.input.js';
import type { ApplyOrganizationDeletionOutput } from './apply-organization-deletion.output.js';

/**
 * Applies a deletion fact to the state of its organization under the exclusive lock of the
 * organization, in its tenant transaction (joined when already open). Idempotent: a fact applied
 * again is `stale` and its e-mail is not due again, and any fact after the tombstone or, but the
 * final deletion, behind the terminal fence is `dropped`.
 */
export class ApplyOrganizationDeletion {
  // #region Constructor
  /** Binds the tenant unit of work. */
  public constructor(private readonly work: OrganizationLifecycleUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Saves the new state when it changed: the transition applied or its e-mail became due. */
  public execute(input: ApplyOrganizationDeletionInput): Promise<ApplyOrganizationDeletionOutput> {
    return this.work.run(input.organizationId, async (store) => {
      const current = await store.lock(input.organizationId);
      const { state, outcome, emailDue, organizationName } = current.apply(input.transition);
      if (state !== current) await store.save(state);
      return { outcome, emailDue, organizationName };
    });
  }
  // #endregion
}
