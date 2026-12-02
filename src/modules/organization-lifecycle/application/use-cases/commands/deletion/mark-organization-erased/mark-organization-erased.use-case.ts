import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import type { MarkOrganizationErasedInput } from './mark-organization-erased.input.js';

/** Records the end of the erasure on the tombstone, so the sweep stops resuming it. */
export class MarkOrganizationErased {
  // #region Constructor
  /** Binds the tenant unit of work and the clock. */
  public constructor(
    private readonly work: OrganizationLifecycleUnitOfWork,
    private readonly now: () => number,
  ) {}
  // #endregion

  // #region Methods
  /** Idempotent: a tombstone already marked keeps its first instant. */
  public async execute(input: MarkOrganizationErasedInput): Promise<void> {
    await this.work.run(input.organizationId, (store) =>
      store.markErased(input.organizationId, this.now()),
    );
  }
  // #endregion
}
