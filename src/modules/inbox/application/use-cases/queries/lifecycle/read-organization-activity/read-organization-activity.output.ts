/**
 * `active`; `pending` while the deletion of the organization is scheduled; `deleted` once it is
 * deleted for good, when every fact of it is dropped.
 */
export type ReadOrganizationActivityOutput = 'active' | 'pending' | 'deleted';
