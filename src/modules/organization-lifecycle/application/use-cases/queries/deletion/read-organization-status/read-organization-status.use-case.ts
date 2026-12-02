import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import type { ReadOrganizationStatusInput } from './read-organization-status.input.js';
import type { ReadOrganizationStatusOutput } from './read-organization-status.output.js';

/**
 * Reads the deletion status of an organization in its tenant transaction, under the shared lock
 * that orders the read before or after the tombstone: call it first in the transaction that writes
 * data of the organization, so that a write it admits commits before the erasure starts. While the
 * deletion of organizations is not enabled (`NOTIFICATION_ORGANIZATION_DELETION_ENABLED`), every
 * organization is `active` and nothing is read.
 */
export class ReadOrganizationStatus {
  // #region Constructor
  /** Binds the tenant unit of work and whether the deletion events are applied. */
  public constructor(
    private readonly work: OrganizationLifecycleUnitOfWork,
    private readonly enabled: boolean,
  ) {}
  // #endregion

  // #region Methods
  /** The status, `active` when nothing was applied for the organization. */
  public execute(input: ReadOrganizationStatusInput): Promise<ReadOrganizationStatusOutput> {
    if (!this.enabled) return Promise.resolve('active');
    return this.work.run(input.organizationId, (store) => store.readStatus(input.organizationId));
  }
  // #endregion
}
