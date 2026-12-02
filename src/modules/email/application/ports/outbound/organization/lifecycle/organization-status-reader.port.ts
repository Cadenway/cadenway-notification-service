/**
 * The deletion status of an organization (`asyncapi/organization-service.yaml`, "Ordering of the
 * deletion events"): `pending` while its deletion is scheduled, `deleted` from its tombstone, after
 * which every fact of the organization is dropped. Read it first in the tenant transaction that
 * writes for the organization: a write it admits commits before the erasure starts.
 */
export interface OrganizationStatusReader {
  // #region Methods
  /** The status, `active` when the organization is not being deleted. */
  read(organizationId: string): Promise<'active' | 'pending' | 'deleted'>;
  // #endregion
}
