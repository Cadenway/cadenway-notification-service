import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import type { ReactivateOverdueOrganizationInput } from './reactivate-overdue-organization.input.js';
import type { ReactivateOverdueOrganizationOutput } from './reactivate-overdue-organization.output.js';

/**
 * Makes a pending organization active again, under its exclusive lock, when its deletion is long
 * overdue: the caller checked that a full scan of the tombstone export, started after that time,
 * found no tombstone of it, so its cancellation was missed. Idempotent; a fact applied meanwhile
 * (a cancellation, a newer scheduling, the final deletion) leaves nothing to do.
 */
export class ReactivateOverdueOrganization {
  // #region Constructor
  /** Binds the tenant unit of work. */
  public constructor(private readonly work: OrganizationLifecycleUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Saves the active state only when the organization was pending and overdue. */
  public execute(
    input: ReactivateOverdueOrganizationInput,
  ): Promise<ReactivateOverdueOrganizationOutput> {
    return this.work.run(input.organizationId, async (store) => {
      const current = await store.lock(input.organizationId);
      const { state, expired } = current.expireIfOverdue(input.deleteBefore);
      if (expired) await store.save(state);
      return { reactivated: expired };
    });
  }
  // #endregion
}
