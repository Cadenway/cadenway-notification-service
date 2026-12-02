import type { OrganizationStatusReader } from '../../../../ports/outbound/organization/lifecycle/organization-status-reader.port.js';
import type { ReadOrganizationActivityInput } from './read-organization-activity.input.js';
import type { ReadOrganizationActivityOutput } from './read-organization-activity.output.js';

/**
 * Reads whether the organization of a fact is being deleted, first in the tenant transaction the
 * handler writes in (`asyncapi/organization-service.yaml`, "Ordering of the deletion events": once
 * `organization.deleted.v1` is applied, every later fact of the organization is dropped).
 */
export class ReadOrganizationActivity {
  // #region Constructor
  /** Binds the organization lifecycle. */
  public constructor(private readonly organizations: OrganizationStatusReader) {}
  // #endregion

  // #region Methods
  /** The deletion status of the organization. */
  public execute(input: ReadOrganizationActivityInput): Promise<ReadOrganizationActivityOutput> {
    return this.organizations.read(input.organizationId);
  }
  // #endregion
}
