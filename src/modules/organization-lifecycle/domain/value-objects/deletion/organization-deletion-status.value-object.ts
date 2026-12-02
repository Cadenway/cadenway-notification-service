/**
 * Where an organization stands in its deletion, as this service applied the deletion events of
 * organization-service (`asyncapi/organization-service.yaml`, "Ordering of the deletion events"):
 * `active` before any scheduling or after a cancellation, `pending` from a scheduling, `deleted`
 * from `organization.deleted.v1`, the tombstone that is never left.
 */
export type OrganizationDeletionStatus = 'active' | 'pending' | 'deleted';
